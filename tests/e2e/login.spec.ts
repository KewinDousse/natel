import { expect, type Page, test } from "@playwright/test";
import { putCard, resetBook, vcard } from "./dav";
import { APP_URL, PASSWORD, USER } from "./env";
import { SESSION_ID } from "./session";

test.skip(({ isMobile }) => isMobile, "the markup doesn't depend on the viewport");

// What password managers key on to recognise a sign-in form and offer to fill
// or save it.
test("marks the sign-in form for password managers", async ({ page }) => {
  await page.goto("/");
  const form = page.locator("form").filter({ has: page.locator('input[type="password"]') });
  await expect(form).toHaveAttribute("method", "post");
  await expect(page.getByLabel("Username")).toHaveAttribute("name", "username");
  await expect(page.getByLabel("Username")).toHaveAttribute("autocomplete", "username");
  const password = page.getByLabel("Password", { exact: true });
  await expect(password).toHaveAttribute("name", "password");
  await expect(password).toHaveAttribute("autocomplete", "current-password");
});

async function signIn(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByLabel("Username").fill(USER);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("searchbox")).toBeVisible();
}

// Natel's session cookie is the only one: Baïkal opens a PHP session on
// every request, and its cookie would stay in the browser after the logout.
test("keeps only its own session cookie, out of page scripts' reach", async ({ page }) => {
  await signIn(page);
  const cookies = await page.context().cookies();
  expect(cookies.map((cookie) => cookie.name)).toEqual(["natel_session"]);
  expect(cookies[0]).toMatchObject({ httpOnly: true, sameSite: "Strict", path: "/" });
  // A cookie that lasts beyond the browser's session, so reopening it keeps the session.
  expect(cookies[0]?.expires).toBeGreaterThan(Date.now() / 1000 + 6 * 24 * 60 * 60);
  expect(await page.evaluate(() => document.cookie)).toBe("");
});

test("stays signed in across a reload", async ({ page }) => {
  await signIn(page);
  await page.reload();
  await expect(page.getByRole("searchbox")).toBeVisible();
  await expect(page).toHaveURL(/\/contacts/);
});

test("ends the session on sign-out", async ({ page }) => {
  await signIn(page);
  const token = (await page.context().cookies())[0]?.value;
  const { id } = await (await page.request.get("/session")).json();
  await page.goto("/logout");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  // Under load, Firefox has listed the cleared cookie for a moment after the
  // sign-in screen showed.
  await expect.poll(() => page.context().cookies()).toEqual([]);
  await page.reload();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  // The old cookie opens nothing on the server either.
  const response = await page.request.fetch("/dav/", {
    method: "PROPFIND",
    headers: { Depth: "0", Cookie: `natel_session=${token}`, [SESSION_ID]: id },
  });
  expect(response.status()).toBe(401);
});

test("refuses a sign-out naming no session or another one, and keeps the session", async ({
  page,
}) => {
  await signIn(page);
  const { id } = await (await page.request.get("/session")).json();
  for (const named of [{}, { [SESSION_ID]: `${id}x` }] as Record<string, string>[]) {
    const response = await page.request.delete("/session", {
      headers: { Origin: APP_URL, ...named },
    });
    expect(response.status()).toBe(401);
  }
  const still = await page.request.get("/session");
  expect(still.status()).toBe(200);
  expect(await still.json()).toMatchObject({ id });
});

// A reload would sign the user back in: a sign-out the server didn't see
// must not look done.
test("stays signed in when the sign-out doesn't reach the server", async ({ page }) => {
  await signIn(page);
  await page.route("**/session", (route) =>
    route.request().method() === "DELETE" ? route.abort() : route.continue(),
  );
  await page.getByRole("link", { name: "Settings" }).filter({ visible: true }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByText("Couldn’t sign out: check the connection and try again."),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/settings$/);
  await page.unroute("**/session");
  await page.reload();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
});

// The session can end while the app is open: elsewhere, or as the container
// restarts. The next write says so.
test("signs in again from the form once the session ended on the server, and saves it", async ({
  page,
}) => {
  // The save needs a book, which a fresh server has none of.
  await resetBook();
  await putCard("ada", vcard(["UID:ada", "FN:Ada Lovelace", "N:Lovelace;Ada;;;"]));
  await signIn(page);
  // The book is loaded before the session ends, so the page can offer "New contact".
  await expect(page.getByRole("link", { name: /Lovelace/ })).toBeVisible();
  const { id } = await (await page.request.get("/session")).json();
  const ended = await page.request.delete("/session", {
    headers: { Origin: APP_URL, [SESSION_ID]: id },
  });
  expect(ended.status()).toBe(204);
  await page.getByRole("link", { name: "New contact" }).filter({ visible: true }).click();
  await page.getByLabel("Last name", { exact: true }).fill("Hopper");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/^Your session has expired/)).toBeVisible();

  // The form stays open while another tab signs in, then saves.
  const opened = page.waitForEvent("popup");
  await page.getByRole("link", { name: "Sign in again" }).click();
  const tab = await opened;
  await expect(tab).toHaveURL(/\/login$/);
  await tab.getByLabel("Username").fill(USER);
  await tab.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await tab.getByRole("button", { name: "Sign in" }).click();
  await expect(tab.getByRole("link", { name: /Lovelace/ })).toBeVisible();
  await tab.close();
  await expect(page.getByLabel("Last name", { exact: true })).toHaveValue("Hopper");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Hopper" })).toBeAttached();
});

