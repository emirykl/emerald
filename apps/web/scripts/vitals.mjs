// Lab measurement against a running production build. Not field data.
//   node apps/web/scripts/vitals.mjs http://127.0.0.1:3000
import { chromium } from "@playwright/test";

const base = process.argv[2] ?? "http://127.0.0.1:3000";
const RUNS = 5;
const p75 = (values) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.75) - 1];
const browser = await chromium.launch();

async function measure(path, interact) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "en-US" });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8,
  });
  await page.addInitScript(() => {
    window.vitals = { lcp: 0, cls: 0, slowest: 0 };
    const watch = (type, use, extra) => new PerformanceObserver((list) => list.getEntries().forEach(use)).observe({ type, buffered: true, ...extra });
    watch("largest-contentful-paint", (e) => (window.vitals.lcp = e.startTime));
    watch("layout-shift", (e) => e.hadRecentInput || (window.vitals.cls += e.value));
    watch("event", (e) => e.interactionId && (window.vitals.slowest = Math.max(window.vitals.slowest, e.duration)), { durationThreshold: 16 });
  });
  let bytes = 0;
  cdp.on("Network.loadingFinished", (event) => (bytes += event.encodedDataLength));
  await page.goto(base + path, { waitUntil: "networkidle" });
  const loaded = bytes;
  const { lcp, cls } = await page.evaluate(() => window.vitals);
  await interact(page);
  await page.waitForTimeout(500);
  const { slowest } = await page.evaluate(() => window.vitals);
  await context.close();
  return { lcp, cls, slowest, kb: loaded / 1024 };
}

const cases = {
  "/scan": (page) => page.locator("form .link").first().click(),
  "/reports/sample-silent-accrual": (page) => page.locator(".table .link").first().click(),
  "/lab": (page) => page.locator(".btn-primary").first().click(),
};
console.log("page | LCP ms | CLS | slowest interaction ms | transfer KB   (p75 of 5, 390 px, 4x CPU, 1.6 Mbps, 150 ms)");
for (const [path, interact] of Object.entries(cases)) {
  const runs = [];
  for (let i = 0; i < RUNS; i++) runs.push(await measure(path, interact));
  const of = (key, digits = 0) => p75(runs.map((run) => run[key])).toFixed(digits);
  console.log(`${path} | ${of("lcp")} | ${of("cls", 3)} | ${of("slowest")} | ${of("kb")}`);
}
await browser.close();
