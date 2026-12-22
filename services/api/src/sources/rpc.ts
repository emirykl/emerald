import {
  Account,
  Address,
  Contract,
  hash,
  rpc,
  scValToNative,
  StrKey,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import type { RawEvent } from "@emerald/sdk";
import { type Context, type Source, SourceError } from "./types.ts";

const ATTEMPTS = 3;
const TIMEOUT_MS = 15_000;
const PAGE_LIMIT = 1_000;
/** About half a day. Fits in a single getEvents scan. */
const INSPECT_LEDGERS = 9_000;

type RpcEvent = {
  id: string;
  type: string;
  ledger: number;
  contractId: string;
  txHash: string;
  topic?: string[];
  value: string;
  inSuccessfulContractCall?: boolean;
};

export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** JSON-RPC with at most three attempts and growing delays. */
export function jsonRpc(url: string, backoffMs = 500) {
  return async function call<T>(method: string, params: object | undefined, { signal, onRetry }: Context): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      let wait = backoffMs * 2 ** (attempt - 1);
      let failure: string;
      try {
        const response = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
          signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
        });
        if (response.ok) {
          const body = (await response.json()) as { result?: T; error?: { code: number; message: string } };
          // A JSON-RPC error is an answer. Repeating the call will not change it.
          if (body.error) throw new SourceError("RPC_REJECTED", body.error.message);
          if (body.result === undefined) throw new SourceError("RPC_INVALID", `${method}: no result`);
          return body.result;
        }
        if (response.status !== 429 && response.status < 500) {
          throw new SourceError("RPC_REJECTED", `${method}: HTTP ${response.status}`);
        }
        const asked = Number(response.headers.get("retry-after"));
        if (asked > 0) wait = Math.min(asked * 1000, 10_000);
        failure = `HTTP ${response.status}`;
      } catch (error) {
        if (signal.aborted) throw signal.reason;
        if (error instanceof SourceError) throw error;
        failure = error instanceof Error ? error.name : "network error";
      }
      if (attempt === ATTEMPTS) throw new SourceError("RPC_UNAVAILABLE", `${method}: ${failure}`);
      onRetry();
      await sleep(wait * (0.75 + Math.random() / 2), signal);
    }
  };
}

/**
 * A cursor is `<toid>-<index>` and the ledger is the high half of the TOID.
 * RPC scans a limited number of ledgers per request, so an empty page does not
 * mean the range is finished; only the cursor says how far it got. A cursor
 * whose low bits are all set closes its ledger. Any other cursor points at an
 * event, so that ledger may continue on the next page.
 */
export function cursorCoverage(cursor: string): number {
  const [toid, index] = cursor.split("-");
  if (!/^\d+$/.test(toid ?? "") || !/^\d+$/.test(index ?? "")) {
    throw new SourceError("RPC_INVALID", "unreadable cursor");
  }
  const position = BigInt(toid!);
  const ledger = Number(position >> 32n);
  const closed = (position & 0xffffffffn) === 0xffffffffn && BigInt(index!) === 0xffffffffn;
  return closed ? ledger : ledger - 1;
}

