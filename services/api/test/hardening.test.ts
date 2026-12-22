import { expect, test, vi } from "vitest";
import { loadConfig } from "../src/config.ts";
import { createEngine } from "../src/engine.ts";
import type { Run } from "@emerald/sdk";
import { browser, finished, recorded, scanBody, start } from "./helpers.ts";

test("logs hold no address, id, session or query", async () => {
  const lines: string[] = [];
  const spy = vi.spyOn(console, "log").mockImplementation((line) => void lines.push(String(line)));
  try {
    const app = await start({ log: true });
    const call = browser(app);
    const body = scanBody(app, "silent-accrual", (await call("GET", "/v1/info")).json());
    const response = await call("POST", "/v1/scans", body);
    const run = await finished(call, response.json<Run>().runId);
    await call("GET", `/v1/reports/${run.reportId}?note=private`);
    await call("GET", `/v1/tokens/${body.contractId}`);
    await call("POST", "/v1/scans", { ...body, account: `S${"A".repeat(55)}` });
    await call("GET", `/nowhere/${body.account}`);
    const text = lines.join("\n");
    expect(text).toContain("run_complete");
    expect(text).not.toMatch(/[GCS][A-Z2-7]{55}/);
    expect(text).not.toContain("private");
    expect(text).not.toContain(run.reportId);
    expect(text).not.toContain(String(response.headers["set-cookie"]).split(/[=;]/)[1]);
    for (const line of lines) expect(() => JSON.parse(line)).not.toThrow();
  } finally {
    spy.mockRestore();
  }
});

test("malformed input is refused and never breaks the server", async () => {
  const app = await start({ workers: 0 });
  const headers = { cookie: `emerald_session=${"A".repeat(43)}` };
  const ids = ["%00", "a%00b", "%ff", "%F0%9F%98%80", "'", "__proto__", "constructor", "x".repeat(65), "%0d%0ax:y"];
  for (const path of ["scans", "reports", "shared", "tokens"]) {
    for (const id of ids) {
      const { statusCode } = await app.server.inject({ url: `/v1/${path}/${id}`, headers });
      expect([path, id, statusCode >= 400 && statusCode < 500]).toEqual([path, id, true]);
    }
  }
  const bodies = ["", "null", "[]", "{", '{"__proto__":{}}', '{"sampleId":"__proto__"}', '{"sampleId":"../../etc"}',
    '{"network":"fixture","account":"\\u0000","contractId":"x"}', '{"network":"fixture","account":["G"],"contractId":{}}'];
  for (const url of ["/v1/scans", "/v1/replays"]) {
    for (const payload of bodies) {
      for (const type of ["application/json", "text/plain"]) {
        const { statusCode } = await app.server.inject({ method: "POST", url, payload, headers: { "content-type": type } });
        expect([url, payload, statusCode >= 400 && statusCode < 500]).toEqual([url, payload, true]);
      }
    }
  }
  expect((await app.server.inject({ url: "/v1/info" })).statusCode).toBe(200);
});

test("a visitor can cancel only an open scan", async () => {
  const app = await start({ workers: 0 });
  const call = browser(app);
  const body = scanBody(app, "standard", (await call("GET", "/v1/info")).json());
  const { runId } = (await call("POST", "/v1/scans", body)).json<Run>();
  expect((await call("POST", `/v1/scans/${runId}/cancel`)).json().status).toBe("cancelled");
  expect((await call("POST", `/v1/scans/${runId}/cancel`)).json().status).toBe("cancelled");
  expect((await browser(app)("POST", `/v1/scans/${runId}/cancel`)).statusCode).toBe(404);
});

test("a broken engine fails the scan and never becomes a balance result", async () => {
  const app = await start({ engineBin: "/usr/bin/false" });
  const call = browser(app);
  const body = scanBody(app, "standard", (await call("GET", "/v1/info")).json());
  const run = await finished(call, (await call("POST", "/v1/scans", body)).json<Run>().runId);
  expect(run).toMatchObject({ status: "failed", reportId: null });
  expect(run.errorCode).toBeTruthy();
  await expect(createEngine("/nowhere").replay("x")).rejects.toThrow();
});

test("metrics count runs without naming anyone", async () => {
  const app = await start();
  const call = browser(app);
  const body = scanBody(app, "missing-history", (await call("GET", "/v1/info")).json());
  await finished(call, (await call("POST", "/v1/scans", body)).json<Run>().runId);
  const metrics = await call("GET", "/v1/metrics");
  expect(metrics.json()).toMatchObject({ runs: 1, completed: 1, failed: 0 });
  expect(metrics.body).not.toContain(recorded("missing-history").holder);
});

test("wrong settings stop the start", () => {
  const load = (name: string, value: string) => {
    vi.stubEnv(name, value);
    try { return loadConfig(); } finally { vi.unstubAllEnvs(); }
  };
  expect(() => load("APP_MODE", "mainnet")).toThrow("APP_MODE");
  expect(() => load("PORT", "-1")).toThrow("PORT");
  expect(() => load("MAX_PAGES", "1.5")).toThrow("MAX_PAGES");
  expect(load("COOKIE_SECURE", "true").secureCookie).toBe(true);
});

test("the session cookie is closed to scripts and marked secure behind HTTPS", async () => {
  const app = await start({ workers: 0, secureCookie: true });
  const call = browser(app);
  const body = scanBody(app, "standard", (await call("GET", "/v1/info")).json());
  const cookie = String((await call("POST", "/v1/scans", body)).headers["set-cookie"]);
  for (const flag of ["HttpOnly", "Secure", "SameSite=Lax"]) expect(cookie).toContain(flag);
});
