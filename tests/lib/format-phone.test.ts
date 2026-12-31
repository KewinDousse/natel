/**
 * Unit tests for src/lib/format-phone.ts — display-only phone formatting.
 * Any parse failure or uncertainty must leave the raw string untouched.
 */

import { describe, expect, it } from "vitest";
import { formatPhone, readPhone } from "@/lib/format-phone";

describe("formatPhone", () => {
  it("shows the stored value as-is in raw mode", () => {
    expect(formatPhone("+41790000001", "raw", null)).toBe("+41790000001");
    expect(formatPhone("078 000 00 03", "raw", "FR")).toBe("078 000 00 03");
    expect(formatPhone("abc", "raw", null)).toBe("abc");
  });

  it("leaves out the country code of the chosen country only, in local format", () => {
    expect(formatPhone("+41790000001", "local", "CH")).toBe("079 000 00 01");
    expect(formatPhone("+33 1 99 00 12 34", "local", "FR")).toBe("01 99 00 12 34");
    // Without its code, this Rome landline would read as a French number.
    expect(formatPhone("+390612345678", "local", "FR")).toBe("+39 06 1234 5678");
    expect(formatPhone("+44 20 7946 0958", "local", "FR")).toBe("+44 20 7946 0958");
  });

  it("keeps every country code in local format until a country is chosen", () => {
    expect(formatPhone("+41790000001", "local", null)).toBe("+41 79 000 00 01");
    expect(formatPhone("+12125550166", "local", null)).toBe("+1 212 555 0166");
  });

  it("leaves out a country code that the chosen country shares", () => {
    // 416 is Toronto: the United States dials it like its own numbers.
    expect(formatPhone("+14165550123", "local", "US")).toBe("(416) 555-0123");
    expect(formatPhone("4165550123", "local", "US")).toBe("(416) 555-0123");
  });

  it("shows in local format a number that reads back as the one stored", () => {
    const stored = ["+41790000001", "+33612345678", "+390612345678", "+442079460958"];
    for (const country of ["CH", "FR", "IT", "GB", "US"] as const) {
      for (const number of [...stored, "+14165550123"]) {
        const shown = formatPhone(number, "local", country);
        expect(readPhone(shown, country)?.number).toBe(number);
      }
    }
  });

  it("formats numbers with a country code in international format", () => {
    expect(formatPhone("+41790000001", "international", null)).toBe("+41 79 000 00 01");
    expect(formatPhone("+12125550166", "international", null)).toBe("+1 212 555 0166");
    expect(formatPhone("+33 1 99 00 12 34", "international", null)).toBe("+33 1 99 00 12 34");
  });

  it("does not assume a country for a national number without a default", () => {
    expect(formatPhone("0790000001", "local", null)).toBe("0790000001");
    expect(formatPhone("0790000001", "international", null)).toBe("0790000001");
    // Read as Swiss, this French mobile would be a Basel landline.
    expect(formatPhone("06 12 34 56 78", "local", null)).toBe("06 12 34 56 78");
  });

  it("reads a national number as one of the chosen country", () => {
    expect(formatPhone("0612345678", "local", "FR")).toBe("06 12 34 56 78");
    expect(formatPhone("0612345678", "international", "FR")).toBe("+33 6 12 34 56 78");
    expect(formatPhone("0612345678", "raw", "FR")).toBe("0612345678");
    expect(formatPhone("0790000001", "local", "CH")).toBe("079 000 00 01");
    expect(formatPhone("0790000001", "international", "CH")).toBe("+41 79 000 00 01");
  });

  it("keeps the country a number names, whatever the chosen country", () => {
    expect(formatPhone("+41790000001", "local", "FR")).toBe("+41 79 000 00 01");
    expect(formatPhone("0041790000001", "international", "FR")).toBe("+41 79 000 00 01");
    // From the United States, 011 and not 00 dials another country.
    expect(formatPhone("0041790000001", "local", "US")).toBe("+41 79 000 00 01");
  });

  it("keeps the country code of a number that belongs to no country", () => {
    expect(formatPhone("+80012345678", "local", "CH")).toBe("+800 1234 5678");
    expect(formatPhone("0080012345678", "local", null)).toBe("+800 1234 5678");
    expect(formatPhone("+80012345678", "international", null)).toBe("+800 1234 5678");
  });

  it("reads a leading 00 as a country code", () => {
    expect(formatPhone("(0041) 79 000 00 01", "local", "CH")).toBe("079 000 00 01");
    expect(formatPhone("(00)41 79 000 00 01", "local", "CH")).toBe("079 000 00 01");
    expect(formatPhone("0041 79 000 00 01", "local", "CH")).toBe("079 000 00 01");
    expect(formatPhone("0041 79 000 00 01", "local", null)).toBe("+41 79 000 00 01");
    expect(formatPhone("0033 1 99 00 12 34", "international", null)).toBe("+33 1 99 00 12 34");
  });

  it("reads the chosen country's own way to dial abroad", () => {
    // Read as 00 1, this Singapore number would show as an American one.
    expect(formatPhone("001 65 6512 4567", "local", "HK")).toBe("001 65 6512 4567");
    expect(formatPhone("0011 44 20 7946 0958", "local", "AU")).toBe("+44 20 7946 0958");
  });

  it("leaves out the country code only when the rest reads back as the number", () => {
    // Tajik mobiles start with 00, which here isn't a country code.
    expect(formatPhone("+992001234567", "local", "TJ")).toBe("00 123 4567");
    expect(readPhone("00 123 4567", "TJ")?.number).toBe("+992001234567");
  });

  it("keeps an extension in local format", () => {
    expect(formatPhone("+41215551234;ext=12", "local", "CH")).toBe("021 555 12 34 ext. 12");
  });

  it("returns partial or too-short input untouched", () => {
    expect(formatPhone("079", "local", null)).toBe("079");
    expect(formatPhone("0793184", "local", null)).toBe("0793184");
    expect(formatPhone("+41 79", "local", null)).toBe("+41 79");
    expect(formatPhone("123", "local", null)).toBe("123");
    expect(formatPhone("079", "international", "CH")).toBe("079");
  });

  it("returns garbage untouched", () => {
    expect(formatPhone("abc", "local", null)).toBe("abc");
    expect(formatPhone("", "local", null)).toBe("");
    expect(formatPhone("   ", "local", null)).toBe("   ");
    expect(formatPhone("079 000 00 01 extra", "local", null)).toBe("079 000 00 01 extra");
    expect(formatPhone("vcard:+41790000001", "local", null)).toBe("vcard:+41790000001");
  });
});
