import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";

const recorded = (id: string) =>
  JSON.parse(readFileSync(new URL(`../../../fixtures/${id}/report.json`, import.meta.url), "utf8"));

async function chooseSample(page: Page, id: string) {
  await page.getByLabel("Token", { exact: true }).selectOption(recorded(id).tokenId);
  await page.getByRole("button", { name: "Use sample address" }).click();
}

const value = (page: Page, name: string) => page.locator(".value", { has: page.getByText(name, { exact: true }) }).locator("strong");

test("scan to report shows both values, the difference and where it began", async ({ page }) => {
  await page.goto("/scan");
  await chooseSample(page, "silent-accrual");
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(page).toHaveURL(/\/reports\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: "Difference found" })).toBeVisible();
  await expect(value(page, "Events")).toHaveText("700");
  await expect(value(page, "Contract")).toHaveText("850");
  await expect(value(page, "Difference")).toHaveText("+150");
  await expect(page.getByText("First seen at ledger 10,003.")).toBeVisible();
  // The address never reaches the address bar.
  expect(page.url()).not.toContain(recorded("silent-accrual").holder);
});

test("incomplete history is not reported as a difference", async ({ page }) => {
  await page.goto("/scan");
  await chooseSample(page, "missing-history");
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Not enough data" })).toBeVisible();
  await expect(value(page, "Difference")).toHaveText("Unknown");
  await expect(page.getByText("HISTORY_GAP")).toBeVisible();
});

test("a first reading says so and offers another measurement", async ({ page }) => {
  const report = recorded("standard");
  await page.goto("/scan");
  await page.getByLabel("Token", { exact: true }).selectOption("custom");
  await page.getByLabel("Contract id").fill(report.tokenId);
  await page.getByLabel("Address", { exact: true }).fill(report.holder);
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Starting point saved" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Measure again" })).toBeVisible();
});

test("a bad address is explained and focused", async ({ page }) => {
  await page.goto("/scan");
  const account = page.getByLabel("Address", { exact: true });
  await account.fill(`M${"A".repeat(68)}`);
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(page.getByText("M addresses are not supported")).toBeVisible();
  await expect(account).toBeFocused();
  await expect(account).toHaveAttribute("aria-invalid", "true");
});

test("a late answer from scan A cannot replace the report of scan B", async ({ page }) => {
  let releaseA!: () => void;
  const held = new Promise<void>((resolve) => (releaseA = resolve));
  let first: string | null = null;
  await page.route("**/api/v1/scans/*", async (route) => {
    const id = route.request().url().split("/").pop()!;
    if (route.request().method() !== "GET") return route.continue();
    first ??= id;
    if (id !== first) return route.continue();
    const response = await route.fetch();
    await held;
    await route.fulfill({ response }).catch(() => {});
  });
  await page.goto("/scan");
  await chooseSample(page, "silent-accrual");
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await expect.poll(() => first).not.toBeNull();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByText("Scan cancelled.")).toBeVisible();

  await page.getByLabel("Token", { exact: true }).selectOption(recorded("compliant-accrual").tokenId);
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  releaseA();
  await expect(page.getByRole("heading", { level: 1, name: "Match", exact: true })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(value(page, "Events")).toHaveText("850");
});

