/**
 * Pure-function tests for src/lib/contact-list.ts — folding, grouping,
 * sorting, trailing-value priority, search matching, highlighting, and
 * route-id mapping. No React, no DOM.
 */

import { describe, expect, it } from "vitest";
import {
  buildGroups,
  contactById,
  contactIdOf,
  fold,
  hiddenMatchOf,
  isOrgCard,
  isUnnamed,
  matchesQuery,
  namePartsOf,
  orderedNameOf,
  primaryNumberOf,
  RAIL_SLOT_MIN,
  railIndexAt,
  railLettersOf,
  railSlotOf,
  railSlots,
  railTarget,
  searchTargetOf,
  splitByQuery,
  trailingValueOf,
} from "@/lib/contact-list";
import { indexLetters } from "@/lib/index-letters";
import type { Contact, RawCard } from "@/model/contact";
import { parse } from "@/vcard";

const RAIL_LETTERS = indexLetters([]);

/** Minimal Contact for the list helpers, which never open its card. */
type ContactOverrides = {
  uid?: string;
  href?: string;
  family?: string;
  given?: string;
  fn?: string;
  org?: string | string[] | null;
  tel?: Contact["fields"]["tel"];
  email?: Contact["fields"]["email"];
};

function makeContact(overrides: ContactOverrides = {}): Contact {
  const {
    family = "Dupont",
    given = "Jean",
    fn = `${family} ${given}`,
    org = null,
    ...rest
  } = overrides;
  return {
    href: rest.href ?? "https://dav.example.com/cards/u.vcf",
    etag: '"e1"',
    uid: rest.uid ?? "u-1",
    fields: {
      fn,
      n: { family, given, additional: "", prefix: "", suffix: "" },
      tel: rest.tel ?? [],
      email: rest.email ?? [],
      nickname: "",
      adr: [],
      bday: null,
      org: Array.isArray(org) ? (org[0] ?? "") : (org ?? ""),
      title: "",
      url: "",
      note: "",
      photo: { kind: "unchanged" },
    },
    organization: Array.isArray(org) ? org.join(", ") : (org ?? ""),
    otherDates: [],
    groups: [],
    photo: null,
    photoWritable: true,
    created: null,
    revision: null,
    unshown: [],
    isGroup: false,
    members: [],
    raw: {} as unknown as RawCard,
  };
}

describe("fold", () => {
  it("strips accents via NFD", () => {
    expect(fold("Élise")).toBe("elise");
    expect(fold("Crêpe")).toBe("crepe");
    expect(fold("Aéroport")).toBe("aeroport");
  });

  it("maps ł, ø, đ", () => {
    expect(fold("Łukasz")).toBe("lukasz");
    expect(fold("Øyvind")).toBe("oyvind");
    expect(fold("Đorđe")).toBe("dorde");
  });

  it("lowercases and trims nothing", () => {
    expect(fold("  MeDarda ")).toBe("  medarda ");
  });
});

describe("namePartsOf", () => {
  it("uses the structured name", () => {
    const parts = namePartsOf(makeContact({ family: "Medarda", given: "Mel" }));
    expect(parts).toEqual({ family: "Medarda", given: "Mel", display: "Medarda Mel" });
  });

  it("falls back to FN when N is empty", () => {
    const parts = namePartsOf(makeContact({ family: "", given: "", fn: "Acme SA" }));
    expect(parts).toEqual({ family: "Acme SA", given: "", display: "Acme SA" });
  });
});

describe("isUnnamed", () => {
  it("holds for a card with neither a name nor an organisation", () => {
    expect(isUnnamed(makeContact({ family: "", given: "", fn: "" }))).toBe(true);
    expect(isUnnamed(makeContact({ family: "", given: "", fn: "", org: "Acme" }))).toBe(false);
    expect(isUnnamed(makeContact({ family: "", given: "", fn: "Acme SA" }))).toBe(false);
    expect(isUnnamed(makeContact({ family: "Fortune", given: "" }))).toBe(false);
  });
});

