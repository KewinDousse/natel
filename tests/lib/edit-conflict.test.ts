import { describe, expect, it } from "vitest";
import {
  buildDraft,
  type ContactDraft,
  conflictChoice,
  dirtyDiff,
  keepsDraft,
  keptSide,
  newDraftField,
  nextId,
  replacedUnseen,
} from "../../src/lib/contact-edit";
import type { SortBy } from "../../src/lib/contact-list";
import { cardConflict, conflictCard } from "../../src/queries";
import { parse, serialise } from "../../src/vcard";
import { componentOf } from "../../src/vcard/raw";

const card = (...lines: string[]) =>
  parse(
    ["BEGIN:VCARD", "VERSION:3.0", "UID:sections", ...lines, "END:VCARD", ""].join("\r\n"),
    "/book/vi.vcf",
    '"read"',
  );
const fetched = (...lines: string[]) =>
  parse(
    ["BEGIN:VCARD", "VERSION:3.0", "UID:sections", ...lines, "END:VCARD", ""].join("\r\n"),
    "/book/vi.vcf",
    '"fetched"',
  );

const READ = [
  "FN:Vi Example",
  "N:Example;Vi;;;",
  "TEL;TYPE=cell:111",
  "EMAIL:vi@example.org",
  "NOTE:Met at the market",
];

const replacing = (from: string, to: string) => READ.map((line) => (line === from ? to : line));

const base = card(...READ);
const draftWith = (change: Partial<ContactDraft>): ContactDraft => ({
  ...buildDraft(base),
  ...change,
});
const choiceOf = (theirs: string[], draft = buildDraft(base), sortBy: SortBy = "given") =>
  conflictChoice(cardConflict(base, fetched(...theirs)), dirtyDiff(base, draft), sortBy);
const rowsOf = (theirs: string[], draft?: ContactDraft, sortBy?: SortBy) =>
  choiceOf(theirs, draft, sortBy).rows;
const fieldsOf = (theirs: string[]) => rowsOf(theirs).map(({ field }) => field);

/** The card a writing outcome sends, as written. */
const written = (
  theirs: string[],
  outcome: "merge" | "mine",
  draft: ContactDraft,
  read = base,
): string => {
  const conflict = cardConflict(read, fetched(...theirs));
  return serialise(conflictCard(conflict, outcome, draft, dirtyDiff(read, draft)));
};

describe("card conflict", () => {
  it("finds nothing when only properties the page doesn't show changed", () => {
    expect(fieldsOf([...READ, "REV:2026-11-16T10:00:00Z"])).toEqual([]);
  });

  it.each([
    ["a name part", replacing("N:Example;Vi;;;", "N:Example;Viola;;;"), ["given"]],
    ["a phone's type", replacing("TEL;TYPE=cell:111", "TEL;TYPE=work:111"), ["tel"]],
    ["the note", replacing("NOTE:Met at the market", "NOTE:Met at the fair"), ["note"]],
    ["a birthday added", [...READ, "BDAY:1990-05-01"], ["bday"]],
    ["a photo added", [...READ, "PHOTO;ENCODING=b;TYPE=JPEG:AAAA"], ["photo"]],
  ] as const)("finds %s changed elsewhere", (_, theirs, expected) => {
    expect(fieldsOf([...theirs])).toEqual(expected);
  });

  it("finds nothing when only how the birthday is written changed", () => {
    const read = card(...READ, "BDAY:19900501");
    const conflict = cardConflict(read, fetched(...READ, "BDAY:1990-05-01"));
    expect(conflict.changed.size).toBe(0);
  });

  it("finds the birthday changed when only its text did", () => {
    const read = card(...READ, "BDAY;VALUE=text:circa 1987");
    const conflict = cardConflict(read, fetched(...READ, "BDAY;VALUE=text:circa 1988"));
    expect([...conflict.changed]).toEqual(["bday"]);
  });

  it("gives a field added to the draft being edited an id of its own", () => {
    const draft = buildDraft(base);
    cardConflict(base, fetched("FN:Vi", "N:;;;;"));
    const idNumber = (id: string) => Number(id.slice(2));
    const ids = [...draft.tel, ...draft.email].map((field) => idNumber(field.id));
    expect(idNumber(nextId())).toBeGreaterThan(Math.max(...ids));
  });

  it("holds the other version's values", () => {
    const theirs = replacing("NOTE:Met at the market", "NOTE:Elsewhere");
    expect(cardConflict(base, fetched(...theirs)).theirs.note).toBe("Elsewhere");
  });
});