test("the report works with the keyboard alone", async ({ page }) => {
  await page.goto("/scan");
  await page.getByRole("link", { name: "View sample" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Difference found" })).toBeVisible();

  const opener = page.getByRole("button", { name: "Details for ledger 10,002" });
  await opener.focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    expect(await sheet.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(opener).toBeFocused();

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download evidence" }).focus();
  await page.keyboard.press("Enter");
  expect((await download).suggestedFilename()).toBe("emerald-sample-silent-accrual.zip");
});

test("reduced motion loses no information", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce", locale: "en-US" });
  const page = await context.newPage();
  await page.goto("/reports/sample-silent-accrual");
  await expect(value(page, "Difference")).toHaveText("+150");
  await expect(page.locator(".chart polyline")).toHaveCount(2);
  await page.getByRole("button", { name: "Details for ledger 10,003" }).click();
  await expect(page.getByRole("dialog")).toHaveCSS("transform", "none");
  await context.close();
});

test("a selected range survives going away and back", async ({ page }) => {
  await page.goto("/reports/sample-silent-accrual");
  await page.getByRole("combobox").selectOption("10002-10003");
  await expect(page.locator(".table tbody tr")).toHaveCount(2);
  await page.getByRole("link", { name: "Help" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Help" })).toBeVisible();
  await page.goBack();
  await expect(page.locator(".table tbody tr")).toHaveCount(2);
});

test("lab replays, compares releases and refuses unequal inputs", async ({ page }) => {
  await page.goto("/lab");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("Exit code").locator("xpath=..")).toContainText("1");

  await page.getByRole("button", { name: "Compare", exact: true }).click();
  const sides = page.locator(".compare");
  await expect(sides).toHaveCount(2);
  await expect(sides.nth(0)).toContainText("+150");
  await expect(sides.nth(1)).toContainText("Match");

  await page.getByLabel("After").selectOption("sample-standard");
  await expect(page.getByRole("button", { name: "Compare", exact: true })).toBeDisabled();
  await expect(page.getByText("The inputs differ.")).toBeVisible();
});

test("a downloaded bundle can be checked locally", async ({ page }) => {
  await page.goto("/reports/sample-silent-accrual");
  const waiting = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download evidence" }).click();
  const path = await (await waiting).path();
  await page.goto("/lab");
  await page.locator('input[type="file"]').setInputFiles({ name: "b.zip", mimeType: "application/zip", buffer: readFileSync(path) });
  await expect(page.getByText("The digests match.")).toBeVisible();
});

test("sharing needs consent, hides the address and can be revoked", async ({ page, browser }) => {
  await page.goto("/scan");
  await chooseSample(page, "silent-accrual");
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await page.getByRole("button", { name: "Share summary" }).click();
  await expect(page.getByText("Anyone with the link sees the result and a shortened address.")).toBeVisible();
  await page.getByRole("button", { name: "Create link" }).click();
  const url = (await page.getByRole("link", { name: "Summary link" }).getAttribute("href"))!;

  const visitor = await (await browser.newContext({ locale: "en-US" })).newPage();
  await visitor.goto(url);
  await expect(value(visitor, "Difference")).toHaveText("+150");
  expect(await visitor.content()).not.toContain(recorded("silent-accrual").holder);
  // The private report itself stays closed.
  await visitor.goto(page.url());
  await expect(visitor.getByRole("heading", { name: "Report not found" })).toBeVisible();

  await page.getByRole("button", { name: "Revoke link" }).click();
  await expect(page.getByRole("button", { name: "Share summary" })).toBeVisible();
  await visitor.goto(url);
  await expect(visitor.getByRole("heading", { name: "Report not found" })).toBeVisible();
  await visitor.context().close();
});

test("the site is in English whatever the browser prefers", async ({ browser }) => {
  const context = await browser.newContext({ locale: "tr-TR" });
  const page = await context.newPage();
  for (const path of ["/scan", "/reports", "/reports/sample-silent-accrual", "/lab", "/help"]) {
    await page.goto(path);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    expect(await page.locator("body").innerText()).not.toMatch(/[çğışöüÇĞİŞÖÜ]/);
  }
  await context.close();
});

test("the proxy refuses forged addresses, large bodies and operator routes", async ({ request }) => {
  const scan = (from: number) =>
    request.post("/api/v1/replays", { data: { sampleId: "none" }, headers: { "x-forwarded-for": `10.0.0.${from}` } });
  const statuses = [];
  for (let i = 1; i <= 65; i++) statuses.push((await scan(i)).status());
  expect(statuses).toContain(429);
  const large = await request.post("/api/v1/scans", { data: { account: "a".repeat(20_000) } });
  expect(large.status()).toBe(413);
  for (const path of ["/api/v1/metrics", "/api/v1/%2e/metrics", "/api/healthz"]) {
    expect((await request.get(path)).status()).toBe(404);
  }
});

test("only scripts with the nonce of the response run", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  for (const path of ["/scan", "/reports", "/reports/sample-silent-accrual", "/lab", "/help", "/no-such-page"]) {
    const response = await page.goto(path, { waitUntil: "networkidle" });
    const csp = (await response!.headerValue("content-security-policy"))!;
    const scripts = csp.split("; ").find((rule) => rule.startsWith("script-src"))!;
    expect(scripts).toMatch(/'nonce-[^']+'/);
    expect(scripts).not.toContain("unsafe");
    expect(errors.filter((text) => /security policy/i.test(text)), path).toEqual([]);
  }

  const nonce = async () => /'nonce-([^']+)'/.exec((await page.request.get("/help")).headers()["content-security-policy"] ?? "")![1];
  expect(await nonce()).not.toBe(await nonce());

  await page.goto("/help");
  await page.evaluate(() => {
    const script = document.createElement("div");
    script.innerHTML = `<img src="data:," onerror="window.injected = true">`;
    document.body.append(script);
  });
  await expect.poll(() => errors.some((text) => /security policy/i.test(text))).toBe(true);
  expect(await page.evaluate(() => "injected" in window)).toBe(false);
});

test("private pages are never cached and static files are", async ({ request }) => {
  for (const path of ["/scan", "/reports", "/reports/silent-accrual", "/lab", "/api/v1/info", "/api/v1/reports"]) {
    expect((await request.get(path)).headers()["cache-control"], path).toContain("no-store");
  }
  const script = /\/_next\/static\/[^"]+\.js/.exec(await (await request.get("/scan")).text())![0];
  expect((await request.get(script)).headers()["cache-control"]).toContain("immutable");
  expect((await request.get("/emerald.jpg")).headers()["cache-control"]).toContain("max-age=86400");
});
