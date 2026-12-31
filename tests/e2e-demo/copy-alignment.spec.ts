import { expect, type Page, test } from "@playwright/test";

/** Below `xl`, a section's edit button ends its title's line. */
async function expectEditOnTitleLine(page: Page) {
  const edit = page.getByRole("button", { name: "Edit phone numbers", exact: true });
  const section = page.locator("section", { has: edit });
  const [button, title, whole] = [
    await edit.boundingBox(),
    await section.getByRole("heading", { level: 2 }).boundingBox(),
    await section.boundingBox(),
  ];
  if (!button || !title || !whole) throw new Error("Missing section bounds");
  expect(Math.abs(button.y + button.height / 2 - title.y - title.height / 2)).toBeLessThan(2);
  expect(Math.abs(button.x + button.width - whole.x - whole.width)).toBeLessThan(1);
}

test("aligns copy buttons across repeated fields", async ({ page, isMobile }) => {
  await page.goto("./contacts/runeterra");
  await page.locator('input[type="file"][accept*="vcf"]').setInputFiles({
    name: "copy-alignment.vcf",
    mimeType: "text/vcard",
    buffer: Buffer.from(
      [
        "BEGIN:VCARD",
        "VERSION:3.0",
        "UID:copy-alignment",
        "FN:Camille Exemple",
        "N:Exemple;Camille;;;",
        "TEL;TYPE=CELL:+41 79 000 11 11",
        "TEL;TYPE=CELL:+41 79 000 11 11",
        "EMAIL;TYPE=HOME:camille@example.org",
        "EMAIL;TYPE=WORK:camille@example.net",
        "ADR;TYPE=HOME:;;Rue des Fleurs 4;Lausanne;;1000;Suisse",
        "ADR;TYPE=WORK:;;Quai 2;Genève;;1200;Suisse",
        "BDAY:1990-05-12",
        "END:VCARD",
        "",
      ].join("\r\n"),
    ),
  });
  await page.getByRole("button", { name: "Import 1 contact", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("link", { name: /Camille Exemple/ }).click();
  const copies = page.getByRole("article").getByRole("button", { name: /^Copy/ });
  if (isMobile) {
    await expect(copies).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Edit phone numbers", exact: true }),
    ).toBeVisible();
    await expectEditOnTitleLine(page);
    return;
  }

  await expect(copies).toHaveCount(7);
  for (const width of [1024, 1279, 1280, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.evaluate(() => document.fonts.ready);
    const positions = await copies.evaluateAll((buttons) =>
      buttons.map((button) => button.getBoundingClientRect().x),
    );
    expect(Math.max(...positions) - Math.min(...positions)).toBeLessThan(1);
    if (width < 1280) {
      await expectEditOnTitleLine(page);
      continue;
    }
    for (const name of ["phone numbers", "addresses"]) {
      const edit = page.getByRole("button", { name: `Edit ${name}`, exact: true });
      const section = page.locator("section", { has: edit });
      const [pencil, copy] = [
        await edit.boundingBox(),
        await section.getByRole("button", { name: /^Copy/ }).first().boundingBox(),
      ];
      if (!pencil || !copy) throw new Error("Missing row action bounds");
      expect(Math.abs(pencil.y - copy.y)).toBeLessThan(1);
      expect(copy.x - pencil.x - pencil.width).toBeGreaterThanOrEqual(0);
      expect(copy.x - pencil.x - pencil.width).toBeLessThanOrEqual(8);
    }
  }
});