describe("orderedNameOf", () => {
  const contact = makeContact({ family: "Fortune", given: "Sarah" });

  it("leads with the last name when sorted by last name", () => {
    expect(orderedNameOf(contact, "family")).toEqual({
      lead: "Fortune",
      rest: "Sarah",
      display: "Fortune Sarah",
    });
  });

  it("leads with the first name when sorted by first name", () => {
    expect(orderedNameOf(contact, "given")).toEqual({
      lead: "Sarah",
      rest: "Fortune",
      display: "Sarah Fortune",
    });
  });

  it("lets FN lead either way on a card without a structured name", () => {
    const fnOnly = makeContact({ family: "", given: "", fn: "Acme SA" });
    expect(orderedNameOf(fnOnly, "given").display).toBe("Acme SA");
    expect(orderedNameOf(fnOnly, "family").display).toBe("Acme SA");
  });

  it("leaves an org-only card without a name", () => {
    const orgOnly = makeContact({ family: "", given: "", fn: "", org: "Acme" });
    expect(orderedNameOf(orgOnly, "given")).toEqual({ lead: "", rest: "", display: "" });
  });

  it("lets the other part lead when the sorted one is missing", () => {
    const familyOnly = makeContact({ family: "Fortune", given: "" });
    expect(orderedNameOf(familyOnly, "given")).toEqual({
      lead: "Fortune",
      rest: "",
      display: "Fortune",
    });
  });
});

describe("railTarget", () => {
  const letters = ["A", "B", "C", "D"];
  const present = new Set(["B", "D"]);

  it("lands on the letter under the finger when the list has it", () => {
    expect(railTarget(letters, present, 1)).toBe("B");
  });

  it("moves on to the next present letter", () => {
    expect(railTarget(letters, present, 2)).toBe("D");
  });

  it("falls back to the last present letter before the end", () => {
    expect(railTarget(letters, new Set(["A", "B"]), 3)).toBe("B");
  });

  it("skips an absent first letter", () => {
    expect(railTarget(letters, present, 0)).toBe("B");
  });

  it("finds nothing in an empty list", () => {
    expect(railTarget(letters, new Set(), 0)).toBeUndefined();
  });
});

describe("railLettersOf", () => {
  it("follows the sort", () => {
    const book = [makeContact({ family: "Иванов", given: "Anna" })];
    expect(railLettersOf(book, "given")).toEqual(RAIL_LETTERS);
    expect(railLettersOf(book, "family")).toEqual(["И", "#"]);
  });
});

describe("railSlots", () => {
  it("shows every letter when they all fit", () => {
    expect(railSlots(RAIL_LETTERS, RAIL_SLOT_MIN * 27)).toEqual(RAIL_LETTERS);
    expect(railSlots(RAIL_LETTERS, 1000)).toEqual(RAIL_LETTERS);
  });

  it("alternates letters and dots from A to # when they do not", () => {
    const slots = railSlots(RAIL_LETTERS, RAIL_SLOT_MIN * 27 - 1);
    expect(slots).toHaveLength(25);
    expect(slots[0]).toBe("A");
    expect(slots.at(-1)).toBe("#");
    for (const [i, slot] of slots.entries()) expect(slot === null).toBe(i % 2 === 1);
  });

  it("spreads the letters evenly over the alphabet", () => {
    expect(railSlots(RAIL_LETTERS, RAIL_SLOT_MIN * 9)).toEqual([
      "A",
      null,
      "H",
      null,
      "N",
      null,
      "U",
      null,
      "#",
    ]);
  });

  it("keeps an odd count that fits the height", () => {
    expect(railSlots(RAIL_LETTERS, RAIL_SLOT_MIN * 10)).toHaveLength(9);
    expect(railSlots(RAIL_LETTERS, RAIL_SLOT_MIN * 3)).toEqual(["A", null, "#"]);
  });

  it("shows nothing without room for A and #", () => {
    expect(railSlots(RAIL_LETTERS, RAIL_SLOT_MIN * 3 - 1)).toEqual([]);
    expect(railSlots(RAIL_LETTERS, 0)).toEqual([]);
  });
});

