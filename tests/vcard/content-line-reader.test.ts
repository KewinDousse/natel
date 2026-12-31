/**
 * Tests for how a content line's structured values and parameters are read
 * (ADR 068). A line written with String.raw holds each backslash as the card
 * does.
 */
import ICAL from "ical.js";
import { describe, expect, it } from "vitest";
import { typeValuesOf } from "@/model/contact";
import { parse, serialise } from "@/vcard";
import { componentOf } from "@/vcard/raw";

const card = (lines: string[]) => parse(["BEGIN:VCARD", ...lines, "END:VCARD", ""].join("\r\n"));
const unfolded = (text: string) => text.replace(/\r?\n[ \t]/g, "");
/** The card's unfolded text once an edit of another field is saved. */
const savedAfterEdit = (contact: ReturnType<typeof parse>) => {
  contact.fields.note = "edited";
  return unfolded(serialise(contact));
};
/** The parameters ical.js holds for the card's first TEL. */
const telParams = (version: string, line: string) => {
  const json: unknown = componentOf(card([`VERSION:${version}`, "FN:X", line]).raw)
    .getFirstProperty("tel")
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
  const written = [
    "TEL;TYPE=home,cell:+41 79 000 00 01",
    "TEL;TYPE=work,voice:+41 79 000 00 02",
    "TEL;TYPE=work,fax;X-A=1:+41 79 000 00 03",
    'X-A;TYPE=work,"a;b";X-B=1:v',
    'X-B;TYPE=work,"a:b":v',
    'X-C;X-P="q,r":v',
    "X-D;TYPE=home,wo^'rk:v",
  ];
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
      for (const line of written) expect(text).toContain(line);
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

  it("reads a list after a bare parameter in 3.0 as ical.js reads it without quotes", () => {
    const unquoted = telParams("3.0", "TEL;HOME;TYPE=a,b:1");
    expect(unquoted).toEqual({ "home;type": ["a", "b"] });
    expect(telParams("3.0", 'TEL;HOME;TYPE="a",b:1')).toEqual(unquoted);
    expect(savedAfterEdit(card(["VERSION:3.0", "FN:X", 'TEL;HOME;TYPE="a",b:1']))).toContain(
      "TEL;HOME;TYPE=a,b:1",
    );
  });

  // A known gap, recorded in ADR 068.
  it("writes a single-valued parameter's list as one value", () => {
    const saved = savedAfterEdit(card(["VERSION:4.0", "FN:X", 'X-C;X-P="q",r:v']));
    expect(saved).toContain('X-C;X-P="q,r":v');
  });

  it("reads a list before a trailing bare parameter as with the bare parameter first", () => {
    expect(telParams("3.0", 'TEL;TYPE="a",b;HOME:1')).toEqual(
      telParams("3.0", 'TEL;HOME;TYPE="a",b:1'),
    );
    const lines = ['TEL;TYPE="a",b;HOME:1', "TEL;TYPE=a,b;HOME:2", "TEL;HOME;TYPE=a,b:3"];
    const saved = savedAfterEdit(card(["VERSION:3.0", "FN:X", ...lines]));
    const resaved = savedAfterEdit(parse(saved));
    for (const value of ["1", "2", "3"]) {
      expect(saved).toContain(`TEL;HOME;TYPE=a,b:${value}`);
      expect(resaved).toContain(`TEL;HOME;TYPE=a,b:${value}`);
    }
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

describe("a bare parameter that ends the list", () => {
  for (const version of ["3.0", "4.0"]) {
    it(`is read and kept in an untouched ${version} property`, () => {
      expect(telParams(version, "TEL;TYPE=a;HOME:1")).toEqual(
        telParams(version, "TEL;HOME;TYPE=a:1"),
      );
      const contact = card([
        `VERSION:${version}`,
        "FN:X",
        "TEL;TYPE=a;HOME:1",
        "TEL;X-A=1;TYPE=b;HOME;VOICE:2",
        'X-A;X-P="c:d";WORK:v',
      ]);
      const saved = savedAfterEdit(contact);
      const resaved = savedAfterEdit(parse(saved));
      for (const line of [
        "TEL;HOME;TYPE=a:1",
        "TEL;X-A=1;HOME;VOICE;TYPE=b:2",
        'X-A;WORK;X-P="c:d":v',
      ]) {
        expect(saved).toContain(line);
        expect(resaved).toContain(line);
      }
      expect(resaved).toBe(saved);
    });
  }

  it("reads a line whose value holds a `=`", () => {
    const saved = savedAfterEdit(
      card(["VERSION:3.0", "FN:X", "PHOTO;ENCODING=b;PNG:iVBORw0KGgo="]),
    );
    expect(saved).toContain("\r\nPHOTO;ENCODING=b;PNG:iVBORw0KGgo=\r\n");
  });

  it("is never joined to VALUE, so a value with a comma is kept", () => {
    const tel = card(["VERSION:3.0", "FN:X", "TEL;VALUE=uri;HOME:tel:+1,2"]);
    expect(savedAfterEdit(tel)).toContain("\r\nTEL;VALUE=URI;HOME:tel:+1,2\r\n");
    const bday = savedAfterEdit(card(["VERSION:4.0", "FN:X", "BDAY;VALUE=text;X:circa 1800"]));
    expect(bday).toContain("\r\nBDAY;VALUE=TEXT;X:circa 1800\r\n");
    expect(bday.match(/VALUE=/g)).toHaveLength(1);
  });

  it("is not moved before ENCODING or VALUE, so a photo still shows", () => {
    const contact = card(["VERSION:3.0", "FN:X", "PHOTO;TYPE=JPEG;ENCODING=b;X:/9j/4A=="]);
    expect(contact.photo).not.toBeNull();
    expect(savedAfterEdit(contact)).toContain("PHOTO;X;TYPE=JPEG;ENCODING=b:/9j/4A==");
  });

  it("leaves a list without one to ical.js", () => {
    const lines = ["TEL;HOME;TYPE=a:1", "TEL;TYPE=a,b:2", "X-A;X-P=a;X-Q=b:v"];
    const saved = savedAfterEdit(card(["VERSION:3.0", "FN:X", ...lines]));
    for (const line of lines) expect(saved).toContain(line);
  });
});

describe("a bare parameter in a card with VERSION 2.1 or none", () => {
  const versions = [["VERSION:2.1"], []];
  const typesOf = (header: string[], line: string) => {
    const tel = card([...header, "FN:X", line]).fields.tel[0];
    return tel ? typeValuesOf(tel) : undefined;
  };

  for (const header of versions) {
    const name = header[0] ?? "no VERSION";
    it(`is read as a type wherever it stands, with ${name}`, () => {
      expect(typesOf(header, "TEL;CELL:1")).toEqual(["cell"]);
      expect(typesOf(header, "TEL;HOME;WORK:1")).toEqual(["home", "work"]);
      expect(typesOf(header, "TEL;TYPE=CELL;HOME:1")).toEqual(["cell", "home"]);
      expect(typesOf(header, "TEL;HOME;TYPE=CELL:1")).toEqual(["home", "cell"]);
      expect(typesOf(header, "TEL;X-A=1;HOME:1")).toEqual(["home"]);
    });

    it(`shows a photo whose image type is bare, with ${name}`, () => {
      for (const line of [
        "PHOTO;ENCODING=BASE64;JPEG:/9j/4A==",
        "PHOTO;JPEG;ENCODING=BASE64:/9j/4A==",
      ]) {
        expect(card([...header, "FN:X", line]).photo).not.toBeNull();
      }
    });
  }

  it("is saved as a comma list, the same on each save", () => {
    const lines = [
      "TEL;CELL:1",
      "TEL;TYPE=CELL;HOME:2",
      "TEL;X-A=1;HOME:3",
      'X-A;X-P="c;d";WORK:v',
      "TEL;HOME;TYPE=WORK:4",
    ];
    const saved = savedAfterEdit(card(["VERSION:2.1", "FN:X", ...lines]));
    for (const line of [
      "TEL;TYPE=CELL:1",
      "TEL;TYPE=CELL,HOME:2",
      "TEL;TYPE=HOME,WORK:4",
      "TEL;X-A=1;TYPE=HOME:3",
      'X-A;X-P="c;d";TYPE=WORK:v',
    ]) {
      expect(saved).toContain(line);
    }
    expect(savedAfterEdit(parse(saved))).toBe(saved);
  });

  it("follows 3.0 and 4.0's rules in a card with another version", () => {
    const contact = card(["VERSION:4.1", "FN:X", "TEL;TYPE=a;HOME:1", "TEL;TYPE=b,c:2"]);
    const saved = savedAfterEdit(contact);
    expect(saved).toContain("TEL;HOME;TYPE=a:1");
    expect(saved).toContain("TEL;TYPE=b,c:2");
  });

  it("is saved as an encoding or a value kind when it is one", () => {
    const lines = ["X-N;QUOTED-PRINTABLE;CHARSET=UTF-8:=C3=A9", "X-U;url:http://a", "TEL; CELL :1"];
    const saved = savedAfterEdit(card(["VERSION:2.1", "FN:X", ...lines]));
    for (const line of [
      "X-N;ENCODING=QUOTED-PRINTABLE;CHARSET=UTF-8:=C3=A9",
      "X-U;VALUE=URL:http://a",
      "TEL;TYPE=CELL:1",
    ]) {
      expect(saved).toContain(line);
    }
    expect(card(["VERSION:2.1", "FN:X", "PHOTO;BASE64;JPEG:/9j/4A=="]).photo).not.toBeNull();
  });
});

describe("a bare parameter in a card with VERSION 3.0 or 4.0", () => {
  it("is read as malformed in a card with a grouped VERSION:4.0", () => {
    const saved = savedAfterEdit(card(["A.VERSION:4.0", "FN:X", "TEL;TYPE=a;HOME:1"]));
    expect(saved).toContain("TEL;HOME;TYPE=a:1");
  });

  it("opens a card whose list holds bare parameters only, and keeps them", () => {
    const contact = card(["VERSION:3.0", "FN:X", "TEL;CELL:1"]);
    expect(savedAfterEdit(contact)).toContain("\r\nTEL;CELL:1\r\n");
  });
});
