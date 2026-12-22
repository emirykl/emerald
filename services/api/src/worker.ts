import { randomUUID } from "node:crypto";
import type { Coverage, EvaluationInput, Observation, ReadError, Report } from "@emerald/sdk";
import { type Engine, EngineFailure } from "./engine.ts";
import { sleep } from "./sources/rpc.ts";
import { type Context, type Source, SourceError } from "./sources/types.ts";
import { LeaseLost, type RunRow, type Store } from "./store.ts";

const LEASE_SECONDS = 60;
const POLL_MS = 250;
const HEARTBEAT_MS = 1_000;
/** A token chooses the size of its events. The engine reads at most 64 MiB. */
const MAX_EVENT_BYTES = 16 * 1024 * 1024;

type Options = {
  store: Store;
  source: Source;
  engine: Engine;
  networkId: string;
  maxPages: number;
  log: (entry: Record<string, unknown>) => void;
};

export function createWorker({ store, source, engine, networkId, maxPages, log }: Options) {
  /**
   * L1 has to lie after L0. Waits for the next ledger when the two readings
   * land on the same one. If time runs out the engine reports the misalignment.
   */
  async function observeAfter(run: RunRow, baselineLedger: number, context: Context) {
    const deadline = Date.now() + source.patienceMs;
    for (;;) {
      const seen = await source.observe(run.token_id, run.holder, context);
      const settled = seen.ok ? seen.observation.ledger > baselineLedger : seen.reason !== "LEDGER_UNALIGNED";
      if (settled || Date.now() >= deadline) return seen;
      await sleep(1_500, context.signal);
    }
  }

  async function collect(start: RunRow, baseline: Observation, target: number, context: Context) {
    const errors: ReadError[] = [];
    let run = start;
    let bytes = 0;
    let gaps: Coverage["gaps"] = [];
    const deadline = Date.now() + source.patienceMs;
    while ((run.covered_through ?? 0) < target) {
      if (run.pages >= maxPages) {
        errors.push({ code: "PAGE_LIMIT", detail: `stopped after ${run.pages} pages` });
        break;
      }
      const query = { tokenId: run.token_id, fromLedger: baseline.ledger, toLedger: target, cursor: run.cursor };
      let page;
      try {
        page = await source.events(query, context);
      } catch (error) {
        // The source no longer holds the start of the range.
        if (error instanceof SourceError && error.code === "RPC_REJECTED") {
          errors.push({ code: "RANGE_UNAVAILABLE", detail: error.message.slice(0, 200) });
          break;
        }
        throw error;
      }
      if (page.cursor === run.cursor && page.coveredThrough < target) {
        // Either this node lags behind L1, or the cursor is stuck.
        if (page.latestLedger < target && Date.now() < deadline) {
          await sleep(1_000, context.signal);
          continue;
        }
        errors.push({
          code: page.latestLedger < target ? "SOURCE_BEHIND" : "CURSOR_REPEATED",
          detail: `covered through ledger ${page.coveredThrough}`,
        });
        break;
      }
      gaps = page.gaps;
      for (const event of page.events) bytes += event.valueXdr.length + event.topicsXdr.join("").length;
      if (bytes > MAX_EVENT_BYTES) {
        errors.push({ code: "SIZE_LIMIT", detail: `stopped after ${run.pages} pages` });
        break;
      }
      const records = await engine.normalize(page.events, context.signal);
      run = await store.savePage(run, page, records, baseline.balanceRaw);
    }
    return { run, errors, gaps };
  }

  async function reconcile(run: RunRow, context: Context): Promise<Report> {
    await source.verifyNetwork(context);
    await store.setPhase(run, "baseline");

    let baseline: Observation | null = null;
    const readErrors: ReadError[] = [];
    if (run.baseline_id) {
      const saved = await store.getSnapshot(run.baseline_id);
      const current = saved && (await source.ledgerHash(saved.observation.ledger, context));
      // After a network reset the same ledger number has another hash.
      const replaced = saved?.observation.ledgerHash && current && current !== saved.observation.ledgerHash;
      if (saved && replaced) await store.invalidateSnapshot(run.baseline_id);
      if (!saved || saved.invalidated || replaced) {
        readErrors.push({ code: "BASELINE_INVALIDATED", detail: "the starting ledger no longer exists on this network" });
      } else {
        baseline = saved.observation;
      }
    }

    let observation: Observation | null = null;
    if (run.observation_id) {
      observation = (await store.getSnapshot(run.observation_id))!.observation; // resumed run
    } else {
      if (baseline) await store.setPhase(run, "aligning");
      const seen = await observeAfter(run, baseline?.ledger ?? 0, context);
      if (seen.ok) {
        observation = seen.observation;
        await store.setObservation(run, observation);
      } else {
        readErrors.push({ code: seen.reason, detail: seen.detail });
      }
    }

    let coverage: Coverage = {
      fromLedger: baseline?.ledger ?? observation?.ledger ?? 0,
      toLedger: observation?.ledger ?? baseline?.ledger ?? 0,
      sourceOldestLedger: null,
      sourceLatestLedger: null,
      complete: false,
      gaps: [],
      readErrors,
    };
    let checkpoints: Observation[] = [];
    let partial: string | null = null;
    if (baseline && observation && observation.ledger > baseline.ledger) {
      await store.setPhase(run, "events");
      const read = await collect(run, baseline, observation.ledger, context);
      const covered = read.run.covered_through ?? baseline.ledger;
      const unread = covered < observation.ledger ? [{ from: covered + 1, to: observation.ledger }] : [];
      coverage = {
        ...coverage,
        sourceOldestLedger: read.run.source_oldest,
        sourceLatestLedger: read.run.source_latest,
        complete: unread.length === 0 && read.gaps.length === 0,
        gaps: [...read.gaps, ...unread],
        readErrors: [...readErrors, ...read.errors],
      };
      checkpoints = await store.checkpoints(run, baseline.ledger, observation.ledger, observation.source);
      partial = read.run.indexed_partial;
    }

    await store.setPhase(run, "evaluating");
    const input: EvaluationInput = {
      schemaVersion: "1.0",
      ruleVersion: "1.0",
      reportId: randomUUID(),
      createdAt: new Date().toISOString(),
      network: { id: networkId, passphrase: source.passphrase },
      tokenId: run.token_id,
      tokenLabel: null,
      holder: run.holder,
      source: { kind: source.kind, id: source.id },
      baseline,
      checkpoints,
      observation,
      coverage,
      events: await store.runEvents(run.id),
      scenario: null,
    };
    const { report, files } = await engine.evaluate(input, context.signal);
    // The stored running total and the engine's own sum are independent.
    if (report.indexedRaw !== null && partial !== null && report.indexedRaw !== partial) {
      throw new EngineFailure("TOTAL_MISMATCH", "stored total differs from the recomputed index");
    }
    await store.complete(run, report, files);
    return report;
  }

  async function process(run: RunRow, shutdown: AbortSignal) {
    const lost = new AbortController();
    // Renews the lease and notices a cancellation within about a second.
    const heartbeat = setInterval(() => {
      store.renew(run, LEASE_SECONDS).then(
        (held) => held || lost.abort(new LeaseLost()),
        () => {}, // Database hiccup. The lease outlives several heartbeats.
      );
    }, HEARTBEAT_MS);
    const signal = AbortSignal.any([lost.signal, shutdown]);
    const onRetry = () => void store.countRetry(run).catch(() => {});
    const started = Date.now();
    try {
      const report = await reconcile(run, { signal, onRetry });
      log({ event: "run_complete", runId: run.id, status: report.status, ms: Date.now() - started });
    } catch (error) {
      if (error instanceof LeaseLost || lost.signal.aborted) {
        log({ event: "run_stopped", runId: run.id });
      } else if (shutdown.aborted) {
        log({ event: "run_released", runId: run.id }); // Resumes from its cursor.
      } else {
        const known = error instanceof SourceError || error instanceof EngineFailure;
        const code = known ? error.code : "INTERNAL";
        log({ event: "run_failed", runId: run.id, code, detail: known ? undefined : String(error) });
        await store.fail(run, code);
      }
    } finally {
      clearInterval(heartbeat);
    }
  }

  return {
    process,
    async loop(shutdown: AbortSignal) {
      while (!shutdown.aborted) {
        try {
          const run = await store.claim(LEASE_SECONDS);
          if (run) await process(run, shutdown);
          else await sleep(POLL_MS, shutdown);
        } catch (error) {
          if (shutdown.aborted) return;
          log({ event: "worker_error", detail: String(error) });
          await sleep(2_000, shutdown).catch(() => {});
        }
      }
    },
  };
}
