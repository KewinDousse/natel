import { expect, test } from "@playwright/test";

test("lays out each setting by the width of the settings column", async ({ page, isMobile }) => {
  await page.goto("./settings");
  const label = page.locator('label[for="setting-phone-format"]');
  const select = page.getByRole("combobox", { name: "Phone format" });
  const chevron = select.locator("xpath=following-sibling::*");
  const hint = page.locator("#setting-phone-format-hint");
  await expect(select).toHaveAttribute("aria-describedby", "setting-phone-format-hint");
  for (const width of isMobile ? [320, 390] : [1024, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const [name, control, arrow, help] = await Promise.all([
      label.boundingBox(),
      select.boundingBox(),
      chevron.boundingBox(),
      hint.boundingBox(),
    ]);
    if (!name || !control || !arrow || !help) throw new Error("Missing setting bounds");
    const middle = control.y + control.height / 2;
    expect(Math.abs(arrow.y + arrow.height / 2 - middle)).toBeLessThan(1);
    expect(help.y).toBeGreaterThanOrEqual(name.y + name.height);
    if (width >= 1280) {
      expect(control.width).toBe(288);
      expect(help.x + help.width).toBeLessThanOrEqual(control.x);
      expect(Math.abs(name.y + name.height / 2 - middle)).toBeLessThan(1);
    } else {
      expect(control.y).toBeGreaterThanOrEqual(help.y + help.height);
      expect(Math.abs(control.x - name.x)).toBeLessThan(1);
    }
  }
});

for (const locale of ["fr", "en"]) {
  test(`shows every choice in full, ${locale}`, async ({ page, isMobile }) => {
    await page.addInitScript((value) => {
      localStorage.setItem("natel.preferences", JSON.stringify({ locale: value }));
    }, locale);
    await page.goto("./settings");
    const selects = page.locator('select[id^="setting-"]');
    await expect(selects).toHaveCount(7);
    // The browser names the countries: the longest names end with an ellipsis once chosen.
    const ownChoices = page.locator('select[id^="setting-"]:not(#setting-phone-country)');
    for (const width of isMobile ? [390] : [1024, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => document.fonts.ready);
      const cut = await ownChoices.evaluateAll((elements) =>
        elements.flatMap((element) => {
          const select = element as HTMLSelectElement;
          const style = getComputedStyle(select);
          const room =
            select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
          const context = document.createElement("canvas").getContext("2d");
          if (!context) throw new Error("Missing canvas context");
          context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
          return [...select.options]
            .map((option) => option.text)
            .filter((text) => context.measureText(text).width > room);
        }),
      );
      expect(cut).toEqual([]);
    }
  });
}

test("toggles the card dates from the label or the keyboard, switch on the right", async ({
  page,
}) => {
  await page.goto("./settings");
  const dates = page.getByRole("switch", { name: "Show creation and modification dates" });
  const label = page.locator('label[for="setting-card-dates"]');
  const [name, control] = await Promise.all([label.boundingBox(), dates.boundingBox()]);
  if (!name || !control) throw new Error("Missing switch bounds");
  expect(control.x).toBeGreaterThanOrEqual(name.x + name.width);
  await expect(dates).not.toBeChecked();
  await label.click();
  await expect(dates).toBeChecked();
  await dates.press("Space");
  await expect(dates).not.toBeChecked();
});
