import { type EmeraldClient, EmeraldApiError, type Report, type ReportEnvelope, shortId } from "@emerald/sdk";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

const WAIT_MS = 90_000;

/** Fetch that keeps one anonymous session, so only its own reports are readable. */
export function sessionFetch(send: typeof fetch = fetch): typeof fetch {
  let cookie: string | null = null;
  return async (input, init) => {
    const headers = new Headers(init?.headers);
    if (cookie) headers.set("cookie", cookie);
    const response = await send(input, { ...init, headers });
    cookie = response.headers.getSetCookie()[0]?.split(";")[0] ?? cookie;
    return response;
  };
}

/** Copies the engine's result. Nothing here derives or rewords a status. */
function summary(report: Report) {
  return {
    status: report.status,
    reasonCodes: report.reasonCodes,
    tokenId: report.tokenId,
    holder: shortId(report.holder),
    network: report.network.passphrase,
    source: report.source,
    ledgers: { afterLedger: report.fromLedger, throughLedger: report.toLedger },
    decimals: report.decimals,
    indexedRaw: report.indexedRaw,
    contractRaw: report.contractRaw,
    deltaRaw: report.deltaRaw,
    divergence: report.divergence,
    gaps: report.coverage.gaps,
    reportDigest: report.reportDigest,
    meaning: "Applies to this address and ledger range only. A difference does not prove a cause, a vulnerability or a loss.",
  };
}

const answer = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] });

async function guarded(work: () => Promise<unknown>) {
  try {
    return answer(await work());
  } catch (error) {
    const body = error instanceof EmeraldApiError ? error.body : { code: "UNAVAILABLE", message: "Emerald could not be reached" };
    return { ...answer({ error: body }), isError: true };
  }
}

export function createMcpServer(client: EmeraldClient, options: { pollMs?: number } = {}) {
  const server = new McpServer({ name: "emerald", version: "1.0.0" });
  const pollMs = options.pollMs ?? 2_000;
  const envelope = (e: ReportEnvelope) => ({
    reportId: e.report.reportId,
    ...summary(e.report),
    nextBaselineId: e.nextBaselineId,
  });

  server.registerTool(
    "verify_balance",
    {
      description:
        "Compare the balance derived from a Stellar token's events with the balance its contract reports at the same ledger. " +
        "The first reading of an address only stores a starting point. Call again with the returned nextBaselineId to compare.",
      inputSchema: {
        account: z.string().max(128).describe("Public address, G... or C... Never a secret key"),
        contractId: z.string().max(128).describe("Token contract id, C..."),
        baselineId: z.uuid().optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    ({ account, contractId, baselineId }, { signal }) =>
      guarded(async () => {
        const info = await client.info(signal);
        const recorded = info.contracts.find((c) => c.contractId === contractId && c.sampleHolder === account);
        const start = baselineId ?? recorded?.baselineId;
        let run = await client.startScan(
          { network: info.network, account, contractId, ...(start ? { baselineId: start } : {}) },
          crypto.randomUUID(),
          signal,
        );
        const deadline = Date.now() + WAIT_MS;
        while (run.status === "queued" || run.status === "running") {
          if (signal.aborted || Date.now() > deadline) {
            await client.cancelRun(run.runId);
            return { runId: run.runId, status: "CANCELLED", note: "No result. This is not a balance difference." };
          }
          await new Promise((resolve) => setTimeout(resolve, pollMs));
          run = await client.getRun(run.runId);
        }
        if (!run.reportId) return { runId: run.runId, status: run.status, errorCode: run.errorCode, note: "No result. This is not a balance difference." };
        return envelope(await client.getReport(run.reportId));
      }),
  );

  server.registerTool(
    "inspect_token",
    {
      description: "List the event kinds a token contract published recently, and how many Emerald cannot interpret.",
      inputSchema: { contractId: z.string().max(128) },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    ({ contractId }, { signal }) => guarded(() => client.inspectToken(contractId, signal)),
  );

  server.registerTool(
    "get_report",
    {
      description:
        "Read a sample report or one created in this session. Addresses are shortened unless includeDetails is true. " +
        "Set includeDetails only when the user asked to share full addresses and transactions with the model.",
      inputSchema: { reportId: z.string().max(64), includeDetails: z.boolean().default(false) },
      annotations: { readOnlyHint: true },
    },
    ({ reportId, includeDetails }, { signal }) =>
      guarded(async () => {
        const found = await client.getReport(reportId, signal);
        return includeDetails ? found.report : envelope(found);
      }),
  );
  return server;
}