describe("trailingValueOf", () => {
  it("skips blank lines of the card", () => {
    const blank = { value: " ", params: { TYPE: "CELL" } };
    expect(
      trailingValueOf(makeContact({ tel: [blank, { value: "021 000 00 05" }], email: [] })),
    ).toEqual({ kind: "tel", value: "021 000 00 05" });
    expect(
      trailingValueOf(
        makeContact({ tel: [blank], email: [{ value: "" }, { value: "jean@example.org" }] }),
      ),
    ).toEqual({ kind: "email", value: "jean@example.org" });
  });

  it("prefers the first TEL with TYPE=cell over other tels", () => {
    const contact = makeContact({
      tel: [
        { value: "021 000 00 05", params: { TYPE: "WORK" } },
        { value: "079 000 00 06", params: { TYPE: "CELL" } },
      ],
    });
    expect(trailingValueOf(contact)).toEqual({ kind: "tel", value: "079 000 00 06" });
  });

  it("matches TYPE=cell case-insensitively and as an array param", () => {
    const contact = makeContact({
      tel: [{ value: "079 000 00 06", params: { TYPE: ["cell", "voice"] } }],
    });
    expect(trailingValueOf(contact)).toEqual({ kind: "tel", value: "079 000 00 06" });
  });

  it("finds the cell number of a card that repeats TYPE with a list (ADR 070)", () => {
    const contact = parse(
      [
        "BEGIN:VCARD",
        "VERSION:3.0",
        "FN:A",
        "TEL;TYPE=work:021 000 00 05",
        "TEL;TYPE=pref;TYPE=work,cell:079 000 00 06",
        "END:VCARD",
        "",
      ].join("\r\n"),
    );
    expect(trailingValueOf(contact)).toEqual({ kind: "tel", value: "079 000 00 06" });
    expect(primaryNumberOf(contact.fields.tel)?.value).toBe("079 000 00 06");
  });

  it("falls back to the first TEL, then EMAIL, then ORG", () => {
    expect(trailingValueOf(makeContact({ tel: [{ value: "021 000 00 05" }], email: [] }))).toEqual({
      kind: "tel",
      value: "021 000 00 05",
    });

    expect(
      trailingValueOf(makeContact({ tel: [], email: [{ value: "jean@example.org" }] })),
    ).toEqual({ kind: "email", value: "jean@example.org" });

    expect(
      trailingValueOf(makeContact({ tel: [], email: [], org: "Conseil de Piltover" })),
    ).toEqual({
      kind: "org",
      value: "Conseil de Piltover",
    });
  });

  it("returns null when nothing is present", () => {
    expect(trailingValueOf(makeContact())).toBeNull();
  });
});

describe("searchTargetOf", () => {
  it("folds name, org, emails, and phones as stored and as shown in either format", () => {
    const target = searchTargetOf(
      makeContact({
        family: "Medarda",
        given: "Mel",
        org: "Piltover",
        tel: [{ value: "078 000 00 03" }],
        email: [{ value: "mel@medarda.example" }],
      }),
      null,
    );
    expect(target.folded).toBe("medarda mel mel medarda mel@medarda.example piltover");
    expect(target.digits).toContain("medardamelmelmedardamel@medardaexamplepiltover");
    expect(matchesQuery(target, "0780000003")).toBe(true);
  });
});

