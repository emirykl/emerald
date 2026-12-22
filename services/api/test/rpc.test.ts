import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { ReportEnvelope, Run } from "@emerald/sdk";
import { expect, test } from "vitest";
import { cursorCoverage, jsonRpc, rpcSource } from "../src/sources/rpc.ts";
import type { EventPage, Source } from "../src/sources/types.ts";
import { browser, finished, onCleanup, recorded, scanBody, start } from "./helpers.ts";

function context() {
  const ctx = { signal: new AbortController().signal, retries: 0, onRetry: () => void ctx.retries++ };
  return ctx;
}

async function rpcServer(reply: (body: any, n: number) => { status?: number; headers?: Record<string, string>; json?: unknown }) {
  const requests: any[] = [];
  const server = createServer((request, response) => {
    let text = "";
    request.on("data", (chunk) => (text += chunk));
    request.on("end", () => {
      const body = JSON.parse(text);
      requests.push(body);
      const { status = 200, headers = {}, json = {} } = reply(body, requests.length);
      response.writeHead(status, headers).end(JSON.stringify(json));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onCleanup(async () => { server.closeAllConnections(); server.close(); });
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests };
}

test("retries a busy server at most three times, then fails as a technical error", async () => {
  const busy = await rpcServer(() => ({ status: 503 }));
  const ctx = context();
  await expect(jsonRpc(busy.url, 1)("getHealth", undefined, ctx)).rejects.toMatchObject({ code: "RPC_UNAVAILABLE" });
  expect([busy.requests.length, ctx.retries]).toEqual([3, 2]);

  const recovers = await rpcServer((_, n) => (n < 3 ? { status: 429 } : { json: { result: "ok" } }));
  expect(await jsonRpc(recovers.url, 1)("getHealth", undefined, context())).toBe("ok");
});

test("does not retry an answer", async () => {
  const server = await rpcServer(() => ({ json: { error: { code: -32600, message: "startLedger must be within" } } }));
  await expect(jsonRpc(server.url, 1)("getEvents", {}, context())).rejects.toMatchObject({ code: "RPC_REJECTED" });
  expect(server.requests).toHaveLength(1);
});

test("aborting stops a pending request", async () => {
  const server = await rpcServer(() => ({ status: 503 }));
  const controller = new AbortController();
  const pending = jsonRpc(server.url, 60_000)("getHealth", undefined, { signal: controller.signal, onRetry: () => controller.abort(new Error("cancelled")) });
  await expect(pending).rejects.toThrow("cancelled");
});

test("a cursor says how far the scan got", () => {
  // Values observed on Testnet.
  expect(cursorCoverage("0027253367084417023-4294967295")).toBe(6_345_418);
  // Points at an event, so ledger 6385416 may have more.
  expect(cursorCoverage("0027425152891355136-0000000001")).toBe(6_385_415);
  expect(() => cursorCoverage("abc")).toThrow();
});

test("the first page sends an exclusive end and later pages send only the cursor", async () => {
  const server = await rpcServer(() => ({
    json: { result: { events: [], cursor: "0027253367084417023-4294967295", oldestLedger: 1, latestLedger: 7_000_000 } },
  }));
  const source = rpcSource({ url: server.url, passphrase: "p", observerId: recorded("standard").tokenId });
  const query = { tokenId: recorded("standard").tokenId, fromLedger: 100, toLedger: 200 };
  await source.events({ ...query, cursor: null }, context());
  await source.events({ ...query, cursor: "x-1" }, context());
  expect(server.requests[0].params).toMatchObject({ startLedger: 101, endLedger: 201 });
  expect(Object.keys(server.requests[1].params).sort()).toEqual(["filters", "pagination"]);
});

const recordedEvent = {
  eventId: "0000042953967308800-0000000001", ledger: 10_002, txHash: "0".repeat(64), eventIndex: 1,
  contractId: recorded("standard").tokenId, successful: true, topicsXdr: [], valueXdr: "",
};

/** Recorded observations with a scripted event feed. */
async function scripted(pages: (query: { cursor: string | null }, n: number) => Partial<EventPage>, hash?: string) {
  const report = recorded("standard");
  let calls = 0;
  const { observations } = (await import("../src/samples.ts").then((m) =>
    m.loadSamples(new URL("../../../fixtures", import.meta.url).pathname))).get(report.reportId)!;
  const source: Source = {
    kind: "rpc", id: "fixture", passphrase: report.network.passphrase, patienceMs: 0,
    async verifyNetwork() {},
    async observe() { return { ok: true, observation: observations.observation! }; },
    async events(query) {
      return { events: [], cursor: null, coveredThrough: 0, oldestLedger: 10_000, latestLedger: 10_004, gaps: [], ...pages(query, ++calls) };
    },
    async inspect() { throw new Error("not used"); },
    async ledgerHash() { return hash ?? observations.baseline!.ledgerHash; },
  };
  const app = await start({}, { source });
  const call = browser(app);
  const body = scanBody(app, "standard", (await call("GET", "/v1/info")).json());
  const run = await finished(call, (await call("POST", "/v1/scans", body)).json<Run>().runId);
  const envelope = run.reportId ? (await call("GET", `/v1/reports/${run.reportId}`)).json<ReportEnvelope>() : null;
  return { run, report: envelope?.report, calls };
}

test("an empty page is not the end of the range", async () => {
  const { report, calls } = await scripted((_, n) => ({ cursor: `c${n}`, coveredThrough: 10_001 + n }));
  expect(calls).toBe(3);
  // No events were found, so the balance change is a real difference.
  expect(report).toMatchObject({ status: "MISMATCH", coverage: { complete: true } });
});

test("a repeated cursor ends as inconclusive", async () => {
  const { report } = await scripted(() => ({ cursor: "same", coveredThrough: 10_002 }));
  expect(report).toMatchObject({ status: "INCONCLUSIVE", reasonCodes: ["HISTORY_GAP"], deltaRaw: null });
  expect(report!.coverage.readErrors[0]!.code).toBe("CURSOR_REPEATED");
  expect(report!.coverage.gaps).toEqual([{ from: 10_003, to: 10_004 }]);
});

test("a source that stays behind ends as inconclusive", async () => {
  const { report } = await scripted(() => ({ cursor: "same", coveredThrough: 10_003, latestLedger: 10_003 }));
  expect(report).toMatchObject({ status: "INCONCLUSIVE", reasonCodes: ["SOURCE_BEHIND", "HISTORY_GAP"] });
});

test("history that starts after L0 is a gap", async () => {
  const { report } = await scripted(() => ({ cursor: "c", coveredThrough: 10_004, oldestLedger: 10_003 }));
  expect(report).toMatchObject({ status: "INCONCLUSIVE", reasonCodes: ["HISTORY_GAP"] });
});

test("a network reset invalidates the starting point", async () => {
  const { report } = await scripted(() => ({ cursor: "c", coveredThrough: 10_004 }), "another-hash");
  expect(report).toMatchObject({ status: "INCONCLUSIVE", reasonCodes: ["BASELINE_MISSING"] });
  expect(report!.coverage.readErrors[0]!.code).toBe("BASELINE_INVALIDATED");
});

test("a token with oversized events ends as inconclusive", async () => {
  const huge = { ...recordedEvent, valueXdr: "A".repeat(17 * 1024 * 1024) };
  const { report } = await scripted((_, n) => ({ events: n === 1 ? [] : [huge], cursor: `c${n}`, coveredThrough: 10_001 + n }));
  expect(report).toMatchObject({ status: "INCONCLUSIVE", reasonCodes: ["HISTORY_GAP"], deltaRaw: null });
  expect(report!.coverage.readErrors[0]!.code).toBe("SIZE_LIMIT");
});
