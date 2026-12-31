import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { getCard, listCards, putCard, resetBook, vcard } from "./dav";
import { PASSWORD, USER } from "./env";

// Not edited by the UI: must survive every save untouched. The grouped
// pair is how Apple clients label a value.
const UNKNOWN = [
  "X-NATEL-E2E;X-PARAM=kept:unknown value",
  "item1.URL:https://example.org/ada",
  "item1.X-ABLabel:Notes",
];

const ADA = vcard([
  "UID:ada",
  "FN:Ada Lovelace",
  "N:Lovelace;Ada;;;",
  "ORG:Analytical Engines",
  // X-SOURCE is a parameter the UI does not know; it stays on the edited TEL.
  "TEL;TYPE=CELL;X-SOURCE=phone:+41 79 000 00 01",
  ...UNKNOWN,
]);

const IOS_BIRTHDAY = readFileSync(
  resolve(import.meta.dirname, "../fixtures/public/ios-birthday-no-marker.vcf"),
  "utf8",
);

/**
 * Property and group names are case-insensitive (RFC 6350 §3.3), and both
 * Radicale and ical.js change their case (ADR 011): compare names without
 * case, values exactly.
 */
function expectUnknownKept(card: string | null): void {
  const lines = (card ?? "").split(/\r?\n/);
  for (const expected of UNKNOWN) {
    const colon = expected.indexOf(":");
    const name = expected.slice(0, colon).toLowerCase();
    const value = expected.slice(colon);
    const found = lines.some(
      (line) => line.slice(0, colon).toLowerCase() === name && line.slice(colon) === value,
    );
    expect(found, `${expected} kept in:\n${card}`).toBe(true);
  }
}

async function signIn(page: Page, password = PASSWORD): Promise<void> {
  await page.goto("/");
  await page.getByLabel("Username").fill(USER);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function openAda(page: Page): Promise<void> {
  await page.getByRole("link", { name: /Ada Lovelace/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Lovelace/ })).toBeAttached();
}

async function startEditing(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^Edit/ }).filter({ visible: true }).first().click();
  await expect(page.getByRole("button", { name: "Save" })).toBeVisible();
}

async function startDeleting(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Manage" }).filter({ visible: true }).click();
  await page.getByRole("menuitem", { name: "Delete contact" }).click();
}

function primaryPhoneInput(page: Page) {
  return page.locator('input[type="tel"]').first();
}

test.beforeEach(async () => {
  await resetBook();
  await putCard("ada", ADA);
});

test("rejects a wrong password", async ({ page }) => {
  await signIn(page, "wrong-password");
  await expect(page.getByText("Invalid username or password.")).toBeVisible();
  expect(await page.context().cookies()).toEqual([]);
});

test("signs in, opens a contact and signs out", async ({ page }) => {
  await signIn(page);
  await openAda(page);
  await expect(page.getByRole("link", { name: "+41 79 000 00 01" }).first()).toBeVisible();
  // On a phone the contact is its own screen, without the header.
  if (test.info().project.name === "mobile") {
    await page.getByRole("link", { name: "Back to “Contacts”" }).filter({ visible: true }).click();
  }
  await page.getByRole("link", { name: "Settings" }).filter({ visible: true }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});

test("keeps the edit bar at the foot of the screen when the form is short", async ({ page }) => {
  // Taller than the form, so the bar has nothing to stick to.
  await page.setViewportSize({ width: page.viewportSize()?.width ?? 1280, height: 1600 });
  await signIn(page);
  await openAda(page);
  await startEditing(page);
  const save = await page.getByRole("button", { name: "Save" }).boundingBox();
  expect(save && 1600 - (save.y + save.height)).toBeLessThan(32);
});

test("edits a phone number and keeps unknown properties", async ({ page }) => {
  await signIn(page);
  await openAda(page);
  await startEditing(page);
  await primaryPhoneInput(page).fill("+41 79 000 00 00");
  await page.getByRole("button", { name: "Save" }).click();
  // The toast shows once the PUT has landed; the Save button is renamed
  // "Saving…" as soon as it starts.
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();

  const saved = await getCard("ada");
  expect(saved).toContain("TEL;TYPE=CELL;X-SOURCE=phone:+41 79 000 00 00");
  expectUnknownKept(saved);
});

test("reads an unmarked iOS birthday without a year and preserves it on an unrelated save", async ({
  page,
}) => {
  await putCard("ios-birthday", IOS_BIRTHDAY);
  await signIn(page);
  await page.getByRole("link", { name: /Nora Example/ }).click();
  await expect(page.locator("#sec-bday time")).toHaveText("July 14");
  await startEditing(page);
  await expect(page.getByLabel("Year", { exact: true })).toHaveValue("");
  await page.getByLabel("Note", { exact: true }).fill("Birthday unchanged");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();

  const saved = await getCard("ios-birthday");
  expect(saved).toContain("NOTE:Birthday unchanged");
  expect(saved).toMatch(/^BDAY;VALUE=DATE:16040714\r?$/im);
  expect(saved).not.toContain("X-APPLE-OMIT-YEAR");
  expect(saved).toContain("X-PRESERVE;X-CUSTOM=keep:untouched");
  await expect(page.locator("#sec-bday time")).toHaveText("July 14");
});

test("shows a semicolon the server escaped, and saves it without adding a backslash", async ({
  page,
}) => {
  // A 3.0 card as Radicale stores it, every semicolon in text escaped (RFC 2426).
  await putCard("ada", ADA.replace("END:VCARD", "NOTE:Lac 1\\; 2e étage\r\nEND:VCARD"));
  await signIn(page);
  await openAda(page);
  await expect(page.getByText("Lac 1; 2e étage").filter({ visible: true })).toBeVisible();
  await startEditing(page);
  await primaryPhoneInput(page).fill("+41 79 000 00 00");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();

  const note = (await getCard("ada"))?.split(/\r?\n/).find((line) => /^NOTE:/i.test(line));
  expect(note?.replace(/\\([\\,;])/g, "$1")).toBe("NOTE:Lac 1; 2e étage");
});

test("lists, finds and saves a name component holding several values", async ({ page }) => {
  // RFC 6350 §6.2.2: a list of given names, which the editor leaves alone.
  await putCard("ada", ADA.replace("N:Lovelace;Ada;;;", "N:Lovelace;Ada,Augusta;;;"));
  await signIn(page);
  await page.getByRole("searchbox", { name: "Search contacts" }).fill("Augusta");
  await page.getByRole("link", { name: /Ada, Augusta/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Lovelace/ })).toBeAttached();
  await startEditing(page);
  await primaryPhoneInput(page).fill("+41 79 000 00 00");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();

  const saved = await getCard("ada");
  expect(saved).toMatch(/^N:Lovelace;Ada,Augusta;;;$/im);
  expect(saved).toContain("+41 79 000 00 00");
  expectUnknownKept(saved);
});

