/**
 * Wedding anniversaries and other dates (ADR 080): what the contact page
 * reads of `ANNIVERSARY` and `X-ABDATE`, and that a save leaves them alone.
 */

import { describe, expect, it } from "vitest";
import { applyDraft, buildDraft } from "@/lib/contact-edit";
import { draftReducer } from "@/lib/draft-reducer";
import { formatBirthday } from "@/lib/format-birthday";
import { unshownLinesOf } from "@/model/contact";
import { parse, serialise } from "@/vcard";

type Version = "3.0" | "4.0";

function card(version: Version, ...lines: string[]): string {
  return [
    "BEGIN:VCARD",
    `VERSION:${version}`,
    "UID:other-dates",
    "FN:Ada",
    "N:;Ada;;;",
    ...lines,
    "END:VCARD",
    "",
  ].join("\r\n");
}

/** Each date as the page shows it in English, with the label it holds. */
function read(version: Version, ...lines: string[]) {
  return parse(card(version, ...lines)).otherDates.map((date) => [
    date.label,
    formatBirthday(date, "en-US"),
  ]);
}

const unshown = (text: string) => unshownLinesOf(parse(text).unshown, { datesShown: false });

const APPLE = ["item1.X-ABDATE;TYPE=PREF:2015-06-20", "item1.X-ABLabel:_$!<Anniversary>!$_"];
const VERSIONS: Version[] = ["3.0", "4.0"];

describe.each(VERSIONS)("other dates of a %s card", (version) => {
  it("reads Apple's date with its group's label", () => {
    expect(read(version, ...APPLE)).toEqual([["_$!<Anniversary>!$_", "June 20, 2015"]]);
  });

  it("labels an ANNIVERSARY without a label as Apple labels one", () => {
    expect(read(version, "ANNIVERSARY:20150620")).toEqual([
      ["_$!<Anniversary>!$_", "June 20, 2015"],
    ]);
  });

  it("reads every date, in the card's order", () => {
    expect(
      read(
        version,
        "item2.X-ABDATE:2019-11-02",
        "item2.X-ABLabel:Embauche\\, Lausanne",
        "ANNIVERSARY:20150620",
        "X-ABDATE:2001-01-01",
      ),
    ).toEqual([
      ["Embauche, Lausanne", "November 2, 2019"],
      ["_$!<Anniversary>!$_", "June 20, 2015"],
      [undefined, "January 1, 2001"],
    ]);
  });

  it.each([
    ["X-ABDATE:--0620", "June 20"],
    ["X-ABDATE:--06-20", "June 20"],
    ["X-ABDATE:--02-29", "February 29"],
    ["X-ABDATE;X-APPLE-OMIT-YEAR=1604:1604-06-20", "June 20"],
    ["X-ABDATE;VALUE=DATE,X-APPLE-OMIT-YEAR=1604:1604-06-20", "June 20"],
    ["ANNIVERSARY;VALUE=DATE,X-APPLE-OMIT-YEAR=1604:1604-06-20", "June 20"],
    ["ANNIVERSARY:--0620", "June 20"],
    ["X-ABDATE:1604-06-20", "June 20, 1604"],
    ["X-ABDATE:1987", "1987"],
    ["X-ABDATE:1987-06", "June 1987"],
    ["X-ABDATE;VALUE=date:2015-06-20", "June 20, 2015"],
    ["X-ABDATE;VALUE=date-and-or-time:20150620", "June 20, 2015"],
    ["X-ABDATE:2015-06-20T10:00:00Z", "June 20, 2015"],
    ["X-ABDATE:circa 1987", "circa 1987"],
    ["X-ABDATE:mai\\, circa 1987", "mai, circa 1987"],
    ["X-ABDATE;VALUE=text:mai\\, circa 1987", "mai, circa 1987"],
    ["X-ABDATE;VALUE=date:20 June 2015", "20 June 2015"],
    ["ANNIVERSARY:circa 1987", "circa 1987"],
    ["ANNIVERSARY;VALUE=text:circa 1987", "circa 1987"],
    ["X-ABDATE:2015-02-31", "2015-02-31"],
    ["X-ABDATE:2015-02-29", "2015-02-29"],
    ["X-ABDATE;VALUE=DATE,X-APPLE-OMIT-YEAR=1604:2015-02-29", "2015-02-29"],
    ["X-ABDATE:2016-02-29", "February 29, 2016"],
    ["X-ABDATE:2015-13", "2015-13"],
    ["X-ABDATE:10:22", "10:22"],
    ["X-ABDATE;VALUE=DATE,X-APPLE-OMIT-YEAR=1604:1604-06-20T00:00:00Z", "1604-06-20T00:00:00Z"],
  ])("shows %s as %s", (line, shown) => {
    expect(read(version, line).map(([, date]) => date)).toEqual([shown]);
  });

  it("takes the dates shown and their labels out of the details not shown", () => {
    expect(unshown(card(version, ...APPLE, "ANNIVERSARY:20150620", "X-ABDATE:circa 1987"))).toEqual(
      [],
    );
  });

  it("ignores a blank label, which stays among the details not shown", () => {
    const text = card(version, "item1.ANNIVERSARY:20150620", "item1.X-ABLabel: ");
    expect(parse(text).otherDates[0]?.label).toBe("_$!<Anniversary>!$_");
    expect(unshown(text)).toHaveLength(1);
  });

  it("leaves an empty date and its label among the details not shown", () => {
    const text = card(version, "item1.X-ABDATE:", "item1.X-ABLabel:Embauche", "ANNIVERSARY:");
    expect(parse(text).otherDates).toEqual([]);
    expect(unshown(text)).toHaveLength(3);
  });

  it("writes every date and label back as they were when another field is saved", () => {
    const lines = [
      "ITEM1.X-ABDATE;TYPE=PREF:2015-06-20",
      "ITEM1.X-ABLABEL:_$!<Anniversary>!$_",
      "ITEM2.X-ABDATE;X-APPLE-OMIT-YEAR=1604:1604-09-08",
      "ITEM2.X-ABLABEL:Fête\\, prénom",
      "ITEM3.X-ABDATE;VALUE=DATE,X-APPLE-OMIT-YEAR=1604:1604-06-20",
      "X-ABDATE:--06-20",
      "X-ABDATE:2015-02-31",
      "X-ABDATE:circa 1987\\, mai",
      "X-ABDATE:",
      "ANNIVERSARY:20150620",
      "ANNIVERSARY;VALUE=TEXT:circa 1987",
    ];
    const contact = parse(card(version, ...lines, "NOTE:before"));
    applyDraft(contact, draftReducer(buildDraft(contact), { type: "SET_NOTE", value: "after" }));
    const saved = serialise(contact).split("\r\n");
    expect(saved).toContain("NOTE:after");
    expect(saved.filter((line) => /ABDATE|ABLABEL|ANNIVERSARY/.test(line))).toEqual(lines);
  });
});

it("reads an iOS date without the marker as ADR 039 reads a birthday", () => {
  const prodid = "PRODID:-//Apple Inc.//iOS 26.6.1//EN";
  expect(read("3.0", prodid, "X-ABDATE:1604-06-20")).toEqual([[undefined, "June 20"]]);
});
