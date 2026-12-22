/**
 * Live check, reported separately from the local tests:
 *   pnpm testnet:smoke
 * Exit 0 when both live scans agree with the recording, 2 when the demo is
 * older than the RPC history window, 1 on any other result.
 */
import type { AppInfo, ReportEnvelope, Run } from "@emerald/sdk";
import { createApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";

const app = await createApp({ ...loadConfig(), mode: "testnet", databaseUrl: null, log: false });
let cookie = "";
async function call<T>(method: "GET" | "POST", url: string, payload?: object): Promise<T> {
  const response = await app.server.inject({ method, url, payload, headers: { cookie } });
  cookie = String(response.headers["set-cookie"] ?? cookie).split(";")[0]!;
  if (response.statusCode >= 400) throw new Error(`${url}: ${response.body}`);
  return response.json<T>();
}

const info = await call<AppInfo>("GET", "/v1/info");
let exitCode = info.contracts.length === 2 ? 0 : 1;
for (const entry of info.contracts) {
  const started = Date.now();
  let run = await call<Run>("POST", "/v1/scans", {
    network: "testnet",
    account: entry.sampleHolder,
    contractId: entry.contractId,
    baselineId: entry.baselineId,
  });
  while (run.status === "queued" || run.status === "running") {
    await new Promise((resolve) => setTimeout(resolve, 500));
    run = await call<Run>("GET", `/v1/scans/${run.runId}`);
  }
  const report = run.reportId ? (await call<ReportEnvelope>("GET", `/v1/reports/${run.reportId}`)).report : null;
  const expected = entry.scenarioId.includes("silent") ? "MISMATCH:700:850:150" : "MATCH:850:850:0";
  const got = `${report?.status}:${report?.indexedRaw}:${report?.contractRaw}:${report?.deltaRaw}`;
  console.log(
    `${got === expected ? "ok  " : "FAIL"} ${entry.scenarioId} ${got} pages=${run.pages} ms=${Date.now() - started}` +
      ` reasons=${report?.reasonCodes.join(",") ?? run.errorCode}`,
  );
  if (got !== expected) exitCode = report?.reasonCodes.includes("HISTORY_GAP") ? 2 : 1;
}
await app.close();
process.exit(exitCode);