describe("matchesQuery", () => {
  const targetOf = (contact: Contact) => searchTargetOf(contact, null);
  const contact = makeContact({
    family: "Medarda",
    given: "Mel",
    org: "Conseil de Piltover",
    tel: [{ value: "078 000 00 03" }],
    email: [{ value: "mel@medarda.example" }],
  });

  it("matches on name, org and email, accent-insensitively", () => {
    expect(matchesQuery(targetOf(contact), "med")).toBe(true);
    expect(matchesQuery(targetOf(contact), "MEL")).toBe(true);
    expect(matchesQuery(targetOf(contact), "conseil")).toBe(true);
    expect(matchesQuery(targetOf(contact), "mel@med")).toBe(true);
  });

  it("matches digit queries as digit substrings, with or without spaces", () => {
    expect(matchesQuery(targetOf(contact), "078000")).toBe(true);
    expect(matchesQuery(targetOf(contact), "078 000")).toBe(true);
    expect(matchesQuery(targetOf(contact), "000 00")).toBe(true);
  });

  it("matches the digits of a number's local display, which drops its country code", () => {
    const amumu = makeContact({ family: "Amumu", tel: [{ value: "+33 1 99 00 12 34" }] });
    expect(matchesQuery(searchTargetOf(amumu, null), "01 99 00")).toBe(true);
    expect(matchesQuery(searchTargetOf(amumu, null), "+33 1 99")).toBe(true);
    const zilean = makeContact({ family: "Zilean", tel: [{ value: "+12125550166" }] });
    expect(matchesQuery(searchTargetOf(zilean, null), "(212) 555")).toBe(true);
    // The stored and local forms are kept apart: no match spans both.
    expect(matchesQuery(searchTargetOf(zilean, null), "01662125")).toBe(false);
  });

  it("matches the digits of a number's international display", () => {
    const vi = makeContact({ family: "Vi", tel: [{ value: "+41 (0)79 000 00 01" }] });
    expect(matchesQuery(searchTargetOf(vi, null), "41 79 000")).toBe(true);
    expect(matchesQuery(searchTargetOf(vi, null), "0041 79 000")).toBe(true);
  });

  it("reads a national number with 00 only when a country is chosen", () => {
    const caitlyn = makeContact({ family: "Caitlyn", tel: [{ value: "079 000 00 02" }] });
    expect(matchesQuery(searchTargetOf(caitlyn, null), "0041")).toBe(false);
    expect(matchesQuery(searchTargetOf(caitlyn, "CH"), "0041")).toBe(true);
    const ekko = makeContact({ family: "Ekko", tel: [{ value: "+12125550166" }] });
    expect(matchesQuery(searchTargetOf(ekko, null), "0041")).toBe(false);
  });

  it("never matches digits spanning two numbers", () => {
    const jinx = makeContact({
      family: "Jinx",
      tel: [{ value: "+41 78 000 00 03" }, { value: "+41 79 000 00 01" }],
    });
    expect(matchesQuery(searchTargetOf(jinx, null), "00034179")).toBe(false);
  });

  it("uses the compact-digit rule only from 3 digits", () => {
    // "00012" exists only in the compact digits (the stored text is spaced),
    // so it can only match through the digit rule.
    const zebra = makeContact({ family: "Zebra", tel: [{ value: "040 000 12 34" }] });
    expect(matchesQuery(searchTargetOf(zebra, null), "00012")).toBe(true);
    // "01" is also in the compact digits — but 2 digits is below the rule's
    // threshold, and the spaced text does not contain it.
    expect(matchesQuery(searchTargetOf(zebra, null), "01")).toBe(false);
  });

  it("finds a number by its national digits when no country is chosen", () => {
    const zoe = makeContact({ family: "Zoe", tel: [{ value: "+41790000001" }] });
    expect(matchesQuery(searchTargetOf(zoe, null), "079 000 00 01")).toBe(true);
  });

  it("a 1-digit query never matches phone digits", () => {
    const zebra = makeContact({ family: "Zebra", tel: [{ value: "040 000 12 34" }] });
    // "1" appears in the phone but is below the ≥3-digit gate and is not in
    // folded (TEL is excluded from folded).
    expect(matchesQuery(searchTargetOf(zebra, null), "1")).toBe(false);
  });

  it("a 2-digit query never matches phone digits", () => {
    const zebra = makeContact({ family: "Zebra", tel: [{ value: "040 000 12 34" }] });
    // "12" appears in the phone but is below the ≥3-digit gate and is not in
    // folded (TEL is excluded from folded).
    expect(matchesQuery(searchTargetOf(zebra, null), "12")).toBe(false);
  });

  it("never lets a query with letters match phone digits", () => {
    // "a0783" has letters → only the folded-text path applies, and the folded
    // text contains no such substring.
    expect(matchesQuery(targetOf(contact), "a0783")).toBe(false);
    expect(matchesQuery(targetOf(contact), "7x")).toBe(false);
  });

  it("an empty query matches everything", () => {
    expect(matchesQuery(targetOf(contact), "   ")).toBe(true);
  });
});

