import { describe, expect, it } from "vitest";
import { parse, serialiseRaw, takeProperties } from "../../src/vcard";

const card = (...lines: string[]) =>
  parse(
    ["BEGIN:VCARD", "VERSION:3.0", "UID:take", "FN:Vi", "N:;Vi;;;", ...lines, "END:VCARD", ""].join(
      "\r\n",
    ),
  );

const linesOf = (text: string) => text.split("\r\n").filter((line) => line.length > 0);

describe("takeProperties (ADR 065)", () => {
  it("swaps the named properties and leaves the others as they were", () => {
    const into = card("TEL:999", "NOTE:theirs", "X-UNKNOWN;X-P=1:kept");
    const lines = linesOf(
      serialiseRaw(takeProperties(into, card("TEL;TYPE=cell:111", "NOTE:mine"), ["tel"])),
    );
    expect(lines).toContain("TEL;TYPE=cell:111");
    expect(lines).not.toContain("TEL:999");
    expect(lines).toContain("NOTE:theirs");
    expect(lines).toContain("X-UNKNOWN;X-P=1:kept");
  });

  it("drops a group's label along with its last property", () => {
    const into = card("item1.TEL:999", "item1.X-ABLABEL:Bateau");
    const text = serialiseRaw(takeProperties(into, card("TEL:111"), ["tel"]));
    expect(text).not.toMatch(/item1/i);
    expect(text).toContain("TEL:111");
  });

  it("keeps a group's label when another property still uses it", () => {
    const into = card("item1.TEL:999", "item1.X-SOCIALPROFILE:other", "item1.X-ABLABEL:Bateau");
    const text = serialiseRaw(takeProperties(into, card("EMAIL:vi@example.org"), ["tel"]));
    expect(text).toMatch(/item1\.X-SOCIALPROFILE:other\r\n/i);
    expect(text).toMatch(/item1\.X-ABLABEL:Bateau/i);
    expect(text).not.toContain("999");
  });

  it("brings a group's label with the property taken", () => {
    const into = card("TEL:999");
    const taken = takeProperties(into, card("item2.TEL:222", "item2.X-ABLABEL:Bateau"), ["tel"]);
    expect(serialiseRaw(taken)).toMatch(/item2\.TEL:222\r\nitem2\.X-ABLABEL:Bateau/i);
  });

  it("moves what else sits in a group taken over to a free one, with its label", () => {
    const into = card("item2.X-SOCIALPROFILE:other", "item2.X-ABLABEL:Travail");
    const text = serialiseRaw(
      takeProperties(into, card("item2.TEL:222", "item2.X-ABLABEL:Bateau"), ["tel"]),
    );
    const moved = /(item\d+)\.X-SOCIALPROFILE:other/i.exec(text)?.[1];
    expect(moved?.toLowerCase()).not.toBe("item2");
    expect(text.toLowerCase()).toContain(`${moved}.x-ablabel:travail`.toLowerCase());
    expect(text).toMatch(/item2\.TEL:222\r\nitem2\.X-ABLABEL:Bateau/i);
  });

  it("leaves in its group a property both cards hold there, with a single label", () => {
    const shared = ["item1.X-ABLABEL:Chalet", "item1.X-NATEL-KEEP:inconnue"];
    const into = card("item1.TEL:999", ...shared, "TEL:333");
    const lines = linesOf(
      serialiseRaw(takeProperties(into, card("item1.TEL:999", ...shared), ["tel"])),
    ).map((line) => line.toLowerCase());
    expect(lines).toContain("item1.x-natel-keep:inconnue");
    expect(lines.filter((line) => line.endsWith(".x-ablabel:chalet"))).toEqual([
      "item1.x-ablabel:chalet",
    ]);
    expect(lines.some((line) => line.startsWith("item2."))).toBe(false);
    expect(lines).not.toContain("tel:333");
  });

  it("gives a property both cards hold in a group the label of the version taken", () => {
    const into = card("item1.TEL:999", "item1.X-ABLABEL:Bateau", "item1.X-NATEL-KEEP:k");
    const from = card("item1.TEL:999", "item1.X-ABLABEL:Chalet", "item1.X-NATEL-KEEP:k");
    const text = serialiseRaw(takeProperties(into, from, ["tel"])).toLowerCase();
    expect(text).toContain("item1.x-natel-keep:k");
    expect(text).toContain("item1.x-ablabel:chalet");
    expect(text).not.toContain("bateau");
  });

  it("compares the properties of a group when they carry several types", () => {
    const email = "item1.EMAIL;type=INTERNET;type=HOME:vi@example.org";
    const into = card("item1.TEL;TYPE=CELL,VOICE:999", email, "item1.X-ABLABEL:Chalet");
    const from = card("item1.TEL;TYPE=CELL,VOICE:111", email, "item1.X-ABLABEL:Chalet");
    const lines = linesOf(serialiseRaw(takeProperties(into, from, ["tel"]))).map((line) =>
      line.toLowerCase(),
    );
    expect(lines).toContain("item1.tel;type=cell,voice:111");
    expect(lines).toContain("item1.email;type=internet,home:vi@example.org");
    expect(lines.filter((line) => line.includes("x-ablabel"))).toEqual(["item1.x-ablabel:chalet"]);
  });

  it("keeps a phone and an e-mail of the same group together when taking both", () => {
    const into = card("TEL:999");
    const from = card("item1.TEL:222", "item1.EMAIL:vi@example.org", "item1.X-ABLABEL:Bateau");
    const text = serialiseRaw(takeProperties(into, from, ["tel", "email"]));
    expect(text).toMatch(/item1\.TEL:222\r\n/i);
    expect(text).toMatch(/item1\.EMAIL:vi@example\.org\r\n/i);
    expect(text.match(/X-ABLABEL/gi)).toHaveLength(1);
  });

  it("takes only the first of a property the page shows once, and keeps the others after it", () => {
    const into = card("URL;TYPE=work:https://vi.example", "URL:https://blog.example");
    const text = serialiseRaw(
      takeProperties(into, card("URL;TYPE=home:https://vi.example"), ["url"]),
    );
    expect(text).toMatch(/URL;TYPE=home:https:\/\/vi\.example\r\nURL:https:\/\/blog\.example/i);
    expect(text).not.toMatch(/TYPE=work/i);
  });

  it("leaves both cards as they were", () => {
    const into = card("TEL:999");
    const from = card("item1.TEL:222", "item1.X-ABLABEL:Bateau");
    const before = [serialiseRaw(into), serialiseRaw(from)];
    takeProperties(into, from, ["tel"]);
    expect([serialiseRaw(into), serialiseRaw(from)]).toEqual(before);
  });
});