export function rpcSource(options: { url: string; passphrase: string; observerId: string; backoffMs?: number }): Source {
  const { url, passphrase, observerId } = options;
  const call = jsonRpc(url, options.backoffMs);
  const server = new rpc.Server(url, { allowHttp: url.startsWith("http://") });
  const networkId = Buffer.from(hash(Buffer.from(passphrase))).toString("hex");
  // Simulation needs a source account but never loads it or asks it to sign.
  const nobody = StrKey.encodeEd25519PublicKey(Buffer.alloc(32));

  function simulate(operation: xdr.Operation, context: Context) {
    const tx = new TransactionBuilder(new Account(nobody, "0"), { fee: "100", networkPassphrase: passphrase })
      .addOperation(operation)
      .setTimeout(0)
      .build();
    return call<{ latestLedger: number; error?: string; results?: { xdr: string }[] }>(
      "simulateTransaction",
      { transaction: tx.toXDR() },
      context,
    );
  }

  async function codeHash(tokenId: string): Promise<string | null> {
    try {
      const { executable } = await server.getContractInstance(tokenId);
      if (executable.type === "contractExecutableWasm") {
        return Buffer.from(executable.wasmHash.value).toString("hex");
      }
      return executable.type === "contractExecutableStellarAsset" ? "stellar-asset" : null;
    } catch {
      return null; // Optional context. The report shows it as unknown.
    }
  }

  async function ledgerHash(ledger: number, context: Context): Promise<string | null> {
    const health = await call<{ oldestLedger: number; latestLedger: number }>("getHealth", undefined, context);
    if (ledger < health.oldestLedger || ledger > health.latestLedger) return null;
    const page = await call<{ ledgers: { hash: string; sequence: number }[] }>(
      "getLedgers",
      { startLedger: ledger, pagination: { limit: 1 } },
      context,
    );
    const [found] = page.ledgers;
    return found?.sequence === ledger ? found.hash : null;
  }

  return {
    kind: "rpc",
    id: new URL(url).host,
    passphrase,
    patienceMs: 30_000,
    ledgerHash,

    async verifyNetwork(context) {
      const network = await call<{ passphrase: string }>("getNetwork", undefined, context);
      if (network.passphrase !== passphrase) {
        throw new SourceError("NETWORK_MISMATCH", "the RPC server belongs to another network");
      }
    },

    async observe(tokenId, holder, context) {
      const operation = new Contract(observerId).call(
        "observe",
        new Address(tokenId).toScVal(),
        new Address(holder).toScVal(),
      );
      const result = await simulate(operation, context);
      const returned = result.results?.[0]?.xdr;
      if (result.error || !returned) {
        const detail = /HostError: [^\n]{0,80}/.exec(result.error ?? "")?.[0] ?? "no return value";
        return { ok: false, reason: "BALANCE_UNREADABLE", detail };
      }
      const seen = scValToNative(xdr.ScVal.fromXDR(returned, "base64")) as {
        balance: bigint;
        decimals: number;
        ledger: number;
        network_id: Uint8Array;
      };
      if (Buffer.from(seen.network_id).toString("hex") !== networkId) {
        throw new SourceError("NETWORK_MISMATCH", "the observer ran on another network");
      }
      // The contract must have run on the closed ledger that RPC reports.
      if (seen.ledger !== result.latestLedger) {
        return {
          ok: false,
          reason: "LEDGER_UNALIGNED",
          detail: `simulated at ${seen.ledger}, source reports ${result.latestLedger}`,
        };
      }
      const [closingHash, code] = await Promise.all([ledgerHash(seen.ledger, context), codeHash(tokenId)]);
      return {
        ok: true,
        observation: {
          ledger: seen.ledger,
          ledgerHash: closingHash,
          networkId,
          tokenId,
          holder,
          balanceRaw: seen.balance.toString(),
          decimals: seen.decimals,
          observedAt: new Date().toISOString(),
          source: this.id,
          codeHash: code,
        },
      };
    },

    async inspect(tokenId, context) {
      const health = await call<{ oldestLedger: number; latestLedger: number }>("getHealth", undefined, context);
      const toLedger = health.latestLedger;
      const fromLedger = Math.max(health.oldestLedger, toLedger - INSPECT_LEDGERS);
      const [page, simulated, code] = await Promise.all([
        this.events({ tokenId, fromLedger, toLedger, cursor: null }, context),
        simulate(new Contract(tokenId).call("decimals"), context),
        codeHash(tokenId),
      ]);
      const raw = simulated.results?.[0]?.xdr;
      const decimals: unknown = raw ? scValToNative(xdr.ScVal.fromXDR(raw, "base64")) : null;
      return {
        codeHash: code,
        decimals: typeof decimals === "number" ? decimals : null,
        fromLedger,
        // A busy token fills the page early. State only what was read.
        toLedger: Math.min(toLedger, page.coveredThrough),
        events: page.events,
      };
    },

    async events({ tokenId, fromLedger, toLedger, cursor }, context) {
      const filters = [{ type: "contract", contractIds: [tokenId] }];
      const page = await call<{ events: RpcEvent[]; cursor?: string; oldestLedger: number; latestLedger: number }>(
        "getEvents",
        // startLedger and endLedger are not allowed together with a cursor.
        cursor
          ? { filters, pagination: { cursor, limit: PAGE_LIMIT } }
          : {
              startLedger: fromLedger + 1,
              endLedger: toLedger + 1,
              filters,
              pagination: { limit: PAGE_LIMIT },
            },
        context,
      );
      if (!page.cursor) throw new SourceError("RPC_INVALID", "getEvents returned no cursor");
      return {
        events: page.events
          .filter((event) => event.ledger > fromLedger && event.ledger <= toLedger)
          .map(
            (event): RawEvent => ({
              eventId: event.id,
              ledger: event.ledger,
              txHash: event.txHash,
              eventIndex: Number(event.id.split("-")[1]),
              contractId: event.contractId,
              successful: event.inSuccessfulContractCall !== false,
              topicsXdr: event.topic ?? [],
              valueXdr: event.value,
            }),
          ),
        cursor: page.cursor,
        coveredThrough: cursorCoverage(page.cursor),
        oldestLedger: page.oldestLedger,
        latestLedger: page.latestLedger,
        gaps: [],
      };
    },
  };
}
