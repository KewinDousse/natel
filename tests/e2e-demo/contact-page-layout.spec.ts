import { expect, type Page, test } from "@playwright/test";

async function importCard(page: Page, lines: string[]) {
  await page.goto("./contacts/runeterra");
  await page.locator('input[type="file"][accept*="vcf"]').setInputFiles({
    name: "contact.vcf",
    mimeType: "text/vcard",
    buffer: Buffer.from(
      ["BEGIN:VCARD", "VERSION:3.0", "UID:layout", ...lines, "END:VCARD", ""].join("\r\n"),
    ),
  });
  await page.getByRole("button", { name: "Import 1 contact", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
}

for (const [length, name, card] of [
  ["short", "Zoe Bee", "N:Bee;Zoe;;;"],
  [
    "long",
    "Marie-Antoinette de Montmollin-Schwarzenbach",
    "N:de Montmollin-Schwarzenbach;Marie-Antoinette;;;",
  ],
] as const) {
  test(`centres the image on a ${length} name, under the commands`, async ({ page, isMobile }) => {
    await importCard(page, [
      `FN:${name}`,
      card,
      "ORG:Fondation intercantonale pour la sauvegarde du patrimoine",
      "TITLE:Responsable adjointe des relations institutionnelles",
      "NICKNAME:Zed",
      "TEL:+41790001111",
    ]);
    await page.getByRole("link", { name: new RegExp(name) }).click();
    const identity = page.locator("[data-contact-identity]");
    const title = identity.locator('p[aria-hidden="true"]');
    const role = identity.getByText("Responsable adjointe");
    for (const width of isMobile ? [320, 390] : [1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => document.fonts.ready);
      const image = await identity.locator(":scope > span").boundingBox();
      const text = await title.boundingBox();
      const below = await role.boundingBox();
      const call = await page.getByRole("link", { name: "Call", exact: true }).boundingBox();
      if (!image || !text || !below || !call) throw new Error("Missing identity bounds");
      expect(Math.abs(image.y + image.height / 2 - text.y - text.height / 2)).toBeLessThan(1);
      expect(below.y).toBeGreaterThanOrEqual(text.y + text.height);
      expect(call.y).toBeGreaterThan(Math.max(image.y + image.height, below.y + below.height));
      if (isMobile) continue;
      const edit = await identity.getByRole("button", { name: "Edit (E)" }).boundingBox();
      if (!edit) throw new Error("Missing Edit bounds");
      expect(edit.y + edit.height).toBeLessThanOrEqual(text.y);
      const large = width > 1024;
      expect(Math.round(image.height)).toBe(large ? 149 : 112);
      if (large && length === "short") expect(Math.abs(image.y - edit.y)).toBeLessThan(1);
    }
  });
}

test("shows a long email and website in full", async ({ page }) => {
  await importCard(page, [
    "FN:Zoe Bee",
    "N:Bee;Zoe;;;",
    `EMAIL:${"averylongname".repeat(6)}@example.org`,
    `URL:https://example.org/${"averylongpath".repeat(6)}`,
  ]);
  await page.getByRole("link", { name: /Zoe Bee/ }).click();
  for (const id of ["sec-email", "sec-url"]) {
    const value = page.locator(`#${id} [data-contact-value] a`);
    await expect(value).toBeVisible();
    expect(await value.evaluate((link) => link.scrollWidth <= link.clientWidth)).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const [button, field] of [
  ["Add phone", "Phone number (Mobile)"],
  ["Add email", "Email address (Other)"],
] as const) {
  test(`offers "${button}" on a contact with neither phone nor email`, async ({ page }) => {
    // Short, as at 200 % zoom: the field must not end under the bottom bar.
    await page.setViewportSize({ width: page.viewportSize()?.width ?? 390, height: 420 });
    await importCard(page, ["FN:Zoe Bee", "N:Bee;Zoe;;;", "NOTE:Neighbour"]);
    await page.getByRole("link", { name: /Zoe Bee/ }).click();
    await page.getByRole("button", { name: button, exact: true }).click();
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();
    await expect(page.getByRole("textbox", { name: field, exact: true })).toBeFocused();
    await expect
      .poll(async () => {
        const input = await page.getByRole("textbox", { name: field, exact: true }).boundingBox();
        const save = await page.getByRole("button", { name: "Save", exact: true }).boundingBox();
        return input !== null && save !== null && input.y > 0 && input.y + input.height < save.y;
      })
      .toBe(true);
  });
}

test("darkens a pale copy button when its row is pointed at", async ({ page, isMobile }) => {
  test.skip(isMobile, "phones have no copy button");
  await page.goto("./contacts/runeterra/p03");
  const row = page.locator("#sec-tel .group\\/row").first();
  const copy = row.getByRole("button", { name: /^Copy/ });
  const colorOf = () => copy.evaluate((button) => getComputedStyle(button).color);
  await expect(copy).toBeVisible();
  const pale = await colorOf();
  await row.hover({ position: { x: 5, y: 5 } });
  await expect.poll(colorOf).not.toBe(pale);
  await page.mouse.move(0, 0);
  await expect.poll(colorOf).toBe(pale);
  await copy.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(copy).toBeFocused();
  await expect.poll(colorOf).not.toBe(pale);
});
