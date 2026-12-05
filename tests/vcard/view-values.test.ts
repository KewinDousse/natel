/**
 * The values parse copies onto the Contact for the views (ADR 069).
 */

import { describe, expect, it } from "vitest";
import { unshownLinesOf } from "@/model/contact";
import { parse } from "@/vcard";

// A 1×1 PNG.
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const CARD = [
  "BEGIN:VCARD",
  "VERSION:3.0",
  "UID:view-values",
  "FN:Alice Martin",
  "N:Martin;Alice;;;",
  "ORG:Acme;Research",
  "CATEGORIES:Friends,Work",
  "CATEGORIES:Family",
  `PHOTO;ENCODING=b;TYPE=PNG:${PNG}`,
  "CREATED:20200102T030405Z",
  "REV:20240506T070809Z",
  "X-CUSTOM:kept",
  "END:VCARD",
].join("\r\n");

describe("parse copies the views' values", () => {
  it("reads organisation, groups, photo and dates from the card", () => {
    const contact = parse(CARD);
    expect(contact.organization).toBe("Acme, Research");
    expect(contact.groups).toEqual(["Friends", "Work", "Family"]);
    expect(contact.photo).toEqual({ mediaType: "image/png", base64: PNG });
    expect(contact.photoWritable).toBe(true);
    expect(contact.created).toEqual({ date: new Date("2020-01-02T03:04:05Z"), hasTime: true });
    expect(contact.revision).toEqual({ date: new Date("2024-05-06T07:08:09Z"), hasTime: true });
  });

  it("marks the creation date among the unshown properties", () => {
    const contact = parse(CARD);
    expect(contact.unshown).toEqual([
      { line: "CREATED:20200102T030405Z", created: true },
      { line: "X-CUSTOM:kept" },
    ]);
    for (const datesShown of [false, true]) {
      expect(unshownLinesOf(contact.unshown, { datesShown })).toEqual(
        datesShown ? ["X-CUSTOM:kept"] : ["CREATED:20200102T030405Z", "X-CUSTOM:kept"],
      );
    }
  });

  it("holds nothing on a bare card, which a 2.1 one can't take a photo on", () => {
    const contact = parse(["BEGIN:VCARD", "VERSION:2.1", "FN:Bob", "END:VCARD"].join("\r\n"));
    expect(contact).toMatchObject({
      organization: "",
      groups: [],
      photo: null,
      photoWritable: false,
      created: null,
      revision: null,
      unshown: [],
      isGroup: false,
      members: [],
    });
  });

  it("reads a group card and its members, in both forms", () => {
    const card = (lines: string[]) => parse(["BEGIN:VCARD", ...lines, "END:VCARD"].join("\r\n"));
    expect(
      card([
        "VERSION:3.0",
        "FN:Famille",
        "X-ADDRESSBOOKSERVER-KIND:Group",
        "X-ADDRESSBOOKSERVER-MEMBER:urn:uuid:ada",
      ]),
    ).toMatchObject({ isGroup: true, members: ["ada"] });
    expect(
      card(["VERSION:4.0", "FN:Amis", "KIND:group", "MEMBER:urn:uuid:bob", "MEMBER:carl"]),
    ).toMatchObject({ isGroup: true, members: ["bob", "carl"] });
  });
});
