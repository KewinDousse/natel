/**
 * Tests for how a content line's structured values and parameters are read
 * (ADR 068). A line written with String.raw holds each backslash as the card
 * does.
 */
import ICAL from "ical.js";
import { describe, expect, it } from "vitest";
import { typeValuesOf } from "@/model/contact";
import { parse, serialise } from "@/vcard";

const card = (lines: string[]) => parse(["BEGIN:VCARD", ...lines, "END:VCARD", ""].join("\r\n"));
const unfolded = (text: string) => text.replace(/\r?\n[ \t]/g, "");
/** The card's unfolded text once an edit of another field is saved. */
const savedAfterEdit = (contact: ReturnType<typeof parse>) => {
  contact.fields.note = "edited";
  return unfolded(serialise(contact));
};
/** The parameters ical.js holds for the card's first TEL. */
const telParams = (version: string, line: string) => {
  const json: unknown = card([`VERSION:${version}`, "FN:X", line])
    .raw.getFirstProperty("tel")
    ?.toJSON();
  return Array.isArray(json) ? json[1] : undefined;
};

// An ical.js upgrade that renames a reader would otherwise leave it unpatched.
it("installs the readers on ical.js", () => {
  const parser = ICAL.parse as unknown as Record<string, (...args: unknown[]) => unknown>;
  const designSet = ICAL.design.vcard;
  expect(parser._parseValue?.(String.raw`a\\;b`, "text", designSet)).toBe(String.raw`a\\;b`);
  expect(
    parser._parseMultiValue?.(String.raw`a\\;b`, ";", "text", [], null, designSet, ";"),
  ).toEqual(["a\\", "b"]);
  expect(parser._parseParameters?.(';TYPE="home",work:1', 0, designSet)).toEqual([
    { type: ["home", "work"] },
    "",
    17,
  ]);
});

const lines = [
  String.raw`N:Doe\\;John;;;`,
  String.raw`ADR:;;a\\;b;;;;`,
  String.raw`ORG:Acme\\;Sales`,
  String.raw`CATEGORIES:one\\,two`,
  String.raw`NICKNAME:nick\\,other`,
];

describe("escaped backslash before a separator", () => {
  for (const version of ["2.1", "3.0", "4.0"]) {
    it(`splits a ${version} card's values after \\\\ and keeps them through saves`, () => {
      const contact = card([`VERSION:${version}`, "FN:X", ...lines]);
      expect(contact.fields.n).toMatchObject({ family: "Doe\\", given: "John" });
      expect(contact.fields.adr[0]).toMatchObject({ street: "a\\", locality: "b" });
      expect(contact.fields.org).toBe("Acme\\");
      expect(contact.fields.nickname).toBe("nick\\");

      const saved = savedAfterEdit(contact);
      const resaved = savedAfterEdit(parse(saved));
      for (const line of lines) {
        expect(saved).toContain(line);
        expect(resaved).toContain(line);
      }
    });
  }

  it("still reads a backslash and an escaped separator after it as one part", () => {
    const contact = card([
      "VERSION:4.0",
      "FN:X",
      String.raw`ADR:;;a\\\;b;c;;;;`,
      String.raw`N:Doe\\\,Jr;John;;;`,
    ]);
    expect(contact.fields.adr[0]).toMatchObject({ street: "a\\;b", locality: "c" });
    expect(contact.fields.n).toMatchObject({ family: "Doe\\,Jr", given: "John" });
  });

  it("splits a comma list after an escaped backslash in a structured part", () => {
    const source = String.raw`N:Doe;John;Paul\\\\,Ann;;`;
    expect(savedAfterEdit(card(["VERSION:4.0", "FN:X", source]))).toContain(source);
  });

  it("splits a line folded between the two backslashes", () => {
    const line = String.raw`ADR:;;a\\;b;;;;`;
    const at = line.indexOf("\\") + 1;
    const contact = card(["VERSION:4.0", "FN:X", `${line.slice(0, at)}\r\n ${line.slice(at)}`]);
    expect(contact.fields.adr[0]).toMatchObject({ street: "a\\", locality: "b" });
    expect(savedAfterEdit(contact)).toContain(line);
  });

  it("keeps a part ending in a backslash", () => {
    const source = [String.raw`ORG:Acme\\;Sales\\`, String.raw`CATEGORIES:a\\,b\\`];
    const contact = card(["VERSION:4.0", "FN:X", ...source]);
    expect(contact.fields.org).toBe("Acme\\");
    const saved = savedAfterEdit(contact);
    for (const line of source) expect(saved).toContain(line);
  });
});