// A sign-in from another tab replaces the browser's session. This tab's
// next write is refused under its old session's id, then sent once more
// under the new one, since it is the same user's.
test("follows a new session of the same user opened in another tab", async ({ page }) => {
  await resetBook();
  await putCard("ada", vcard(["UID:ada", "FN:Ada Lovelace", "N:Lovelace;Ada;;;"]));
  await signIn(page);
  await expect(page.getByRole("link", { name: /Lovelace/ })).toBeVisible();
  const again = await page.request.post("/session", {
    headers: { Origin: APP_URL },
    data: { username: USER, password: PASSWORD },
  });
  expect(again.status()).toBe(200);
  const writes: number[] = [];
  page.on("response", (response) => {
    if (response.request().method() === "PUT") writes.push(response.status());
  });
  await page.evaluate(() => {
    (window as { notReloaded?: boolean }).notReloaded = true;
  });

  await page.getByRole("link", { name: "New contact" }).filter({ visible: true }).click();
  await page.getByLabel("Last name", { exact: true }).fill("Hopper");
  await page.getByRole("button", { name: "Save" }).click();

  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();
  expect(writes).toEqual([401, 201]);
  expect(await page.evaluate(() => (window as { notReloaded?: boolean }).notReloaded)).toBe(true);
});

// The e2e servers have one account: another user's session is answered here.
test("reloads on another user's session, unsaved edit dropped without a prompt", async ({
  page,
}) => {
  await resetBook();
  await signIn(page);
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.type());
    void dialog.dismiss();
  });
  // An empty book offers a second link in its place.
  await page.getByRole("link", { name: "New contact" }).filter({ visible: true }).first().click();
  await page.getByLabel("Last name", { exact: true }).fill("Hopper");
  const again = await page.request.post("/session", {
    headers: { Origin: APP_URL },
    data: { username: USER, password: PASSWORD },
  });
  const { id } = await again.json();
  // Only the tab's own check sees bob: the reloaded app reads the real session.
  // The route stays: in Firefox, one removed as the reload starts can stall it.
  let answered = false;
  await page.route("**/session", (route) => {
    if (answered) return route.fallback();
    answered = true;
    return route.fulfill({ json: { username: "bob", id } });
  });
  const reloaded = page.waitForEvent("framenavigated", (frame) => frame === page.mainFrame());

  await page.getByRole("button", { name: "Save" }).click();

  await reloaded;
  await expect(page).toHaveURL(/\/contacts$/);
  await expect(page.getByRole("searchbox")).toBeVisible();
  await expect(page.getByLabel("Last name", { exact: true })).toHaveCount(0);
  expect(dialogs).toEqual([]);
});

test("opens the page asked for once signed in", async ({ page }) => {
  await resetBook();
  await putCard("ada", vcard(["UID:ada", "FN:Ada Lovelace", "N:Lovelace;Ada;;;"]));
  await signIn(page);
  await page.getByRole("link", { name: /Lovelace/ }).click();
  await expect(page).toHaveURL(/\/contacts\/contacts\/ada$/);
  const contactUrl = page.url();
  await page.context().clearCookies();

  await page.reload();
  await expect(page).toHaveURL(/\/login\?redirect=/);
  await page.getByLabel("Username").fill(USER);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByRole("heading", { level: 1, name: /Lovelace/ })).toBeAttached();
  expect(page.url()).toBe(contactUrl);
});

// The thumb-index tabs are decoration: screen readers skip them, and at every
// desktop width they stay clear of the tagline and the wordmark.
test("runs the index tabs the panel's height, beside the tagline and wordmark", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.goto("/");
  const tabs = page.locator("aside ol");
  await expect(tabs.locator("li")).toHaveText([
    "A–B",
    "C–D",
    "E–G",
    "H–K",
    "L–M",
    "N–P",
    "Q–S",
    "T–V",
    "W–Z",
  ]);
  await expect(tabs).toHaveAttribute("aria-hidden", "true");
  const panel = page.locator("aside");
  const wordmark = panel.getByText("Natel", { exact: true });
  for (const [width, height] of [
    [1024, 640],
    [1024, 800],
    [1280, 800],
    [1440, 800],
    [1920, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    const box = await tabs.boundingBox();
    const panelBox = await panel.boundingBox();
    const tagline = await page.getByText("A directory for your contacts").boundingBox();
    if (!box || !panelBox || !tagline) throw new Error("not laid out");
    expect(box.y).toBe(panelBox.y);
    expect(box.height).toBe(panelBox.height);
    expect(tagline.x + tagline.width).toBeLessThanOrEqual(box.x);
    const glyphsRight = await wordmark.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getBoundingClientRect().right;
    });
    expect(glyphsRight).toBeLessThanOrEqual(box.x);
  }
});

test("draws a focused field's border in ink, with the mouse too", async ({ page }) => {
  await page.goto("/login");
  const field = page.getByLabel("Username");
  await field.click();
  const [border, ink] = await field.evaluate((el) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--ring)";
    document.body.append(probe);
    const colors = [getComputedStyle(el).borderTopColor, getComputedStyle(probe).color];
    probe.remove();
    return colors;
  });
  expect(border).toBe(ink);
});
