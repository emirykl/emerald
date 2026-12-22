import type { Sample } from "../samples.ts";
import { SourceError, type Source } from "./types.ts";

/** Serves recorded bundles through the same interface as the live network. */
export function fixtureSource(samples: Iterable<Sample>, passphrase: string): Source {
  const byToken = new Map(
    [...samples].filter((s) => s.report.network.passphrase === passphrase).map((s) => [s.report.tokenId, s]),
  );
  return {
    kind: "fixture",
    id: "soroban-test-host",
    passphrase,
    patienceMs: 0,
    async verifyNetwork() {},
    async observe(tokenId, holder) {
      const seen = byToken.get(tokenId)?.observations.observation;
      return seen?.holder === holder
        ? { ok: true, observation: seen }
        : { ok: false, reason: "BALANCE_UNREADABLE", detail: "not part of the recorded data" };
    },
    async events({ tokenId, fromLedger, toLedger, cursor }) {
      const sample = byToken.get(tokenId);
      if (!sample) throw new SourceError("CONTRACT_UNKNOWN", "not part of the recorded data");
      // One event per page, so the paging path runs on recorded data too.
      const pending = sample.events.filter((e) => e.ledger > fromLedger && (!cursor || e.eventId > cursor));
      const [event] = pending;
      const { coverage } = sample.report;
      return {
        events: event ? [event] : [],
        cursor: event?.eventId ?? cursor,
        coveredThrough: pending.length > 1 ? event!.ledger - 1 : toLedger,
        oldestLedger: coverage.sourceOldestLedger ?? 0,
        latestLedger: coverage.sourceLatestLedger ?? 0,
        gaps: coverage.gaps,
      };
    },
    async inspect(tokenId) {
      const sample = byToken.get(tokenId);
      if (!sample) throw new SourceError("CONTRACT_UNKNOWN", "not part of the recorded data");
      const { report, events } = sample;
      return {
        codeHash: report.codeHashes[0] ?? null,
        decimals: report.decimals,
        fromLedger: report.coverage.fromLedger,
        toLedger: report.coverage.toLedger,
        events,
      };
    },
    async ledgerHash(ledger) {
      for (const { observations: o } of byToken.values()) {
        const seen = [o.baseline, ...o.checkpoints, o.observation].find((x) => x?.ledger === ledger);
        if (seen) return seen.ledgerHash;
      }
      return null;
    },
  };
}
