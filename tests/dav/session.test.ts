// @vitest-environment jsdom
/**
 * Tests for src/dav/session.ts — the calls to natel-session's /session,
 * with fetch mocked.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { closeSession, currentSession, openSession } from "@/dav/session";

const CREDENTIALS = { username: "alice", password: "secret" };

function mockFetch(response: Response | Error) {
  const fetch = vi.fn(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("openSession", () => {
  it("posts the credentials as JSON to the app's own /session", async () => {
    const fetch = mockFetch(json({ username: "alice", id: "id-1" }));

    expect(await openSession(CREDENTIALS)).toEqual({ username: "alice" });

    expect(fetch).toHaveBeenCalledWith("http://localhost:3000/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(CREDENTIALS),
      mode: "same-origin",
      referrerPolicy: "same-origin",
    });
  });

  it.each([
    [401, "AUTH"],
    [502, "NETWORK"],
    [503, "NETWORK"],
    [504, "NETWORK"],
    [403, "UNEXPECTED"],
    [429, "UNEXPECTED"],
    [500, "UNEXPECTED"],
  ])("maps HTTP %i to %s", async (status, code) => {
    mockFetch(new Response(null, { status }));
    await expect(openSession(CREDENTIALS)).rejects.toMatchObject({ code });
  });

  it("reports a failed request as a network error", async () => {
    mockFetch(new TypeError("Load failed"));
    await expect(openSession(CREDENTIALS)).rejects.toMatchObject({ code: "NETWORK" });
  });

  it.each([{}, { username: "alice" }, { id: "id-1" }])(
    "refuses an answer without a username and an id: %j",
    async (body) => {
      mockFetch(json(body));
      await expect(openSession(CREDENTIALS)).rejects.toMatchObject({ code: "UNEXPECTED" });
    },
  );
});

describe("currentSession", () => {
  it("returns the signed-in user", async () => {
    mockFetch(json({ username: "alice", id: "id-1" }));
    expect(await currentSession()).toEqual({ username: "alice" });
  });

  it("returns null without a session, or when the request fails", async () => {
    mockFetch(new Response(null, { status: 401 }));
    expect(await currentSession()).toBeNull();
    mockFetch(new TypeError("Load failed"));
    expect(await currentSession()).toBeNull();
  });
});

describe("closeSession", () => {
  it("deletes the session it holds", async () => {
    mockFetch(json({ username: "alice", id: "id-1" }));
    await currentSession();
    const fetch = mockFetch(new Response(null, { status: 204 }));
    expect(await closeSession()).toBe(true);
    expect(fetch).toHaveBeenCalledWith("http://localhost:3000/session", {
      method: "DELETE",
      headers: new Headers({ "Natel-Session-Id": "id-1" }),
      mode: "same-origin",
      referrerPolicy: "same-origin",
    });
  });

  it("sends no id when it holds no session", async () => {
    mockFetch(new Response(null, { status: 401 }));
    await currentSession();
    const fetch = mockFetch(new Response(null, { status: 204 }));
    expect(await closeSession()).toBe(true);
    expect(fetch).toHaveBeenCalledWith(
      "http://localhost:3000/session",
      expect.objectContaining({ headers: new Headers() }),
    );
  });

  it("says when the server didn't confirm it", async () => {
    mockFetch(new TypeError("Load failed"));
    expect(await closeSession()).toBe(false);
    mockFetch(new Response(null, { status: 502 }));
    expect(await closeSession()).toBe(false);
  });
});

describe("sendAs", () => {
  // Each test starts from a fresh module: a change of user is for good.
  async function signedIn(id = "id-1") {
    vi.resetModules();
    const session = await import("@/dav/session");
    mockFetch(json({ username: "alice", id }));
    await session.currentSession();
    return session;
  }

  /** A server whose live session is `live`, refusing every other id. */
  function server(live: { username: string; id: string } | null) {
    const sent: (string | null)[] = [];
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/session")) {
        return live ? json(live) : new Response(null, { status: 401 });
      }
      const id = new Headers(init?.headers).get("Natel-Session-Id");
      sent.push(id);
      return new Response(null, { status: live && id === live.id ? 207 : 401 });
    });
    vi.stubGlobal("fetch", fetch);
    return { fetch, sent };
  }

  const send = (headers: Headers) => fetch("http://localhost:3000/dav/x", { headers });

  it("names the held session and keeps the caller's headers", async () => {
    const { sendAs } = await signedIn();
    const { fetch } = server({ username: "alice", id: "id-1" });

    const response = await sendAs(send, { Depth: "1" });

    expect(response.status).toBe(207);
    const headers = new Headers(fetch.mock.calls[0]?.[1]?.headers);
    expect([headers.get("Natel-Session-Id"), headers.get("Depth")]).toEqual(["id-1", "1"]);
  });

  it("sends a refused request once more under the same user's new session", async () => {
    const { sendAs } = await signedIn();
    const { sent } = server({ username: "alice", id: "id-2" });

    expect((await sendAs(send)).status).toBe(207);
    expect(sent).toEqual(["id-1", "id-2"]);
  });

  it("follows the browser's session once for requests refused together", async () => {
    const { sendAs } = await signedIn();
    const { fetch } = server({ username: "alice", id: "id-2" });

    await Promise.all([sendAs(send), sendAs(send), sendAs(send)]);

    expect(fetch.mock.calls.filter(([url]) => url.endsWith("/session"))).toHaveLength(1);
  });

  it("sends a request refused after another one moved on at once under the new session", async () => {
    const { sendAs } = await signedIn();
    const { fetch, sent } = server({ username: "alice", id: "id-2" });
    let refuse: (response: Response) => void = () => {};
    fetch.mockImplementationOnce(() => new Promise((resolve) => (refuse = resolve)));

    const slow = sendAs(send);
    expect((await sendAs(send)).status).toBe(207);
    refuse(new Response(null, { status: 401 }));

    expect((await slow).status).toBe(207);
    expect(fetch.mock.calls.filter(([url]) => url.endsWith("/session"))).toHaveLength(1);
    expect(sent).toEqual(["id-1", "id-2", "id-2"]);
  });

  it("reads the browser's session again for a session this tab opened meanwhile", async () => {
    const { sendAs, openSession } = await signedIn();
    let answer: (response: Response) => void = () => {};
    const stale = vi.fn(async (url: string) =>
      url.endsWith("/session")
        ? new Promise<Response>((resolve) => (answer = resolve))
        : new Response(null, { status: 401 }),
    );
    vi.stubGlobal("fetch", stale);
    const old = sendAs(send);
    await vi.waitFor(() => expect(stale).toHaveBeenCalledTimes(2));
    mockFetch(json({ username: "alice", id: "id-3" }));
    await openSession({ username: "alice", password: "secret" });
    const { sent } = server({ username: "alice", id: "id-4" });

    expect((await sendAs(send)).status).toBe(207);
    expect(sent).toEqual(["id-3", "id-4"]);
    answer(json({ username: "alice", id: "id-2" }));
    expect((await old).status).toBe(207);
  });

  it("returns the 401 when the new session refuses it too", async () => {
    const { sendAs } = await signedIn();
    const { fetch, sent } = server({ username: "alice", id: "id-2" });
    fetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/session")) return json({ username: "alice", id: "id-2" });
      sent.push(new Headers(init?.headers).get("Natel-Session-Id"));
      return new Response(null, { status: 401 });
    });

    expect((await sendAs(send)).status).toBe(401);
    expect(sent).toEqual(["id-1", "id-2"]);
  });

  it("sends nothing more under a session this tab opened for another user meanwhile", async () => {
    const { sendAs, openSession } = await signedIn();
    let refuse: (response: Response) => void = () => {};
    mockFetch(new Response()).mockImplementationOnce(
      () => new Promise((resolve) => (refuse = resolve)),
    );

    const slow = sendAs(send);
    mockFetch(json({ username: "bob", id: "id-3" }));
    await openSession({ username: "bob", password: "secret" });
    const { sent } = server({ username: "alice", id: "id-2" });
    refuse(new Response(null, { status: 401 }));

    expect((await slow).status).toBe(401);
    expect(sent).toEqual([]);
  });

  it("returns the 401 when the browser has no session left", async () => {
    const { sendAs } = await signedIn();
    const { sent } = server(null);

    expect((await sendAs(send)).status).toBe(401);
    expect(sent).toEqual(["id-1"]);
  });

  it("returns a 401 its own session got", async () => {
    const { sendAs } = await signedIn();
    const fetch = mockFetch(json({ username: "alice", id: "id-1" }));
    fetch.mockResolvedValueOnce(new Response(null, { status: 401 }));

    expect((await sendAs(send)).status).toBe(401);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("stops at another user's session and tells the listener", async () => {
    const { sendAs, onUserChange, closeSession } = await signedIn();
    const listener = vi.fn();
    onUserChange(listener);
    const { sent } = server({ username: "bob", id: "id-2" });

    expect((await sendAs(send)).status).toBe(401);
    expect(listener).toHaveBeenCalledOnce();
    await expect(sendAs(send)).rejects.toMatchObject({ code: "AUTH" });
    expect(sent).toEqual(["id-1"]);
    // This tab's session is gone already: signing out leaves bob's alone.
    expect(await closeSession()).toBe(false);
  });
});
