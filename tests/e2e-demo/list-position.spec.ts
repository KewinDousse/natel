import { expect, type Page, test } from "@playwright/test";

test.beforeEach(({ isMobile }) => {
  test.skip(!isMobile, "From lg, the list stays beside the contact.");
});

const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

/** Opens a contact from the scrolled list, and says where the list was. */
async function openFromScrolledList(page: Page): Promise<number> {
  await page.goto("./contacts/runeterra");
  const row = page.locator("#list a[data-contact-id]").nth(12);
  await row.evaluate((element) => element.scrollIntoView({ block: "center" }));
  const top = await scrollY(page);
  expect(top).toBeGreaterThan(200);
  await row.tap();
  await expect(page.locator("#list")).toBeHidden();
  await expect.poll(() => scrollY(page)).toBe(0);
  return top;
}

test("the back link finds the list where it was left", async ({ page }) => {
  const top = await openFromScrolledList(page);
  await page.getByRole("link", { name: /^Back to/ }).tap();
  await expect(page.locator("#list")).toBeVisible();
  await expect.poll(() => scrollY(page)).toBe(top);
});

test("the browser's back too, after a visit to the form", async ({ page }) => {
  const top = await openFromScrolledList(page);
  await page.getByRole("button", { name: "Edit", exact: true }).tap();
  await page.getByRole("button", { name: "Cancel" }).tap();
  await page.goBack();
  await expect(page.locator("#list")).toBeVisible();
  await expect.poll(() => scrollY(page)).toBe(top);
});

test("a list filtered from a contact's group starts at its top", async ({ page }) => {
  await openFromScrolledList(page);
  await page
    .getByRole("button", { name: /^Show the group/ })
    .first()
    .tap();
  await expect(page.locator("#list")).toBeVisible();
  await expect.poll(() => scrollY(page)).toBe(0);
});

test("a list sorted otherwise in the settings starts at its top", async ({ page }) => {
  await page.goto("./contacts/runeterra");
  await page
    .locator("#list a[data-contact-id]")
    .nth(12)
    .evaluate((row) => row.scrollIntoView());
  await page.getByRole("link", { name: "Settings" }).tap();
  await page.getByLabel("Show first").selectOption({ index: 1 });
  await page.getByRole("link", { name: /^Back to/ }).tap();
  await expect(page.locator("#list")).toBeVisible();
  await expect.poll(() => scrollY(page)).toBe(0);
});

test("another book starts at its top", async ({ page }) => {
  await openFromScrolledList(page);
  await page.getByRole("link", { name: /^Back to/ }).tap();
  await expect.poll(() => scrollY(page)).toBeGreaterThan(200);
  await page.getByRole("button", { name: /Runeterra/ }).tap();
  await page.getByRole("menuitemradio").nth(1).tap();
  await expect(page).not.toHaveURL(/runeterra/);
  await expect(page.locator("#list a[data-contact-id]").first()).toBeVisible();
  await expect.poll(() => scrollY(page)).toBe(0);
});
