import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { getCard, listCards, putCard, resetBook, vcard } from "./dav";
import { PASSWORD, USER } from "./env";

test.skip(({ isMobile }) => isMobile, "the menu and dialog are covered by the layout tests");

async function signIn(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByLabel("Username").fill(USER);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("link", { name: /Lovelace/ })).toBeVisible();
}

async function openBookMenu(page: Page): Promise<void> {
  await page.getByRole("button", { name: /Address book/ }).click();
  await expect(page.getByRole("menu")).toBeVisible();
}

test.beforeEach(async () => {
  await resetBook();
  await putCard("ada", vcard(["UID:ada", "FN:Ada Lovelace", "N:Lovelace;Ada;;;"]));
});

test("exports the book as the server stores it", async ({ page }) => {
  await putCard("odd", vcard(["UID:odd", "FN:Odd One", "N:One;Odd;;;", "X-KEEP;X-P=1:yes"]));
  await signIn(page);
  await openBookMenu(page);
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: /^Export/ }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.vcf$/);
  const text = await readFile((await file.path()) ?? "", "utf8");
  expect(text).toContain(((await getCard("ada")) ?? "").trim());
  expect(text).toContain("X-KEEP;X-P=1:yes");
});

test("exports one contact as the server stores it, under its name", async ({ page }) => {
  const odd = vcard(["UID:odd", "FN:Odd One", "N:One;Odd;;;", "X-KEEP;X-P=1:as  written"]);
  await putCard("odd", odd);
  await signIn(page);
  await page.getByRole("link", { name: /Odd One/ }).click();
  await page.getByRole("button", { name: "Manage" }).filter({ visible: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Export" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("Odd One.vcf");
  const text = await readFile((await file.path()) ?? "", "utf8");
  expect(text.trim()).toBe(((await getCard("odd")) ?? "").trim());
  expect(text).toContain("X-KEEP;X-P=1:as  written");
  expect(text.match(/BEGIN:VCARD/g)).toHaveLength(1);
});

test("imports new cards, skips known ones and reports failures", async ({ page }) => {
  await signIn(page);
  await openBookMenu(page);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "Import a .vcf file…" }).click();
  const file = [
    vcard(["UID:ada", "FN:Ada Lovelace", "N:Lovelace;Ada;;;"]),
    vcard(["UID:grace", "FN:Grace Hopper", "N:Hopper;Grace;;;", "X-KEEP:yes"]),
    vcard(["FN:Alan Turing", "N:Turing;Alan;;;"]),
    vcard(["UID:grace", "FN:Grace Again", "N:Again;Grace;;;"]),
  ].join("");
  await (await chooser).setFiles({
    name: "import.vcf",
    mimeType: "text/vcard",
    buffer: Buffer.from(file),
  });
  await page
    .getByRole("dialog", { name: /Import into/ })
    .getByRole("button", { name: /^Import \d+ contacts?$/ })
    .click();

  const dialog = page.getByRole("dialog", { name: /Import into/ });
  await expect(dialog.getByText("Imported: 2")).toBeVisible();
  await expect(dialog.getByText("Already in the book: 1")).toBeVisible();
  await expect(dialog.getByText("Failed: 1")).toBeVisible();
  await expect(dialog.getByText("Grace Again")).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();

  await expect(page.getByRole("link", { name: /Hopper/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Turing/ })).toBeVisible();
  expect(await getCard("grace")).toContain("X-KEEP:yes");
  expect((await listCards()).length).toBe(3);
});

/** Drag `files` over the page, and drop them unless `drop` is false. */
async function dragFiles(
  page: Page,
  files: { name: string; type: string; text: string }[],
  drop = true,
): Promise<void> {
  const transfer = await page.evaluateHandle((list) => {
    const data = new DataTransfer();
    for (const { name, type, text } of list) data.items.add(new File([text], name, { type }));
    return data;
  }, files);
  await page.dispatchEvent("body", "dragenter", { dataTransfer: transfer });
  await page.dispatchEvent("body", "dragover", { dataTransfer: transfer });
  if (drop) await page.dispatchEvent("body", "drop", { dataTransfer: transfer });
}

test("imports a .vcf file dropped on the window", async ({ page }) => {
  await signIn(page);
  const text = vcard(["UID:grace", "FN:Grace Hopper", "N:Hopper;Grace;;;"]);
  await dragFiles(page, [{ name: "grace.vcf", type: "text/vcard", text }], false);
  await expect(page.getByText(/^Drop to import into “.+”$/)).toBeVisible();

  await dragFiles(page, [{ name: "grace.vcf", type: "text/vcard", text }]);
  const dialog = page.getByRole("dialog", { name: /Import into/ });
  await expect(dialog.getByText("To import: 1")).toBeVisible();
  expect(await getCard("grace")).toBeNull();
  await dialog.getByRole("button", { name: "Import 1 contact" }).click();
  await expect(dialog.getByText("Imported: 1")).toBeVisible();
  await expect(page.getByText(/^Drop to import into/)).toBeHidden();
  expect(await getCard("grace")).toBe(text);
});

test("refuses a dropped file that isn't a .vcf, and keeps the page", async ({ page }) => {
  await signIn(page);
  await dragFiles(page, [{ name: "notes.txt", type: "text/plain", text: "hello" }]);

  await expect(page.getByText("Drop a single .vcf file to import it.")).toBeVisible();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("link", { name: /Lovelace/ })).toBeVisible();
});

