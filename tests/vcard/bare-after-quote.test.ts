/**
 * A parameter without a value written last among a line's parameters is kept
 * when an earlier value holds a quote past its start, or text after its
 * closing quote, and the rest of such a line still reads as ical.js reads it
 * (ADR 068).
 */
import { describe, expect, it } from "vitest";
import { applyDraft, buildDraft, type ContactDraft } from "@/lib/contact-edit";
import { parse, serialise } from "@/vcard";

const card = (version: string, lines: string[]) =>
  [
    "BEGIN:VCARD",
    ...(version ? [`VERSION:${version}`] : []),
    "FN:Ada",
    ...lines,
    "END:VCARD",
    "",
  ].join("\r\n");

const savedAfter = (text: string, change: (draft: ContactDraft) => void): string => {
  const draft = buildDraft(parse(text));
  change(draft);
  return serialise(applyDraft(parse(text), draft));
};

const orgChanged = (draft: ContactDraft) => {
  draft.org = "Acme";
};

/** The card's unfolded lines once saved twice, each time with another field changed. */
const savedTwice = (text: string): string[] =>
  savedAfter(savedAfter(text, orgChanged), (draft) => {
    draft.title = "Engineer";
  })
    .replace(/\r\n /g, "")
    .split("\r\n");

describe.each(["3.0", "4.0"])(
  "a %s line whose last parameter has no value, after a quote",
  (version) => {
    it.each([
      ['TEL;CELL;VALUE=a"b;VOICE:1', "TEL;VOICE;CELL;VALUE=a^'b:1"],
      ['TEL;VALUE=a"b;VOICE:1', "TEL;VOICE;TYPE=;VALUE=A^'B:1"],
      ['TEL;X-A=a"b;VOICE:1', "TEL;VOICE;X-A=a^'b:1"],
      ['TEL;TYPE=a"b;VOICE:1', "TEL;VOICE;TYPE=a^'b:1"],
      ['TEL;X-A=a"b";VOICE:1', "TEL;VOICE;X-A=a^'b^':1"],
      ['TEL;X-A=a"b;X-B=c"d;VOICE;HOME:1', "TEL;X-A=a^'b;VOICE;HOME;X-B=c^'d:1"],
      ['PHOTO;ENCODING=b;X-A=a"b;PNG:AAAA', "PHOTO;ENCODING=b;PNG;X-A=a^'b:AAAA"],
      ['TEL;X-A="a;b"c;VOICE:1', 'TEL;VOICE;X-A="a;b":1'],
      ['TEL;TYPE="home"x,work;VOICE:1', "TEL;VOICE;TYPE=home:1"],
      ['PHOTO;X-A=a"b;JPEG;BASE64:QUJD', "PHOTO;JPEG;BASE64;X-A=a^'b:QUJD"],
      ['TEL;X-A=a"b;URL:1', "TEL;URL;X-A=a^'b:1"],
      ['TEL;VALUE=a"b;VALUE=text;VOICE:1', "TEL;VALUE=TEXT;VOICE:1"],
      ['TEL;X-A=a,"b;VOICE:1', `TEL;VOICE;X-A="a,^'b":1`],
      ['item1.TEL;X-A=a"b;VOICE:1', "ITEM1.TEL;VOICE;X-A=a^'b:1"],
      [`TEL;X-A=a"${"b".repeat(80)};VOICE:1`, `TEL;VOICE;X-A=a^'${"b".repeat(80)}:1`],
      ['TEL;X-A=a"b;c,d;VOICE:1', "TEL;C,D;VOICE;X-A=a^'b:1"],
    ])("saves %s as %s, save after save", (line, saved) => {
      expect(savedTwice(card(version, [line]))).toContain(saved);
    });

    // ical.js reads `a"b,c` as a list only under a joined name an earlier
    // line made known, so each row has names no other test reads. `X-FOO` is
    // a property the save writes as it holds it.
    it.each([
      ["no other line", "QA", []],
      ["a line that joins the same name", "QB", ["TEL;QB;TYPE=x:2"]],
      ["a line that holds the joined name", "QC", ["TEL;VOICE;QC;TYPE=x:2"]],
    ])("keeps the parameter, with the same list, after %s", (_, name, before) => {
      const q = `${name}${version[0]}`;
      const lines = before.map((line) => line.replace(name, q));
      const text = card(version, [...lines, `X-FOO;${q};TYPE=a"b,c;VOICE:1`]);
      const saved = `X-FOO;VOICE;${q};TYPE=a^'b,c:1`;
      expect(savedAfter(text, orgChanged).split("\r\n")).toContain(saved);
      expect(savedTwice(text)).toContain(saved);
    });

    it("reads the parameter with the phone", () => {
      const text = card(version, ['TEL;X-A=a"b;VOICE:1']);
      expect(parse(text).fields.tel[0]?.params).toEqual({ "voice;x-a": 'a"b' });
    });

    it("reads the values of the parameter the names join as a list, from the first read", () => {
      const q = `qd${version[0]}`;
      const text = card(version, [`TEL;${q};TYPE=a"b,c;VOICE:1`]);
      expect(parse(text).fields.tel[0]?.params).toEqual({ [`voice;${q};type`]: ['a"b', "c"] });
    });

    it("reads a `TYPE` it adds beside a `VALUE` that holds a quote as an empty string", () => {
      const text = card(version, ['TEL;VALUE=a"b;VOICE:1']);
      expect(parse(text).fields.tel[0]?.params).toEqual({ "voice;type": "" });
    });

    it("keeps the `VALUE` of the line as written", () => {
      const line = 'BDAY;VALUE=DATE,X-APPLE-OMIT-YEAR=1604;X-A=a"b;VOICE:1604-05-03';
      expect(savedTwice(card(version, [line]))).toContain(
        "BDAY;VOICE;X-A=a^'b;VALUE=DATE,X-APPLE-OMIT-YEAR=1604:1604-05-03",
      );
    });

    it("leaves a list whose bare parameter is not the last one as it was", () => {
      expect(savedTwice(card(version, ['TEL;CELL;X-A="a;b"c:1']))).toContain(
        'TEL;CELL;X-A="a;b":1',
      );
    });

    it.each([
      // ical.js ends the list at a later `:` than the one the author meant.
      ['TEL;X-A=a"b;VOICE:a"b=c;d:e', `TEL;X-A=a^'b;VOICE:A"B=c:e`],
      // A quote past a comma is text to ical.js: `d` is part of the value.
      ['BDAY;X-A=a,"b;URL;voice:a"b=c;d:e', `BDAY;X-A="a,^'b";URL;VOICE:A"B=c:e`],
    ])("saves %s as before, as %s", (line, saved) => {
      expect(savedAfter(card(version, [line]), orgChanged).split("\r\n")).toContain(saved);
    });

    it("leaves a list where the move would hide a repeated parameter", () => {
      expect(savedTwice(card(version, ['TEL;X-A=a";VOICE;X-B=1;X-B=2;VOICE:1']))).toContain(
        "TEL;X-A=a^';VOICE;X-B=1;X-B=2:1",
      );
    });
  },
);

