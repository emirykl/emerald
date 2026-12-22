// Records the 90 second demo from a live Testnet instance.
//   node apps/web/scripts/demo-video.mjs http://127.0.0.1:3000 out.webm
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const [base = "http://127.0.0.1:3000", out = "emerald-demo.webm"] = process.argv.slice(2);
const root = fileURLToPath(new URL("../../../", import.meta.url));
const live = JSON.parse(readFileSync(join(root, "fixtures/testnet.json"), "utf8"));
const silent = live.contracts["testnet-silent-accrual"];
const compliant = live.contracts["testnet-compliant-accrual"];
const size = { width: 1280, height: 720 };

/** Runs the real command. The video shows this output, not a mock-up. */
function run(command) {
  const [program, ...args] = command.split(" ");
  const result = spawnSync(join(root, "target/cli", program), args, { cwd: root, encoding: "utf8" });
  return `$ ${command}\n${result.stdout}${result.stderr}exit code ${result.status}`;
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: size, locale: "en-US", recordVideo: { dir: mkdtempSync(join(tmpdir(), "emerald-")), size } });
const page = await context.newPage();
const zero = Date.now();
const until = (second) => page.waitForTimeout(Math.max(0, zero + second * 1000 - Date.now()));

async function caption(text) {
  await page.evaluate((value) => {
    let bar = document.getElementById("demo-caption");
    if (!bar) {
      bar = document.body.appendChild(document.createElement("div"));
      bar.id = "demo-caption";
      Object.assign(bar.style, {
        position: "fixed", left: "0", right: "0", bottom: "0", zIndex: "2147483647", padding: "18px 40px", textAlign: "center",
        background: "#063327", color: "#fff", font: "600 22px/30px -apple-system, sans-serif", pointerEvents: "none",
      });
    }
    bar.textContent = value;
  }, text);
}
const escape = (text) => text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
const slide = (title, body) =>
  page.setContent(`<body style="margin:0;background:#f2f7f4;color:#063327;font:22px/34px -apple-system,sans-serif"><main style="padding:44px 64px">
    <h1 style="font-size:40px;line-height:48px;margin:0 0 20px">${escape(title)}</h1>${body}</main></body>`);
const terminal = (text) =>
  `<pre style="margin:0 0 16px;padding:18px 24px;border-radius:16px;background:#063327;color:#e4f3ec;font:17px/25px ui-monospace,Menlo,monospace;white-space:pre-wrap">${escape(text)}</pre>`;
const scrollTo = (selector) => page.locator(selector).first().evaluate((node) => node.scrollIntoView({ behavior: "smooth", block: "start" }));

// 00-15: the documented problem
await page.goto("https://github.com/stellar/wallet-backend/issues/610", { waitUntil: "domcontentloaded" });
await caption("Tokens can share an interface and still account for balances differently.");
await until(7);
await page.goto("https://github.com/stellar/wallet-backend/blob/main/docs/deploy/hiding-tokens.md", { waitUntil: "domcontentloaded" });
await caption("Stellar's Wallet Backend can hide such tokens. Next: our own controlled Testnet token.");
await until(15);

// 15-40: evidence from a live scan
await page.goto(`${base}/scan`);
await caption("Emerald compares the event history with the contract, at the same ledger.");
await page.getByLabel("Token contract").selectOption(silent.contractId);
await until(18);
await page.getByRole("button", { name: "Use the sample address" }).click();
await until(20);
await page.getByRole("button", { name: "Compare balance" }).click();
await page.getByRole("heading", { level: 1, name: "Difference found" }).waitFor({ timeout: 20_000 });
await caption("Live on Testnet: events add up to 700 shares, the contract reports 850.");
await until(29);
await scrollTo("section:has(> .table)");
await caption("150 shares appeared in a ledger that published no event.");
await page.waitForTimeout(1_000);
await page.locator(".table tbody tr", { hasText: "+150" }).first().getByRole("button").click();
await until(35);
await page.keyboard.press("Escape");
await page.locator(".table tbody tr").nth(1).getByRole("button").click();
await caption("Every recorded step links to its original transaction and event.");
await until(40);

// 40-65: replay
await slide("Replay it offline", terminal(run("emerald replay fixtures/testnet-silent-accrual/report.json")));
await caption("The evidence bundle gives the same result without a network connection.");
await until(48);
await slide("The corrected release", terminal(run("emerald replay fixtures/testnet-compliant-accrual/report.json")));
await caption("Same actions, but the token now publishes the missing mint event: 850 and 850.");
await until(56);
await page.goto(`${base}/reports/sample-missing-history`);
await caption("If history is missing, Emerald says so. It is never counted as a match.");
await until(65);

// 65-90: use it yourself
await slide("Use it in CI", terminal("- run: emerald replay evidence/report.json\n\n0  match\n1  difference\n2  not enough data\n3  technical failure") +
  "<p>Supported events: transfer, mint, burn, clawback</p>");
await caption("One command, four exit codes. No secret key.");
await until(74);
await slide("Check it yourself", terminal("docker compose up --build") +
  `<p style="font:16px/26px ui-monospace,Menlo,monospace;overflow-wrap:anywhere">Unrecorded shares: ${silent.contractId}<br>Corrected release: ${compliant.contractId}<br>Transaction without an event: ${silent.transactions.accrue_150}</p>`);
await caption("Contracts and transactions are public on Stellar Testnet.");
await until(82);
await slide("Known limits", `<ul style="padding-left:1.2em;margin:0"><li>Testnet only, about seven days of event history</li><li>A new address needs two readings</li><li>A difference does not prove a cause, a vulnerability or a loss</li></ul>`);
await caption("Emerald. Two records, one balance?");
await until(90);

const video = page.video();
await context.close();
renameSync(await video.path(), out);
await browser.close();
