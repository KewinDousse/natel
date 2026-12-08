import { describe, expect, it } from "vitest";
import { findDuplicateGroups } from "../../src/lib/dedup";
import { parse } from "../../src/vcard";

const card = (href: string, ...lines: string[]) =>
  parse(["BEGIN:VCARD", "VERSION:4.0", ...lines, "END:VCARD", ""].join("\r\n"), href, "etag");

describe("findDuplicateGroups", () => {
  it("groups cards sharing a UID and marks the group certain", () => {
    const a = card("/a.vcf", "UID:shared-uid-1", "FN:Alice", "TEL;TYPE=cell:+41790000001");
    const b = card("/b.vcf", "UID:shared-uid-1", "FN:Alice", "EMAIL:ali@example.org");
    const groups = findDuplicateGroups([a, b]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.strong).toBe(true);
    expect(groups[0]?.members).toHaveLength(2);
  });

  it("groups cards sharing an e-mail although their UIDs differ", () => {
    const a = card("/a.vcf", "UID:uid-aaaa-1", "FN:Bob One", "EMAIL:bob@example.org");
    const b = card("/b.vcf", "UID:uid-bbbb-2", "FN:Robert", "EMAIL:BOB@example.org");
    const groups = findDuplicateGroups([a, b]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.strong).toBe(false);
    expect(groups[0]?.reasons).toContain("email");
  });

  it("groups cards by name alone", () => {
    const a = card("/a.vcf", "UID:name-uid-01", "FN:Sami Al-Fulan", "TEL:+41790000002");
    const b = card("/b.vcf", "UID:name-uid-02", "FN:sami  al-fulan", "EMAIL:s@example.org");
    const groups = findDuplicateGroups([a, b]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.reasons).toContain("name");
  });

  it("ignores a value more contacts share than the cutoff", () => {
    const office = "TEL;TYPE=work:+41223334455";
    const colleagues = Array.from({ length: 6 }, (_, i) =>
      card(`/o${i}.vcf`, `UID:office-uid-${i}xx`, `FN:Colleague ${i}`, office),
    );
    expect(findDuplicateGroups(colleagues)).toHaveLength(0);
    expect(findDuplicateGroups(colleagues, 6)).toHaveLength(1);
  });

  it("joins transitively: A—e-mail—B—phone—C is one group", () => {
    const a = card("/a.vcf", "UID:aa-uid-0001", "FN:Ann A", "EMAIL:ann@example.org");
    const b = card(
      "/b.vcf",
      "UID:bb-uid-0002",
      "FN:Ann B",
      "EMAIL:ann@example.org",
      "TEL:+41791112233",
    );
    const c = card("/c.vcf", "UID:cc-uid-0003", "FN:Anne", "TEL:+41 79 111 22 33");
    const groups = findDuplicateGroups([a, b, c]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.members).toHaveLength(3);
  });

  it("keeps group cards out of the groups", () => {
    const person = card("/p.vcf", "UID:team-uid-001", "FN:Team");
    const groupCard = card("/g.vcf", "UID:team-uid-001", "FN:Team", "KIND:group");
    expect(findDuplicateGroups([person, groupCard])).toHaveLength(0);
  });

  it("never pairs cards whose name is missing", () => {
    const a = card("/a.vcf", "UID:anon-uid-01", "N:;A;;;");
    const b = card("/b.vcf", "UID:anon-uid-02", "N:;B;;;");
    expect(findDuplicateGroups([a, b])).toHaveLength(0);
  });

  it("defaults to keeping the richest card", () => {
    const thin = card("/t.vcf", "UID:rich-uid-001", "FN:Rich");
    const full = card(
      "/r.vcf",
      "UID:rich-uid-001",
      "FN:Rich",
      "EMAIL:r@example.org",
      "TEL:+41790000009",
      "ORG:Natel",
    );
    expect(findDuplicateGroups([thin, full])[0]?.winner.href).toBe("/r.vcf");
  });

  it("lists the certain groups first", () => {
    const n1 = card("/n1.vcf", "UID:n1-uid-0001", "FN:Nat One", "EMAIL:nat@example.org");
    const n2 = card("/n2.vcf", "UID:n2-uid-0002", "FN:Nat Two", "EMAIL:nat@example.org");
    const s1 = card("/s1.vcf", "UID:strong-same-1", "FN:Sam");
    const s2 = card("/s2.vcf", "UID:strong-same-1", "FN:Sam");
    const groups = findDuplicateGroups([n1, n2, s1, s2]);
    expect(groups[0]?.strong).toBe(true);
    expect(groups[1]?.strong).toBe(false);
  });
});
