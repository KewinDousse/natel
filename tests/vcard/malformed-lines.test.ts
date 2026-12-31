/**
 * A malformed line is written back with the value and the parameters the
 * card holds when another field is saved (ADR 086).
 */
import { describe, expect, it } from "vitest";
import { applyDraft, buildDraft, type ContactDraft } from "@/lib/contact-edit";
import { unshownLinesOf } from "@/model/contact";
import { changedLists, parse, serialise, serialiseRaw, takeProperties } from "@/vcard";

const card = (version: string, lines: string[]) =>
  ["BEGIN:VCARD", `VERSION:${version}`, "FN:Ada", ...lines, "END:VCARD", ""].join("\r\n");

const linesOf = (text: string) => text.split("\r\n");

/** The card's lines after a save through the form. */
const savedAfter = (text: string, change: (draft: ContactDraft) => void): string[] => {
  const draft = buildDraft(parse(text));
  change(draft);
  return linesOf(serialise(applyDraft(parse(text), draft)));
};

const orgChanged = (draft: ContactDraft) => {
  draft.org = "Acme";
};

/** Saved twice, each time with another field changed: the second save reads the first. */
const savedTwice = (text: string): string[] => {
  const first = savedAfter(text, orgChanged).join("\r\n");
  return savedAfter(first, (draft) => {
    draft.title = "Engineer";
  });
};

describe.each(["3.0", "4.0"])("a %s birthday that is no date, without VALUE", (version) => {
  it.each([
    "BDAY:Mai 1987",
    "BDAY:Mai, 1987",
    "BDAY:Tuesday",
    "BDAY;X-A=1:12 avril 1987",
    "item1.BDAY:Mai 1987",
  ])("keeps %s without a VALUE, save after save", (line) => {
    expect(savedTwice(card(version, [line]))).toContain(line.replace("item1", "ITEM1"));
  });

  it("shows it as text", () => {
    expect(parse(card(version, ["BDAY:Mai\\, 1987"])).fields.bday).toEqual({
      source: "Mai, 1987",
      valueType: "text",
      year: null,
      month: null,
      day: null,
    });
  });

  it("keeps a VALUE that names a date type or text", () => {
    for (const line of [
      "BDAY;VALUE=DATE:Mai 1987",
      "BDAY;VALUE=DATE:Tuesday",
      "BDAY;VALUE=TIME:Mai 1987",
    ]) {
      expect(parse(card(version, [line])).fields.bday).toMatchObject({ valueType: "text" });
      expect(savedTwice(card(version, [line]))).toContain(line);
    }
    expect(savedTwice(card(version, ["BDAY;VALUE=text:Mai 1987"]))).toContain(
      "BDAY;VALUE=TEXT:Mai 1987",
    );
    // A 3.0 card holds a type that is no date as text.
    expect(savedTwice(card(version, ["BDAY;VALUE=uri:Mai 1987"]))).toContain(
      version === "3.0" ? "BDAY;VALUE=TEXT:Mai 1987" : "BDAY;VALUE=URI:Mai 1987",
    );
  });

  it("writes a date of the card's version once the user types one", () => {
    const saved = savedAfter(card(version, ["BDAY;X-A=1:Mai 1987"]), (draft) => {
      if (draft.bday) draft.bday = { ...draft.bday, year: "1987", month: "5", day: "3" };
    });
    expect(saved).toContain(
      version === "3.0" ? "BDAY;X-A=1;VALUE=DATE:19870503" : "BDAY;X-A=1:19870503",
    );
  });
});

describe("a 3.0 birthday in a nested card", () => {
  it("keeps one that is no date without a VALUE", () => {
    const nested = ["AGENT:", "BEGIN:VCARD", "FN:B", "BDAY:Mai 1987", "END:VCARD"];
    const saved = savedTwice(card("3.0", nested));
    expect(saved.filter((line) => line.startsWith("BDAY"))).toEqual(["BDAY:Mai 1987"]);
  });

  it("keeps a VALUE joined to another parameter", () => {
    const line = "BDAY;VALUE=DATE,X-OTHER=1:1987-05-03";
    const nested = ["AGENT:", "BEGIN:VCARD", "FN:B", line, "END:VCARD"];
    expect(savedTwice(card("3.0", nested))).toContain(line);
  });
});

