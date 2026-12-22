import { defineConfig } from "@playwright/test";

const apiPort = 4310;
const webPort = 3310;
const widths = [320, 390, 768, 1440];

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  workers: 4,
  timeout: 30_000,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${webPort}`,
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    locale: "en-US",
    // The layout must not depend on the system colour preference.
    colorScheme: "dark",
    trace: "retain-on-failure",
  },
  projects: [
    ...widths.map((width) => ({
      name: `${width}px`,
      testMatch: "layout.spec.ts",
      use: { viewport: { width, height: 900 } },
    })),
    { name: "flows", testMatch: "flows.spec.ts", use: { viewport: { width: 1280, height: 900 } } },
  ],
  webServer: [
    {
      command: "pnpm --filter @emerald/api start",
      url: `http://127.0.0.1:${apiPort}/healthz`,
      env: { PORT: String(apiPort), APP_MODE: "fixture", DATABASE_URL: "", SCANS_PER_MINUTE: "1000", LOG: "off", TRUST_PROXY: "1" },
    },
    {
      command: `pnpm start --port ${webPort} --hostname 127.0.0.1`,
      url: `http://127.0.0.1:${webPort}/help`,
      env: { API_URL: `http://127.0.0.1:${apiPort}` },
    },
  ],
});
