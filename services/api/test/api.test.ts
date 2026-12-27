import type { AppInfo, ReportEnvelope, Run } from "emerald-sdk";
import { schema } from "emerald-sdk/schema";
import Ajv from "ajv";
import { unzipSync } from "fflate";
import { expect, test } from "vitest";
import { browser, type Browser, finished, recorded, scanBody, start } from "./helpers.ts";

const info = async (call: Browser) => (await call("GET", "/v1/info")).json<AppInfo>();

async function scan(call: Browser, id: string) {
  const response = await call("POST", "/v1/scans", scanBody(id, await info(call)));
  expect(response.statusCode, response.body).toBe(202);
  const run = await finished(call, response.json<Run>().runId);
  expect(run).toMatchObject({ status: "complete", errorCode: null });
  return (await call("GET", `/v1/reports/${run.reportId}`)).json<ReportEnvelope>();
}

test("scans reproduce all three recorded results through the full pipeline", async () => {
  const app = await start();
  const call = browser(app);
  const validate = new Ajv({ strict: false }).addSchema(schema, "s").getSchema("s#/$defs/ReportEnvelope")!;
  for (const id of ["silent-accrual", "compliant-accrual", "missing-history"]) {
    const expected = recorded(id);
    const envelope = await scan(call, id);
    expect(validate(envelope), JSON.stringify(validate.errors)).toBe(true);
    expect(envelope.report).toMatchObject({
      status: expected.status,
      indexedRaw: expected.indexedRaw,
      contractRaw: expected.contractRaw,
      deltaRaw: expected.deltaRaw,
      divergence: expected.divergence,
      series: expected.series,
      movements: expected.movements,
    });
  }
}, 30_000);

test("the first reading of an address is never a match", async () => {
  const app = await start();
  const call = browser(app);
  const { baselineId: _, ...body } = scanBody("standard", await info(call));
  const run = await finished(call, (await call("POST", "/v1/scans", body)).json<Run>().runId);
  const envelope = (await call("GET", `/v1/reports/${run.reportId}`)).json<ReportEnvelope>();
  expect(envelope.report).toMatchObject({ status: "INCONCLUSIVE", reasonCodes: ["BASELINE_MISSING"], deltaRaw: null });
  expect(envelope.nextBaselineId).toMatch(/^[0-9a-f-]{36}$/);
});

test("idempotency key: same body returns the run, another body is refused", async () => {
  const app = await start({ workers: 0 });
  const call = browser(app);
  const body = scanBody("standard", await info(call));
  const headers = { "idempotency-key": "key-12345678" };
  const first = (await call("POST", "/v1/scans", body, headers)).json<Run>();
  const again = (await call("POST", "/v1/scans", body, headers)).json<Run>();
  expect(again.runId).toBe(first.runId);
  const other = await call("POST", "/v1/scans", scanBody("silent-accrual", await info(call)), headers);
  expect(other.statusCode).toBe(409);
  // Another key, same open job.
  const reopened = (await call("POST", "/v1/scans", body, { "idempotency-key": "key-87654321" })).json<Run>();
  expect(reopened.runId).toBe(first.runId);
});

test("bad input is refused before a job exists", async () => {
  const app = await start({ workers: 0 });
  const call = browser(app);
  const body = scanBody("standard", await info(call));
  const post = async (change: object) => {
    const response = await call("POST", "/v1/scans", { ...body, ...change });
    const { code, reason, field } = response.json();
    return [response.statusCode, code, reason ?? field];
  };
  const muxed = `M${"A".repeat(68)}`;
  expect(await post({ account: muxed })).toEqual([422, "INVALID_ADDRESS", "MUXED_ACCOUNT"]);
  expect(await post({ account: muxed.replace("M", "W") })).toEqual([422, "INVALID_ADDRESS", "MUXED_CONTRACT"]);
  expect(await post({ account: `S${"A".repeat(55)}` })).toEqual([422, "INVALID_ADDRESS", "SECRET_KEY"]);
  expect(await post({ account: body.account.replace(/.$/, "7") })).toEqual([422, "INVALID_ADDRESS", "MALFORMED"]);
  expect(await post({ contractId: body.account })).toEqual([422, "INVALID_ADDRESS", "MALFORMED"]);
  expect(await post({ network: "testnet" })).toEqual([422, "NETWORK_MISMATCH", "network"]);
  expect(await post({ baselineId: crypto.randomUUID() })).toEqual([422, "BASELINE_UNKNOWN", "baselineId"]);
  expect(await app.db.query("SELECT 1 FROM runs")).toHaveLength(0);
});