describe.each(["3.0", "4.0"])("a %s birthday whose VALUE names no value type", (version) => {
  const line = "BDAY;VALUE=DATE,X-OTHER=1:1987-05-03";

  it("keeps the line as written, save after save", () => {
    expect(savedTwice(card(version, [line]))).toContain(line);
    const words = "BDAY;VALUE=TEXT,X-OTHER=1:circa 1987";
    expect(savedTwice(card(version, [words]))).toContain(words);
  });

  it("shows the date its value holds", () => {
    expect(parse(card(version, [line])).fields.bday).toMatchObject({
      year: 1987,
      month: 5,
      day: 3,
    });
  });

  it("shows a value that is no date as text", () => {
    const words = "BDAY;VALUE=TEXT,X-OTHER=1:circa 1987";
    expect(parse(card(version, [words])).fields.bday).toMatchObject({
      source: "circa 1987",
      valueType: "text",
      year: null,
    });
  });

  it("writes a date of the card's version, without a time, once the user edits it", () => {
    const timed = "BDAY;X-A=1;VALUE=DATE,X-OTHER=1:1987-05-03T10:00:00Z";
    const saved = savedAfter(card(version, [timed]), (draft) => {
      if (draft.bday) draft.bday = { ...draft.bday, day: "4" };
    });
    expect(saved).toContain(
      version === "3.0" ? "BDAY;X-A=1;VALUE=DATE:19870504" : "BDAY;X-A=1:19870504",
    );
  });

  it("writes no 4.0 type on a 3.0 card once the user edits it", () => {
    const timed = "BDAY;VALUE=date-and-or-time:1987-05-03T10:00:00Z";
    const saved = savedAfter(card("3.0", [timed]), (draft) => {
      if (draft.bday) draft.bday = { ...draft.bday, day: "9" };
    });
    expect(saved).toContain("BDAY;VALUE=DATE:19870509");
  });

  it("writes the VALUE in upper case, as ical.js writes any", () => {
    expect(savedTwice(card(version, ["BDAY;VALUE=date,x-other=Ab:1987-05-03"]))).toContain(
      "BDAY;VALUE=DATE,X-OTHER=AB:1987-05-03",
    );
  });
});

describe("a 3.0 birthday whose VALUE needs quotes", () => {
  it.each(['BDAY;VALUE="a:b":1987-05-03', "BDAY;VALUE=a^nb:1987-05-03"])(
    "drops the VALUE of %s rather than write a line no client reads",
    (line) => {
      expect(savedTwice(card("3.0", [line]))).toContain("BDAY;VALUE=DATE:19870503");
    },
  );
});

describe.each(["3.0", "4.0"])("a %s line whose bare parameters join no other", (version) => {
  it.each([
    "TEL;CELL:1",
    "TEL;CELL;HOME:1",
    "EMAIL;INTERNET;PREF:a@example.org",
    "X-FOO;BAR:1",
    "PHOTO;ENCODING=b;PNG:iVBORw0KGgo=",
    "BDAY;VALUE=DATE,X-OTHER=1;CELL:1987-05-03",
    "ITEM1.TEL;CELL:1",
    `X-FOO;BAR:${"x".repeat(60)}`,
  ])("keeps %s without a TYPE, save after save", (line) => {
    const saved = savedTwice(card(version, [line])).join("\r\n");
    expect(saved.replace(/\r\n /g, "")).toContain(`\r\n${line}\r\n`);
  });

  it("still shows the photo of a line that names its encoding", () => {
    const png =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
    const saved = savedTwice(card(version, [`PHOTO;ENCODING=b;PNG:${png}`])).join("\r\n");
    expect(parse(saved).photo).not.toBeNull();
  });

  it("reads a phone typed as a uri as one, save after save", () => {
    const saved = savedTwice(card("3.0", ["TEL;VALUE=uri;CELL:tel:+41791112233"])).join("\r\n");
    expect(parse(saved).fields.tel[0]?.type).toBe("uri");
  });

  it("writes a VALUE ical.js adds before the names", () => {
    const saved = savedTwice(card("3.0", ["BDAY;CELL:1987-05-03"]));
    expect(saved).toContain("BDAY;VALUE=DATE;CELL:19870503");
  });

  it("folds a long line as any other", () => {
    const saved = savedTwice(card(version, [`X-FOO;BAR:${"x".repeat(100)}`]));
    expect(saved).toContain(`X-FOO;BAR:${"x".repeat(64)}`);
    expect(saved).toContain(` ${"x".repeat(36)}`);
  });

  it("writes the names in upper case, as ical.js writes any parameter name", () => {
    expect(savedTwice(card(version, ["TEL;cell:1"]))).toContain("TEL;CELL:1");
  });

  it("keeps a TYPE= the line holds", () => {
    for (const line of ["TEL;CELL;TYPE=:1", "TEL;TYPE=:1"]) {
      expect(savedTwice(card(version, [line]))).toContain(line);
    }
  });

  it("lists the line as written among the details not shown", () => {
    const contact = parse(card(version, ["X-FOO;BAR:1"]));
    expect(unshownLinesOf(contact.unshown, { datesShown: false })).toEqual(["X-FOO;BAR:1"]);
  });

  it("shows no type, and keeps the names when the value changes", () => {
    const text = card(version, ["TEL;CELL:1"]);
    expect(buildDraft(parse(text)).tel[0]?.type).toBe("");
    const saved = savedAfter(text, (draft) => {
      const [tel] = draft.tel;
      if (tel) tel.value = "2";
    });
    expect(saved).toContain("TEL;CELL:2");
  });

  it("writes the type the user picks after the names", () => {
    const saved = savedAfter(card(version, ["TEL;CELL:1"]), (draft) => {
      const [tel] = draft.tel;
      if (tel) tel.type = "home";
    });
    expect(saved).toContain("TEL;CELL;TYPE=home:1");
  });
});

