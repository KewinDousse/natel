/**
 * A card nested in another, such as a vCard 2.1 `AGENT` (ADR 079): a save of
 * another field keeps what the nested card holds and what follows it.
 */
import { describe, expect, it } from "vitest";
import { parse, readImportCard, serialise } from "@/vcard";

const text = (lines: string[]) => ["BEGIN:VCARD", ...lines, "END:VCARD", ""].join("\r\n");
const unfold = (card: string) => card.replace(/\r\n[ \t]/g, "");

const untouched = [
  "GEO:geo:46.5,6.6",
  "SOURCE:https://example.org/a.vcf",
  "TEL:+41 79",
  "BDAY:19870412",
  "ANNIVERSARY:20000101",
  "TZ:Europe/Zurich",
  "IMPP:xmpp:ada@example.org",
];

const savedAfterEdit = (card: string): string => {
  const contact = parse(card);
  contact.fields.org = "Acme";
  return unfold(serialise(contact));
};

const linesOf = (card: string) => card.split("\r\n").filter((line) => line.length > 0);

/** The lines of the first card nested in a saved card, from BEGIN to END. */
const nestedLines = (saved: string): string[] => {
  const lines = linesOf(saved);
  const begin = lines.indexOf("BEGIN:VCARD", 1);
  return lines.slice(begin, lines.indexOf("END:VCARD", begin) + 1);
};

describe.each([
  ["without VERSION", []],
  ["with VERSION:2.1", ["VERSION:2.1"]],
  ["with a grouped VERSION:4.0", ["ITEM1.VERSION:4.0"]],
  ["with VERSION:4.0", ["VERSION:4.0"]],
])("a card %s that holds a nested card", (_, version) => {
  it.each([
    ["without VERSION", []],
    ["with VERSION:2.1", ["VERSION:2.1"]],
    ["with VERSION:3.0", ["VERSION:3.0"]],
    ["with VERSION:4.0", ["VERSION:4.0"]],
  ])("keeps the properties of a nested card %s as written", (__, nestedVersion) => {
    const nested = text([...nestedVersion, "FN:B", "BDAY:12 avril 1987", ...untouched]);
    const saved = savedAfterEdit(text([...version, "FN:A", "AGENT:", ...linesOf(nested)]));
    expect(nestedLines(saved)).toEqual(linesOf(nested));
  });

  it("keeps the properties written after the nested card", () => {
    const nested = linesOf(text(["VERSION:2.1", "FN:B"]));
    const saved = savedAfterEdit(text([...version, "FN:A", "AGENT:", ...nested, ...untouched]));
    for (const line of untouched) expect(saved).toContain(`\r\n${line}\r\n`);
    expect(nestedLines(saved)).toEqual(nested);
  });

  it("reads a birthday written after the nested card", () => {
    const nested = linesOf(text(["FN:B", "BDAY:20010203"]));
    const contact = parse(text([...version, "FN:A", "AGENT:", ...nested, "BDAY:19870412"]));
    expect(contact.fields.bday).toMatchObject({ year: 1987, month: 4, day: 12 });
  });

  it("keeps a card nested in the nested card as written", () => {
    const inner = linesOf(text(["FN:C", "BDAY:12 avril 1987", "TEL:1"]));
    const nested = linesOf(text(["FN:B", "AGENT:", ...inner, "GEO:geo:1,2"]));
    const saved = savedAfterEdit(text([...version, "FN:A", "AGENT:", ...nested, "TEL:2"]));
    for (const line of ["BDAY:12 avril 1987", "TEL:1", "GEO:geo:1,2", "TEL:2"]) {
      expect(saved).toContain(`\r\n${line}\r\n`);
    }
    expect(saved).not.toMatch(/VERSION:4\.0[\s\S]*VERSION:4\.0/);
  });

  it("keeps a nested card that opens with a folded BEGIN or in lower case", () => {
    for (const begin of ["BEGIN:VC\r\n ARD", "begin:vcard"]) {
      const card = text([...version, "FN:A", "AGENT:", begin, "TEL:1", "END:VCARD", "TEL:2"]);
      const saved = savedAfterEdit(card);
      expect(saved).toContain("\r\nTEL:1\r\n");
      expect(saved).toContain("\r\nTEL:2\r\n");
      expect(saved.match(/VERSION/g) ?? []).toHaveLength(version.length);
    }
  });

  it("adds no VERSION to the card nor to the nested one", () => {
    const nested = linesOf(text(["FN:B"]));
    const saved = savedAfterEdit(text([...version, "FN:A", "AGENT:", ...nested]));
    expect(saved.match(/VERSION/g) ?? []).toHaveLength(version.length);
  });

  it("keeps a note with an unescaped comma whole in and after the nested card", () => {
    const nested = linesOf(text(["FN:B", "NOTE:b, c"]));
    const contact = parse(text([...version, "FN:A", "AGENT:", ...nested, "NOTE:hello, world"]));
    expect(contact.fields.note).toBe("hello, world");
    contact.fields.org = "Acme";
    const saved = serialise(contact);
    expect(saved).toContain("\r\nNOTE:hello\\, world\r\n");
    expect(saved).toContain("\r\nNOTE:b\\, c\r\n");
  });

  it("reads the card for an import", () => {
    const nested = linesOf(text(["UID:b", "FN:B"]));
    const card = text([...version, "UID:a", "FN:A", "AGENT:", ...nested]);
    expect(readImportCard(card)).toEqual({ uid: "a", name: "A" });
  });
});

describe("a 3.0 card that holds a nested card", () => {
  it("saves a nested birthday written in words as text, as it saves its own", () => {
    const nested = linesOf(text(["FN:B", "BDAY:12 avril 1987"]));
    const saved = savedAfterEdit(text(["VERSION:3.0", "FN:A", "AGENT:", ...nested]));
    expect(nestedLines(saved)).toEqual([
      "BEGIN:VCARD",
      "FN:B",
      "BDAY;VALUE=TEXT:12 avril 1987",
      "END:VCARD",
    ]);
  });

  it("saves a birthday written in words in a nested component that is no card as text", () => {
    const nested = ["BEGIN:X", "BDAY:12 avril 1987", "END:X"];
    const saved = savedAfterEdit(text(["VERSION:3.0", "FN:A", ...nested]));
    expect(saved).toContain("\r\nBDAY;VALUE=TEXT:12 avril 1987\r\n");
  });

  it("keeps the other properties in and after the nested card", () => {
    const kept = ["TEL:+41 79", "TZ:Europe/Zurich", "SOURCE:https://example.org/a.vcf"];
    const nested = linesOf(text(["FN:B", ...kept]));
    const saved = savedAfterEdit(text(["VERSION:3.0", "FN:A", "AGENT:", ...nested, ...kept]));
    expect(nestedLines(saved)).toEqual(nested);
    for (const line of kept) expect(saved.split(`\r\n${line}\r\n`)).toHaveLength(3);
  });
});