describe.each(["2.1", ""])(
  "a line whose last parameter has no value, after a quote, version '%s'",
  (version) => {
    it.each([
      ['TEL;CELL;VALUE=a"b;VOICE:1', "TEL;TYPE=CELL,VOICE;VALUE=A^'B:1"],
      ['TEL;X-A=a"b;VOICE:1', "TEL;X-A=a^'b;TYPE=VOICE:1"],
      ['TEL;TYPE=a"b;VOICE:1', "TEL;TYPE=a^'b,VOICE:1"],
      ['TEL;X-A=a"b;X-B=c"d;VOICE;HOME:1', "TEL;X-A=a^'b;X-B=c^'d;TYPE=VOICE,HOME:1"],
      ['TEL;X-A=a"b;c,d;VOICE:1', "TEL;X-A=a^'b;TYPE=c,d,VOICE:1"],
    ])("saves %s as %s", (line, saved) => {
      expect(savedTwice(card(version, [line]))).toContain(saved);
    });

    it("keeps the parameter from the first save, and names an earlier one at the second", () => {
      const first = savedAfter(card(version, ['TEL;CELL;X-A=a"b;VOICE:1']), orgChanged);
      expect(first.split("\r\n")).toContain("TEL;CELL;X-A=a^'b;TYPE=VOICE:1");
      expect(savedTwice(card(version, ['TEL;CELL;X-A=a"b;VOICE:1']))).toContain(
        "TEL;TYPE=CELL,VOICE;X-A=a^'b:1",
      );
    });

    it("finds the property value after a quoted `:`", () => {
      expect(savedTwice(card(version, ['TEL;X-A=a"b;X-A="a:b"c;VOICE:1']))).toContain(
        'TEL;X-A="a:b";TYPE=VOICE:1',
      );
    });

    it("leaves a list whose quoted value holds the `:` ical.js stops at", () => {
      expect(savedTwice(card(version, ['TEL;X-A=a"b,"c:d";X-B=e;VOICE:1']))).toContain(
        `TEL;X-A="a^'b,^'c":d";X-B=e;VOICE:1`,
      );
    });

    it("leaves a name in what ical.js reads as the property value", () => {
      expect(
        savedAfter(card(version, ['NOTE;X-A=a";X-B=";VOICE:"x";y:"z"']), orgChanged).split("\r\n"),
      ).toContain(`NOTE;X-A=a^';X-B=";TYPE=VOICE:":"x";y:"z"`);
    });

    it("leaves a type beside a name that is no type to ical.js", () => {
      expect(savedTwice(card(version, ['TEL;X-A=a"b;VOICE;URL:1']))).toContain("TEL;X-A=a^'b:1");
    });

    it("leaves a name made of white space to ical.js", () => {
      expect(savedTwice(card(version, ['TEL;X-A=a"b; :1']))).toContain("TEL;X-A=a^'b:1");
    });

    it("leaves a 2.1 name that is no type to ical.js", () => {
      expect(savedTwice(card(version, ['PHOTO;VALUE=a"b;URL:http://x']))).toContain(
        "PHOTO;VALUE=A^'B:http://x",
      );
    });
  },
);

