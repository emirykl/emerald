import { readFileSync } from "node:fs";
import { afterEach } from "vitest";
import { createApp } from "../src/app.ts";
import { type Config, loadConfig } from "../src/config.ts";
import type { Source } from "../src/sources/types.ts";
import type { Db } from "../src/db.ts";
import type { Report, Run } from "@emerald/sdk";

const fixtures = new URL("../../../fixtures/", import.meta.url);
export const recorded = (id: string): Report =>
  JSON.parse(readFileSync(new URL(`${id}/report.json`, fixtures), "utf8"));

const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});
export const onCleanup = (work: () => Promise<unknown>) => void cleanup.push(work);

export async function start(config: Partial<Config> = {}, overrides: { source?: Source; db?: Db } = {}) {
  const app = await createApp(
    { ...loadConfig(), databaseUrl: null, mode: "fixture", log: false, scansPerMinute: 1_000, workers: 1, ...config },
    overrides,
  );
  onCleanup(() => app.close());
  return app;
}
export type App = Awaited<ReturnType<typeof start>>;

/** A browser session: keeps the cookie between calls. */
export function browser(app: App) {
  let cookie: string | undefined;
  return async (method: "GET" | "POST" | "DELETE", url: string, body?: object, headers: Record<string, string> = {}) => {
    const response = await app.server.inject({
      method,
      url,
      payload: body,
      headers: { ...headers, ...(cookie ? { cookie } : {}) },
    });
    const set = response.headers["set-cookie"];
    if (set) cookie = String(set).split(";")[0];
    return response;
  };
}
export type Browser = ReturnType<typeof browser>;

export async function finished(call: Browser, runId: string): Promise<Run> {
  for (let i = 0; i < 400; i++) {
    const run = (await call("GET", `/v1/scans/${runId}`)).json<Run>();
    if (!["queued", "running"].includes(run.status)) return run;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("run did not finish");
}

export function scanBody(app: App, id: string, info: { contracts: { contractId: string; baselineId: string }[] }) {
  const report = recorded(id);
  const entry = info.contracts.find((c) => c.contractId === report.tokenId)!;
  return { network: "fixture", account: report.holder, contractId: report.tokenId, baselineId: entry.baselineId };
}
