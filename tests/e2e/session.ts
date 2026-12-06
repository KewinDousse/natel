import { type APIRequestContext, expect } from "@playwright/test";
import { APP_URL, PASSWORD, USER } from "./env";

/** The header that names the session a request is for (ADR 072). */
export const SESSION_ID = "Natel-Session-Id";

/**
 * Opens a session with natel-session (ADR 032) from outside a browser and
 * returns what gets /dav requests through: the cookie, as `name=value`, and
 * the session's id.
 */
export async function openSession(
  origin: string,
  username: string,
  password: string,
): Promise<{ cookie: string; id: string }> {
  const response = await fetch(`${origin}/session`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  expect(response.status).toBe(200);
  const { id } = (await response.json()) as { id: string };
  const cookie = /^natel_session=[^;]+/.exec(response.headers.get("set-cookie") ?? "")?.[0];
  if (!cookie) throw new Error("No session cookie");
  return { cookie, id };
}

/**
 * Signs a request context in as the test user: its cookie jar keeps the
 * session. Returns the headers a /dav request adds to it.
 */
export async function signIn(request: APIRequestContext): Promise<Record<string, string>> {
  const response = await request.post("/session", {
    headers: { Origin: APP_URL },
    data: { username: USER, password: PASSWORD },
  });
  expect(response.status()).toBe(200);
  const { id } = (await response.json()) as { id: string };
  return { [SESSION_ID]: id };
}
