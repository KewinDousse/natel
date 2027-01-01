/**
 * A `VALUE` is written as a parameter value, escaped and quoted where it
 * needs it, so the saved card opens and reads the same (ADR 087).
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

/** Saved twice, each time with another field changed: the second save reads the first. */
const savedTwice = (text: string): string =>
  savedAfter(
    savedAfter(text, (draft) => {
      draft.org = "Acme";
    }),
    (draft) => {
      draft.title = "Engineer";
    },
  );

const unfolded = (text: string) => text.replace(/\r\n /g, "").split("\r\n");

describe.each(["2.1", "3.0", "4.0", ""])(
  "a VALUE that needs escaping or quotes, version '%s'",
  (version) => {
    it.each([
      ["TEL;VALUE=a^nb:1", "TEL;VALUE=A^nB:1"],
      ["TEL;VALUE=a^'b:1", "TEL;VALUE=A^'B:1"],
      ["TEL;VALUE=a^^b:1", "TEL;VALUE=A^^B:1"],
      ['TEL;VALUE="a:b":1', 'TEL;VALUE="A:B":1'],
      ['TEL;VALUE="a;b":1', 'TEL;VALUE="A;B":1'],
      ['TEL;VALUE="^n:;":1', 'TEL;VALUE="^n:;":1'],
      ["item1.TEL;VALUE=a^nb:1", "ITEM1.TEL;VALUE=A^nB:1"],
      ['NOTE;VALUE="te:xt":a\\nb', 'NOTE;VALUE="TE:XT":a\\nb'],
      ['ADR;VALUE="a:b":;;1 rue;Ville;;;', 'ADR;VALUE="A:B":;;1 rue;Ville;;;'],
    ])("saves %s as %s, save after save", (line, saved) => {
      expect(unfolded(savedTwice(card(version, [line])))).toContain(saved);
    });

    it("reads the same phone number after two saves", () => {
      for (const line of ["TEL;VALUE=a^nb:1", 'TEL;VALUE="a:b":1', 'TEL;VALUE="a;b":1']) {
        const text = card(version, [line]);
        expect(parse(savedTwice(text)).fields.tel).toEqual(parse(text).fields.tel);
      }
    });

    it("keeps a comma bare", () => {
      expect(unfolded(savedTwice(card(version, ['TEL;VALUE="a,b":1'])))).toContain(
        "TEL;VALUE=A,B:1",
      );
    });

    it("writes a long line folded, with its escape", () => {
      const long = "x".repeat(80);
      const saved = savedTwice(card(version, [`NOTE;VALUE=a^n${long}:${long}`]));
      expect(saved.split("\r\n").every((line) => line.length <= 75)).toBe(true);
      expect(unfolded(saved)).toContain(`NOTE;VALUE=A^n${long.toUpperCase()}:${long}`);
    });
  },
);

describe.each(["3.0", "4.0", ""])(
  "a birthday whose VALUE needs escaping or quotes, version '%s'",
  (version) => {
    it.each([
      ["BDAY;VALUE=a^nb:1987-05-03", "BDAY;VALUE=A^nB:1987-05-03"],
      ['BDAY;VALUE="a:b":1987-05-03', 'BDAY;VALUE="A:B":1987-05-03'],
      ['BDAY;VALUE="a;b":Mai', 'BDAY;VALUE="A;B":Mai'],
      ['BDAY;VALUE=a"b:ab', "BDAY;VALUE=A^'B:ab"],
      ['BDAY;VALUE=a"b;X-A=1:1987-05-03', "BDAY;X-A=1;VALUE=A^'B:1987-05-03"],
    ])("saves %s as %s, save after save", (line, saved) => {
      const text = card(version, [line]);
      expect(unfolded(savedTwice(text))).toContain(saved);
      expect(parse(savedTwice(text)).fields.bday).toEqual(parse(text).fields.bday);
    });
  },
);

describe.each(["3.0", "4.0"])("a %s line with a parameter without a value", (version) => {
  it("keeps the yearless marker joined to VALUE by a comma", () => {
    const line = "BDAY;VALUE=DATE,X-APPLE-OMIT-YEAR=1604:1604-05-03";
    expect(unfolded(savedTwice(card(version, [line])))).toContain(line);
  });

  it.each(["TEL;CELL;VALUE=a^nb:1", "TEL;CELL;VALUE=a^^b:1", 'TEL;CELL;VALUE="a:b":1'])(
    "keeps %s as written",
    (line) => {
      expect(unfolded(savedTwice(card(version, [line])))).toContain(line);
    },
  );
});

describe("a nested card", () => {
  it("keeps a birthday's VALUE that holds a quote, in a 3.0 card", () => {
    const nested = ["AGENT:", "BEGIN:VCARD", "FN:Bob", 'BDAY;VALUE=a"b:ab', "END:VCARD"];
    expect(unfolded(savedTwice(card("3.0", nested)))).toContain("BDAY;VALUE=A^'B:ab");
  });

  it("keeps a VALUE that needs quotes, save after save", () => {
    const nested = [
      "AGENT:",
      "BEGIN:VCARD",
      "VERSION:3.0",
      "FN:Bob",
      'TEL;VALUE="a:b":1',
      "END:VCARD",
    ];
    expect(unfolded(savedTwice(card("2.1", nested)))).toContain('TEL;VALUE="A:B":1');
  });
});

describe.each(["3.0", "4.0"])(
  "a %s VALUE with a caret before a parameter without a value",
  (version) => {
    it("keeps the parameter last, save after save", () => {
      expect(unfolded(savedTwice(card(version, ["TEL;VALUE=a^b;CELL:1"])))).toContain(
        "TEL;VALUE=A^^B;CELL:1",
      );
    });
  },
);

describe.each(["2.1", ""])(
  "a quote in VALUE beside a parameter without a value, version '%s'",
  (version) => {
    it("settles on the second save, with the parameter as a TYPE", () => {
      const line = 'TEL;CELL;ENCODING=QUOTED-PRINTABLE;VALUE=a"b:1';
      expect(unfolded(savedTwice(card(version, [line])))).toContain(
        "TEL;TYPE=CELL;ENCODING=QUOTED-PRINTABLE;VALUE=A^'B:1",
      );
    });
  },
);
