import { expect, type Page, test } from "@playwright/test";

/** The rail's box and its slots (letters and dots), measured in the viewport. */
function measure(page: Page) {
  return page.locator("#rail").evaluate((rail) => {
    const box = rail.getBoundingClientRect();
    const slots = [...rail.children].map((slot) => {
      const { top, bottom, height } = slot.getBoundingClientRect();
      return {
        top,
        bottom,
        height,
        letter: slot instanceof HTMLElement ? (slot.dataset.letter ?? null) : null,
        font: Number.parseFloat(getComputedStyle(slot).fontSize),
      };
    });
    return { top: box.top, bottom: box.bottom, height: box.height, slots };
  });
}

async function openDemo(page: Page) {
  // Phones first: from lg the first contact opens, and on a phone it would then hide the list.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./contacts/runeterra");
  await expect(page.locator("#rail a").first()).toBeVisible();
}

/** The letter of the first section showing below the list's toolbar. */
function letterAtTop(page: Page) {
  return page.evaluate(() => {
    const under = document.getElementById("list-toolbar")?.getBoundingClientRect().bottom ?? 0;
    const sections = [...document.querySelectorAll('[id^="g-"]')];
    const first = sections.find((each) => each.getBoundingClientRect().bottom > under + 28);
    return first?.id.slice(2) ?? "";
  });
}

test("spreads the A–Z rail over its height, from a phone to a large screen", async ({ page }) => {
  await openDemo(page);
  for (const [width, height] of [
    [390, 844],
    [1920, 1080],
    [2560, 1440],
  ] as const) {
    await page.setViewportSize({ width, height });
    const at = `${width}×${height}`;
    // The header's height, which places the rail on phones, is measured after the resize.
    await expect(async () => {
      const rail = await measure(page);
      expect(rail.slots, at).toHaveLength(27);
      const first = rail.slots[0];
      const last = rail.slots.at(-1);
      if (!first || !last) throw new Error("no letters on the rail");

      // On phones, up to 2rem a cell, the column centred beyond that; from lg, the whole edge.
      const phone = width < 1024;
      const cell = phone ? Math.min(32, rail.height / 27) : rail.height / 27;
      const maxFont = phone ? 16 : 14;
      for (const { height: h } of rail.slots) expect(Math.abs(h - cell), at).toBeLessThan(1);
      expect(Math.abs(first.top - rail.top - (rail.bottom - last.bottom)), at).toBeLessThan(1);
      expect(first.top, at).toBeGreaterThanOrEqual(rail.top - 0.5);
      expect(last.bottom, at).toBeLessThanOrEqual(rail.bottom + 0.5);
      // Letters fill most of their cell without overflowing it, up to a limit.
      for (const { font } of rail.slots) {
        expect(font, at).toBeLessThanOrEqual(Math.min(maxFont, cell));
        expect(font, at).toBeGreaterThanOrEqual(Math.min(maxFont, cell * 0.7));
      }
    }).toPass();
    if (width < 1024) continue;
    // The band runs along the whole height of the list, beside its scrollbar.
    const band = await page.locator("#rail").boundingBox();
    const list = await page.locator("#list").boundingBox();
    if (!band || !list) throw new Error("no rail beside the list");
    expect(band.width, at).toBe(32);
    expect(band.x, at).toBeCloseTo(list.x + list.width, 0);
    expect(band.y, at).toBeCloseTo(list.y, 0);
    expect(band.height, at).toBeCloseTo(list.height, 0);
  }
});