describe("hiddenMatchOf", () => {
  const contact = makeContact({
    family: "Medarda",
    given: "Mel",
    org: "Conseil de Piltover 12 34",
    tel: [{ value: "+41 78 000 00 03", params: { type: "cell" } }, { value: "+41 22 000 00 04" }],
    email: [{ value: "mel@medarda.example" }, { value: "art@galerie.example" }],
  });

  it("gives the value found, when the row does not show it", () => {
    expect(hiddenMatchOf(contact, "piltover", null)?.kind).toBe("org");
    expect(hiddenMatchOf(contact, "GALERIE", null)).toEqual({
      kind: "email",
      value: "art@galerie.example",
    });
    expect(hiddenMatchOf(contact, "022 000", null)).toEqual({
      kind: "tel",
      value: "+41 22 000 00 04",
    });
    expect(hiddenMatchOf(contact, "1234", null)?.kind).toBe("org");
  });

  it("reads a national number with the chosen country", () => {
    const national = makeContact({
      family: "Vi",
      tel: [{ value: "+41 78 000 00 03", params: { type: "cell" } }, { value: "022 000 00 04" }],
    });
    expect(hiddenMatchOf(national, "+41 22", "CH")?.value).toBe("022 000 00 04");
    expect(hiddenMatchOf(national, "+41 22", null)).toBeNull();
  });

  it("gives nothing when the name or the trailing value explains the result", () => {
    // Also in the e-mail: the name is enough.
    for (const query of ["medarda", "mel medarda", "medarda mel", "078 000", "0041780"]) {
      expect(hiddenMatchOf(contact, query, null)).toBeNull();
    }
    const emailOnly = makeContact({ email: [{ value: "x@galerie.example" }] });
    expect(hiddenMatchOf(emailOnly, "galerie", null)).toBeNull();
  });

  it("gives nothing without a query or a match", () => {
    for (const query of ["", "  ", "noxus", "22"])
      expect(hiddenMatchOf(contact, query, null)).toBeNull();
  });
});

describe("splitByQuery", () => {
  it("marks the matching substring", () => {
    expect(splitByQuery("Medarda", "med")).toEqual([
      { text: "Med", hit: true },
      { text: "arda", hit: false },
    ]);
  });

  it("is accent-insensitive and marks the matching characters", () => {
    expect(splitByQuery("Élise", "elise")).toEqual([{ text: "Élise", hit: true }]);
    expect(splitByQuery("Élise", "elis")).toEqual([
      { text: "Élis", hit: true },
      { text: "e", hit: false },
    ]);
  });

  it("marks every occurrence", () => {
    expect(splitByQuery("Ana Ana", "ana")).toEqual([
      { text: "Ana", hit: true },
      { text: " ", hit: false },
      { text: "Ana", hit: true },
    ]);
  });

  it("returns a single plain segment when there is no match", () => {
    expect(splitByQuery("Mel", "amb")).toEqual([{ text: "Mel", hit: false }]);
  });

  it("matches phone digits inside the value", () => {
    // Spaced query → the stored text contains it verbatim.
    expect(splitByQuery("078 000 00 03", "078 000")).toEqual([
      { text: "078 000", hit: true },
      { text: " 00 03", hit: false },
    ]);
    // Compact query only matches through the digit rule — the displayed
    // (spaced) value contains no such substring, so nothing is highlighted.
    expect(splitByQuery("078 000 00 03", "078000")).toEqual([
      { text: "078 000 00 03", hit: false },
    ]);
  });
});

