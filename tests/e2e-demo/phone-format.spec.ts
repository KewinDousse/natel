import { expect, test } from "@playwright/test";

test("shows numbers in local or international format without changing the card", async ({
  page,
}) => {
  await page.goto("./settings");
  await page
    .getByRole("combobox", { name: "Default country for phone numbers" })
    .selectOption("Switzerland");
  await expect(page.locator("#setting-phone-format-hint")).toContainText(/^For example, 078/);
  await page.goto("./contacts/runeterra/p01");
  const number = page
    .getByRole("link", { name: "079 000 00 01", exact: true })
    .filter({ visible: true });
  await expect(number.first()).toHaveAttribute("href", "tel:+41 79 000 00 01");

  await page.goto("./settings");
  const format = page.getByRole("combobox", { name: "Phone format" });
  await expect(format).toHaveValue("local");
  await format.selectOption("international");
  await page.reload();
  await expect(format).toHaveValue("international");

  await page.goto("./contacts/runeterra/p01");
  const international = page
    .getByRole("link", { name: "+41 79 000 00 01", exact: true })
    .filter({ visible: true });
  await expect(international.first()).toHaveAttribute("href", "tel:+41 79 000 00 01");
  await expect(number).toHaveCount(0);

  await page.goto("./settings");
  await format.selectOption("raw");
  await page.reload();
  await expect(format).toHaveValue("raw");

  await page.goto("./settings");
  await format.selectOption("local");
  await page.getByRole("combobox", { name: "Default country for phone numbers" }).selectOption("");
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("natel.preferences")))
    .toBeNull();
});

test("reads a number without a country code as one of the chosen country", async ({
  page,
  isMobile,
}) => {
  await page.goto("./settings");
  const country = page.getByRole("combobox", { name: "Default country for phone numbers" });
  await expect(country).toHaveValue("");
  await country.selectOption("France");

  await page.goto("./contacts/runeterra/p01");
  await page.getByRole("button", { name: /^Edit/ }).filter({ visible: true }).first().click();
  await page.locator('input[type="tel"]').first().fill("0612345678");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(
    page
      .getByRole("link", { name: "06 12 34 56 78", exact: true })
      .filter({ visible: true })
      .first(),
  ).toHaveAttribute("href", "tel:0612345678");

  // On phones a contact's page has no import, and leaving it by address forgets the edit.
  if (isMobile) return;
  await page.locator('input[type="file"][accept*="vcf"]').setInputFiles({
    name: "contact.vcf",
    mimeType: "text/vcard",
    buffer: Buffer.from(
      "BEGIN:VCARD\r\nVERSION:3.0\r\nUID:lux\r\nFN:Lux\r\nTEL:+33 6 12 34 56 78\r\nEND:VCARD\r\n",
    ),
  });
  await expect(page.getByRole("dialog")).toContainText("like “Luxanna Crownguard”");
});

test("puts the phone format among the contact details settings", async ({ page }) => {
  await page.goto("./settings");
  function labelsUnder(heading: string) {
    return page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: heading, exact: true }) })
      .locator("label");
  }
  await expect(labelsUnder("Contact")).toHaveText(["Show first", "Contact image shape"]);
  await expect(labelsUnder("Contact details")).toHaveText([
    "Default country for phone numbers",
    "Phone format",
    "Open addresses in",
    "Show creation and modification dates",
  ]);
});

test("keeps the country code of a number from another country", async ({ page }) => {
  await page.goto("./settings");
  await page
    .getByRole("combobox", { name: "Default country for phone numbers" })
    .selectOption("France");
  await page.goto("./contacts/runeterra/p01");
  await expect(
    page
      .getByRole("link", { name: "+41 79 000 00 01", exact: true })
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
});

test("marks a number found by the digits of the format it is not shown in", async ({ page }) => {
  await page.goto("./settings");
  await page.getByRole("combobox", { name: "Phone format" }).selectOption("international");
  await page.goto("./contacts/runeterra");
  await page.getByRole("searchbox").fill("079 000 00 01");
  await expect(
    page.locator("mark", { hasText: "+41 79 000 00 01" }).filter({ visible: true }).first(),
  ).toBeVisible();
});
