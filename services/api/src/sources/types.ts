import type { LedgerRange, Observation, RawEvent } from "@emerald/sdk";

export class SourceError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "SourceError";
    this.code = code;
  }
}

/** `unreadable` is a finding about the token, not a transport failure. */
export type ObserveResult =
  | { ok: true; observation: Observation }
  | { ok: false; reason: "BALANCE_UNREADABLE" | "LEDGER_UNALIGNED"; detail: string };

export type EventQuery = { tokenId: string; fromLedger: number; toLedger: number; cursor: string | null };

export type EventPage = {
  events: RawEvent[];
  cursor: string | null;
  /** Every ledger up to and including this one has been fully read. */
  coveredThrough: number;
  oldestLedger: number;
  latestLedger: number;
  gaps: LedgerRange[];
};

export type TokenActivity = {
  codeHash: string | null;
  decimals: number | null;
  fromLedger: number;
  toLedger: number;
  events: RawEvent[];
};

export type Context = { signal: AbortSignal; onRetry: () => void };

/** Implemented by the live RPC adapter and by the recorded fixture adapter. */
export interface Source {
  readonly kind: "rpc" | "fixture";
  readonly id: string;
  readonly passphrase: string;
  /** How long to wait for a new ledger or a lagging node. */
  readonly patienceMs: number;
  verifyNetwork(context: Context): Promise<void>;
  observe(tokenId: string, holder: string, context: Context): Promise<ObserveResult>;
  events(query: EventQuery, context: Context): Promise<EventPage>;
  /** Recent activity of a token, for judging whether its events are supported. */
  inspect(tokenId: string, context: Context): Promise<TokenActivity>;
  /** Null when the ledger is outside the source's history. */
  ledgerHash(ledger: number, context: Context): Promise<string | null>;
}