describe("buildGroups", () => {
  const jarvan = makeContact({
    uid: "l2",
    family: "Lightshield",
    given: "Jarvan",
    org: "Demacia",
    tel: [{ value: "078 000 00 03" }],
  });
  const fiora = makeContact({ uid: "l1", family: "Laurent", given: "Fiora" });
  const ezreal = makeContact({ uid: "e1", family: "Éclat", given: "Ezreal" });
  const numero = makeContact({ uid: "n1", family: "123 Service", given: "" });
  const zoe = makeContact({ uid: "z1", family: "Zoe", given: "Zoe" });

  it("searches national numbers with the chosen country", () => {
    const uids = (country: "CH" | null) =>
      buildGroups([jarvan, fiora], "family", "0041 78", country).flatMap((g) =>
        g.contacts.map((c) => c.uid),
      );
    expect(uids("CH")).toEqual(["l2"]);
    expect(uids(null)).toEqual([]);
  });

  it("groups by the family initial with accented letters folded into A–Z", () => {
    const groups = buildGroups([zoe, ezreal, jarvan, fiora], "family", "", null);
    expect(groups.map((g) => g.letter)).toEqual(["E", "L", "Z"]);
    expect(groups[1]?.contacts.map((c) => c.uid)).toEqual(["l1", "l2"]);
  });

  it("sorts contacts within a group by the sort key", () => {
    const groups = buildGroups([jarvan, fiora], "family", "", null);
    expect(groups[0]?.contacts.map((c) => c.uid)).toEqual(["l1", "l2"]);
  });

  it("puts the # group at the end, even though digits sort first", () => {
    const groups = buildGroups([numero, jarvan, zoe], "family", "", null);
    expect(groups.map((g) => g.letter)).toEqual(["L", "Z", "#"]);
    expect(groups[2]?.contacts.map((c) => c.uid)).toEqual(["n1"]);
  });

  it("switches the grouping key with the sort toggle", () => {
    // given: Ezreal → E, Fiora → F, Jarvan → J
    const groups = buildGroups([jarvan, fiora, ezreal], "given", "", null);
    expect(groups.map((g) => g.letter)).toEqual(["E", "F", "J"]);
  });

  it("orders the sections and their names as the browser's language does", () => {
    const named = (given: string) => makeContact({ uid: given, given });
    const book = ["Örjan", "Åsa", "Zoe", "Anna", "Ägir", "Борис", "Анна"].map(named);
    const names = (lang: string) =>
      buildGroups(book, "given", "", null, lang).map((g) => [
        g.letter,
        ...g.contacts.map((c) => c.uid),
      ]);
    expect(names("sv")).toEqual([
      ["A", "Anna"],
      ["Z", "Zoe"],
      ["Å", "Åsa"],
      ["Ä", "Ägir"],
      ["Ö", "Örjan"],
      ["А", "Анна"],
      ["Б", "Борис"],
    ]);
    expect(names("fr").slice(0, 3)).toEqual([
      ["A", "Ägir", "Anna", "Åsa"],
      ["O", "Örjan"],
      ["Z", "Zoe"],
    ]);
  });

  it("filters by query before grouping", () => {
    const groups = buildGroups([jarvan, fiora, ezreal], "family", "laur", null);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.contacts.map((c) => c.uid)).toEqual(["l1"]);
  });
});

describe("contact ids", () => {
  it("uses a URL-safe uid as-is", () => {
    const contact = makeContact({ uid: "550e8400-e29b-41d4-a716-446655440000" });
    expect(contactIdOf(contact)).toBe("550e8400-e29b-41d4-a716-446655440000");
  });

  it("falls back to a stable hash for unsafe uids", () => {
    const contact = makeContact({
      uid: "un safe/uid",
      href: "https://dav.example.com/cards/1.vcf",
    });
    expect(contactIdOf(contact)).toMatch(/^h[0-9a-f]{8}$/);
    expect(contactIdOf(contact)).toBe(contactIdOf(contact));
  });

  it("hashes the href when the uid is empty", () => {
    const contact = makeContact({ uid: "", href: "https://dav.example.com/cards/2.vcf" });
    expect(contactIdOf(contact)).toMatch(/^h[0-9a-f]{8}$/);
  });

  it("finds a contact by id and returns undefined when missing", () => {
    const contacts = [makeContact({ uid: "a" }), makeContact({ uid: "b" })];
    expect(contactById(contacts, "a")?.uid).toBe("a");
    expect(contactById(contacts, "zz")).toBeUndefined();
  });
});

describe("empty handlings", () => {
  it("buildGroups with no contacts returns no groups", () => {
    expect(buildGroups([], "family", "", null)).toEqual([]);
  });

  it("trailingValueOf is null for a nameless, orgless card", () => {
    expect(trailingValueOf(makeContact({ family: "", given: "", fn: "" }))).toBeNull();
  });
});

describe("isOrgCard", () => {
  it("holds for a card named after its organisation, or not named at all", () => {
    expect(isOrgCard(makeContact({ family: "", given: "", fn: "Acme SA", org: "Acme SA" }))).toBe(
      true,
    );
    expect(isOrgCard(makeContact({ family: "", given: "", fn: "", org: "Acme" }))).toBe(true);
  });

  it("doesn't hold for a person, or a name of its own", () => {
    expect(isOrgCard(makeContact({ family: "Medarda", given: "Mel", org: "Conseil" }))).toBe(false);
    expect(isOrgCard(makeContact({ family: "", given: "", fn: "Maman", org: "Acme" }))).toBe(false);
    expect(isOrgCard(makeContact({ family: "", given: "", fn: "Acme SA" }))).toBe(false);
  });

  it("holds for an organisation with units, named after the organisation", () => {
    const contact = parse(
      "BEGIN:VCARD\r\nVERSION:3.0\r\nUID:acme\r\nFN:ACME\r\nN:;;;;\r\nORG:ACME;Sales\r\nEND:VCARD",
    );
    expect(isOrgCard(contact)).toBe(true);
  });
});

