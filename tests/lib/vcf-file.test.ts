import { describe, expect, it } from "vitest";
import { contactFileName, exportFileName } from "@/lib/vcf-file";

describe("exportFileName", () => {
  it("names the file after the book", () => {
    expect(exportFileName({ displayName: "Contacts", href: "/dav/u/c/" })).toBe("Contacts.vcf");
  });

  it("falls back to the last segment of the href", () => {
    expect(exportFileName({ displayName: " ", href: "/dav/u/famille%20proche/" })).toBe(
      "famille proche.vcf",
    );
  });

  it("trims the dots and spaces Windows refuses at the ends", () => {
    expect(exportFileName({ displayName: "..", href: "/x/" })).toBe("contacts.vcf");
    expect(exportFileName({ displayName: " Amis. ", href: "/x/" })).toBe("Amis.vcf");
  });

  it("replaces characters file systems refuse", () => {
    expect(exportFileName({ displayName: 'Travail: "A/B"?', href: "/x/" })).toBe(
      "Travail_ _A_B__.vcf",
    );
  });
});

describe("contactFileName", () => {
  it("names the file after the contact", () => {
    expect(contactFileName("Ada Lovelace")).toBe("Ada Lovelace.vcf");
  });

  it("cleans the name as a book's, with a name of its own when nothing is left", () => {
    expect(contactFileName('A/B: "C" Sàrl.')).toBe("A_B_ _C_ Sàrl.vcf");
    expect(contactFileName(" .. ")).toBe("contact.vcf");
  });
});
