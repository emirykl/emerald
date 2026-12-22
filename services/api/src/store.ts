import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Observation, RawEvent, Report } from "@emerald/sdk";
import type { Db, Query, Row } from "./db.ts";
import type { BundleFile, NormalizedRecord } from "./engine.ts";
import type { Sample } from "./samples.ts";
import type { EventPage } from "./sources/types.ts";

export const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export type RunRow = {
  id: string;
  owner_id: string;
  request_digest: string;
  network_id: string;
  holder: string;
  token_id: string;
  baseline_id: string | null;
  observation_id: string | null;
  status: "queued" | "running" | "complete" | "failed" | "cancelled";
  phase: "baseline" | "events" | "aligning" | "evaluating" | null;
  cursor: string | null;
  covered_through: number | null;
  indexed_partial: string | null;
  source_oldest: number | null;
  source_latest: number | null;
  pages: number;
  error_code: string | null;
  lease_token: string | null;
  created_at: Date;
  expires_at: Date;
  report_id?: string | null;
};

export type NewScan = {
  ownerId: string;
  idempotencyKey: string;
  networkId: string;
  account: string;
  contractId: string;
  baselineId: string | null;
};

export type CreateResult =
  | { kind: "run"; run: RunRow }
  | { kind: "key_conflict" }
  | { kind: "baseline_unknown" }
  | { kind: "queue_full" };

/** Thrown when a run was cancelled or taken over while a worker was busy. */
export class LeaseLost extends Error {}

const RUN = "SELECT r.*, p.id AS report_id FROM runs r LEFT JOIN reports p ON p.run_id = r.id";

function toObservation(row: Row): Observation {
  return {
    ledger: row.ledger,
    ledgerHash: row.ledger_hash,
    networkId: row.network_id,
    tokenId: row.token_id,
    holder: row.holder,
    balanceRaw: row.balance_raw,
    decimals: row.decimals,
    observedAt: new Date(row.observed_at).toISOString(),
    source: row.source,
    codeHash: row.code_hash,
  };
}

async function saveSnapshot(query: Query, o: Observation, pinned = false): Promise<string> {
  const [row] = await query<{ id: string }>(
    `INSERT INTO snapshots (id, network_id, token_id, holder, ledger, source, ledger_hash,
                            balance_raw, decimals, code_hash, observed_at, pinned)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     ON CONFLICT (network_id, token_id, holder, ledger, source)
       DO UPDATE SET pinned = snapshots.pinned OR EXCLUDED.pinned
     RETURNING id`,
    [randomUUID(), o.networkId, o.tokenId, o.holder, o.ledger, o.source, o.ledgerHash,
      o.balanceRaw, o.decimals, o.codeHash, o.observedAt, pinned],
  );
  return row!.id;
}

