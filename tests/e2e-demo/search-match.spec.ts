import { expect, type Page, test } from "@playwright/test";

async function importCard(page: Page, lines: string[]) {
  const card = ["BEGIN:VCARD", "VERSION:3.0", ...lines, "END:VCARD", ""].join("\r\n");
  await page.goto("./contacts/runeterra");
  await page.locator('input[type="file"][accept*="vcf"]').setInputFiles({
    name: "contact.vcf",
    mimeType: "text/vcard",
    buffer: Buffer.from(card),
  });
  await page.getByRole("button", { name: "Import 1 contact", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
}

test("shows under the name what the search found, when the row does not", async ({
  page,
  isMobile,
}) => {
  await importCard(page, [
    "UID:match",
    "FN:Zoe Bee",
    "N:Bee;Zoe;;;",
    "ORG:Fondation intercantonale pour la sauvegarde du patrimoine architectural",
    "TEL;TYPE=CELL:+41790001111",
  ]);
  const row = page.locator('a[data-contact-id="match"]');
  const search = page.getByRole("searchbox");
  await search.fill("zoe");
  await expect(row.locator("mark")).toHaveText("Zoe");
  await expect(row).not.toContainText("patrimoine");
  const plain = await row.boundingBox();
  const imageOffset = async () => {
    const [image, box] = [
      await row.locator(":scope > span").nth(1).boundingBox(),
      await row.boundingBox(),
    ];
    if (!image || !box) throw new Error("Missing image bounds");
    return image.y - box.y;
  };
  const plainImage = await imageOffset();

  await search.fill("patrimoine");
  const match = row.locator("mark");
  await expect(match).toHaveText("patrimoine");
  await expect(row).toContainText("+41 79 000 11 11");
  const found = await row.boundingBox();
  const name = await row.locator("span[title='Zoe Bee']").boundingBox();
  const mark = await match.boundingBox();
  const line = await match.locator("xpath=../..").boundingBox();
  if (!plain || !found || !name || !mark || !line) throw new Error("Missing row bounds");
  expect(mark.y).toBeGreaterThanOrEqual(name.y + name.height - 1);
  expect(mark.x + mark.width).toBeLessThanOrEqual(line.x + line.width);
  if (!isMobile) expect(found.height).toBe(plain.height);

  // The section's letter doesn't move with the row's height, so the image must not either.
  expect(Math.abs((await imageOffset()) - plainImage)).toBeLessThanOrEqual(1);

  // A match at the very start gives the same row.
  await search.fill("fondation");
  await expect(match).toHaveText("Fondation");
  expect((await row.boundingBox())?.height).toBe(found.height);
});

const isCut = (element: Element) => element.scrollWidth > element.clientWidth;

for (const [place, email] of [
  ["under the name", ["EMAIL:zoe.bee.administration@communes-du-nord.example"]],
  ["on the right", []],
] as const) {
  test(`cuts a long value around its match ${place}`, async ({ page, isMobile }) => {
    await page.setViewportSize({ width: isMobile ? 320 : 1024, height: 700 });
    await importCard(page, [
      "UID:narrow",
      "FN:Zoe Bee",
      "N:Bee;Zoe;;;",
      "ORG:Association romande pour la sauvegarde intercantonale du patrimoine",
      ...email,
    ]);
    await page.getByRole("searchbox").fill("intercantonale");
    const match = page.locator('a[data-contact-id="narrow"] mark');
    await expect(match).toHaveText("intercantonale");
    const mark = await match.boundingBox();
    const line = await match.locator("xpath=../..").boundingBox();
    if (!mark || !line) throw new Error("Missing row bounds");
    expect(mark.x + mark.width).toBeLessThanOrEqual(line.x + line.width);
    expect(await match.locator("xpath=..").evaluate(isCut)).toBe(false);
    expect(await match.locator("xpath=../preceding-sibling::span").evaluate(isCut)).toBe(true);
  });
}

test("shows a value whole when it fits", async ({ page }) => {
  await importCard(page, [
    "UID:fits",
    "FN:Zoe Bee",
    "N:Bee;Zoe;;;",
    "TEL;TYPE=CELL:+41790001111",
    "EMAIL:zoe.anderson@galerie.example",
  ]);
  await page.getByRole("searchbox").fill("galerie");
  const match = page.locator('a[data-contact-id="fits"] mark');
  await expect(match).toHaveText("galerie");
  for (const part of await match.locator("xpath=../../*").all()) {
    expect(await part.evaluate(isCut)).toBe(false);
  }
});

test("never cuts a short start without an ellipsis", async ({ page, isMobile }) => {
  await page.setViewportSize({ width: isMobile ? 320 : 1024, height: 700 });
  await importCard(page, [
    "UID:short",
    "FN:Zoe Bee",
    "N:Bee;Zoe;;;",
    "EMAIL:z.galerie@communes-du-nord-et-du-lac.example",
  ]);
  await page.getByRole("searchbox").fill("galerie");
  const match = page.locator('a[data-contact-id="short"] mark');
  await expect(match).toHaveText("galerie");
  const [start, , end] = await match.locator("xpath=../../*").all();
  if (!start || !end) throw new Error("Missing parts");
  expect(await start.evaluate(isCut)).toBe(false);
  expect(await end.evaluate(isCut)).toBe(true);
});

test("ends a match longer than its line with an ellipsis", async ({ page, isMobile }) => {
  await page.setViewportSize({ width: isMobile ? 320 : 1024, height: 700 });
  const email = "zoe.bee.administration@communes-du-nord.example";
  await importCard(page, ["UID:long", "FN:Zoe Bee", "N:Bee;Zoe;;;", `EMAIL:${email}`]);
  await page.getByRole("searchbox").fill(email);
  const match = page.locator('a[data-contact-id="long"] mark');
  await expect(match).toHaveText(email);
  const box = match.locator("xpath=..");
  expect(await box.evaluate(isCut)).toBe(true);
  await expect(box).toHaveCSS("text-overflow", "ellipsis");
});