describe("a backslash in a parameter value", () => {
  for (const version of ["2.1", "3.0", "4.0"]) {
    it(`is written back as read in an untouched ${version} property`, () => {
      const contact = card([
        `VERSION:${version}`,
        "FN:X",
        'X-A;X-P="a\\\\;b":v',
        'X-B;X-R="c\\,d":v',
        'X-C;X-P="e\\\\,f":v',
        "X-D;X-P=g\\n:v",
        'X-F;X-P="x^^\\n":v',
        "X-G;X-P=y\\N:v",
        "TEL;TYPE=h\\,cell:+41 79 000 00 00",
        'ADR;LABEL="1 Rue du Lac\\n1000 Lausanne, Suisse":;;1 Rue du Lac;Lausanne;;1000;Suisse',
      ]);
      contact.fields.note = "edited";
      const once = serialise(contact);
      const text = unfolded(serialise(parse(once)));
      expect(text).toContain('X-A;X-P="a\\\\;b":v');
      expect(text).toContain('X-B;X-R="c\\,d":v');
      expect(text).toContain('X-C;X-P="e\\\\,f":v');
      expect(text).toContain("X-D;X-P=g\\n:v");
      expect(text).toContain("X-F;X-P=x^^\\n:v");
      expect(text).toContain("X-G;X-P=y\\N:v");
      expect(text).toContain("TEL;TYPE=h\\,cell:+41 79 000 00 00");
      expect(text).toContain('LABEL="1 Rue du Lac\\n1000 Lausanne, Suisse"');
      expect(unfolded(once)).toBe(text);
    });
  }

  // Malformed: the only `:` is inside the quotes, so ical.js garbles the line.
  it("still reads a line whose only `:` is in a quoted value with a backslash", () => {
    const saved = savedAfterEdit(card(["VERSION:4.0", "FN:X", String.raw`X-A;LABEL=":;;\\:"a`]));
    expect(saved).toContain(String.raw`X-A;LABEL=":;;\\:":"a`);
  });

  it("splits TYPE at a comma a backslash precedes", () => {
    const contact = card(["VERSION:4.0", "FN:X", "TEL;TYPE=h\\,cell:+41 79 000 00 00"]);
    const tel = contact.fields.tel[0];
    expect(tel && typeValuesOf(tel)).toEqual(["h\\", "cell"]);
  });
});