describe("conflict choice", () => {
  it("shows the fields of both sides in the form's order, the photo before the note", () => {
    const theirs = [...replacing("NOTE:Met at the market", "NOTE:Elsewhere"), "ORG:Elsewhere"];
    expect(
      rowsOf(
        [...theirs, "PHOTO;ENCODING=b;TYPE=JPEG:AAAA"],
        draftWith({ note: "Mine", title: "Mine" }),
      ),
    ).toEqual([
      { field: "org", edited: false },
      { field: "title", edited: true },
      { field: "photo", edited: false },
      { field: "note", edited: true },
    ]);
  });

  it("puts the family name first when the list sorts by it", () => {
    const theirs = replacing("N:Example;Vi;;;", "N:Sample;Vi;;;");
    expect(rowsOf(theirs, draftWith({ given: "Viola" }), "family")).toEqual([
      { field: "family", edited: false },
      { field: "given", edited: true },
    ]);
  });

  it("compares a website's value and its type apart", () => {
    const withUrl = card(...READ, "URL;TYPE=work:https://example.org");
    const draft = { ...buildDraft(withUrl), url: "https://mine.example" };
    const conflict = cardConflict(withUrl, fetched(...READ, "URL;TYPE=home:https://example.org"));
    expect(conflictChoice(conflict, dirtyDiff(withUrl, draft), "given").rows).toEqual([
      { field: "url", edited: true },
      { field: "urlType", edited: false },
    ]);
  });

  it("offers every outcome, the merge first, when no list changed on both sides", () => {
    const choice = choiceOf(replacing("NOTE:Met at the market", "NOTE:Elsewhere"));
    expect(choice).toMatchObject({
      lists: [],
      offered: { merge: true, mine: true, theirs: true },
      initial: "merge",
    });
  });

  it("refuses the merge for a list changed on both sides, compared as ADR 038 does", () => {
    const theirs = replacing("TEL;TYPE=cell:111", "item7.TEL;TYPE=CELL:111");
    const choice = choiceOf(theirs, draftWith({ tel: [] }));
    expect(choice).toMatchObject({
      lists: ["tel"],
      offered: { merge: false, mine: true, theirs: true },
      initial: "mine",
    });
  });

  it("refuses the user's version when the other one has another VERSION", () => {
    const v4 = parse(
      ["BEGIN:VCARD", "VERSION:4.0", "UID:sections", ...READ, "END:VCARD", ""].join("\r\n"),
    );
    const choice = conflictChoice(
      cardConflict(base, v4),
      dirtyDiff(base, buildDraft(base)),
      "given",
    );
    expect(choice.offered.mine).toBe(false);
    expect(choice.initial).toBe("merge");
  });

  it("checks the other version first when it is the only one offered", () => {
    const v4 = parse(
      ["BEGIN:VCARD", "VERSION:4.0", "UID:sections", ...READ, "TEL:999", "END:VCARD", ""].join(
        "\r\n",
      ),
    );
    const draft = draftWith({ tel: [] });
    expect(conflictChoice(cardConflict(base, v4), dirtyDiff(base, draft), "given").initial).toBe(
      "theirs",
    );
  });

  it("keeps the draft's value where each outcome says", () => {
    const edited = { field: "note", edited: true } as const;
    const elsewhere = { field: "org", edited: false } as const;
    expect([keepsDraft(edited, "merge"), keepsDraft(elsewhere, "merge")]).toEqual([true, false]);
    expect([keepsDraft(edited, "mine"), keepsDraft(elsewhere, "mine")]).toEqual([true, true]);
    expect([keepsDraft(edited, "theirs"), keepsDraft(elsewhere, "theirs")]).toEqual([false, false]);
  });

  it("says a photo changed elsewhere can be replaced unseen, and a note can't", () => {
    const conflict = cardConflict(
      base,
      fetched(
        ...replacing("NOTE:Met at the market", "NOTE:Elsewhere"),
        "PHOTO;ENCODING=b;TYPE=JPEG:AAAA",
      ),
    );
    expect(replacedUnseen("photo", conflict)).toBe(true);
    expect(replacedUnseen("note", conflict)).toBe(false);
  });

  it("keeps a website's type only on the side whose website is kept", () => {
    const read = card(...READ, "URL;TYPE=home:https://vi.example");
    const conflict = cardConflict(read, fetched(...READ, "URL;TYPE=work:https://vi.example"));
    const sides = (draft: ContactDraft) => {
      const choice = conflictChoice(conflict, dirtyDiff(read, draft), "given");
      const row = choice.rows.find(({ field }) => field === "urlType");
      if (row === undefined) throw new Error("no website type row");
      return (["merge", "mine", "theirs"] as const).map((outcome) =>
        keptSide(row, outcome, choice, conflict, draft),
      );
    };
    expect(sides({ ...buildDraft(read), note: "Mine" })).toEqual(["theirs", "mine", "theirs"]);
    expect(sides({ ...buildDraft(read), url: "" })).toEqual([null, null, "theirs"]);
  });
});

