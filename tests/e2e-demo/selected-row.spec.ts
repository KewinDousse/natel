import { expect, type Page, test } from "@playwright/test";

test.beforeEach(({ isMobile }) => {
  test.skip(isMobile, "On phones, a contact replaces the list.");
});

test("brings a directly linked contact's row into view", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto("./contacts/runeterra/p05");
  await expect(page.locator('#list a[data-status="active"]')).toBeInViewport({ ratio: 1 });
});

/** How far the open row's middle is from the list's. */
async function fromMiddle(page: Page): Promise<number> {
  const list = await page.locator("#list").boundingBox();
  const row = await page.locator('#list a[data-status="active"]').boundingBox();
  if (!list || !row) throw new Error("no row in the list");
  return row.y + row.height / 2 - (list.y + list.height / 2);
}

test("brings the row of a contact out of view to the middle of the list", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto("./contacts/runeterra");
  const rows = page.locator("#list a[data-contact-id]");
  await expect(rows.first()).toBeVisible();
  // The first row cut by the list's bottom edge, then one far below it.
  const cut = await rows.evaluateAll((all) => {
    const bottom = document.getElementById("list")?.getBoundingClientRect().bottom ?? 0;
    return all.findIndex((row) => row.getBoundingClientRect().bottom > bottom);
  });
  const ids = await rows.evaluateAll((all) =>
    all.map((row) => row.getAttribute("data-contact-id")),
  );
  for (const id of [ids[cut], ids[14]]) {
    await page.goto(`./contacts/runeterra/${id}`);
    await expect(page.locator('#list a[data-status="active"]')).toBeInViewport({ ratio: 1 });
    expect(Math.abs(await fromMiddle(page))).toBeLessThan(52);
  }
});

test("scrolls just enough for the arrow keys", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto("./contacts/runeterra");
  await expect(page).toHaveURL(/\/contacts\/runeterra\/p03$/);
  const list = page.locator("#list");
  const open = list.locator('a[data-status="active"]');
  let scrolls = 0;
  for (let step = 0; step < 12; step++) {
    const before = await list.evaluate((element) => element.scrollTop);
    const url = page.url();
    await page.keyboard.press("ArrowDown");
    await expect(page).not.toHaveURL(url);
    await expect(open).toBeInViewport({ ratio: 1 });
    const moved = (await list.evaluate((element) => element.scrollTop)) - before;
    // A row, plus the space between two letters.
    expect(moved).toBeLessThan(110);
    if (moved > 0) scrolls++;
  }
  expect(scrolls).toBeGreaterThan(2);
});

test("brings the row opened with the arrow keys into view", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  // The settings first, then Escape: the list with no contact open, which
  // arriving on it in the demo would not give (DESIGN.md "Demo arrival").
  await page.goto("./settings");
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/contacts\/runeterra$/);
  const rows = page.locator("#list a[data-contact-id]");
  await expect(rows.first()).toBeVisible();
  const last = await rows.last().getAttribute("data-contact-id");
  // With no contact open, the up arrow opens the last one.
  await page.keyboard.press("ArrowUp");
  await expect(page).toHaveURL(new RegExp(`/contacts/runeterra/${last}$`));
  await expect(page.locator('#list a[data-status="active"]')).toBeInViewport({ ratio: 1 });
});

test("leaves the list in place when a visible row is clicked", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto("./contacts/runeterra");
  // The arrival contact's row is brought into view first.
  await expect(page).toHaveURL(/\/contacts\/runeterra\/p03$/);
  const list = page.locator("#list");
  const row = list.locator("a[data-contact-id]").nth(8);
  await expect(row).toBeVisible();
  await list.evaluate((element) => element.scrollTo(0, 400));
  await expect(row).toBeInViewport({ ratio: 1 });
  await row.click();
  await expect(row).toHaveAttribute("data-status", "active");
  expect(await list.evaluate((element) => element.scrollTop)).toBe(400);
});