describe("a nested card", () => {
  it("keeps the parameter, save after save", () => {
    const nested = [
      "AGENT:",
      "BEGIN:VCARD",
      "VERSION:3.0",
      "FN:Bob",
      'TEL;X-A=a"b;VOICE:1',
      "END:VCARD",
    ];
    expect(savedTwice(card("4.0", nested))).toContain("TEL;VOICE;X-A=a^'b:1");
  });
});

describe.each(["2.1", "3.0", "4.0", ""])(
  "a malformed list ical.js reads alone, version '%s'",
  (version) => {
    it.each([
      ['TEL;X-A=a,"b"c:1', `TEL;X-A="a,^'b^'c":1`],
      ['TEL;TYPE=a,"b"c:1', "TEL;TYPE=a,^'b^'c:1"],
      ['TEL;X-A=,""a:1', `TEL;X-A=",^'^'a":1`],
      ['TEL;X-A="qq",qm"qn:1', "TEL;X-A=qq:1"],
      ['BDAY;VALUE="qq",qm"qn:1987-05-03', "BDAY;VALUE=QQ:1987-05-03"],
    ])("still saves %s as %s", (line, saved) => {
      expect(savedTwice(card(version, [line]))).toContain(saved);
    });
  },
);

describe("a 4.0 list whose quoted value holds the `:` ical.js stops at", () => {
  it.each([
    ['TEL;X-A=x,"a:b"c;VOICE:1', `TEL;X-A="x,^'a":b"c;VOICE:1`],
    ['TEL;TYPE=work,"a:b"x;PREF:+41791234567', `TEL;TYPE=work,^'a:b"x;PREF:+41791234567`],
    ['TEL;X-A=a"b,"c:d";X-B=e;VOICE:1', `TEL;X-A="a^'b,^'c":d";X-B=e;VOICE:1`],
    ['NOTE;X-LABEL=a"b,"see: p. 3";HOME:hello', `NOTE;X-LABEL="a^'b,^'see": p. 3";HOME:hello`],
  ])("still saves %s as %s", (line, saved) => {
    expect(savedTwice(card("4.0", [line]))).toContain(saved);
  });
});

describe.each(["3.0", "4.0"])("a %s card with such a line beside others", (version) => {
  const others = [
    'TEL;TYPE="home",work:2',
    "NOTE;QUOTED-PRINTABLE:a=41",
    "BDAY;VALUE=text:circa 1987",
    "AGENT:",
    "BEGIN:VCARD",
    "VERSION:3.0",
    "FN:Bob",
    'TEL;TYPE="cell",voice:3',
    "END:VCARD",
  ];

  it("saves the other lines as it does without it", () => {
    const beside = savedTwice(card(version, ['TEL;X-A=a"b;VOICE:1', ...others]));
    expect(beside).toContain("TEL;VOICE;X-A=a^'b:1");
    const alone = savedTwice(card(version, others));
    expect(beside.filter((line) => line !== "TEL;VOICE;X-A=a^'b:1")).toEqual(alone);
  });

  it.each([
    ["no line", "QY", []],
    ["a line", "QZ", ["TEL;QZ;TYPE=x:2"]],
  ])(
    "leaves a later line as ical.js reads it when the names are not kept and %s made their joined name known",
    (_, name, before) => {
      const later = `TEL;${name};TYPE=q"r,s:3`;
      const saved = (lines: string[]) => savedAfter(card(version, lines), orgChanged).split("\r\n");
      const without = saved([...before, later]).filter((line) => line.endsWith(":3"));
      const beside = saved([...before, `TEL;TYPE=x;TYPE=a"b;${name}:1`, later]);
      expect(without).toHaveLength(1);
      expect(beside).toEqual(expect.arrayContaining(without));
    },
  );
});
