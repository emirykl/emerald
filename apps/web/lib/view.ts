import type { Movement, Report, Run, Status } from "@emerald/sdk";

/** The one mapping from a result to its look. Text always accompanies it. */
export const TONE = { MATCH: "match", MISMATCH: "diff", INCONCLUSIVE: "unknown" } as const satisfies Record<Status, string>;

export const isFirstReading = (report: Report) =>
  report.reasonCodes.length === 1 && report.reasonCodes[0] === "BASELINE_MISSING" && report.contractRaw !== null;

export type Step = {
  ledger: number;
  movements: Movement[];
  indexed: string | null;
  contract: string | null;
  /** Null when either side is unknown. */
  delta: string | null;
  isStart: boolean;
};

export function toSteps(report: Report): Step[] {
  return report.series.map((point) => ({
    ledger: point.ledger,
    movements: report.movements.filter((movement) => movement.ledger === point.ledger),
    indexed: point.indexedRaw,
    contract: point.contractRaw,
    delta:
      point.indexedRaw === null || point.contractRaw === null
        ? null
        : (BigInt(point.contractRaw) - BigInt(point.indexedRaw)).toString(),
    isStart: point.ledger === report.fromLedger,
  }));
}

const FINAL: Run["status"][] = ["complete", "failed", "cancelled"];

/** 2 s at first, 5 s after half a minute, stopped once the run is final. */
export function pollInterval(run: Run | undefined, elapsedMs: number, retryAfter: number | null): number | false {
  if (run && FINAL.includes(run.status)) return false;
  if (retryAfter !== null) return retryAfter * 1000;
  return elapsedMs < 30_000 ? 2_000 : 5_000;
}

export function explorerTx(report: Report, hash: string): string | null {
  return report.network.passphrase === "Test SDF Network ; September 2015" && /^[0-9a-f]{64}$/.test(hash)
    ? `https://stellar.expert/explorer/testnet/tx/${hash}`
    : null;
}

/** Position of a raw value between two bounds, exact until the last step. */
export function ratio(value: bigint, min: bigint, max: bigint): number {
  return max === min ? 0.5 : Number(((value - min) * 1_000_000n) / (max - min)) / 1_000_000;
}

/** Splits a series where a value is missing, so no line crosses a gap. */
export function segments<T>(points: T[], known: (point: T) => boolean): T[][] {
  const out: T[][] = [[]];
  for (const point of points) {
    if (known(point)) out.at(-1)!.push(point);
    else if (out.at(-1)!.length) out.push([]);
  }
  return out.filter((segment) => segment.length > 0);
}