describe("N components holding several values", () => {
  // RFC 6350 §6.2.2; ical.js reads such a component as an array.
  const alix = parse(
    ["BEGIN:VCARD", "VERSION:3.0", "UID:alix", "FN:", "N:Test;Alice,Alix;;;", "END:VCARD"].join(
      "\r\n",
    ),
  );

  it("sorts and groups the card by the values read as one text", () => {
    const other = makeContact({ uid: "zoe", family: "Abel", given: "Zoé" });
    const groups = buildGroups([other, alix], "given", "", null);
    expect(groups.map((g) => [g.letter, g.contacts.map((c) => c.uid)])).toEqual([
      ["A", ["alix"]],
      ["Z", ["zoe"]],
    ]);
    expect(namePartsOf(alix).display).toBe("Test Alice, Alix");
  });

  it("finds the card by any of the values", () => {
    expect(matchesQuery(searchTargetOf(alix, null), "alix")).toBe(true);
    expect(buildGroups([alix], "family", "alix", null).flatMap((g) => g.contacts)).toEqual([alix]);
  });
});

describe("railSlotOf", () => {
  it("gives a letter its own slot, or the dot that hides it", () => {
    expect(railSlotOf(RAIL_LETTERS, RAIL_LETTERS, "M")).toBe(12);
    // A • E • I • N • R • V • #
    const short = railSlots(RAIL_LETTERS, 13 * RAIL_SLOT_MIN);
    for (const [slot, letter] of short.entries()) {
      if (letter !== null) expect(railSlotOf(RAIL_LETTERS, short, letter)).toBe(slot);
    }
    for (const [index, letter] of RAIL_LETTERS.entries()) {
      const slot = railSlotOf(RAIL_LETTERS, short, letter);
      expect(slot).toBeGreaterThanOrEqual(0);
      if (short[slot] !== null) continue;
      expect(RAIL_LETTERS.indexOf(short[slot - 1] ?? "")).toBeLessThan(index);
      expect(RAIL_LETTERS.indexOf(short[slot + 1] ?? "")).toBeGreaterThan(index);
    }
  });

  it("has none for an unknown letter or an empty rail", () => {
    expect(railSlotOf(RAIL_LETTERS, RAIL_LETTERS, "é")).toBe(-1);
    expect(railSlotOf(RAIL_LETTERS, [], "A")).toBe(-1);
  });
});

describe("railIndexAt", () => {
  const short = railSlots(RAIL_LETTERS, RAIL_SLOT_MIN * 13);

  it("maps a full rail evenly onto the 27 letters", () => {
    expect(railIndexAt(RAIL_LETTERS, RAIL_LETTERS, 0)).toBe(0);
    expect(railIndexAt(RAIL_LETTERS, RAIL_LETTERS, 0.5)).toBe(13);
    expect(railIndexAt(RAIL_LETTERS, RAIL_LETTERS, 1)).toBe(26);
  });

  it("gives a shown letter anywhere in its slot", () => {
    expect(short).toEqual(["A", null, "E", null, "J", null, "N", null, "R", null, "W", null, "#"]);
    for (const offset of [0.01, 0.5, 0.99]) {
      expect(railIndexAt(RAIL_LETTERS, short, offset / 13)).toBe(0);
      expect(railIndexAt(RAIL_LETTERS, short, (2 + offset) / 13)).toBe(4);
      expect(railIndexAt(RAIL_LETTERS, short, (12 + offset) / 13)).toBe(26);
    }
  });

  it("spreads a dot's slot over the letters it hides", () => {
    // Between A and E, the dot stands for B, C and D.
    expect(
      [0.1, 0.5, 0.9].map((offset) => railIndexAt(RAIL_LETTERS, short, (1 + offset) / 13)),
    ).toEqual([1, 2, 3]);
  });

  it("clamps outside the column and has no letter on an empty rail", () => {
    expect(railIndexAt(RAIL_LETTERS, short, -1)).toBe(0);
    expect(railIndexAt(RAIL_LETTERS, short, 2)).toBe(26);
    expect(railIndexAt(RAIL_LETTERS, [], 0.5)).toBeUndefined();
  });
});
