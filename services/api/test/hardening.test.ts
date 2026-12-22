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
