/**
 * Tests for a TYPE parameter given more than once, one of them a list (ADR 070).
 */
import { describe, expect, it } from "vitest";
import { typeValuesOf } from "@/model/contact";
import { parse, serialise } from "@/vcard";

const card = (lines: string[]) => parse(["BEGIN:VCARD", ...lines, "END:VCARD", ""].join("\r\n"));

const unfolded = (text: string) => text.replace(/\r?\n[ \t]/g, "");

/** The TEL line's TYPE values, in order, read from a written card. */
const writtenTypes = (text: string): string[] => {
  const line = unfolded(text)
    .split(/\r?\n/)
    .find((l) => l.startsWith("TEL"));
  const params = (line ?? "").split(":")[0]?.split(";").slice(1) ?? [];
  return params.flatMap((p) => (/^type=/i.test(p) ? p.slice(5).split(",") : []));
};

describe("a TYPE parameter given more than once", () => {
  const cases = [
    { params: "TYPE=pref;TYPE=work,cell", types: ["pref", "work", "cell"] },
    { params: "TYPE=work,cell;TYPE=pref", types: ["work", "cell", "pref"] },
    { params: "TYPE=a,b;TYPE=c,d", types: ["a", "b", "c", "d"] },
    { params: "TYPE=work;TYPE=cell", types: ["work", "cell"] },
  ];
  for (const version of ["2.1", "3.0", "4.0"]) {
    for (const { params, types } of cases) {
      it(`keeps every type of ${params} in a ${version} card through an unrelated edit`, () => {
        const contact = card([
          `VERSION:${version}`,
          "FN:A",
          "N:;A;;;",
          `TEL;${params}:+41 79 000 00 00`,
        ]);
        const tel = contact.fields.tel[0];
        expect(tel && typeValuesOf(tel)).toEqual(types);
        contact.fields.note = "edited";
        const text = serialise(contact);
        expect(writtenTypes(text)).toEqual(types);
        expect(unfolded(text)).toContain(":+41 79 000 00 00");
        const again = parse(text);
        again.fields.title = "again";
        expect(writtenTypes(serialise(again))).toEqual(types);
      });
    }
  }

  it("is read as one list in a card nested in a 2.1 AGENT too", () => {
    const contact = card([
      "VERSION:2.1",
      "FN:A",
      "AGENT:",
      "BEGIN:VCARD",
      "VERSION:2.1",
      "FN:B",
      "TEL;TYPE=pref;TYPE=work,cell:+41 79 000 00 01",
      "END:VCARD",
      "TEL;TYPE=home:+41 79 000 00 00",
    ]);
    contact.fields.note = "edited";
    expect(unfolded(serialise(contact))).toMatch(/TEL;TYPE=pref,work,cell[;:].*\+41 79 000 00 01/);
  });
});
