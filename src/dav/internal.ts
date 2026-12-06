/**
 * Internal tsdav adapter.
 *
 * The ONLY file in src/dav/ that imports tsdav. Exports a `createDavSession`
 * function that returns a minimal typed interface over tsdav client operations.
 *
 * Two test seams exist:
 * - tests/dav/dav.test.ts mocks this module (`@/dav/internal`) to exercise the
 *   public API in index.ts.
 * - tests/dav/internal.test.ts mocks tsdav itself (`createDAVClient`) to pin
 *   the exact wire shapes (props, depth, headers, body) sent to tsdav.
 */

import type { DAVResponse } from "tsdav";
import { createDAVClient } from "tsdav";
import { mapDavError, wrap } from "./errors";
import {
  assertProxyHref,
  deriveBookUrl,
  fromServerHref,
  proxyRoot,
  toServerPath,
} from "./proxy-hrefs";
import { sendAs } from "./session";
import type { DavAuth, DavContactDetail } from "./types";
import { DavError } from "./types";

export { absolutizeHref } from "./proxy-hrefs";

type DAVClient = Awaited<ReturnType<typeof createDAVClient>>;

// ---------------------------------------------------------------------------
// Props for tsdav calls (ElementCompact inner maps)
//
// tsdav's propfind() wraps the props object inside
//   { propfind: { _attributes: ..., prop: <props> } }
// and addressBookMultiGet() wraps it inside
//   { "addressbook-multiget": { _attributes: ..., "d:prop": <props>, "d:href": <objectUrls> } }
// So we only pass the inner prop map — NOT a full xml-js body.
// Evidence: tsdav@2.3.1 `propfind` (src/request.ts) and `addressBookMultiGet`
// (src/addressBook.ts).
// ---------------------------------------------------------------------------

/** Props for PROPFIND listing members (getetag + resourcetype). */
const PROPFIND_MEMBER_PROPS = {
  "d:getetag": {},
  "d:resourcetype": {},
};

/** Props for addressbook-multiget (getetag + address-data). */
const MULTIGET_PROPS = {
  "d:getetag": {},
  "card:address-data": {},
};

// ---------------------------------------------------------------------------
// Response parsing helpers
//
// tsdav parses XML with elementNameFn:
//   (name) => camelCase(name.replace(/^.+:/, ""))
// so "d:getetag" → "getetag", "card:address-data" → "addressData".
// Evidence: tsdav@2.3.1 `davRequest` (src/request.ts).
// ---------------------------------------------------------------------------

/** Extract ETag from a DAVResponse props map. */
function extractEtag(response: DAVResponse): string | undefined {
  const etagProp = response.props?.getetag;
  if (etagProp == null) return undefined;
  if (typeof etagProp === "object") {
    // xml-js compact mode can wrap text in _text / _cdata; a neither case has
    // no ETag value we can trust.
    const inner = etagProp as Record<string, unknown>;
    const cdata = inner._cdata;
    if (cdata != null) {
      const val = String(cdata);
      return val.length > 0 ? val : undefined;
    }
    const text = inner._text;
    if (text != null) {
      const val = String(text);
      return val.length > 0 ? val : undefined;
    }
    return undefined;
  }
  const val = String(etagProp);
  return val.length > 0 ? val : undefined;
}

/**
 * Extract address-data from a DAVResponse props map.
 *
 * tsdav reads this as:
 *   res.props?.addressData?._cdata ?? res.props?.addressData
 * Evidence: tsdav@2.3.1 `fetchVCards` / `smartCollectionSync` (src/addressBook.ts,
 * src/collection.ts).
 */
function extractAddressData(response: DAVResponse): string | undefined {
  const dataProp = response.props?.addressData;
  if (dataProp == null) return undefined;
  if (typeof dataProp === "object" && "_cdata" in dataProp) {
    return String((dataProp as Record<string, unknown>)._cdata);
  }
  if (typeof dataProp !== "object") return String(dataProp);
  return undefined;
}

/** Extract DAV:displayname, returning `fallback` when missing or empty. */
function extractDisplayName(response: DAVResponse, fallback: string): string {
  const prop = response.props?.displayname;
  const dn = typeof prop === "object" && prop !== null ? prop._cdata : prop;
  if (typeof dn === "string" && dn.length > 0) return dn;
  return fallback;
}

/**
 * Read the `href` children of a property such as addressbook-home-set. tsdav
 * gives one href as a string and several as an array.
 */
