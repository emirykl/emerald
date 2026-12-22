import { readFileSync } from "node:fs";
import { createClient, type Report } from "@emerald/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { expect, test } from "vitest";
import { createMcpServer, sessionFetch } from "../src/server.ts";

const report: Report = JSON.parse(
  readFileSync(new URL("../../../fixtures/silent-accrual/report.json", import.meta.url), "utf8"),
);
const envelope = { report, access: "owner", nextBaselineId: null, testAvailable: false, shared: false, expiresAt: null };

/** A small stand-in for the API that only knows one session. */
async function connect() {
  const seen: { path: string; cookie: string | null; body: any }[] = [];
  let polls = 0;
  const send = (async (input: string, init: RequestInit) => {
    const path = new URL(input).pathname.replace("/v1", "");
    const cookie = new Headers(init.headers).get("cookie");
    seen.push({ path, cookie, body: init.body ? JSON.parse(String(init.body)) : null });
    const run = (status: string) => ({ runId: "r1", status, phase: null, reportId: status === "complete" ? "p1" : null, errorCode: null, pages: 0, createdAt: "" });
    if (path === "/info") {
      return Response.json({ network: "fixture", passphrase: "", registryId: null, contracts: [
        { contractId: report.tokenId, sampleHolder: report.holder, baselineId: "b1", baselineLedger: 1, label: "", scenarioId: "" },
      ] });
    }
    if (path === "/scans") return Response.json(run("queued"), { status: 202, headers: { "set-cookie": "emerald_session=abc; HttpOnly" } });
    if (path === "/scans/r1") return Response.json(run(++polls > 1 ? "complete" : "running"));
    if (path === "/reports/p1" && cookie === "emerald_session=abc") return Response.json(envelope);
    return Response.json({ code: "NOT_FOUND", message: "Not found" }, { status: 404 });
  }) as typeof fetch;
  const server = createMcpServer(createClient({ baseUrl: "http://api.test", fetch: sessionFetch(send) }), { pollMs: 1 });
  const client = new Client({ name: "test", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
    return { isError: result.isError ?? false, text: result.content[0]!.text };
  };
  return { client, call, seen };
}

test("offers exactly three read-only tools", async () => {
  const { tools } = await (await connect()).client.listTools();
  expect(tools.map((tool) => tool.name).sort()).toEqual(["get_report", "inspect_token", "verify_balance"]);
  expect(tools.every((tool) => tool.annotations?.readOnlyHint)).toBe(true);
});

test("verify_balance passes the engine result through and shortens the address", async () => {
  const { call, seen } = await connect();
  const { text, isError } = await call("verify_balance", { account: report.holder, contractId: report.tokenId });
  expect(isError).toBe(false);
  expect(JSON.parse(text)).toMatchObject({ status: "MISMATCH", indexedRaw: "700", contractRaw: "850", deltaRaw: "150" });
  expect(text).not.toContain(report.holder);
  expect(text).not.toContain(report.movements[0]!.txHash);
  expect(seen.find((entry) => entry.path === "/scans")!.body.baselineId).toBe("b1");
});

test("a report of another session is an error, not a result", async () => {
  const { call } = await connect();
  const { isError, text } = await call("get_report", { reportId: "p1" });
  expect(isError).toBe(true);
  expect(text).toContain("NOT_FOUND");
});

test("full details need an explicit request", async () => {
  const { call } = await connect();
  await call("verify_balance", { account: report.holder, contractId: report.tokenId });
  expect((await call("get_report", { reportId: "p1" })).text).not.toContain(report.holder);
  expect((await call("get_report", { reportId: "p1", includeDetails: true })).text).toContain(report.holder);
});
