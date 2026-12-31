import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const visible = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name }).filter({ visible: true });

async function openLux(page: Page) {
  await page.goto("./contacts/runeterra/p01");
  await expect(page.getByRole("heading", { level: 1, name: /Luxanna/ })).toBeAttached();
  return visible(page, "Manage");
}

test("puts Edit and a three-dot Manage side by side in grey, Call staying the only ink pill", async ({
  page,
}) => {
  const manage = await openLux(page);
  const edit = visible(page, /^Edit(?: \(E\))?$/);
  await expect(edit).toHaveCount(1);
  await expect(manage).toHaveCount(1);
  const [editBox, manageBox] = [await edit.boundingBox(), await manage.boundingBox()];
  if (!editBox || !manageBox) throw new Error("Missing pill bounds");
  expect(Math.abs(editBox.y - manageBox.y)).toBeLessThan(2);
  expect(manageBox.x).toBeGreaterThan(editBox.x + editBox.width);
  expect(manageBox.x + manageBox.width).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  await expect(manage).toHaveText("");
  expect(manageBox.width).toBe(manageBox.height);

  const fill = (name: string | RegExp, role: "button" | "link" = "button") =>
    page
      .getByRole(role, { name })
      .filter({ visible: true })
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await fill("Manage")).toBe(await fill(/^Edit(?: \(E\))?$/));
  expect(await fill("Call", "link")).not.toBe(await fill("Manage"));
});

test("opens a menu that takes the keyboard, fits the screen and passes axe", async ({ page }) => {
  const manage = await openLux(page);
  await manage.focus();
  await page.keyboard.press("ArrowDown");
  const menu = page.getByRole("menu", { name: "Manage" });
  const items = menu.getByRole("menuitem");
  await expect(items).toHaveText(["Export", "Move to another address book", "Delete contact"]);
  await expect(items.first()).toBeFocused();
  await page.keyboard.press("End");
  await expect(items.last()).toBeFocused();
  // The menu keeps the page's single keys for itself.
  await page.keyboard.press("e");
  await expect(page.getByRole("article")).toHaveAttribute("data-mode", "view");

  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .exclude("[data-logotype]")
    .analyze();
  expect(violations.map((violation) => violation.id)).toEqual([]);

  const box = await menu.boundingBox();
  if (!box) throw new Error("Missing menu bounds");
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  const height = (page.viewportSize()?.width ?? 0) < 1024 ? 44 : 40;
  for (const item of await items.all()) {
    expect((await item.boundingBox())?.height).toBeGreaterThanOrEqual(height);
    expect(
      await item.evaluate((button) => {
        const rect = button.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return hit !== null && button.contains(hit);
      }),
    ).toBe(true);
  }

  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(manage).toBeFocused();
  await expect(page.getByRole("article")).toHaveAttribute("data-mode", "view");

  await manage.click();
  // A press on the page, clear of the menu.
  await page.mouse.click(10, (page.viewportSize()?.height ?? 0) - 10);
  await expect(menu).toHaveCount(0);
});

test("exports the contact as a .vcf file named after it", async ({ page }) => {
  const manage = await openLux(page);
  await manage.click();
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Export" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("Luxanna Crownguard.vcf");
  const text = await readFile((await file.path()) ?? "", "utf8");
  expect(text.match(/BEGIN:VCARD/g)).toHaveLength(1);
  expect(text).toMatch(/^FN:Luxanna Crownguard\r?$/m);
  expect(text.endsWith("\n")).toBe(true);
});

test("moves and deletes from the menu, the dialogs giving the focus back to it", async ({
  page,
}) => {
  const manage = await openLux(page);
  await manage.click();
  await page.getByRole("menuitem", { name: "Delete contact" }).click();
  await expect(page.getByRole("dialog", { name: /Delete Luxanna Crownguard/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(manage).toBeFocused();

  await manage.click();
  await page.getByRole("menuitem", { name: "Move to another address book" }).click();
  const dialog = page.getByRole("dialog", { name: "Move Luxanna Crownguard?" });
  await dialog.getByRole("radio").first().check();
  await dialog.getByRole("button", { name: "Move" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Moved to/ })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: /Luxanna/ })).toBeAttached();

  await visible(page, "Manage").click();
  await page.getByRole("menuitem", { name: "Delete contact" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Contact deleted" })).toBeVisible();
  await expect(page).not.toHaveURL(/p01/);
});

test("offers neither Manage, move nor delete in the form or on a new contact", async ({ page }) => {
  await openLux(page);
  await visible(page, /^Edit(?: \(E\))?$/).click();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  await expect(visible(page, "Manage")).toHaveCount(0);
  await expect(page.getByText("Delete contact")).toHaveCount(0);
  await expect(page.getByText("Move to another address book")).toHaveCount(0);

  await page.goto("./contacts/runeterra/new");
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Manage" })).toHaveCount(0);
});

test("puts a dialog's main action on the right, on top on a phone", async ({ page, isMobile }) => {
  await (await openLux(page)).click();
  await page.getByRole("menuitem", { name: "Move to another address book" }).click();
  const dialog = page.getByRole("dialog", { name: "Move Luxanna Crownguard?" });
  const cancel = await dialog.getByRole("button", { name: "Cancel" }).boundingBox();
  const move = await dialog.getByRole("button", { name: "Move" }).boundingBox();
  if (!cancel || !move) throw new Error("Missing button bounds");
  if (isMobile) expect(move.y + move.height).toBeLessThanOrEqual(cancel.y);
  else expect(cancel.x + cancel.width).toBeLessThanOrEqual(move.x);
});