test("limits: rate limit sends Retry-After and a full queue is refused", async () => {
  const app = await start({ workers: 0, scansPerMinute: 1 });
  const call = browser(app);
  const body = scanBody("standard", await info(call));
  await call("POST", "/v1/scans", body);
  const limited = await call("POST", "/v1/scans", body);
  expect(limited.statusCode).toBe(429);
  expect(limited.json().code).toBe("RATE_LIMITED");
  expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);

  const full = await start({ workers: 0, maxOpenRuns: 0 });
  const refused = await browser(full)("POST", "/v1/scans", body);
  expect([refused.statusCode, refused.json().code]).toEqual([422, "BASELINE_UNKNOWN"]);
  const { baselineId: _, ...fresh } = body;
  expect((await browser(full)("POST", "/v1/scans", fresh)).json().code).toBe("QUEUE_FULL");
});

test("limits: visitors behind one web server are counted apart only when the header is trusted", async () => {
  const send = async (app: Awaited<ReturnType<typeof start>>, address: string) =>
    (await app.server.inject({ method: "POST", url: "/v1/scans", headers: { "x-emerald-client": address }, payload: {} })).statusCode;
  for (const clientHeader of ["x-emerald-client", null]) {
    const app = await start({ workers: 0, scansPerMinute: 1, clientHeader });
    const codes = [];
    for (const address of ["192.0.2.1", "192.0.2.1", "192.0.2.2"]) codes.push(await send(app, address));
    expect(codes).toEqual(clientHeader ? [400, 429, 400] : [400, 429, 429]);
  }
});

test("knowing an id gives another visitor nothing", async () => {
  const app = await start();
  const call = browser(app);
  const { report } = await scan(call, "silent-accrual");
  const stranger = browser(app);
  await stranger("POST", "/v1/scans", scanBody("standard", await info(stranger)));
  const path = `/v1/reports/${report.reportId}`;
  const [run] = await app.db.query("SELECT r.id FROM runs r JOIN reports p ON p.run_id = r.id WHERE p.id = $1", [report.reportId]);
  for (const [method, url] of [
    ["GET", path], ["GET", `${path}/bundle`], ["GET", `${path}/test`],
    ["POST", `${path}/share`], ["DELETE", `${path}/share`],
    ["GET", `/v1/scans/${run!.id}`], ["POST", `/v1/scans/${run!.id}/cancel`],
  ] as const) {
    expect((await stranger(method, url)).statusCode, `${method} ${url}`).toBe(404);
  }
});

test("a shared summary is redacted and can be revoked", async () => {
  const app = await start();
  const call = browser(app);
  const { report } = await scan(call, "silent-accrual");
  const { token } = (await call("POST", `/v1/reports/${report.reportId}/share`)).json();
  const stranger = browser(app);
  const shared = await stranger("GET", `/v1/shared/${token}`);
  expect(shared.json()).toMatchObject({ status: "MISMATCH", deltaRaw: "150" });
  expect(shared.body).not.toContain(report.holder);
  for (const movement of report.movements) expect(shared.body).not.toContain(movement.txHash);
  expect((await call("DELETE", `/v1/reports/${report.reportId}/share`)).statusCode).toBe(204);
  expect((await stranger("GET", `/v1/shared/${token}`)).statusCode).toBe(404);
});

test("bundle, generated test and replay come from the same evidence", async () => {
  const app = await start();
  const call = browser(app);
  const zip = await call("GET", "/v1/reports/sample-silent-accrual/bundle");
  const files = unzipSync(new Uint8Array(zip.rawPayload));
  expect(Object.keys(files).map((name) => name.split("/")[1]).sort()).toEqual([
    "events.ndjson", "manifest.json", "observations.json", "report.json",
  ]);
  const replay = await call("POST", "/v1/replays", { sampleId: "sample-silent-accrual" });
  expect(replay.json()).toEqual({ exitCode: 1, report: recorded("silent-accrual") });
  expect((await call("GET", "/v1/reports/sample-silent-accrual/test")).body).toContain("token.accrue(&holder, &150_i128)");
  expect((await call("POST", "/v1/replays", { sampleId: "../../etc" })).statusCode).toBe(404);

  const { report } = await scan(call, "silent-accrual");
  expect((await call("GET", `/v1/reports/${report.reportId}/test`)).statusCode).toBe(422);
});

test("token inspection counts event kinds without reading a balance", async () => {
  const app = await start({ workers: 0 });
  const call = browser(app);
  const report = recorded("silent-accrual");
  const found = await call("GET", `/v1/tokens/${report.tokenId}`);
  expect(found.json()).toMatchObject({ kinds: { mint: 1, transfer: 2 }, unsupported: 0, decimals: 0 });
  expect(found.body).not.toContain(report.holder);
  expect((await call("GET", `/v1/tokens/${report.holder}`)).statusCode).toBe(422);
  expect((await call("GET", `/v1/tokens/C${"A".repeat(55)}`)).statusCode).toBe(422);
});

test("private answers are never cached", async () => {
  const app = await start({ workers: 0 });
  expect((await browser(app)("GET", "/v1/reports")).headers["cache-control"]).toBe("no-store");
});