describe("a parameter list with quoted values", () => {
  for (const version of ["2.1", "3.0", "4.0"]) {
    it(`keeps every value of an untouched ${version} property`, () => {
      const contact = card([
        `VERSION:${version}`,
        "FN:X",
        'TEL;TYPE="home",cell:+41 79 000 00 01',
        'TEL;TYPE=work,"voice":+41 79 000 00 02',
        'TEL;TYPE="work","fax";X-A=1:+41 79 000 00 03',
        'X-A;TYPE=work,"a;b";X-B=1:v',
        'X-B;TYPE=work,"a:b":v',
        'X-C;X-P="q",r:v',
        'X-D;TYPE=home,"wo^\'rk":v',
      ]);
      contact.fields.note = "edited";
      const once = serialise(contact);
      const text = unfolded(serialise(parse(once)));
      expect(text).toContain("TEL;TYPE=home,cell:+41 79 000 00 01");
      expect(text).toContain("TEL;TYPE=work,voice:+41 79 000 00 02");
      expect(text).toContain("TEL;TYPE=work,fax;X-A=1:+41 79 000 00 03");
      expect(text).toContain('X-A;TYPE=work,"a;b";X-B=1:v');
      expect(text).toContain('X-B;TYPE=work,"a:b":v');
      expect(text).toContain('X-C;X-P="q,r":v');
      expect(text).toContain("X-D;TYPE=home,wo^'rk:v");
      expect(unfolded(once)).toBe(text);
    });
  }

  it("reads each quoted value as one type", () => {
    const contact = card([
      "VERSION:4.0",
      "FN:X",
      'TEL;TYPE="home",cell:+41 79 000 00 01',
      'TEL;TYPE=work,"voice":+41 79 000 00 02',
      'TEL;TYPE="work",cell;TYPE=pref:+41 79 000 00 03',
    ]);
    expect(contact.fields.tel.map(typeValuesOf)).toEqual([
      ["home", "cell"],
      ["work", "voice"],
      ["work", "cell", "pref"],
    ]);
  });

  it("reads and saves a quoted list after a repeated single type as one list", () => {
    const lines = ['TEL;TYPE=home;TYPE="work",cell:1', 'EMAIL;TYPE=home;TYPE="work",cell:a@b.ch'];
    const contact = card(["VERSION:4.0", "FN:X", ...lines]);
    const tel = contact.fields.tel[0];
    expect(tel && typeValuesOf(tel)).toEqual(["home", "work", "cell"]);
    const saved = savedAfterEdit(contact);
    expect(saved).toContain("TEL;TYPE=home,work,cell:1");
    expect(saved).toContain("EMAIL;TYPE=home,work,cell:a@b.ch");
  });

  it("reads a list as ical.js reads the same list without quotes", () => {
    const unquoted = telParams("4.0", "TEL;TYPE=home,cell;X-A=1;TYPE=pref:1");
    expect(unquoted).toMatchObject({ "x-a": "1" });
    expect(telParams("4.0", 'TEL;TYPE="home",cell;X-A=1;TYPE=pref:1')).toEqual(unquoted);
  });

  it("reads a list after a vCard 2.1 bare parameter as ical.js reads it without quotes", () => {
    const unquoted = telParams("2.1", "TEL;HOME;TYPE=a,b:1");
    expect(unquoted).toEqual({ "home;type": "a,b" });
    expect(telParams("2.1", 'TEL;HOME;TYPE="a",b:1')).toEqual(unquoted);
    expect(savedAfterEdit(card(["VERSION:2.1", "FN:X", 'TEL;HOME;TYPE="a",b:1']))).toContain(
      'TEL;HOME;TYPE="a,b":1',
    );
  });

  // Known gaps, recorded in ADR 068.
  it("writes a single-valued parameter's list as one value", () => {
    const saved = savedAfterEdit(card(["VERSION:4.0", "FN:X", 'X-C;X-P="q",r:v']));
    expect(saved).toContain('X-C;X-P="q,r":v');
  });

  it("leaves a list before a trailing bare parameter to ical.js, which drops both", () => {
    const saved = savedAfterEdit(card(["VERSION:2.1", "FN:X", 'TEL;TYPE="a",b;HOME:1']));
    expect(saved).toContain("TEL;TYPE=a:1");
  });

  // ical.js reads these lines on its own.
  it("leaves a single quoted value and a malformed list to ical.js", () => {
    const contact = card([
      "VERSION:4.0",
      "FN:X",
      'ADR;LABEL="a;b":;;x;;;;',
      'TEL;TYPE="a,b":1',
      'TEL;TYPE="a"b,c:2',
      'TEL;TYPE= "home",work:3',
    ]);
    contact.fields.note = "edited";
    const text = unfolded(serialise(contact));
    expect(text).toContain('ADR;LABEL="a;b":;;x;;;;');
    expect(text).toContain("TEL;TYPE=a,b:1");
    expect(text).toContain("TEL;TYPE=a:2");
    expect(text).toContain("TEL;TYPE= ^'home^',work:3");
  });
});
