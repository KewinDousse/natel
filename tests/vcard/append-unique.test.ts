import { describe, expect, it } from "vitest";
import { appendUnique, parse, serialiseRaw } from "../../src/vcard";

const card = (...lines: string[]) =>
  parse(
    [
      "BEGIN:VCARD",
      "VERSION:3.0",
      "UID:append",
      "FN:Vi",
      "N:;Vi;;;",
      ...lines,
      "END:VCARD",
      "",
    ].join("\r\n"),
  );

const linesOf = (text: string) => text.split("\r\n").filter((line) => line.length > 0);

describe("appendUnique", () => {
  it("appends a value the card lacks and leaves the others as they were", () => {
    const into = card("TEL:999", "NOTE:mine", "X-UNKNOWN;X-P=1:kept");
    const lines = linesOf(serialiseRaw(appendUnique(into, card("TEL:111"), ["tel"])));
    expect(lines).toContain("TEL:999");
    expect(lines).toContain("TEL:111");
    expect(lines).toContain("NOTE:mine");
    expect(lines).toContain("X-UNKNOWN;X-P=1:kept");
  });

  it("does not append the same value twice", () => {
    const into = card("TEL;TYPE=cell:111");
    const lines = linesOf(serialiseRaw(appendUnique(into, card("TEL;TYPE=cell:111"), ["tel"])));
    expect(lines.filter((line) => line.includes("111"))).toHaveLength(1);
  });

  it("fills a single value only when the card holds none", () => {
    const kept = serialiseRaw(appendUnique(card("ORG:Mine"), card("ORG:Theirs"), ["org"]));
    expect(kept).toContain("ORG:Mine");
    expect(kept).not.toContain("Theirs");
    const filled = serialiseRaw(appendUnique(card(), card("ORG:Theirs"), ["org"]));
    expect(filled).toContain("ORG:Theirs");
  });

  it("brings a group\u2019s label with the value taken", () => {
    const text = serialiseRaw(
      appendUnique(card("TEL:999"), card("item2.TEL:222", "item2.X-ABLABEL:Bateau"), ["tel"]),
    );
    expect(text).toMatch(/item2\.TEL:222\r\nitem2\.X-ABLABEL:Bateau/i);
    expect(text).toContain("TEL:999");
  });

  it("moves the appended value to a free group when the name is used elsewhere", () => {
    const into = card("item2.X-SOCIALPROFILE:other", "item2.X-ABLABEL:Travail");
    const text = serialiseRaw(
      appendUnique(into, card("item2.TEL:222", "item2.X-ABLABEL:Bateau"), ["tel"]),
    );
    const moved = /(item\d+)\.TEL:222/i.exec(text)?.[1];
    expect(moved?.toLowerCase()).not.toBe("item2");
    expect(text.toLowerCase()).toContain(`${moved}.x-ablabel:bateau`.toLowerCase());
    expect(text.toLowerCase()).toContain("item2.x-socialprofile:other");
  });

  it("leaves the source card untouched", () => {
    const from = card("UID:other", "TEL:111", "EMAIL:vi@example.org");
    const before = from.raw.toString();
    appendUnique(card(), from, ["tel", "email"]);
    expect(from.raw.toString()).toBe(before);
  });
});
