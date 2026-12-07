/**
 * Tests for src/queries/groupChanges.ts (ADR 022), with src/dav mocked and
 * the real vCard helpers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DavError } from "@/dav/types";
import {
  applyCardGroupChanges,
  copyOf,
  groupDelta,
  overwriteGroupChange,
  retryGroupFailures,
  writeGroupChanges,
} from "@/queries";
import { groupCardOf, parse, serialiseRaw } from "@/vcard";
import { componentOf } from "@/vcard/raw";

const { mockUpdateCard, mockCreateCard, mockFetchCard } = vi.hoisted(() => ({
  mockUpdateCard: vi.fn(),
  mockCreateCard: vi.fn(),
  mockFetchCard: vi.fn(),
}));

vi.mock("@/dav", () => ({
  cardHref: (book: string, uid: string) => `${book}${uid}.vcf`,
  updateCard: mockUpdateCard,
  createCard: mockCreateCard,
  fetchCard: mockFetchCard,
}));

const AUTH = { username: "u" };
const BOOK = "/b/";
const group = (href: string, name: string, members: string[], extra: string[] = []) =>
  parse(
    [
      "BEGIN:VCARD",
      "VERSION:3.0",
      `UID:${href}`,
      `FN:${name}`,
      "X-ADDRESSBOOKSERVER-KIND:group",
      ...members.map((m) => `X-ADDRESSBOOKSERVER-MEMBER:urn:uuid:${m}`),
      ...extra,
      "END:VCARD",
      "",
    ].join("\r\n"),
    `${BOOK}${href}.vcf`,
    `"${href}"`,
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-09T12:34:56Z"));
  vi.clearAllMocks();
  mockUpdateCard.mockImplementation(async (_a, href: string, _etag: string, vcardText: string) => ({
    href,
    etag: '"new"',
    vcardText,
  }));
  mockCreateCard.mockImplementation(async (_a, href: string, vcardText: string) => ({
    href,
    etag: '"created"',
    vcardText,
  }));
});

afterEach(() => vi.useRealTimers());

describe("groupDelta", () => {
  it("lists added and removed names", () => {
    expect(groupDelta(["A", "B"], ["B", "C"])).toEqual({ added: ["C"], removed: ["A"] });
  });
});

describe("applyCardGroupChanges", () => {
  const card = (lines: string[]) =>
    parse(["BEGIN:VCARD", "VERSION:3.0", ...lines, "FN:Ada", "END:VCARD", ""].join("\r\n"));

  it("removes and adds CATEGORIES values, and gives a UID when asked", () => {
    const saved = applyCardGroupChanges(
      card(["CATEGORIES:Amis,Club"]),
      { removed: ["Club"], added: ["Famille"] },
      true,
    );
    expect(saved.uid).not.toBe("");
    expect(serialiseRaw(saved)).toContain(`UID:${saved.uid}`);
    expect(serialiseRaw(saved)).toMatch(/CATEGORIES:Amis,Famille/);
  });

  it("keeps the UID the card has", () => {
    const saved = applyCardGroupChanges(card(["UID:ada"]), { removed: [], added: ["Amis"] }, true);
    expect(saved.uid).toBe("ada");
  });

  it("leaves a card without a UID without one when no UID is asked", () => {
    const saved = applyCardGroupChanges(card([]), { removed: [], added: ["Amis"] }, false);
    expect(saved.uid).toBe("");
    expect(serialiseRaw(saved)).not.toContain("UID:");
  });
});

describe("copyOf", () => {
  it("gives a card whose changes leave the original as it was", () => {
    const original = group("g", "Famille", ["ada"]);
    const before = serialiseRaw(original);
    const copy = applyCardGroupChanges(copyOf(original), { removed: [], added: ["Amis"] }, false);
    expect(serialiseRaw(copy)).toContain("CATEGORIES:Amis");
    expect(serialiseRaw(original)).toBe(before);
    expect([copy.href, copy.etag]).toEqual([original.href, original.etag]);
  });
});

describe("writeGroupChanges", () => {
  it("adds the member to the first group card of that name, keeping unknown data", async () => {
    const b = group("b", "Famille", ["bob"], ["X-KEEP:yes"]);
    const a = group("a", "Famille", []);
    const { written, failures } = await writeGroupChanges(
      AUTH,
      BOOK,
      "ada",
      { added: ["Famille"], removed: [] },
      [b, a],
    );
    expect(failures).toEqual([]);
    expect(mockUpdateCard).toHaveBeenCalledTimes(1);
    const [, href, etag, text] = mockUpdateCard.mock.calls[0] ?? [];
    expect([href, etag]).toEqual([`${BOOK}a.vcf`, '"a"']);
    expect(text).toContain("X-ADDRESSBOOKSERVER-MEMBER:urn:uuid:ada");
    expect(written.map((c) => [c.href, c.etag])).toEqual([[`${BOOK}a.vcf`, '"new"']]);
  });

  it("returns the group cards as the server has them after the write, not as sent", async () => {
    // Another client added a member between the PUT and the card read back.
    mockUpdateCard.mockImplementationOnce(async (_a, href: string, _e: string, text: string) => ({
      href,
      etag: '"after-bob"',
      vcardText: text.replace("END:VCARD", "X-ADDRESSBOOKSERVER-MEMBER:urn:uuid:bob\r\nEND:VCARD"),
    }));
    mockCreateCard.mockImplementationOnce(async (_a, href: string, text: string) => ({
      href,
      etag: '"club-after-bob"',
      vcardText: text.replace("END:VCARD", "X-ADDRESSBOOKSERVER-MEMBER:urn:uuid:bob\r\nEND:VCARD"),
    }));
    const { written } = await writeGroupChanges(
      AUTH,
      BOOK,
      "ada",
      { added: ["Famille", "Club"], removed: [] },
      [group("a", "Famille", [])],
    );
    expect(written.map((c) => [c.etag, groupCardOf(c)])).toEqual([
      ['"after-bob"', { name: "Famille", members: ["ada", "bob"] }],
      ['"club-after-bob"', { name: "Club", members: ["ada", "bob"] }],
    ]);
  });

  it("moves the REV of a group card it writes to the save's time", async () => {
    const a = group("a", "Famille", [], ["REV:2026-10-07T21:17:12Z"]);
    await writeGroupChanges(AUTH, BOOK, "ada", { added: ["Famille"], removed: [] }, [a]);
    const [, , , text] = mockUpdateCard.mock.calls[0] ?? [];
    expect(text).toContain("\r\nREV:20261009T123456Z\r\n");
  });

  it("creates a group card when none has the name", async () => {
    const { written } = await writeGroupChanges(
      AUTH,
      BOOK,
      "ada",
      { added: ["Club"], removed: [] },
      [],
    );
    expect(mockCreateCard).toHaveBeenCalledTimes(1);
    expect(groupCardOf(written[0] ?? group("x", "", []))).toEqual({
      name: "Club",
      members: ["ada"],
    });
  });

  it("creates a failed group card again at the same href, with the same UID", async () => {
    mockCreateCard.mockRejectedValueOnce(new DavError("offline", "NETWORK"));
    const first = await writeGroupChanges(AUTH, BOOK, "ada", { added: ["Club"], removed: [] }, []);
    const failure = first.failures[0];
    expect(failure?.newCard).toBeDefined();
    const retry = await writeGroupChanges(
      AUTH,
      BOOK,
      "ada",
      { added: ["Club"], removed: [] },
      [],
      new Map([["Club", failure?.newCard ?? group("x", "", [])]]),
    );
    expect(retry.failures).toEqual([]);
    const [firstHref, secondHref] = mockCreateCard.mock.calls.map((call) => call[1]);
    expect(secondHref).toBe(firstHref);
    expect(secondHref).toBe(failure?.cardHref);
  });

  it("writes nothing for a name the contact is already in", async () => {
    await writeGroupChanges(AUTH, BOOK, "ada", { added: ["F"], removed: [] }, [
      group("a", "F", ["ada"]),
    ]);
    expect(mockUpdateCard).not.toHaveBeenCalled();
  });

  it("takes the contact out of every group card of a removed name", async () => {
    const cards = [
      group("a", "F", ["ada", "bob"]),
      group("b", "F", ["ada"]),
      group("c", "G", ["ada"]),
    ];
    await writeGroupChanges(AUTH, BOOK, "urn:uuid:ada", { added: [], removed: ["F"] }, cards);
    expect(mockUpdateCard.mock.calls.map((call) => call[1])).toEqual([
      `${BOOK}a.vcf`,
      `${BOOK}b.vcf`,
    ]);
    for (const call of mockUpdateCard.mock.calls) expect(call[3]).not.toContain("uuid:ada");
  });

  it("keeps going after a failure and says which group", async () => {
    const conflict = new DavError("412", "CONFLICT");
    mockUpdateCard.mockRejectedValueOnce(conflict);
    const { written, failures } = await writeGroupChanges(
      AUTH,
      BOOK,
      "ada",
      { added: ["F"], removed: ["G"] },
      [group("a", "F", []), group("c", "G", ["ada"])],
    );
    expect(failures).toEqual([
      { name: "F", kind: "add", cardHref: `${BOOK}a.vcf`, error: conflict },
    ]);
    expect(written.map((c) => c.href)).toEqual([`${BOOK}c.vcf`]);
  });
});

describe("overwriteGroupChange", () => {
  it("applies only this contact's change to the fresh card", async () => {
    mockFetchCard.mockResolvedValue({
      href: `${BOOK}a.vcf`,
      etag: '"fresh"',
      vcardText: componentOf(
        group("a", "F", ["carl"], ["REV:2026-10-07T21:17:12Z"]).raw,
      ).toString(),
    });
    const card = await overwriteGroupChange(AUTH, `${BOOK}a.vcf`, "ada", "add");
    expect(mockUpdateCard).toHaveBeenCalledWith(
      AUTH,
      `${BOOK}a.vcf`,
      '"fresh"',
      expect.stringContaining("urn:uuid:carl"),
    );
    expect(groupCardOf(card).members).toEqual(["carl", "ada"]);
    expect(mockUpdateCard.mock.calls[0]?.[3]).toContain("\r\nREV:20261009T123456Z\r\n");
  });
});

describe("retryGroupFailures", () => {
  it("adds the contact to a group card whose earlier create landed", async () => {
    const newCard = group("g", "Famille", ["ada"]);
    const retries = new Map([["Famille", newCard]]);
    mockCreateCard.mockRejectedValueOnce(new DavError("412", "CONFLICT"));
    mockFetchCard.mockResolvedValue({
      href: `${BOOK}g.vcf`,
      etag: '"fresh"',
      vcardText: componentOf(group("g", "Famille", []).raw).toString(),
    });
    const { written, remaining } = await retryGroupFailures(
      AUTH,
      [{ name: "Famille", kind: "add", cardHref: `${BOOK}g.vcf`, newCard, error: null }],
      "ada",
      retries,
    );
    expect(remaining).toEqual([]);
    expect(written.map((c) => groupCardOf(c).members)).toEqual([["ada"]]);
    expect(retries.has("Famille")).toBe(false);
  });

  it("keeps a change that fails again, with its new error", async () => {
    const newCard = group("g", "Famille", ["ada"]);
    const retries = new Map([["Famille", newCard]]);
    const error = new DavError("offline", "NETWORK");
    mockCreateCard.mockRejectedValueOnce(error);
    const failure = {
      name: "Famille",
      kind: "add" as const,
      cardHref: `${BOOK}g.vcf`,
      newCard,
      error: null,
    };
    const { written, remaining } = await retryGroupFailures(AUTH, [failure], "ada", retries);
    expect(written).toEqual([]);
    expect(remaining).toEqual([{ ...failure, error }]);
    expect(retries.get("Famille")).toBe(newCard);
  });
});
