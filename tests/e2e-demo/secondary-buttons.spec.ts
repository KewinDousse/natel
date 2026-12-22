import { expect, type Locator, test } from "@playwright/test";

const look = (control: Locator) =>
  control.evaluate((element) => {
    const style = getComputedStyle(element);
    return { fill: style.backgroundColor, border: Number.parseFloat(style.borderTopWidth) };
  });

test("fills Call in ink, and Edit, Text and Email in the same grey without a border", async ({
  page,
  isMobile,
}) => {
  await page.goto("./contacts/runeterra/p01");
  const call = page.getByRole("link", { name: "Call", exact: true });
  const edit = page.getByRole("button", { name: /^Edit( \(E\))?$/ }).filter({ visible: true });
  await expect(call).toBeVisible();
  await expect(edit).toHaveCount(1);
  const ground = (await look(page.locator(isMobile ? "body" : "aside"))).fill;
  const grey = await look(edit);
  expect(grey.border).toBe(0);
  expect(grey.fill).not.toBe(ground);
  expect(grey.fill).not.toBe((await look(call)).fill);
  for (const name of ["Text", "Email"]) {
    expect(await look(page.getByRole("link", { name, exact: true })), name).toEqual(grey);
  }
});