export function createStore(db: Db, options: { retentionHours: number; maxOpenRuns: number }) {
  const { query } = db;

  /** Runs `work` only while this worker still holds the run. */
  async function withLease<T>(run: RunRow, work: (q: Query, locked: RunRow) => Promise<T>): Promise<T> {
    return db.tx(async (q) => {
      const [locked] = await q<RunRow>(
        "SELECT * FROM runs WHERE id = $1 AND status = 'running' AND lease_token = $2 FOR UPDATE",
        [run.id, run.lease_token],
      );
      if (!locked) throw new LeaseLost();
      return work(q, locked);
    });
  }

  return {
    ping: () => query("SELECT 1"),

    /** Publishes the recorded baselines of the active network for the contract picker. */
    async pinSamples(samples: Iterable<Sample>, networkId: string) {
      const entries = [];
      for (const { report, observations } of samples) {
        if (report.network.id !== networkId || !observations.baseline) continue;
        const readings = [...observations.checkpoints, observations.observation].filter((reading) => reading !== null);
        for (const reading of readings) await saveSnapshot(query, reading, true);
        entries.push({
          contractId: report.tokenId,
          label: report.tokenLabel ?? report.tokenId,
          sampleHolder: report.holder,
          baselineId: await saveSnapshot(query, observations.baseline, true),
          baselineLedger: observations.baseline.ledger,
          scenarioId: report.scenario?.id ?? report.reportId,
        });
      }
      return entries;
    },

    async createRun(scan: NewScan): Promise<CreateResult> {
      const digest = sha256(JSON.stringify([scan.networkId, scan.account, scan.contractId, scan.baselineId]));
      return db.tx(async (q) => {
        // Serializes requests of one owner, so the checks below cannot race.
        await q("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [scan.ownerId]);
        const [same] = await q<RunRow>(`${RUN} WHERE r.owner_id = $1 AND r.idempotency_key = $2`, [
          scan.ownerId,
          scan.idempotencyKey,
        ]);
        if (same) return same.request_digest === digest ? { kind: "run", run: same } : { kind: "key_conflict" };
        const [open] = await q<RunRow>(
          `${RUN} WHERE r.owner_id = $1 AND r.request_digest = $2 AND r.status IN ('queued','running')`,
          [scan.ownerId, digest],
        );
        if (open) return { kind: "run", run: open };
        if (scan.baselineId) {
          const [baseline] = await q(
            "SELECT 1 FROM snapshots WHERE id = $1 AND network_id = $2 AND token_id = $3 AND holder = $4",
            [scan.baselineId, scan.networkId, scan.contractId, scan.account],
          );
          if (!baseline) return { kind: "baseline_unknown" };
        }
        const [count] = await q<{ open: number }>(
          "SELECT count(*)::int AS open FROM runs WHERE status IN ('queued','running')",
        );
        if (count!.open >= options.maxOpenRuns) return { kind: "queue_full" };
        const [run] = await q<RunRow>(
          `INSERT INTO runs (id, owner_id, idempotency_key, request_digest, network_id, holder, token_id,
                             baseline_id, expires_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now() + make_interval(hours => $9)) RETURNING *`,
          [randomUUID(), scan.ownerId, scan.idempotencyKey, digest, scan.networkId, scan.account,
            scan.contractId, scan.baselineId, options.retentionHours],
        );
        return { kind: "run", run: run! };
      });
    },

    async getRun(id: string, ownerId: string): Promise<RunRow | null> {
      const rows = await query<RunRow>(`${RUN} WHERE r.id = $1 AND r.owner_id = $2 AND r.expires_at > now()`, [id, ownerId]);
      return rows[0] ?? null;
    },

    async cancelRun(id: string, ownerId: string): Promise<RunRow | null> {
      await query(
        `UPDATE runs SET status = 'cancelled', finished_at = now(), lease_token = NULL
         WHERE id = $1 AND owner_id = $2 AND status IN ('queued','running')`,
        [id, ownerId],
      );
      return this.getRun(id, ownerId);
    },

    /** Takes a waiting run, or one whose worker stopped renewing its lease. */
    async claim(leaseSeconds: number): Promise<RunRow | null> {
      const rows = await query<RunRow>(
        `UPDATE runs SET status = 'running', lease_token = $1, started_at = COALESCE(started_at, now()),
                         lease_until = now() + make_interval(secs => $2)
         WHERE id = (SELECT id FROM runs
                     WHERE status = 'queued' OR (status = 'running' AND lease_until < now())
                     ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
         RETURNING *`,
        [randomUUID(), leaseSeconds],
      );
      return rows[0] ?? null;
    },

    async renew(run: RunRow, leaseSeconds: number): Promise<boolean> {
      const rows = await query(
        `UPDATE runs SET lease_until = now() + make_interval(secs => $3)
         WHERE id = $1 AND lease_token = $2 AND status = 'running' RETURNING id`,
        [run.id, run.lease_token, leaseSeconds],
      );
      return rows.length === 1;
    },

    async countRetry(run: RunRow) {
      await query("UPDATE runs SET retries = retries + 1 WHERE id = $1", [run.id]);
    },

    async setPhase(run: RunRow, phase: NonNullable<RunRow["phase"]>) {
      await withLease(run, (q) => q("UPDATE runs SET phase = $2 WHERE id = $1", [run.id, phase]));
    },

    async getSnapshot(id: string) {
      const [row] = await query("SELECT * FROM snapshots WHERE id = $1", [id]);
      return row ? { observation: toObservation(row), invalidated: row.invalidated_at !== null } : null;
    },

    async invalidateSnapshot(id: string) {
      await query("UPDATE snapshots SET invalidated_at = now() WHERE id = $1", [id]);
    },

    /** Stores the closing observation. It fixes L1 for the rest of the run. */
    async setObservation(run: RunRow, observation: Observation): Promise<string> {
      return withLease(run, async (q) => {
        const id = await saveSnapshot(q, observation);
        await q("UPDATE runs SET observation_id = $2 WHERE id = $1", [run.id, id]);
        return id;
      });
    },

    /** Earlier observations by this owner, or recorded ones, inside the range. */
    async checkpoints(run: RunRow, from: number, to: number, source: string): Promise<Observation[]> {
      const rows = await query(
        `SELECT s.* FROM snapshots s
         WHERE s.network_id = $1 AND s.token_id = $2 AND s.holder = $3 AND s.source = $4
           AND s.ledger > $5 AND s.ledger < $6 AND s.invalidated_at IS NULL
           AND (s.pinned OR EXISTS (SELECT 1 FROM runs r WHERE r.observation_id = s.id AND r.owner_id = $7))
         ORDER BY s.ledger`,
        [run.network_id, run.token_id, run.holder, source, from, to, run.owner_id],
      );
      return rows.map(toObservation);
    },

    /** Page, cursor and running total are written in one transaction. */
    async savePage(run: RunRow, page: EventPage, records: NormalizedRecord[], startRaw: string): Promise<RunRow> {
      return withLease(run, async (q, locked) => {
        let total = BigInt(locked.indexed_partial ?? startRaw);
        for (const [index, event] of page.events.entries()) {
          const record = records[index]!;
          await q(
            `INSERT INTO events (network_id, event_id, ledger, tx_hash, event_index, token_id, successful, kind,
                                 from_addr, to_addr, amount_raw, muxed_id, topics_xdr, value_xdr)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14)
             ON CONFLICT (network_id, event_id) DO NOTHING`,
            [run.network_id, event.eventId, event.ledger, event.txHash, event.eventIndex, event.contractId,
              event.successful, record.kind, record.from, record.to, record.amountRaw, record.muxedId,
              JSON.stringify(event.topicsXdr), event.valueXdr],
          );
          const added = await q(
            `INSERT INTO run_events (run_id, network_id, event_id) VALUES ($1,$2,$3)
             ON CONFLICT DO NOTHING RETURNING event_id`,
            [run.id, run.network_id, event.eventId],
          );
          if (added.length === 1 && event.successful && record.amountRaw !== null) {
            const amount = BigInt(record.amountRaw);
            if (record.to === run.holder) total += amount;
            if (record.from === run.holder) total -= amount;
          }
        }
        const [updated] = await q<RunRow>(
          `UPDATE runs SET cursor = $2, covered_through = $3, indexed_partial = $4, pages = pages + 1,
                           source_oldest = GREATEST(source_oldest, $5), source_latest = GREATEST(source_latest, $6)
           WHERE id = $1 RETURNING *`,
          [run.id, page.cursor, page.coveredThrough, total.toString(), page.oldestLedger, page.latestLedger],
        );
        return updated!;
      });
    },

    async runEvents(runId: string): Promise<RawEvent[]> {
      const rows = await query(
        `SELECT e.* FROM run_events x JOIN events e USING (network_id, event_id)
         WHERE x.run_id = $1 ORDER BY e.ledger, e.event_id COLLATE "C"`,
        [runId],
      );
      return rows.map((e) => ({
        eventId: e.event_id,
        ledger: e.ledger,
        txHash: e.tx_hash,
        eventIndex: e.event_index,
        contractId: e.token_id,
        successful: e.successful,
        topicsXdr: e.topics_xdr,
        valueXdr: e.value_xdr,
      }));
    },

    async complete(run: RunRow, report: Report, files: BundleFile[]) {
      await withLease(run, async (q, locked) => {
        await q(
          `INSERT INTO reports (id, run_id, schema_version, rule_version, baseline_id, observation_id, status,
                                reason_codes, indexed_raw, contract_raw, delta_raw, report_digest, files)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13::jsonb)`,
          [report.reportId, run.id, report.schemaVersion, report.ruleVersion, locked.baseline_id,
            locked.observation_id, report.status, JSON.stringify(report.reasonCodes), report.indexedRaw,
            report.contractRaw, report.deltaRaw, report.reportDigest, JSON.stringify(files)],
        );
        await q("UPDATE runs SET status = 'complete', finished_at = now(), lease_token = NULL WHERE id = $1", [run.id]);
      });
    },

    async fail(run: RunRow, code: string) {
      await query(
        `UPDATE runs SET status = 'failed', error_code = $3, finished_at = now(), lease_token = NULL
         WHERE id = $1 AND lease_token = $2 AND status = 'running'`,
        [run.id, run.lease_token, code],
      );
    },

    async getReport(id: string, ownerId: string) {
      const [row] = await query(
        `SELECT p.files, p.share_token, p.observation_id, r.expires_at
         FROM reports p JOIN runs r ON r.id = p.run_id
         WHERE p.id = $1 AND r.owner_id = $2 AND r.expires_at > now()`,
        [id, ownerId],
      );
      return row ? { files: row.files as BundleFile[], shared: row.share_token !== null,
        observationId: row.observation_id as string | null, expiresAt: row.expires_at as Date } : null;
    },

    async listReports(ownerId: string): Promise<BundleFile[][]> {
      const rows = await query(
        `SELECT p.files FROM reports p JOIN runs r ON r.id = p.run_id
         WHERE r.owner_id = $1 AND r.expires_at > now() ORDER BY r.created_at DESC LIMIT 50`,
        [ownerId],
      );
      return rows.map((row) => row.files);
    },

    async share(id: string, ownerId: string): Promise<string | null> {
      const rows = await query(
        `UPDATE reports p SET share_token = COALESCE(p.share_token, $3) FROM runs r
         WHERE p.id = $1 AND r.id = p.run_id AND r.owner_id = $2 AND r.expires_at > now()
         RETURNING p.share_token`,
        [id, ownerId, randomBytes(24).toString("base64url")],
      );
      return rows[0]?.share_token ?? null;
    },

    async revokeShare(id: string, ownerId: string): Promise<boolean> {
      const rows = await query(
        `UPDATE reports p SET share_token = NULL FROM runs r
         WHERE p.id = $1 AND r.id = p.run_id AND r.owner_id = $2 RETURNING p.id`,
        [id, ownerId],
      );
      return rows.length === 1;
    },

    async sharedReport(token: string): Promise<BundleFile[] | null> {
      const [row] = await query(
        "SELECT p.files FROM reports p JOIN runs r ON r.id = p.run_id WHERE p.share_token = $1 AND r.expires_at > now()",
        [token],
      );
      return row?.files ?? null;
    },

    /** Deletes expired runs, then only the evidence that nothing else uses. */
    async sweep(): Promise<number> {
      return db.tx(async (q) => {
        const gone = await q("DELETE FROM runs WHERE expires_at <= now() RETURNING id");
        await q(
          `DELETE FROM events e WHERE NOT EXISTS
             (SELECT 1 FROM run_events x WHERE x.network_id = e.network_id AND x.event_id = e.event_id)`,
        );
        await q(
          `DELETE FROM snapshots s WHERE NOT s.pinned
             AND NOT EXISTS (SELECT 1 FROM runs r WHERE r.baseline_id = s.id OR r.observation_id = s.id)
             AND NOT EXISTS (SELECT 1 FROM reports p WHERE p.baseline_id = s.id OR p.observation_id = s.id)`,
        );
        return gone.length;
      });
    },

    /** Aggregates only. Counts are runs, not wallets or people. */
    async metrics() {
      const [totals] = await query(
        `SELECT count(*)::int AS runs,
                count(*) FILTER (WHERE status = 'complete')::int AS completed,
                count(*) FILTER (WHERE status = 'failed')::int AS failed,
                COALESCE(sum(pages), 0)::int AS pages,
                COALESCE(sum(retries), 0)::int AS retries,
                (percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM finished_at - started_at))
                  FILTER (WHERE status = 'complete'))::float8 AS p95_seconds,
                (extract(epoch FROM min(finished_at) FILTER (WHERE status = 'complete') - min(created_at)))::float8
                  AS first_report_seconds
         FROM runs`,
      );
      const reasons = await query(
        `SELECT code, count(*)::int AS count FROM reports, jsonb_array_elements_text(reason_codes) AS code
         WHERE status = 'INCONCLUSIVE' GROUP BY code ORDER BY code`,
      );
      return { ...totals, inconclusiveReasons: Object.fromEntries(reasons.map((r) => [r.code, r.count])) };
    },
  };
}

export type Store = ReturnType<typeof createStore>;
