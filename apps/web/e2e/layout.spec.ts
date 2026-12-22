import { expect, type Page, test } from "@playwright/test";

const pages = [
  "/scan", "/reports", "/reports/sample-silent-accrual", "/reports/sample-missing-history",
  "/reports/sample-testnet-silent-accrual", "/lab", "/help", "/reports/unknown",
];

async function overflow(page: Page) {
  return page.evaluate(() => {
    const limit = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= limit) return [];
    return [...document.querySelectorAll("body *")]
      .filter((element) => element.getBoundingClientRect().right > limit + 1)
      .map((element) => `${element.tagName}.${element.getAttribute("class")}`);
  });
}

for (const path of pages) {
  test(`${path} fits the width and keeps touch targets`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await overflow(page)).toEqual([]);
    const small = await page.locator("main button:visible, main a.btn:visible, main .link:visible, main select:visible").evaluateAll((nodes) =>
      nodes.filter((n) => n.getBoundingClientRect().height < 43.5).map((n) => n.outerHTML.slice(0, 120)),
    );
    expect(small).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test("200% browser zoom hides no value or action", async ({ page }) => {
  // Zooming to 200% halves the CSS viewport. Phones have no such page zoom.
  const { width, height } = page.viewportSize()!;
  test.skip(width < 760, "desktop widths only");
  await page.setViewportSize({ width: width / 2, height: height / 2 });
  await page.goto("/reports/sample-silent-accrual");
  await expect(page.getByRole("link", { name: "Download evidence" })).toBeVisible();
  expect(await overflow(page)).toEqual([]);
  const cut = await page.locator("main a.btn, main .value").evaluateAll((nodes) =>
    nodes.filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.textContent));
  expect(cut).toEqual([]);
});

test("step details open as a sheet inside the viewport", async ({ page }) => {
  await page.goto("/reports/sample-silent-accrual");
  await page.getByRole("button", { name: "Details for ledger 10,003" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText("changed without an event");
  await expect.poll(async () => {
    const box = (await sheet.boundingBox())!;
    const { width, height } = page.viewportSize()!;
    return box.x >= -1 && box.y >= -1 && box.x + box.width <= width + 1 && box.y + box.height <= height + 1;
  }).toBe(true);
  expect(await overflow(page)).toEqual([]);
});
