/** P95 of complete scans, recorded data and live network kept apart. `pnpm --filter @emerald/api scan-times` */
import type { AppInfo, Run } from "@emerald/sdk";
import { createApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";

for (const [mode, count] of [["fixture", 40], ["testnet", 20]] as const) {
  const app = await createApp({ ...loadConfig(), mode, databaseUrl: null, log: false, scansPerMinute: 1_000, workers: 1 });
  const info = (await app.server.inject("/v1/info")).json<AppInfo>();
  const entry = info.contracts[0]!;
  for (let i = 0; i < count; i++) {
    // A new session each time, so no open run is reused.
    const started = await app.server.inject({
      method: "POST",
      url: "/v1/scans",
      payload: { network: mode, account: entry.sampleHolder, contractId: entry.contractId, baselineId: entry.baselineId },
    });
    const { runId } = started.json<Run>();
    for (;;) {
      const [row] = await app.db.query("SELECT status FROM runs WHERE id = $1", [runId]);
      if (row!.status !== "queued" && row!.status !== "running") break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  const { runs, completed, p95_seconds } = (await app.store.metrics()) as Record<string, number>;
  console.log(`${mode}: runs=${runs} completed=${completed} p95=${p95_seconds!.toFixed(2)}s`);
  await app.close();
}
process.exit(0);