test("collapses the A–Z rail on short screens, and a finger still reaches every letter", async ({
  page,
  isMobile,
}) => {
  await openDemo(page);
  for (const [width, height] of [
    [844, 390],
    [568, 320],
    [1280, 360],
  ] as const) {
    await page.setViewportSize({ width, height });
    const at = `${width}×${height}`;
    await expect(async () => {
      const rail = await measure(page);
      expect(rail.slots.length, at).toBeLessThan(27);
      expect(rail.slots[0]?.letter, at).toBe("A");
      expect(rail.slots.at(-1)?.letter, at).toBe("#");
      for (const [i, slot] of rail.slots.entries()) {
        // A letter, then a dot, then a letter…
        expect(slot.letter === null, at).toBe(i % 2 === 1);
        if (slot.letter !== null) expect(slot.font, at).toBeGreaterThanOrEqual(11);
        expect(slot.top, at).toBeGreaterThanOrEqual(rail.top - 0.5);
        expect(slot.bottom, at).toBeLessThanOrEqual(rail.bottom + 0.5);
        expect(slot.bottom - slot.top, at).toBeGreaterThanOrEqual(15);
      }
    }).toPass();

    if (!isMobile || width >= 1024) continue;
    const rail = await measure(page);
    const top = rail.slots[0]?.top ?? 0;
    const bottom = rail.slots.at(-1)?.bottom ?? 0;
    const x = (await page.locator("#rail").boundingBox())?.x ?? 0;
    const touch = await page.context().newCDPSession(page);
    const send = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) =>
      touch.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: y === undefined ? [] : [{ x: x + 10, y }],
      });
    const groups = await page
      .locator('[id^="g-"]')
      .evaluateAll((sections) => sections.map((section) => section.id.slice(2)));
    const toolbarBottom = () =>
      page.evaluate(
        () => document.getElementById("list-toolbar")?.getBoundingClientRect().bottom ?? 0,
      );
    const groupTop = (letter: string) =>
      page.evaluate((l) => document.getElementById(`g-${l}`)?.getBoundingClientRect().top, letter);

    const landsOn = async (letter: string, y: number) => {
      await send("touchStart", y);
      await send("touchEnd");
      const under = await toolbarBottom();
      await expect
        .poll(() => groupTop(letter), `${letter} at ${at}`)
        .toBeGreaterThanOrEqual(under - 1);
      // Under the list toolbar, unless the page is scrolled to its end.
      await expect
        .poll(
          async () =>
            ((await groupTop(letter)) ?? Number.POSITIVE_INFINITY) < under + 8 ||
            page.evaluate(
              () =>
                window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1,
            ),
          `${letter} at ${at}`,
        )
        .toBe(true);
    };

    // A tap on a shown letter lands on that letter.
    for (const slot of rail.slots) {
      if (slot.letter && groups.includes(slot.letter)) {
        await landsOn(slot.letter, (slot.top + slot.bottom) / 2);
      }
    }

    // A dot stands for the letters it hides, spread over its height.
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ#";
    const hidden = rail.slots.flatMap((slot, i) => {
      const before = letters.indexOf(rail.slots[i - 1]?.letter ?? "");
      const after = letters.indexOf(rail.slots[i + 1]?.letter ?? "");
      if (slot.letter !== null || before < 0) return [];
      return [...letters.slice(before + 1, after)].flatMap((letter, k, all) =>
        groups.includes(letter)
          ? [{ letter, y: slot.top + ((k + 0.5) * (slot.bottom - slot.top)) / all.length }]
          : [],
      );
    });
    if (hidden.length === 0) throw new Error(`no hidden group at ${at}`);
    for (const { letter, y } of hidden) await landsOn(letter, y);

    await send("touchStart", top + 2);
    // At the bottom, the last group comes into view.
    await send("touchMove", bottom - 1);
    await send("touchEnd");
    const lastGroup = groups.at(-1);
    if (!lastGroup) throw new Error("no group in the demo");
    await expect(page.locator(`[id="g-${lastGroup}"]`), at).toBeInViewport();

    // After a slide, the keyboard still follows a letter's link. At 568×320
    // the demo has no group under a shown letter, so the rail has no link.
    const links = page.locator("#rail a");
    if ((await links.count()) > 0) {
      const linked = (await links.first().getAttribute("data-letter")) ?? "";
      await links.first().focus();
      await page.keyboard.press("Enter");
      await expect(page, at).toHaveURL(new RegExp(`#g-${linked}$`));
    }
    await page.evaluate(() => window.scrollTo(0, 0));
  }
});

