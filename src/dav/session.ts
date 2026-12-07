/**
 * Sign-in sessions, held by natel-session behind the same origin (ADR 032).
 *
 * The password goes out once, to open the session; natel-session checks it
 * against the CardDAV server and answers with an HttpOnly cookie that page
 * scripts never see. Every /dav request then carries that cookie.
 *
 * Each session also has an id that opens nothing (ADR 072). The app holds
 * the one it signed in with and names it on each /dav request and sign-out,
 * so a request never reaches a session another tab opened for someone else.
 *
 * Behind an SSO proxy, reading the browser's session opens one from the
 * proxy's header (ADR 071). Such a session is tied to its SSO user, which
 * counts as much as the username when telling whether a user changed.
 */
import { type DavAuth, type DavCredentials, DavError, SIGN_INS, type SignIn } from "./types";

function sessionUrl(): string {
  return new URL("/session", globalThis.location.href).href;
}

/**
 * Under the page's no-referrer policy, a browser may send `Origin: null` on
 * a POST or DELETE; this request's own policy lets it name the page.
 */
const SAME_ORIGIN = { mode: "same-origin", referrerPolicy: "same-origin" } as const;

/** The header naming the session a request is meant for. */
const SESSION_ID = "Natel-Session-Id";

interface HeldSession {
  username: string;
  id: string;
  /** The SSO user the session is tied to, null for none (ADR 071). */
  ssoUser: string | null;
  provider: DavAuth["provider"];
}

/** Whether two sessions are the same user's: the account and the SSO user both. */
function sameUser(a: HeldSession, b: HeldSession): boolean {
  return a.username === b.username && a.ssoUser === b.ssoUser;
}

function authOf(session: HeldSession): DavAuth {
  return session.provider
    ? { username: session.username, provider: session.provider }
    : { username: session.username };
}

/** The session this tab signed in with, in memory only. */
let held: HeldSession | null = null;
/** Set once the browser's session belongs to another user: nothing more is sent. */
let changed = false;
let onChange: (() => void) | null = null;
/** The read of the browser's session under way, and the session it follows from. */
let following: { sent: HeldSession; done: Promise<void> } | null = null;

/**
 * Call `listener` once the browser's session turns out to be another
 * user's. From then on no /dav request goes out, so the listener drops what
 * the tab loaded.
 */
export function onUserChange(listener: () => void): void {
  onChange = listener;
}

/** Status codes for a CardDAV server that can't be reached, at the proxy. */
const UNREACHABLE = new Set([502, 503, 504]);

/**
 * Open a session. Throws DavError AUTH when the server rejects the
 * credentials, NETWORK when it can't be reached.
 */
export async function openSession(credentials: DavCredentials): Promise<DavAuth> {
  let response: Response;
  try {
    response = await fetch(sessionUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(credentials),
      ...SAME_ORIGIN,
    });
  } catch (err) {
    throw new DavError("Session: network error opening it", "NETWORK", err);
  }
  if (!response.ok) {
    await discard(response);
    if (response.status === 401) {
      throw new DavError("CardDAV authentication failed: opening a session", "AUTH", response);
    }
    if (UNREACHABLE.has(response.status)) {
      throw new DavError(
        `Session: server unreachable (HTTP ${response.status})`,
        "NETWORK",
        response,
      );
    }
    throw new DavError(`Session: HTTP ${response.status} opening it`, "UNEXPECTED", response);
  }
  held = await readHeld(response);
  return authOf(held);
}

/**
 * The session this browser already has, or how to sign in without one. Behind
 * an SSO proxy, this read is what opens the session.
 */
export async function currentSession(): Promise<DavAuth | SignIn> {
  const read = await readSession();
  if (typeof read === "string") {
    held = null;
    return read;
  }
  held = read;
  return authOf(read);
}

async function readSession(): Promise<HeldSession | SignIn> {
  try {
    const response = await fetch(sessionUrl(), { ...SAME_ORIGIN, cache: "no-store" });
    if (!response.ok) return await readSignIn(response);
    return await readHeld(response);
  } catch {
    return "form";
  }
}

/** The form unless natel-session says otherwise, as Vite's dev server never does. */
async function readSignIn(response: Response): Promise<SignIn> {
  const body: unknown = await response.json().catch(() => null);
  if (typeof body !== "object" || body === null || !("signIn" in body)) return "form";
  return SIGN_INS.find((signIn) => signIn === body.signIn) ?? "form";
}

/**
 * End the session on the server. False when the server didn't confirm it:
 * the cookie is out of the app's reach, so the session is still open.
 */
export async function closeSession(): Promise<boolean> {
  try {
    const response = await sendAs((headers) =>
      fetch(sessionUrl(), { method: "DELETE", headers, ...SAME_ORIGIN }),
    );
    await discard(response);
    if (response.ok) held = null;
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Send a request naming the held session. A 401 can mean the browser's
 * session is no longer the one held: when it is another of the same user's,
 * the request is sent once more under it. A refused request applied
 * nothing and keeps its If-Match, so this is not a blind retry. When it is
 * another user's, the onUserChange listener runs and nothing more is sent.
 */
export async function sendAs(
  send: (headers: Headers) => Promise<Response>,
  base?: HeadersInit,
): Promise<Response> {
  const naming = (session: HeldSession | null) => {
    if (changed) throw new DavError("Session: another user signed in", "AUTH");
    const headers = new Headers(base);
    if (session) headers.set(SESSION_ID, session.id);
    return send(headers);
  };
  const sent = held;
  const response = await naming(sent);
  if (response.status !== 401 || sent === null) return response;
  await follow(sent);
  if (changed || held === null || held === sent || !sameUser(held, sent)) {
    return response;
  }
  await discard(response);
  return naming(held);
}

/**
 * Move the held session on from `sent` to the browser's current one, once
 * for all the requests refused together.
 */
async function follow(sent: HeldSession): Promise<void> {
  if (held !== sent) return;
  if (following?.sent !== sent) following = { sent, done: moveOn(sent) };
  await following.done;
}

async function moveOn(sent: HeldSession): Promise<void> {
  try {
    const live = await readSession();
    // A sign-in or sign-out meanwhile settled it already.
    if (held !== sent || typeof live === "string" || live.id === sent.id) return;
    if (sameUser(live, sent)) {
      held = live;
      return;
    }
    held = null;
    changed = true;
    onChange?.();
  } finally {
    if (following?.sent === sent) following = null;
  }
}

/** An unread body keeps the request open in the browser. */
async function discard(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => {});
}

async function readHeld(response: Response): Promise<HeldSession> {
  const body: unknown = await response.json();
  if (
    typeof body !== "object" ||
    body === null ||
    !("username" in body) ||
    typeof body.username !== "string" ||
    !("id" in body) ||
    typeof body.id !== "string"
  ) {
    throw new DavError("Session: unexpected answer", "UNEXPECTED");
  }
  const ssoUser = "ssoUser" in body && typeof body.ssoUser === "string" ? body.ssoUser : null;
  return { username: body.username, id: body.id, ssoUser, provider: readProvider(body) };
}

function readProvider(body: object): DavAuth["provider"] {
  if (!("provider" in body) || typeof body.provider !== "object" || body.provider === null) {
    return undefined;
  }
  const { provider } = body;
  const logoutUrl =
    "logoutUrl" in provider && typeof provider.logoutUrl === "string" ? provider.logoutUrl : null;
  return { logoutUrl };
}
