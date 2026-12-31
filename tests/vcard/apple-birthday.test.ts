/**
 * Apple's year-less birthday (ADR 028): vCard 3.0 has no date without a
 * year, so Apple writes year 1604 with `X-APPLE-OMIT-YEAR=1604`.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { applyDraft, buildDraft, type ContactDraft } from "../../src/lib/contact-edit";
import { formatBirthday } from "../../src/lib/format-birthday";
import { parse, serialise } from "../../src/vcard";
import { componentOf } from "../../src/vcard/raw";

function card(bdayLine: string, version = "3.0", prodid?: string): string {
  return [
    "BEGIN:VCARD",
    `VERSION:${version}`,
    ...(prodid ? [`PRODID:${prodid}`] : []),
    "FN:Bob Pommé",
    "N:Pommé;Bob;;;",
    bdayLine,
    "UID:apple-bday@example.com",
    "END:VCARD",
    "",
  ].join("\r\n");
}

function bdayLineAfter(text: string, change: (draft: ContactDraft) => void): string | undefined {
  const draft = buildDraft(parse(text));
  change(draft);
  return serialise(applyDraft(parse(text), draft))
    .split("\r\n")
    .find((line) => line.startsWith("BDAY"));
}

const APPLE = "BDAY;X-APPLE-OMIT-YEAR=1604;VALUE=date:1604-07-14";
const IOS = "-//Apple Inc.//iOS 26.6.1//EN";
const IOS_NO_MARKER = readFileSync(
  resolve(import.meta.dirname, "../fixtures/public/ios-birthday-no-marker.vcf"),
  "utf8",
);

describe("reading", () => {
  it("reads Apple's omitted year as no year", () => {
    expect(parse(card(APPLE)).fields.bday).toMatchObject({ year: null, month: 7, day: 14 });
  });

  it("keeps a year the parameter doesn't name", () => {
    const bday = parse(card("BDAY;X-APPLE-OMIT-YEAR=1604:1987-07-14")).fields.bday;
    expect(bday).toMatchObject({ year: 1987, month: 7, day: 14 });
  });

  it("keeps the year of a year and month, which can't do without it", () => {
    const bday = parse(card("BDAY;X-APPLE-OMIT-YEAR=1604:1604-07")).fields.bday;
    expect(bday).toMatchObject({ year: 1604, month: 7, day: null });
  });

  it("shows an empty year in the form", () => {
    expect(buildDraft(parse(card(APPLE))).bday).toMatchObject({ year: "", month: "7", day: "14" });
  });

  it("reads the iOS 3.0 placeholder without the marker as no year", () => {
    const contact = parse(IOS_NO_MARKER);
    const birthday = contact.fields.bday;
    expect(birthday).toMatchObject({ year: null, month: 7, day: 14 });
    expect(buildDraft(contact).bday).toMatchObject({ year: "", month: "7", day: "14" });
    expect(birthday && formatBirthday(birthday, "fr")).toBe("14 juillet");
  });

  it.each([
    undefined,
    "-//Apple Inc.//macOS 26.6.1//EN",
    "+//IDN bitfire.at//DAVx5//EN",
    "-//Example//iOS 26.6.1//EN",
    "-//Apple Inc.//iOSish 26.6.1//EN",
  ])("keeps a literal 1604 outside an iOS card (%s)", (prodid) => {
    expect(parse(card("BDAY;VALUE=date:1604-07-14", "3.0", prodid)).fields.bday).toMatchObject({
      year: 1604,
      month: 7,
      day: 14,
    });
  });

  it.each(["not-a-date", "2026-01-01"])(
    "does not decode a producer carrying an unexpected value type (%s)",
    (prodid) => {
      const text = card("BDAY;VALUE=date:1604-07-14", "3.0", prodid).replace(
        "PRODID:",
        "PRODID;VALUE=date:",
      );
      const contact = parse(text);
      expect(contact.fields.bday).toMatchObject({ year: 1604, month: 7, day: 14 });
      expect(componentOf(contact.raw).getFirstProperty("prodid")?.toJSON()).toEqual([
        "prodid",
        {},
        "date",
        prodid,
      ]);
    },
  );

  it.each([
    ["BDAY:1604-07-14", "4.0", 1604, 7, 14],
    ["BDAY:1604-07", "3.0", 1604, 7, null],
    ["BDAY:1604", "3.0", 1604, null, null],
    ["BDAY;X-APPLE-OMIT-YEAR=1987:1604-07-14", "3.0", 1604, 7, 14],
    ["BDAY:1987-07-14", "3.0", 1987, 7, 14],
  ])(
    "keeps the year outside the complete unmarked 3.0 placeholder (%s)",
    (line, version, year, month, day) => {
      expect(parse(card(line, version, IOS)).fields.bday).toMatchObject({ year, month, day });
    },
  );
});

describe("writing", () => {
  it("does not add the missing iOS marker when only a note changes", () => {
    const line = bdayLineAfter(IOS_NO_MARKER, (draft) => {
      draft.note = "Changed note";
    });
    expect(line).toBe("BDAY;VALUE=DATE:16040714");
  });

  it("writes the Apple marker when the marker-less birthday's day is edited", () => {
    const line = bdayLineAfter(IOS_NO_MARKER, (draft) => {
      if (draft.bday) draft.bday.day = "15";
    });
    expect(line).toContain("X-APPLE-OMIT-YEAR=1604");
    expect(line).toMatch(/:16040715$/);
  });

  it("writes a year entered on the marker-less iOS birthday", () => {
    const line = bdayLineAfter(IOS_NO_MARKER, (draft) => {
      if (draft.bday) draft.bday.year = "1990";
    });
    expect(line).toBe("BDAY;VALUE=DATE:19900714");
  });

  it("leaves the birthday as Apple wrote it when another field changes", () => {
    const line = bdayLineAfter(card(APPLE), (draft) => {
      draft.note = "Ligne";
    });
    expect(line).toBe("BDAY;X-APPLE-OMIT-YEAR=1604;VALUE=DATE:16040714");
  });

  it("keeps Apple's form when the day changes and the year stays empty", () => {
    const line = bdayLineAfter(card(APPLE), (draft) => {
      if (draft.bday) draft.bday.day = "15";
    });
    expect(line).toBe("BDAY;X-APPLE-OMIT-YEAR=1604;VALUE=DATE:16040715");
  });

  it("drops the parameter once a year is typed", () => {
    const line = bdayLineAfter(card(APPLE), (draft) => {
      if (draft.bday) draft.bday.year = "1990";
    });
    expect(line).toBe("BDAY;VALUE=DATE:19900714");
  });

  it("writes a 3.0 birthday whose year is cleared in Apple's form", () => {
    const line = bdayLineAfter(card("BDAY:1987-03-14"), (draft) => {
      if (draft.bday) draft.bday.year = "";
    });
    expect(line).toBe("BDAY;X-APPLE-OMIT-YEAR=1604;VALUE=DATE:16040314");
  });

  it("writes a year-less 3.0 birthday in Apple's form once it is edited", () => {
    const line = bdayLineAfter(card("BDAY:--0314"), (draft) => {
      if (draft.bday) draft.bday.day = "15";
    });
    expect(line).toBe("BDAY;X-APPLE-OMIT-YEAR=1604;VALUE=DATE:16040315");
  });

  it("keeps the time of a date-time whose year is cleared", () => {
    const line = bdayLineAfter(card("BDAY:1987-03-14T10:00:00"), (draft) => {
      if (draft.bday) draft.bday.year = "";
    });
    expect(line).toBe("BDAY;X-APPLE-OMIT-YEAR=1604:16040314T100000");
  });

  it("drops a parameter that doesn't name the year", () => {
    const line = bdayLineAfter(card("BDAY;X-APPLE-OMIT-YEAR=1604:1987-07-14"), (draft) => {
      if (draft.bday) draft.bday.day = "15";
    });
    expect(line).toBe("BDAY;VALUE=DATE:19870715");
  });

  it("writes a 4.0 birthday without the parameter, even when it came with one", () => {
    const line = bdayLineAfter(card(APPLE, "4.0"), (draft) => {
      if (draft.bday) draft.bday.day = "15";
    });
    expect(line).toBe("BDAY:--0715");
  });

  it("writes a 4.0 birthday whose year is cleared without one, as RFC 6350 allows", () => {
    const line = bdayLineAfter(card("BDAY:1987-03-14", "4.0"), (draft) => {
      if (draft.bday) draft.bday.year = "";
    });
    expect(line).toBe("BDAY:--0314");
  });
});

/** Some cards join the marker to VALUE with a comma instead of a semicolon (ADR 078). */
describe("the marker joined to VALUE with a comma", () => {
  const JOINED = "BDAY;VALUE=DATE,X-APPLE-OMIT-YEAR=1604:1604-05-03";
  const FIXTURE = readFileSync(
    resolve(import.meta.dirname, "../fixtures/public/birthday-comma-omit-year.vcf"),
    "utf8",
  );
  const noteChanged = (draft: ContactDraft) => {
    draft.note = "Changed note";
  };

  it.each(["3.0", "4.0", "2.1"])("reads the birthday without a year in a %s card", (version) => {
    const contact = parse(card(JOINED, version));
    expect(contact.fields.bday).toMatchObject({ year: null, month: 5, day: 3 });
    expect(buildDraft(contact).bday).toMatchObject({ year: "", month: "5", day: "3" });
  });

  it("reads the birthday without a year in a card without VERSION", () => {
    const text = card(JOINED).replace("VERSION:3.0\r\n", "");
    expect(parse(text).fields.bday).toMatchObject({ year: null, month: 5, day: 3 });
  });

  it("shows the day and the month only", () => {
    const birthday = parse(FIXTURE).fields.bday;
    expect(birthday && formatBirthday(birthday, "fr")).toBe("3 mai");
  });

  it("reads a date in the basic form", () => {
    const bday = parse(card("BDAY;VALUE=date,x-apple-omit-year=1604:16040503")).fields.bday;
    expect(bday).toMatchObject({ year: null, month: 5, day: 3 });
  });

  it("reads a year-less 29 February", () => {
    const bday = parse(card("BDAY;VALUE=DATE,X-APPLE-OMIT-YEAR=1604:1604-02-29")).fields.bday;
    expect(bday).toMatchObject({ year: null, month: 2, day: 29 });
  });

  it("keeps a year the marker doesn't name", () => {
    const bday = parse(card("BDAY;VALUE=DATE,X-APPLE-OMIT-YEAR=1604:1987-05-03")).fields.bday;
    expect(bday).toMatchObject({ year: 1987, month: 5, day: 3 });
  });

  it.each(["1604-13-03", "1604-05-32", "1604-02-30", "1604-05", "3 mai"])(
    "reads no date in a value that is not a full date (%s)",
    (value) => {
      const bday = parse(card(`BDAY;VALUE=DATE,X-APPLE-OMIT-YEAR=1604:${value}`)).fields.bday;
      expect(bday).toMatchObject({ source: value, year: null, month: null, day: null });
    },
  );

  it("keeps the whole card as written when only a note is added", () => {
    const draft = buildDraft(parse(FIXTURE));
    noteChanged(draft);
    const saved = serialise(applyDraft(parse(FIXTURE), draft));
    const lines = saved.split("\r\n").filter((line) => !/^(NOTE|REV)[;:]/.test(line));
    expect(lines.join("\r\n")).toBe(FIXTURE);
  });

  it.each(["3.0", "4.0", "2.1"])(
    "keeps the line as written in a %s card when another field changes",
    (version) => {
      expect(bdayLineAfter(card(JOINED, version), noteChanged)).toBe(JOINED);
    },
  );

  it("keeps a date in the basic form as written when another field changes", () => {
    const line = "BDAY;VALUE=DATE,X-APPLE-OMIT-YEAR=1604:16040503";
    expect(bdayLineAfter(card(line), noteChanged)).toBe(line);
  });

  it("keeps the line as written beside another parameter", () => {
    const line = "BDAY;X-OTHER=1;VALUE=DATE,X-APPLE-OMIT-YEAR=1604:1604-05-03";
    expect(bdayLineAfter(card(line), noteChanged)).toBe(line);
  });

  it.each([
    ["BDAY;VALUE=DATE,X-OTHER=1:1987-05-03", "BDAY;VALUE=DATE:19870503"],
    ["BDAY;VALUE=TEXT,X-OTHER=1:circa 1987", "BDAY;VALUE=TEXT:circa 1987"],
  ])("reads a 3.0 VALUE joined to another parameter as before (%s)", (line, saved) => {
    expect(bdayLineAfter(card(line), noteChanged)).toBe(saved);
  });

  it("writes Apple's form, without the time, once a date-time is edited", () => {
    const line = "BDAY;VALUE=DATE,X-APPLE-OMIT-YEAR=1604:1604-05-03T10:00:00Z";
    expect(bdayLineAfter(card(line), noteChanged)).toBe(line);
    const edited = bdayLineAfter(card(line), (draft) => {
      if (draft.bday) draft.bday = { ...draft.bday, month: "5", day: "4" };
    });
    expect(edited).toBe("BDAY;X-APPLE-OMIT-YEAR=1604;VALUE=DATE:16040504");
  });

  it("keeps the line as written after a nested card", () => {
    const text = card(JOINED, "2.1").replace(
      "FN:Bob Pommé\r\n",
      "FN:Bob Pommé\r\nAGENT:\r\nBEGIN:VCARD\r\nFN:Agent\r\nEND:VCARD\r\n",
    );
    expect(parse(text).fields.bday).toMatchObject({ year: null, month: 5, day: 3 });
    expect(bdayLineAfter(text, noteChanged)).toBe(JOINED);
  });

  it("writes Apple's form once the day is edited", () => {
    const line = bdayLineAfter(card(JOINED), (draft) => {
      if (draft.bday) draft.bday.day = "4";
    });
    expect(line).toBe("BDAY;X-APPLE-OMIT-YEAR=1604;VALUE=DATE:16040504");
  });

  it("writes a plain date when a date-time edited on another version of the card lands on the line", () => {
    const draft = buildDraft(parse(card("BDAY:19870503T100000Z")));
    if (draft.bday) draft.bday.day = "4";
    const line = serialise(applyDraft(parse(card(JOINED)), draft))
      .split("\r\n")
      .find((written) => written.startsWith("BDAY"));
    expect(line).toBe("BDAY;VALUE=DATE:19870504");
  });

  it("keeps the line as written inside a nested card", () => {
    const text = card("BDAY:1987-03-14", "2.1").replace(
      "FN:Bob Pommé\r\n",
      `FN:Bob Pommé\r\nAGENT:\r\nBEGIN:VCARD\r\nFN:Agent\r\n${JOINED}\r\nEND:VCARD\r\n`,
    );
    const draft = buildDraft(parse(text));
    noteChanged(draft);
    expect(serialise(applyDraft(parse(text), draft))).toContain(`\r\n${JOINED}\r\n`);
  });

  it("leaves nothing of its own on the parameters it read", () => {
    const text = card(JOINED).replace("FN:", `X-OTHER;VALUE=DATE,X-APPLE-OMIT-YEAR=1604:1\r\nFN:`);
    expect(serialise(parse(text))).toContain("\r\nX-OTHER;VALUE=DATE,X-APPLE-OMIT-YEAR=1604:1\r\n");
    for (const prop of componentOf(parse(text).raw).getAllProperties()) {
      const [, params] = prop.toJSON() as [string, object];
      expect(Object.getOwnPropertySymbols(params)).toEqual([]);
    }
  });

  it("writes a plain date once a year is typed", () => {
    const line = bdayLineAfter(card(JOINED), (draft) => {
      if (draft.bday) draft.bday.year = "1990";
    });
    expect(line).toBe("BDAY;VALUE=DATE:19900503");
  });

  it("writes a 4.0 birthday without a year once the day is edited", () => {
    const line = bdayLineAfter(card(JOINED, "4.0"), (draft) => {
      if (draft.bday) draft.bday.day = "4";
    });
    expect(line).toBe("BDAY:--0504");
  });

  it("removes the birthday once its parts are cleared", () => {
    const line = bdayLineAfter(card(JOINED), (draft) => {
      if (draft.bday) draft.bday = { ...draft.bday, month: "", day: "" };
    });
    expect(line).toBeUndefined();
  });
});