test("marks the letter at the top of the list, and the one jumped to", async ({
  page,
  isMobile,
}) => {
  await openDemo(page);
  if (!isMobile) await page.setViewportSize({ width: 1280, height: 720 });
  const current = page.locator('#rail [aria-current="location"]');
  const letters = await page
    .locator('[id^="g-"]')
    .evaluateAll((sections) => sections.map((section) => section.id.slice(2)));
  const [first, second, third] = letters;
  const last = letters.at(-1);
  if (!first || !second || !third || !last) throw new Error("not enough groups in the demo");
  await expect(current).toHaveText(first);
  if (isMobile) {
    const box = await current.boundingBox();
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBe(page.viewportSize()?.width);
  }

  // The page scrolls on phones, the list's pane from lg.
  await page.evaluate((letter) => {
    document.getElementById(`g-${letter}`)?.scrollIntoView();
  }, third);
  await expect(current).toHaveText(third);
  // A sliver of the section above doesn't take the mark, a whole row does.
  const scrollBack = (pixels: number) =>
    page.evaluate((by) => {
      document.getElementById("list")?.scrollBy(0, -by);
      window.scrollBy(0, -by);
    }, pixels);
  await scrollBack(10);
  await expect(current).toHaveText(third);
  await scrollBack(50);
  await expect(current).toHaveText(second);

  // The last section can't reach the top of the list, yet its letter stays marked.
  const link = page.locator(`#rail [data-letter="${last}"]`);
  if (isMobile) await link.tap();
  else await link.click();
  await expect(page.locator(`[id="g-${last}"]`)).toBeInViewport();
  await expect(current).toHaveText(last);

  // Opening a contact keeps it on desktop. On phones, which hide the list
  // meanwhile, the letter at the top is marked on the way back.
  await page.locator(`[id="g-${last}"] a`).last().click();
  await expect(page).toHaveURL(/contacts\/runeterra\/./);
  if (isMobile) {
    await expect(page.locator("#rail")).toBeHidden();
    await page.goBack();
    await expect(page.locator(`[id="g-${last}"]`)).toBeInViewport();
    await expect(current).toHaveText(await letterAtTop(page));
  } else {
    await expect(current).toHaveText(last);
  }
  // A shorter list doesn't keep it.
  await page.getByRole("button", { name: /^Filter by group/ }).click();
  await page.getByRole("menuitemradio").nth(1).click();
  await expect(current).not.toHaveText(last);
  await page.getByRole("button", { name: /^Filter by group/ }).click();
  await page.getByRole("menuitemradio").first().click();

  await page.evaluate(() => {
    document.getElementById("list")?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  });
  await expect(current).toHaveText(first);
});

test("marks the dot that hides the current letter on a short screen", async ({ page }) => {
  await openDemo(page);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.evaluate(() => document.getElementById("g-L")?.scrollIntoView());
  const marked = page.locator("#rail > .bg-selection");
  await expect(marked).toHaveText("•");
  // The dot between J and N.
  await expect(marked.locator("xpath=preceding-sibling::*[1]")).toHaveText("J");
});

test.describe("with a browser in Swedish", () => {
  test.use({ locale: "sv-SE" });

  test("adds the letters of other alphabets, and jumps to them", async ({ page }) => {
    await openDemo(page);
    const names = ["Åsa", "Öda", "Борис", "Анна", "김민준", "東京"];
    await page.locator('input[type="file"][accept*="vcf"]').setInputFiles({
      name: "alphabets.vcf",
      mimeType: "text/vcard",
      buffer: Buffer.from(
        names
          .map((name) => `BEGIN:VCARD\r\nVERSION:3.0\r\nUID:${name}\r\nFN:${name}\r\nEND:VCARD\r\n`)
          .join(""),
      ),
    });
    await page.getByRole("button", { name: "Import 6 contacts" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();

    const shown = await page.locator("#rail [data-letter]").allTextContents();
    expect(shown.join("")).toBe("ABCDEFGHIJKLMNOPQRSTUVWXYZÅÖАБㄱ#");

    await page.locator('#rail [data-letter="А"]').press("Enter");
    await expect(page.getByRole("link", { name: "Анна" })).toBeInViewport();
    await expect(page.locator('#rail [aria-current="location"]')).toHaveText("А");
  });
});
