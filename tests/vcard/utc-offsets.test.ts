/**
 * Tests for vCard UTC offsets, held as written in every version (ADR 061
 * and 089).
 */
import ICAL from "ical.js";
import { describe, expect, it } from "vitest";
import { applyDraft, buildDraft } from "@/lib/contact-edit";
import { unshownLinesOf } from "@/model/contact";
import { parse, serialise } from "@/vcard";

const cardOf = (version: string, lines: string[]) =>
  ["BEGIN:VCARD", `VERSION:${version}`, "FN:X", ...lines, "END:VCARD", ""].join("\r\n");

const savedWithOrg = (text: string, org: string) => {
  const contact = parse(text);
  return serialise(applyDraft(contact, { ...buildDraft(contact), org }));
};

const nested = (line: string) => [
  "AGENT:",
  "BEGIN:VCARD",
  "VERSION:4.0",
  "FN:Bob",
  line,
  "END:VCARD",
];

describe.each(["2.1", "4.0"])("a UTC offset in a %s card", (version) => {
  const lines = [
    "TZ;VALUE=UTC-OFFSET:",
    "TZ;VALUE=UTC-OFFSET:-0500",
    "TZ;VALUE=UTC-OFFSET:-05:00",
    "TZ;VALUE=UTC-OFFSET:Europe/Zurich",
    "BDAY;VALUE=UTC-OFFSET:",
    "BDAY;VALUE=UTC-OFFSET:+01:00",
  ];

  it.each(lines)("keeps %s as written, save after save", (line) => {
    const first = savedWithOrg(cardOf(version, [line]), "one");
    expect(first).toContain(`\r\n${line}\r\n`);
    expect(savedWithOrg(first, "two")).toContain(`\r\n${line}\r\n`);
  });

  it.each(lines)("keeps %s as written in a nested card, save after save", (line) => {
    const first = savedWithOrg(cardOf(version, nested(line)), "one");
    expect(first).toContain(`\r\n${line}\r\n`);
    expect(savedWithOrg(first, "two")).toContain(`\r\n${line}\r\n`);
  });

  it("is listed as written among the card's unshown properties", () => {
    const line = "TZ;VALUE=UTC-OFFSET:Europe/Zurich";
    const { unshown } = parse(cardOf(version, [line]));
    expect(unshownLinesOf(unshown, { datesShown: false })).toEqual([line]);
  });
});

describe.each(["2.1", "3.0", "4.0"])("a field typed utc-offset in a %s card", (version) => {
  it("shows its text, and an edit of it is escaped", () => {
    const contact = parse(cardOf(version, ["NOTE;VALUE=UTC-OFFSET:a\\,b"]));
    expect(contact.fields.note).toBe("a,b");
    contact.fields.note = "a,b\nTEL:1";
    const text = serialise(contact);
    expect(text).toContain("\r\nNOTE:a\\,b\\nTEL:1\r\n");
    expect(parse(text).fields.note).toBe("a,b\nTEL:1");
  });

  it("shows a birthday in words as text", () => {
    const contact = parse(cardOf(version, ["BDAY;VALUE=UTC-OFFSET:Mai\\, 1987"]));
    expect(contact.fields.bday).toMatchObject({ source: "Mai, 1987", valueType: "text" });
  });

  it("takes the date the user enters for a birthday", () => {
    const contact = parse(cardOf(version, ["BDAY;VALUE=UTC-OFFSET:"]));
    if (contact.fields.bday)
      contact.fields.bday = { ...contact.fields.bday, year: 1990, month: 5, day: 6 };
    const bday = serialise(contact).match(/^BDAY.*$/m)?.[0];
    expect(bday).toBe(version === "4.0" ? "BDAY:19900506" : "BDAY;VALUE=DATE:19900506");
  });
});

it("leaves the iCalendar utc-offset codec as it is", () => {
  expect(ICAL.design.icalendar.value["utc-offset"]?.toICAL("+02:00")).toBe("+0200");
});