test("creates a contact", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "New contact" }).filter({ visible: true }).click();
  await page.getByLabel("Last name", { exact: true }).fill("Hopper");
  await page.getByLabel("First name", { exact: true }).fill("Grace");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Hopper/ })).toBeAttached();

  const cards = await listCards();
  expect(cards).toHaveLength(2);
  expect(cards.find((c) => c.includes("N:Hopper;Grace"))).toContain("VERSION:3.0");
});

const conflictDialog = (page: Page) =>
  page.getByRole("dialog", { name: "This contact changed elsewhere while you were editing it" });

/**
 * Edits the phone number while another client writes `theirs`, which changes
 * the organisation, then saves.
 */
async function saveOverConcurrentEdit(page: Page, theirs: string): Promise<void> {
  await signIn(page);
  await openAda(page);
  await startEditing(page);

  // Another client edits the card while this one is editing it.
  await putCard("ada", theirs);

  await primaryPhoneInput(page).fill("+41 79 000 00 22");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(conflictDialog(page)).toBeVisible();
  // Nothing was written over the other client's version.
  expect(await getCard("ada")).toContain("ORG:Difference Engines");
}

const ORG_ELSEWHERE = ADA.replace("ORG:Analytical Engines", "ORG:Difference Engines");

test("refuses the merge when the other client changed the phones too", async ({ page }) => {
  await saveOverConcurrentEdit(page, ORG_ELSEWHERE.replace("+41 79 000 00 01", "+41 79 000 00 21"));
  const dialog = conflictDialog(page);
  // Merging this list with theirs would mean guessing which phone is which (ADR 038).
  await expect(dialog.getByRole("radio", { name: /Merge/ })).toBeDisabled();
  await expect(dialog.getByText("Unavailable: Phones changed here and elsewhere.")).toBeVisible();
  await expect(dialog.getByRole("radio", { name: /Keep my version/ })).toBeChecked();
  await dialog.getByRole("radio", { name: /Keep the other version/ }).check();
  await dialog.getByRole("button", { name: "Discard my changes" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("link", { name: "+41 79 000 00 21" }).first()).toBeVisible();
});

test("merges the fields the user changed into the other version after a conflict", async ({
  page,
}) => {
  await saveOverConcurrentEdit(page, ORG_ELSEWHERE);
  const dialog = conflictDialog(page);
  // Both versions of each field changed, the one the merge keeps checked.
  await expect(dialog.getByRole("definition")).toHaveText([
    "My version: Analytical Engines",
    "Other version: Difference Engines (kept)",
    "My version: +41 79 000 00 22 (Mobile) (kept)",
    "Other version: +41 79 000 00 01 (Mobile)",
  ]);
  await dialog.getByRole("button", { name: "Save the merge" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();

  const saved = await getCard("ada");
  // The user's phone number wins; the other client's organisation stays (ADR 013).
  expect(saved).toContain("+41 79 000 00 22");
  expect(saved).toContain("ORG:Difference Engines");
  expectUnknownKept(saved);
});

test("keeps the user's version of every field after a conflict", async ({ page }) => {
  await saveOverConcurrentEdit(page, ORG_ELSEWHERE);
  const dialog = conflictDialog(page);
  await dialog.getByRole("radio", { name: /Keep my version/ }).check();
  await dialog.getByRole("button", { name: "Save my version" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();

  const saved = await getCard("ada");
  expect(saved).toContain("+41 79 000 00 22");
  expect(saved).toContain("ORG:Analytical Engines");
  expectUnknownKept(saved);
});

/**
 * Saves a phone number while another client changes ORG just after the PUT
 * lands, before the app's next request. Without `keepEtag`, the PUT's answer
 * loses its ETag, so the app has to read the card again. Resolves to whether
 * the server's answer had an ETag.
 */
async function saveRacedByAnotherClient(page: Page, keepEtag: boolean): Promise<boolean> {
  let raced = false;
  let hadEtag = false;
  await page.route("**/dav/**", async (route) => {
    if (raced || route.request().method() !== "PUT") {
      await route.continue();
      return;
    }
    raced = true;
    const response = await route.fetch();
    const written = (await getCard("ada")) ?? "";
    await putCard("ada", written.replace(/^ORG:.*$/im, "ORG:Difference Engines"));
    const headers = response.headers();
    hadEtag = headers.etag !== undefined;
    if (!keepEtag) delete headers.etag;
    await route.fulfill({ response, headers });
  });
  await signIn(page);
  await openAda(page);
  await startEditing(page);
  await primaryPhoneInput(page).fill("+41 79 000 00 22");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();
  return hadEtag;
}

test("after a save, starts the next one from the card as the server has it", async ({ page }) => {
  await saveRacedByAnotherClient(page, false);
  await expect(page.getByText("Difference Engines").filter({ visible: true })).toBeVisible();

  await startEditing(page);
  await primaryPhoneInput(page).fill("+41 79 000 00 23");
  // The first save's "Saved" may still be showing, so wait for the PUT itself.
  const written = page.waitForResponse((response) => response.request().method() === "PUT");
  await page.getByRole("button", { name: "Save" }).click();
  await written;
  const saved = await getCard("ada");
  expect(saved).toContain("+41 79 000 00 23");
  expect(saved).toContain("ORG:Difference Engines");
  expectUnknownKept(saved);
});

test("after a save, a change made since its PUT is a conflict, not overwritten", async ({
  page,
}) => {
  const hadEtag = await saveRacedByAnotherClient(page, true);
  test.skip(!hadEtag, "the server sent no ETag for the PUT: the card is read again instead");

  await startEditing(page);
  await primaryPhoneInput(page).fill("+41 79 000 00 23");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(conflictDialog(page)).toBeVisible();
  const saved = await getCard("ada");
  expect(saved).toContain("ORG:Difference Engines");
  expect(saved).toContain("+41 79 000 00 22");
});

test("deletes a contact after confirmation", async ({ page }) => {
  await signIn(page);
  await openAda(page);
  await startDeleting(page);
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();

  await expect(page.getByText("This address book is empty")).toBeVisible();
  expect(await getCard("ada")).toBeNull();
});

test("does not delete a contact changed on the server since it was opened", async ({ page }) => {
  await signIn(page);
  await openAda(page);

  // Another client edits the card after this one loaded it.
  await putCard("ada", ADA.replace("+41 79 000 00 01", "+41 79 000 00 21"));

  await startDeleting(page);
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("This contact was modified elsewhere.")).toBeVisible();
  await expect(page.getByRole("article")).toHaveAttribute("data-mode", "view");
  expect(await getCard("ada")).toContain("+41 79 000 00 21");

  await page.getByRole("alert").getByRole("button", { name: "Reload" }).click();
  await expect(page.getByRole("link", { name: "+41 79 000 00 21" }).first()).toBeVisible();
});

test("a background refresh during editing does not write over another client's change", async ({
  page,
}) => {
  // The list refetches on focus once older than its 5 min staleTime.
  await page.clock.install();
  await signIn(page);
  await openAda(page);
  await startEditing(page);

  // Another client edits the card, then the user comes back to the tab.
  await putCard(
    "ada",
    ADA.replace("ORG:Analytical Engines", "ORG:Difference Engines")
      .replace("FN:Ada Lovelace", "FN:Ada King")
      .replace("N:Lovelace;Ada;;;", "N:King;Ada;;;"),
  );
  await page.clock.fastForward("06:00");
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  });
  // The page title follows the cache: the refetched card has reached the page.
  await expect(page.getByRole("heading", { level: 1, name: /King/ })).toBeAttached();

  await primaryPhoneInput(page).fill("+41 79 000 00 22");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(conflictDialog(page)).toBeVisible();
  const saved = await getCard("ada");
  expect(saved).toContain("ORG:Difference Engines");
  expect(saved).toContain("N:King;Ada;;;");
  expect(saved).toContain("+41 79 000 00 01");
});