test("shows look-alikes before importing, and can leave them out", async ({ page }) => {
  await signIn(page);
  await openBookMenu(page);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "Import a .vcf file…" }).click();
  await (await chooser).setFiles({
    name: "phone.vcf",
    mimeType: "text/vcard",
    buffer: Buffer.from(
      vcard(["UID:ada-phone", "FN:Ada Lovelace", "N:Lovelace;Ada;;;"]) +
        vcard(["UID:grace", "FN:Grace Hopper", "N:Hopper;Grace;;;"]),
    ),
  });

  const dialog = page.getByRole("dialog", { name: /Import into/ });
  await expect(dialog.getByText("To import: 2")).toBeVisible();
  await expect(dialog.getByText("like “Ada Lovelace”", { exact: false })).toBeVisible();
  expect(await listCards()).toHaveLength(1);
  await dialog.getByRole("checkbox", { name: "Don’t import this contact" }).check();
  await dialog.getByRole("button", { name: "Import 1 contact" }).click();

  await expect(dialog.getByText("Imported: 1")).toBeVisible();
  await expect(dialog.getByText("Left out as look-alikes: 1")).toBeVisible();
  expect(await getCard("ada-phone")).toBeNull();
  expect(await getCard("grace")).not.toBeNull();
});

test("imports nothing when the preview is cancelled", async ({ page }) => {
  await signIn(page);
  await openBookMenu(page);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "Import a .vcf file…" }).click();
  await (await chooser).setFiles({
    name: "grace.vcf",
    mimeType: "text/vcard",
    buffer: Buffer.from(vcard(["UID:grace", "FN:Grace Hopper", "N:Hopper;Grace;;;"])),
  });
  const dialog = page.getByRole("dialog", { name: /Import into/ });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  expect(await listCards()).toHaveLength(1);
});

test("says so when the file holds no contact", async ({ page }) => {
  await signIn(page);
  await openBookMenu(page);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "Import a .vcf file…" }).click();
  await (await chooser).setFiles({
    name: "empty.vcf",
    mimeType: "text/vcard",
    buffer: Buffer.from("nothing here\r\n"),
  });
  await expect(page.getByRole("dialog").getByText("This file contains no contact.")).toBeVisible();
});

test("round-trips a book through export and import", async ({ page }) => {
  await putCard("odd", vcard(["UID:odd", "FN:Odd One", "N:One;Odd;;;", "X-KEEP;X-P=1:yes"]));
  const before = (await listCards()).sort();
  await signIn(page);
  await openBookMenu(page);
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: /^Export/ }).click();
  const exported = await readFile((await (await download).path()) ?? "", "utf8");

  await resetBook();
  // A reload keeps the session and loads the emptied book.
  await page.reload();
  // Import waits for the book to load.
  await expect(page.getByText("This address book is empty")).toBeVisible();
  await openBookMenu(page);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "Import a .vcf file…" }).click();
  await (await chooser).setFiles({
    name: "Contacts.vcf",
    mimeType: "text/vcard",
    buffer: Buffer.from(exported),
  });
  await page
    .getByRole("dialog", { name: /Import into/ })
    .getByRole("button", { name: /^Import \d+ contacts?$/ })
    .click();
  await expect(page.getByRole("dialog").getByText("Imported: 2")).toBeVisible();
  expect((await listCards()).sort()).toEqual(before);
});

test("offers no export for an empty book", async ({ page }) => {
  await resetBook();
  await page.goto("/");
  await page.getByLabel("Username").fill(USER);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("This address book is empty")).toBeVisible();
  await openBookMenu(page);
  const exportItem = page.getByRole("menuitem", { name: /^Export/ });
  await expect(exportItem).toHaveAttribute("aria-disabled", "true");
  // aria-disabled items stay clickable in the DOM; nothing may happen.
  await exportItem.click({ force: true });
  await expect(page.getByRole("menu")).toBeVisible();
});

test("imports a card again after it was deleted", async ({ page }) => {
  const grace = vcard(["UID:grace", "FN:Grace Hopper", "N:Hopper;Grace;;;"]);
  const importGrace = async () => {
    await openBookMenu(page);
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("menuitem", { name: "Import a .vcf file…" }).click();
    await (await chooser).setFiles({
      name: "grace.vcf",
      mimeType: "text/vcard",
      buffer: Buffer.from(grace),
    });
    await page
      .getByRole("dialog", { name: /Import into/ })
      .getByRole("button", { name: /^Import \d+ contacts?$/ })
      .click();
    const dialog = page.getByRole("dialog", { name: /Import into/ });
    await expect(dialog.getByText("Imported: 1")).toBeVisible();
    await dialog.getByRole("button", { name: "Close" }).click();
  };

  await signIn(page);
  await importGrace();
  await page.getByRole("link", { name: /Hopper/ }).click();
  await page.getByRole("button", { name: "Manage" }).filter({ visible: true }).click();
  await page.getByRole("menuitem", { name: "Delete contact" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("link", { name: /Hopper/ })).toBeHidden();

  await importGrace();
  await expect(page.getByRole("link", { name: /Hopper/ })).toBeVisible();
});