describe("a 4.0 birthday whose VALUE names a type that is no date", () => {
  it.each(["BDAY;VALUE=URI:1987-05-03", "BDAY;VALUE=INTEGER:1987"])(
    "shows no date for %s, and keeps the line",
    (line) => {
      expect(parse(card("4.0", [line])).fields.bday).toMatchObject({ year: null, month: null });
      expect(savedTwice(card("4.0", [line]))).toContain(line);
    },
  );
});

describe("a bare parameter after a VALUE that holds a quote", () => {
  it.each(["3.0", "4.0"])("is kept on every save of a %s card", (version) => {
    const saved = savedTwice(card(version, ["TEL;VALUE=a^'b;CELL:1"]));
    expect(saved).toContain("TEL;CELL;TYPE=;VALUE=A^'B:1");
  });
});

describe("a bare parameter beside a VALUE whose upper case is longer", () => {
  it.each(["3.0", "4.0"])("keeps its name on a %s card", (version) => {
    const saved = savedTwice(card(version, ["TEL;VALUE=straße;CELL:1"]));
    expect(saved).toContain("TEL;VALUE=STRASSE;CELL:1");
  });
});

describe("a 3.0 birthday with a bare parameter, edited to a day without a year", () => {
  it("still shows without a year, save after save", () => {
    const edited = savedAfter(card("3.0", ["BDAY;CELL:1987-05-03"]), (draft) => {
      if (draft.bday) draft.bday = { ...draft.bday, year: "", month: "6", day: "7" };
    });
    expect(edited).toContain("BDAY;CELL;TYPE=;X-APPLE-OMIT-YEAR=1604;VALUE=DATE:16040607");
    const again = savedAfter(edited.join("\r\n"), orgChanged).join("\r\n");
    expect(parse(again).fields.bday).toMatchObject({ year: null, month: 6, day: 7 });
  });
});

describe("a 3.0 birthday typed as a time", () => {
  it("keeps its VALUE, save after save", () => {
    expect(savedTwice(card("3.0", ["BDAY;VALUE=TIME:10:22:00"]))).toContain(
      "BDAY;VALUE=TIME:102200",
    );
  });
});

describe("a birthday typed utc-offset", () => {
  it("is left to ical.js in a nested card", () => {
    const nested = ["AGENT:", "BEGIN:VCARD", "FN:B", "BDAY;VALUE=utc-offset:true", "END:VCARD"];
    expect(savedTwice(card("4.0", nested))).toContain("BDAY;VALUE=UTC-OFFSET:true");
  });

  const bdayOf = (lines: string[]) => lines.find((line) => line.startsWith("BDAY"));

  it.each(["4.0", "2.1"])("is saved the same on every save of a %s card", (version) => {
    const text = card(version, ["BDAY;VALUE=utc-offset:"]);
    expect(bdayOf(savedTwice(text))).toBe(bdayOf(savedAfter(text, orgChanged)));
  });
});

describe("a 3.0 birthday in words whose VALUE names a type that is no date", () => {
  it("shows as text", () => {
    expect(parse(card("3.0", ["BDAY;VALUE=uri:Mai\\, 1987"])).fields.bday).toMatchObject({
      source: "Mai, 1987",
      valueType: "text",
    });
  });
});

describe("a line whose bare parameters join no other, taken into a card of the other version", () => {
  it.each([
    ["4.0", "3.0"],
    ["3.0", "4.0"],
  ])("is written in a %s card from a %s one", (into, from) => {
    const taken = takeProperties(parse(card(into, ["TEL:2"])), parse(card(from, ["TEL;CELL:1"])), [
      "tel",
    ]);
    expect(linesOf(serialiseRaw(taken)).some((line) => /^TEL;.*CELL:1$/.test(line))).toBe(true);
  });
});

describe("a bare parameter the save writes before an empty TYPE", () => {
  it.each(["TEL;VALUE=a^'b;CELL:1", "TEL;VALUE=;CELL:1"])(
    "reads %s the same before and after the save",
    (line) => {
      const text = card("4.0", [line]);
      const saved = savedAfter(text, orgChanged).join("\r\n");
      expect(changedLists(parse(text), parse(saved), ["tel"])).toEqual([]);
    },
  );
});