function extractHrefsProp(prop: unknown): string[] {
  if (typeof prop !== "object" || prop === null) return [];
  const href = (prop as Record<string, unknown>).href;
  const hrefs = Array.isArray(href) ? href : [href];
  return hrefs.filter((h): h is string => typeof h === "string" && h.length > 0);
}

/**
 * Predicate that filters a PROPFIND response array to keep only individual
 * member (vCard) entries, excluding the collection itself and non-ok entries.
 *
 * tsdav checks resourcetype by Object.keys: a collection has keys
 * (e.g. { collection: '', addressbook: '' }), a member has none.
 * Evidence: tsdav@2.3.1 `fetchAddressBooks` (src/addressBook.ts).
 */
export function isMemberResponse(response: DAVResponse): boolean {
  if (!response.ok) return false;
  const rt = response.props?.resourcetype;
  // Has resourcetype with at least one key = a collection, skip it
  if (rt && typeof rt === "object" && Object.keys(rt).length > 0) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Write responses
//
// tsdav's PUT/DELETE helpers (createVCard, updateVCard, deleteVCard) build
// the conditional headers from a vCard object, so the exact If-Match /
// If-None-Match values could not be pinned from outside. We therefore go
// through client.davRequest directly with explicit headers. davRequest only
// returns { href, ok, status, statusText, raw }, without response headers,
// so the PUT goes through a fetch that keeps its ETag (ARCHITECTURE.md
// §Write path).
// Evidence: tsdav@2.4.0 `davRequest` (src/request.ts) returns parsed
// response objects without headers for non-XML bodies; the client's
// `davRequest` (src/client.ts) hands its `fetch` through `requestDefaults`
// and `authFetch`, which keep it as is for a "Custom" auth method.
// ---------------------------------------------------------------------------

/**
 * Throw the right DavError for a non-ok response.
 *
 * 412 → CONFLICT (the caller decides the conflict UX: it is the queries layer
 * that re-fetches the server version). 401/403 → AUTH, 404 → NOT_FOUND.
 */
function assertOk(
  response: DAVResponse | undefined,
  context: string,
): asserts response is DAVResponse {
  if (!response) {
    throw new DavError(
      `CardDAV unexpected error: ${context} — no response from server`,
      "UNEXPECTED",
    );
  }
  if (response.ok) return;
  if (response.status === 412) {
    throw new DavError(
      `CardDAV conflict: ${context} — resource changed on server`,
      "CONFLICT",
      response,
    );
  }
  if (response.status === 401 || response.status === 403) {
    throw new DavError(`CardDAV authentication failed: ${context}`, "AUTH", response);
  }
  if (response.status === 404) {
    throw new DavError(`CardDAV resource not found: ${context}`, "NOT_FOUND", response);
  }
  throw new DavError(
    `CardDAV unexpected error: ${context} — HTTP ${response.status}`,
    "UNEXPECTED",
    response,
  );
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** A body past which a proxy's default request limit is likely (a stock nginx stops at 1 MB). */
const LARGE_BODY_BYTES = 1024 * 1024;

/** RFC 9110 entity-tag syntax, strong only: If-Match uses strong comparison. */
function isStrongEtag(etag: string): boolean {
  return /^"[\x21\x23-\x7e\x80-\xff]*"$/.test(etag);
}

/** If-Match must identify one version, never merely an existing resource. */
function assertWriteEtag(etag: string, href: string): void {
  if (!etag) {
    throw new DavError(`Cannot write ${href}: missing or empty ETag`, "UNEXPECTED");
  }
  if (!isStrongEtag(etag)) {
    throw new DavError(`Cannot write ${href}: invalid strong ETag`, "UNEXPECTED");
  }
}

/** How long a request waits for the server's answer to start (ADR 034). */
const ANSWER_TIMEOUT_MS = 60_000;

/**
 * fetch for every DAV request: it names the session (ADR 072) and rejects
 * with TIMEOUT when no answer starts in time.
 */
const timedFetch: typeof fetch = (input, init) =>
  sendAs((headers) => answerInTime(input, { ...init, headers }), init?.headers);

async function answerInTime(input: RequestInfo | URL, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ANSWER_TIMEOUT_MS);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (err) {
    if (!controller.signal.aborted) throw err;
    throw new DavError(
      `CardDAV server didn't answer within ${ANSWER_TIMEOUT_MS / 1000} s`,
      "TIMEOUT",
      err,
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * PUT a card. Resolves to the response's ETag when it is strong: a server
 * sends one only when it stored the body as sent (RFC 6352 §6.3.2.3), so it
 * names the version this PUT made and no later one.
 *
 * A proxy often answers a body over its limit by closing the connection
 * rather than with a 413, so a network failure on a large card reads as
 * MAYBE_TOO_LARGE (ADR 023).
 */
async function putCard(
  client: DAVClient,
  href: string,
  vcardText: string,
  condition: Record<string, string>,
  context: string,
): Promise<string | undefined> {
  const answer: { etag: string | null } = { etag: null };
  // Replaces the client's fetch for this request, so it keeps the timeout itself.
  const keepEtag: typeof fetch = async (input, init) => {
    const response = await timedFetch(input, init);
    answer.etag = response.headers.get("ETag");
    return response;
  };
  try {
    const responses = await wrap(
      () =>
        client.davRequest({
          url: href,
          init: {
            method: "PUT",
            headers: { "Content-Type": "text/vcard; charset=utf-8", ...condition },
            body: vcardText,
          },
          convertIncoming: false,
          parseOutgoing: false,
          fetch: keepEtag,
        }),
      context,
    );
    if (responses[0]?.status === 413) {
      throw new DavError(
        `CardDAV card too large: ${context}`,
        "TOO_LARGE",
        responses[0],
        byteLength(vcardText),
      );
    }
    assertOk(responses[0], context);
    return answer.etag !== null && isStrongEtag(answer.etag) ? answer.etag : undefined;
  } catch (err) {
    if (err instanceof DavError && err.code === "NETWORK") {
      const bytes = byteLength(vcardText);
      if (bytes > LARGE_BODY_BYTES) {
        throw new DavError(
          `CardDAV connection lost sending a large card: ${context}`,
          "MAYBE_TOO_LARGE",
          err,
          bytes,
        );
      }
    }
    throw err;
  }
}

/**
 * A card's text and ETag from one addressbook-multiget, so both describe the
 * same version.
 */
async function readCard(
  client: DAVClient,
  href: string,
): Promise<{ vcardText: string; etag: string }> {
  // The multiget must run against the parent address book collection;
  // derive it from href by stripping the last path segment.
  const bookUrl = deriveBookUrl(href);
  assertProxyHref(bookUrl);

  const responses = await wrap(
    () =>
      client.addressBookMultiGet({
        url: bookUrl,
        props: MULTIGET_PROPS,
        depth: "0",
        // Hrefs in the body reach the server untouched, so they must be
        // in its URL space, not the proxy's.
        objectUrls: [toServerPath(href)],
      }),
    `fetching card ${href}`,
  );

  // Match on normalized (absolute) URLs to handle href format differences
  // between PROPFIND (server-relative) and multiget responses.
  const match = responsesByHref(responses, bookUrl).get(new URL(href).href);
  // A card deleted meanwhile is left out, or listed as 404 or 410.
  if (!match || match.status === 404 || match.status === 410) {
    throw new DavError(`Card not found at ${href}`, "NOT_FOUND");
  }
  assertOk(match, `fetching card ${href}`);

  const vcardText = extractAddressData(match);
  if (vcardText === undefined) {
    throw new DavError(`Contact ${href} has no address-data in response`, "UNEXPECTED");
  }
  const etag = extractEtag(match);
  if (etag === undefined) {
    throw new DavError(`Contact ${href} is missing an ETag: data integrity risk`, "UNEXPECTED");
  }

  return { vcardText, etag };
}

/**
 * The version a successful PUT left: the text sent with the PUT's ETag, or
 * else the card read again, which may hold a change another client made
 * since. Never the text sent with an ETag read separately, which could name
 * that other change and let the next save write over it.
 */
async function writtenVersion(
  client: DAVClient,
  href: string,
  vcardText: string,
  putEtag: string | undefined,
): Promise<DavContactDetail> {
  if (putEtag !== undefined) return { href, etag: putEtag, vcardText };
  return { href, ...(await readCard(client, href)) };
}

// ---------------------------------------------------------------------------
// Discovery (RFC 6764, RFC 6352 §7.1)
//
// tsdav's service discovery reads /.well-known/carddav with
// `redirect: "manual"`, which browsers turn into an opaque response, and
// resolves every href against the origin root, outside /dav. Discovery is
// therefore done here: PROPFIND current-user-principal on a context root,
// then addressbook-home-set on the principal. The well-known URL goes first:
// the proxy maps its redirect under /dav and the browser follows it.
// ---------------------------------------------------------------------------

/**
 * Baïkal serves CardDAV under /dav.php/, and its well-known redirect only
 * exists when the web server in front of it is set up for it. Tried last.
 * Documented in docs/DECISIONS.md (ADR 015).
 */
function baikalContextRoot(): string {
  return new URL("dav.php/", proxyRoot()).href;
}

/**
 * Find the address book homes of the authenticated user. RFC 6352 §7.1.1
 * allows several: RustiCal adds one per group the user belongs to.
 *
 * A root that does not answer with a principal is skipped. An auth failure
 * or a timeout stops the search at once: every root is on the same server,
 * so another one would not fix the password or answer sooner.
 */
async function discoverHomeUrls(client: DAVClient): Promise<[string, ...string[]]> {
  let lastError: unknown;
  const wellKnown = new URL(".well-known/carddav", proxyRoot()).href;
  for (const root of [wellKnown, proxyRoot(), baikalContextRoot()]) {
    try {
      const [principalUrl] = await fetchHrefsProp(
        client,
        root,
        "d:current-user-principal",
        "currentUserPrincipal",
      );
      return await fetchHrefsProp(
        client,
        principalUrl,
        "card:addressbook-home-set",
        "addressbookHomeSet",
      );
    } catch (err) {
      if (err instanceof DavError && (err.code === "AUTH" || err.code === "TIMEOUT")) throw err;
      lastError = err;
    }
  }
  throw lastError;
}

/** PROPFIND an href-valued property and map its hrefs, at least one, into proxy space. */
async function fetchHrefsProp(
  client: DAVClient,
  url: string,
  prop: string,
  parsedName: string,
): Promise<[string, ...string[]]> {
  const context = `discovering ${prop} on ${url}`;
  const responses = await wrap(
    () => client.propfind({ url, props: { [prop]: {} }, depth: "0" }),
    context,
  );
  const response = responses[0];
  assertOk(response, context);
  // A malformed href is left out rather than failing sign-in while another maps.
  let rejected: unknown;
  const mapped = extractHrefsProp(response.props?.[parsedName]).flatMap((href) => {
    try {
      return [fromServerHref(href, url)];
    } catch (err) {
      rejected ??= err;
      return [];
    }
  });
  const [first, ...rest] = new Set(mapped);
  if (first === undefined) {
    throw rejected ?? new DavError(`CardDAV unexpected error: ${context} — no href`, "UNEXPECTED");
  }
  return [first, ...rest];
}

/**
 * True when a response comes from a 207 Multi-Status body. tsdav keeps the
 * parsed body, with its multistatus key, in raw; any other reply has no such
 * key there, and carries the request's own status.
 * Evidence: tsdav@2.5.0 `davRequest` (src/request.ts).
 */
function isMultistatus(response: DAVResponse | undefined): boolean {
  const raw: unknown = response?.raw;
  return typeof raw === "object" && raw !== null && "multistatus" in raw;
}

/** A home the account may not read, raised when no home answers. */
type Denial = { response: DAVResponse; context: string };

/** A home's members, or its denial. */
type HomeListing = { members: DAVResponse[] } | { denied: Denial };

/**
 * PROPFIND a home's members with Depth 1. A home the account may not read
 * (403 or 404) comes back denied: as AUTH, a 403 would end the session
 * when the account's own home is readable.
 */
async function listHome(client: DAVClient, homeUrl: string): Promise<HomeListing> {
  const context = `discovering address books in ${homeUrl}`;
  const responses = await wrap(
    () =>
      client.propfind({
        url: homeUrl,
        props: { "d:displayname": {}, "d:resourcetype": {} },
        depth: "1",
      }),
    context,
  );
  const [first] = responses;
  // Inside a 207 the first response may be a child: the home answers for itself.
  const self = isMultistatus(first) ? responsesByHref(responses, homeUrl).get(homeUrl) : first;
  if (self && (self.status === 403 || self.status === 404)) {
    return { denied: { response: self, context } };
  }
  assertOk(self ?? first, context);
  return { members: responses };
}

/** True when a PROPFIND response's resourcetype includes CARDDAV:addressbook. */
function isAddressBook(response: DAVResponse): boolean {
  const rt = response.props?.resourcetype;
  return typeof rt === "object" && rt !== null && "addressbook" in rt;
}

// ---------------------------------------------------------------------------
// Public types for the adapter
// ---------------------------------------------------------------------------

export interface DavSession {
  /** Discover all address books for the current principal. */
  discoverAddressBooks(): Promise<Array<{ href: string; displayName: string }>>;
  /** List vCard members of an address book (href + etag, no body). */
  listMembers(bookHref: string): Promise<Array<{ href: string; etag: string }>>;
  /** Fetch a single vCard body by href, returning text + etag. */
  fetchCard(href: string): Promise<{ vcardText: string; etag: string }>;
  /** Fetch multiple vCards in a single addressbook-multiget REPORT. */
  fetchCards(hrefs: string[]): Promise<Array<{ href: string; vcardText: string; etag: string }>>;
  /**
   * Update a card with a conditional PUT (If-Match); returns the version it
   * left, whose text and ETag go together.
   */
  updateCard(href: string, etag: string, vcardText: string): Promise<DavContactDetail>;
  /** Create a card with a conditional PUT (If-None-Match: *); returns it as updateCard does. */
  createCard(href: string, vcardText: string): Promise<DavContactDetail>;
  /** Delete a card with a conditional DELETE (If-Match). */
  deleteCard(href: string, etag: string): Promise<void>;
}

// ---------------------------------------------------------------------------
// createDavSession
// ---------------------------------------------------------------------------

/**
 * Session cache keyed on the username to avoid redundant discovery across
 * concurrent hook mounts. Memory only.
 * If a session creation fails, the cache entry is evicted so the next caller
 * retries rather than getting a stale rejected promise.
 */
const sessionCache = new Map<string, Promise<DavSession>>();

/**
 * Create (or reuse) a tsdav client session for the signed-in user.
 *
 * Requests carry no credentials of their own: the same-origin session
 * cookie gets them theirs at the proxy (ADR 032).
 */
export async function createDavSession(auth: DavAuth): Promise<DavSession> {
  const key = auth.username;
  const cached = sessionCache.get(key);
  if (cached) return cached;
  // Only this entry goes: a newer session for the same user may have replaced it.
  const evict = () => {
    if (sessionCache.get(key) === entry) sessionCache.delete(key);
  };
  const entry = makeSession(evict).catch((err) => {
    evict();
    throw err;
  });
  sessionCache.set(key, entry);
  return entry;
}

async function makeSession(evict: () => void): Promise<DavSession> {
  // No defaultAccountType: tsdav's own discovery starts from the origin root
  // and resolves server hrefs outside /dav, so discoverHomeUrls does it instead.
  const client = await wrap(
    () =>
      createDAVClient({
        serverUrl: proxyRoot(),
        credentials: {},
        authMethod: "Custom",
        authFunction: async () => ({}),
        fetchOptions: { mode: "same-origin" },
        fetch: timedFetch,
      }),
    "creating session",
  );
  const homeUrls = await discoverHomeUrls(client);

  /**
   * Wrap an operation so that if it throws DavError with code AUTH, the
   * session cache entry is evicted. This lets a corrected login get a fresh
   * session without a page reload (MAJOR 1 from task/queries review).
   */
  async function withAuthEviction<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof DavError && err.code === "AUTH") {
        evict();
      }
      throw err;
    }
  }

  return {
    async discoverAddressBooks() {
      return withAuthEviction(async () => {
        const books = new Map<string, { href: string; displayName: string }>();
        let denied: Denial | undefined;
        let answered = false;
        for (const homeUrl of homeUrls) {
          const listing = await listHome(client, homeUrl);
          if ("denied" in listing) {
            denied ??= listing.denied;
            continue;
          }
          answered = true;
          for (const r of listing.members) {
            if (!r.ok || !isAddressBook(r) || !r.href) continue;
            const href = fromServerHref(r.href, homeUrl);
            if (!books.has(href))
              books.set(href, { href, displayName: extractDisplayName(r, href) });
          }
        }
        if (!answered && denied) {
          assertOk(denied.response, denied.context);
        }
        return [...books.values()];
      });
    },

    async listMembers(bookHref: string) {
      return withAuthEviction(async () => {
        assertProxyHref(bookHref);
        const responses = await wrap(
          () =>
            client.propfind({
              url: bookHref,
              props: PROPFIND_MEMBER_PROPS,
              depth: "1",
            }),
          `listing contacts in ${bookHref}`,
        );

        // Check that the book itself was found (first response is the collection).
        assertOk(responses[0], `listing contacts in ${bookHref}`);

        // Filter out the collection and non-ok responses.
        // Uses isMemberResponse (exported for testing).
        return responses
          .filter(isMemberResponse)
          .map((r) => ({
            href: r.href ? fromServerHref(r.href, bookHref) : "",
            etag: extractEtag(r) ?? "",
          }))
          .filter((s) => {
            if (s.href.length === 0) return false;
            // Throw on a missing etag instead of silently dropping the contact:
            // a later conditional write would otherwise be impossible.
            if (s.etag.length === 0) {
              throw new DavError(
                `Contact ${s.href} is missing an ETag — data integrity risk`,
                "UNEXPECTED",
              );
            }
            return true;
          });
      });
    },

    async fetchCard(href: string) {
      return withAuthEviction(async () => {
        assertProxyHref(href);
        return await readCard(client, href);
      });
    },

    async fetchCards(hrefs: string[]) {
      return withAuthEviction(async () => {
        if (hrefs.length === 0) return [];
        for (const href of hrefs) assertProxyHref(href);

        const first = hrefs[0];
        if (first === undefined) return [];

        // All hrefs must share the same parent book URL.
        const bookUrl = deriveBookUrl(first);
        assertProxyHref(bookUrl);

        const responses = await wrap(
          () =>
            client.addressBookMultiGet({
              url: bookUrl,
              props: MULTIGET_PROPS,
              depth: "0",
              objectUrls: hrefs.map(toServerPath),
            }),
          `fetching ${hrefs.length} cards`,
        );

        const byHref = responsesByHref(responses, bookUrl);
        const results: Array<{ href: string; vcardText: string; etag: string }> = [];
        for (const href of hrefs) {
          const match = byHref.get(new URL(href).href);
          if (!match) continue; // caller handles missing

          const vcardText = extractAddressData(match);
          if (vcardText === undefined) continue;

          const etag = extractEtag(match);
          if (etag === undefined) continue;

          results.push({ href, vcardText, etag });
        }

        return results;
      });
    },

    async updateCard(href: string, etag: string, vcardText: string) {
      return withAuthEviction(async () => {
        assertProxyHref(href);
        assertWriteEtag(etag, href);
        const putEtag = await putCard(
          client,
          href,
          vcardText,
          { "If-Match": etag },
          `updating card ${href}`,
        );
        return await writtenVersion(client, href, vcardText, putEtag);
      });
    },

    async createCard(href: string, vcardText: string) {
      return withAuthEviction(async () => {
        assertProxyHref(href);
        const putEtag = await putCard(
          client,
          href,
          vcardText,
          { "If-None-Match": "*" },
          `creating card ${href}`,
        );
        return await writtenVersion(client, href, vcardText, putEtag);
      });
    },

    async deleteCard(href: string, etag: string) {
      return withAuthEviction(async () => {
        assertProxyHref(href);
        assertWriteEtag(etag, href);
        const responses = await wrap(
          () =>
            client.davRequest({
              url: href,
              init: {
                method: "DELETE",
                headers: { "If-Match": etag },
                body: undefined,
              },
              convertIncoming: false,
              parseOutgoing: false,
            }),
          `deleting card ${href}`,
        );

        assertOk(responses[0], `deleting card ${href}`);
      });
    },
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Index DAVResponses by the proxy URL their href maps to, the first one winning.
 *
 * Handles servers returning relative vs absolute hrefs. An index keeps a
 * multiget linear: an address book can hold thousands of cards.
 */
function responsesByHref(responses: DAVResponse[], baseUrl: string): Map<string, DAVResponse> {
  const byHref = new Map<string, DAVResponse>();
  for (const response of responses) {
    if (!response.href) continue;
    try {
      const href = fromServerHref(response.href, baseUrl);
      if (!byHref.has(href)) byHref.set(href, response);
    } catch {
      // An href that maps to no proxy URL matches no requested card.
    }
  }
  return byHref;
}

/** Clear the in-memory session cache. Used on logout, and between tests. */
export function clearCachedDavSessions(): void {
  sessionCache.clear();
}

// ---------------------------------------------------------------------------
// Test-only exports
// ---------------------------------------------------------------------------

/** Exported for unit testing only — not part of the public API. */
export const __testing = {
  extractEtag,
  extractAddressData,
  isMemberResponse,
  mapDavError,
  deriveBookUrl,
  fromServerHref,
  toServerPath,
  timedFetch,
  ANSWER_TIMEOUT_MS,
  /** Clear the in-memory session cache (needed between tests with mocked tsdav). */
  clearSessionCache: clearCachedDavSessions,
};