describe("conflict card", () => {
  const theirs = [
    ...replacing("NOTE:Met at the market", "NOTE:Elsewhere"),
    "ORG:Elsewhere",
    "X-UNKNOWN;X-P=1:kept",
  ];

  it("writes onto the card read again, with its ETag, leaving it as it was", () => {
    const conflict = cardConflict(base, fetched(...theirs));
    const before = componentOf(conflict.fetched.raw).toString();
    const draft = draftWith({ title: "Mine" });
    const sent = conflictCard(conflict, "mine", draft, dirtyDiff(base, draft));
    expect(sent.etag).toBe('"fetched"');
    expect(sent.href).toBe("/book/vi.vcf");
    expect(componentOf(conflict.fetched.raw).toString()).toBe(before);
  });

  it("merges the draft's changes into the other version", () => {
    const text = written(theirs, "merge", draftWith({ title: "Mine" }));
    expect(text).toContain("TITLE:Mine");
    expect(text).toContain("NOTE:Elsewhere");
    expect(text).toContain("ORG:Elsewhere");
    expect(text).toContain("X-UNKNOWN;X-P=1:kept");
  });

  it.each(["merge", "mine"] as const)(
    "leaves out a blank phone the form added on %s",
    (outcome) => {
      const phones = (text: string) => text.match(/^TEL/gm)?.length;
      const draft = draftWith({ note: "Mine", tel: [...buildDraft(base).tel, newDraftField()] });
      expect(phones(written(theirs, outcome, draft))).toBe(phones(serialise(base)));
    },
  );

  it("writes every field of the form for the user's version, and keeps the rest", () => {
    const text = written(theirs, "mine", draftWith({ title: "Mine" }));
    expect(text).toContain("TITLE:Mine");
    expect(text).toContain("NOTE:Met at the market");
    expect(text).not.toContain("ORG:");
    expect(text).toContain("X-UNKNOWN;X-P=1:kept");
  });

  it("puts back the phones as edited for the user's version, with their labels", () => {
    const read = card(...READ, "item1.TEL:222", "item1.X-ABLABEL:Bateau");
    const other = [
      ...READ.filter((line) => !line.startsWith("TEL")),
      "item1.X-SOCIALPROFILE:other",
      "item1.X-ABLABEL:Travail",
      "TEL;TYPE=home:999",
    ];
    const draft = { ...buildDraft(read), note: "Mine" };
    const text = written(other, "mine", draft, read);
    expect(text).toContain("TEL;TYPE=cell:111");
    expect(text).toMatch(/item1\.TEL:222\r\nitem1\.X-ABLABEL:Bateau/i);
    expect(text).not.toContain("999");
    // What the other client put in the same group keeps its own label.
    const moved = /(item\d+)\.X-SOCIALPROFILE:other/i.exec(text)?.[1];
    expect(moved?.toLowerCase()).not.toBe("item1");
    expect(text.toLowerCase()).toContain(`${moved}.x-ablabel:travail`.toLowerCase());
  });

  it("puts back an Apple-labelled phone with several types for the user's version", () => {
    const labelled = ["item1.TEL;TYPE=CELL,VOICE:222", "item1.X-ABLABEL:Bateau"];
    const read = card(...READ, ...labelled, "item2.EMAIL;type=INTERNET;type=HOME:vi@example.org");
    const other = [...READ, ...labelled, "item2.EMAIL;type=INTERNET;type=HOME:new@example.org"];
    const text = written(other, "mine", { ...buildDraft(read), note: "Mine" }, read);
    expect(text).toContain("vi@example.org");
    expect(text).not.toContain("new@example.org");
    expect(text).toMatch(/item1\.TEL;TYPE=CELL,VOICE:222\r\n/i);
  });

  it("writes the user's addresses with their labels for the user's version, placed as ADR 036 does", () => {
    const read = card(
      ...READ,
      "item1.ADR:;;1 Rue A;Lausanne;;1000;CH",
      "item1.X-ABLABEL:Chalet",
      "item1.X-ABADR:ch",
      "ADR;TYPE=work:;;2 Rue B;Genève;;1200;CH",
    );
    const other = [
      ...READ,
      "item1.ADR:;;9 Rue Z;Bern;;3000;CH",
      "item1.X-ABLABEL:Bureau",
      "item1.X-SOCIALPROFILE:other",
      "ADR;TYPE=home:;;8 Rue Y;Sion;;1950;CH",
    ];
    const text = written(other, "mine", { ...buildDraft(read), note: "Mine" }, read);
    expect(text).not.toMatch(/Rue Z|Rue Y/);
    expect(text).toContain("ADR;TYPE=work:;;2 Rue B;Genève;;1200;CH");
    // Its group lost its X-ABADR elsewhere, so the address gets a group of its own.
    const group = /(item\d+)\.ADR:;;1 Rue A;Lausanne;;1000;CH/i.exec(text)?.[1]?.toLowerCase();
    expect(group).not.toBe("item1");
    expect(text.toLowerCase()).toContain(`${group}.x-ablabel:chalet`);
    // What the other client put in the group keeps its own label.
    expect(text).toMatch(/item1\.X-SOCIALPROFILE:other/i);
    expect(text).toMatch(/item1\.X-ABLABEL:Bureau/i);
  });

  it("puts back the photo as edited for the user's version", () => {
    const read = card(...READ, "PHOTO;ENCODING=b;TYPE=JPEG:AAAA");
    const text = written(
      [...READ, "PHOTO;ENCODING=b;TYPE=JPEG:BBBB"],
      "mine",
      buildDraft(read),
      read,
    );
    expect(text).toContain("AAAA");
    expect(text).not.toContain("BBBB");
  });

  it.each([
    ["absent", [], "BDAY:1990-01-02", /BDAY/],
    [
      "held as text",
      ["BDAY;VALUE=text:circa 1987"],
      "BDAY:1987-03-14",
      /BDAY;VALUE=text:circa 1987/i,
    ],
    ["as a date", ["BDAY:1990-05-01"], "BDAY:1990-05-02", /BDAY[^:]*:1990-?05-?01/],
  ] as const)(
    "puts back a birthday %s, left alone by the user, for the user's version",
    (state, edited, other, expected) => {
      const read = card(...READ, ...edited);
      const draft = { ...buildDraft(read), note: "Mine" };
      const text = written([...READ, other], "mine", draft, read);
      if (state === "absent") expect(text).not.toMatch(expected);
      else expect(text).toMatch(expected);
      expect(text).not.toContain(other.slice("BDAY:".length));
    },
  );

  it("leaves an unknown property in the group of a phone changed elsewhere, for the user's version", () => {
    const group = ["item1.TEL;TYPE=cell:111", "item1.X-ABLABEL:Chalet", "item1.X-NATEL-KEEP:k"];
    const rest = READ.filter((line) => !line.startsWith("TEL"));
    const read = card(...rest, ...group);
    const draft = { ...buildDraft(read), note: "Mine" };
    const text = written([...rest, ...group, "TEL:222"], "mine", draft, read).toLowerCase();
    expect(text).toContain("item1.x-natel-keep:k");
    expect(text.match(/x-ablabel:chalet/g)).toHaveLength(1);
    expect(text).not.toContain("item2.");
  });

  it("leaves an unknown property in the group of a birthday edited on both sides, for the merge", () => {
    const read = card(...READ, "item1.BDAY:1990-05-01", "item1.X-NATEL-KEEP:k");
    const draft = { ...buildDraft(read), bday: { source: "", year: "1992", month: "5", day: "1" } };
    const theirs = [...READ, "item1.BDAY:1991-05-01", "item1.X-NATEL-KEEP:k"];
    const text = written(theirs, "merge", draft, read).toLowerCase();
    expect(text.match(/x-natel-keep:k/g)).toEqual(["x-natel-keep:k"]);
    expect(text).toContain("item1.x-natel-keep:k");
  });

  it.each([
    ["without VERSION", []],
    ["with VERSION:2.1", ["VERSION:2.1"]],
  ] as const)("keeps every property it leaves alone on a card %s", (_, version) => {
    const lines = (...extra: string[]) =>
      ["BEGIN:VCARD", ...version, "UID:sections", ...READ, ...extra, "END:VCARD", ""].join("\r\n");
    const read = parse(lines("ANNIVERSARY:circa 1987", "X-UNKNOWN:kept"), "/book/vi.vcf", '"read"');
    const other = parse(
      lines("ANNIVERSARY:circa 1987", "X-UNKNOWN:kept", "NOTE:Other"),
      "/book/vi.vcf",
      '"fetched"',
    );
    const draft = { ...buildDraft(read), note: "Mine" };
    for (const outcome of ["merge", "mine"] as const) {
      const conflict = cardConflict(read, other);
      const text = serialise(conflictCard(conflict, outcome, draft, dirtyDiff(read, draft)));
      expect(text).toContain("\r\nANNIVERSARY:circa 1987\r\n");
      expect(text).toContain("\r\nX-UNKNOWN:kept\r\n");
      expect(text).toContain("NOTE:Mine");
    }
  });

  it("puts back a website's label for the user's version when its type changed elsewhere", () => {
    const read = card(...READ, "item1.URL:https://vi.example", "item1.X-ABLABEL:_$!<HomePage>!$_");
    const draft = { ...buildDraft(read), note: "Mine" };
    const text = written([...READ, "URL;TYPE=work:https://vi.example"], "mine", draft, read);
    expect(text).toMatch(
      /item1\.URL:https:\/\/vi\.example\r\nitem1\.X-ABLABEL:_\$!<HomePage>!\$_/i,
    );
    expect(text).not.toMatch(/TYPE=work/i);
  });

  it("keeps a second website for the user's version when the first one's type changed elsewhere", () => {
    const read = card(...READ, "URL;TYPE=home:https://vi.example");
    const draft = { ...buildDraft(read), note: "Mine" };
    const theirs = [...READ, "URL;TYPE=work:https://vi.example", "URL:https://blog.example"];
    const text = written(theirs, "mine", draft, read);
    expect(text).toMatch(
      /URL;TYPE=home:https:\/\/vi\.example\r\n(.*\r\n)*URL:https:\/\/blog\.example/i,
    );
    expect(text).not.toMatch(/TYPE=work/i);
  });

  it("removes only the first website for the user's version when the version edited had none", () => {
    const theirs = [...READ, "URL;TYPE=work:https://vi.example", "URL:https://blog.example"];
    const text = written(theirs, "mine", draftWith({ note: "Mine" }));
    expect(text).not.toMatch(/vi\.example/);
    expect(text).toContain("URL:https://blog.example");
  });

  it("finds a website's Apple label renamed elsewhere, and puts it back for the user's version", () => {
    const read = card(...READ, "item1.URL:https://vi.example", "item1.X-ABLABEL:Blog");
    const theirs = [...READ, "item1.URL:https://vi.example", "item1.X-ABLABEL:Portfolio"];
    expect(cardConflict(read, fetched(...theirs)).changed.has("urlType")).toBe(true);
    const text = written(theirs, "mine", { ...buildDraft(read), note: "Mine" }, read);
    expect(text).toMatch(/X-ABLABEL:Blog/);
    expect(text).not.toMatch(/Portfolio/);
  });

  it.each(["merge", "mine"] as const)(
    "drops a birthday the user emptied that the other version holds as text, for the %s",
    (outcome) => {
      const read = card(...READ, "BDAY:1990-05-01");
      const draft = { ...buildDraft(read), bday: { source: "", year: "", month: "", day: "" } };
      const text = written([...READ, "BDAY;VALUE=text:circa 1990"], outcome, draft, read);
      expect(text).not.toMatch(/BDAY/);
    },
  );

  it("keeps the other version's photo for the merge", () => {
    const read = card(...READ, "PHOTO;ENCODING=b;TYPE=JPEG:AAAA");
    const draft = { ...buildDraft(read), note: "Mine" };
    const text = written([...READ, "PHOTO;ENCODING=b;TYPE=JPEG:BBBB"], "merge", draft, read);
    expect(text).toContain("BBBB");
    expect(text).not.toContain("AAAA");
  });
});
