/**
 * Unit tests for src/lib/format-phone.ts — display-only phone formatting.
 * Any parse failure or uncertainty must leave the raw string untouched.
 */

import { describe, expect, it } from "vitest";
import { formatPhone } from "@/lib/format-phone";

describe("formatPhone", () => {
  it("shows the stored value as-is in raw mode", () => {
    expect(formatPhone("+41790000001", "raw")).toBe("+41790000001");
    expect(formatPhone("078 000 00 03", "raw", "FR")).toBe("078 000 00 03");
    expect(formatPhone("abc", "raw")).toBe("abc");
  });

  it("formats numbers with a country code to local format", () => {
    expect(formatPhone("+41790000001", "local")).toBe("079 000 00 01");
    expect(formatPhone("+41 79 000 00 01", "local")).toBe("079 000 00 01");
    expect(formatPhone("+12125550166", "local")).toBe("(212) 555-0166");
    expect(formatPhone("+44 20 7946 0958", "local")).toBe("020 7946 0958");
    expect(formatPhone("+33 1 99 00 12 34", "local")).toBe("01 99 00 12 34");
  });

  it("formats numbers with a country code in international format", () => {
    expect(formatPhone("+41790000001", "international")).toBe("+41 79 000 00 01");
    expect(formatPhone("+12125550166", "international")).toBe("+1 212 555 0166");
    expect(formatPhone("+33 1 99 00 12 34", "international")).toBe("+33 1 99 00 12 34");
  });

  it("does not assume a country for a national number without a default", () => {
    expect(formatPhone("079 123 45 67", "raw")).toBe("079 123 45 67");
    expect(formatPhone("079 123 45 67", "local")).toBe("079 123 45 67");
    expect(formatPhone("079 123 45 67", "international")).toBe("079 123 45 67");
    expect(formatPhone("078 000 00 03", "international")).toBe("078 000 00 03");
  });

  it("uses an explicitly chosen default country for international format only", () => {
    expect(formatPhone("06 12 34 56 78", "international", "FR")).toBe("+33 6 12 34 56 78");
    expect(formatPhone("06 12 34 56 78", "local", "FR")).toBe("06 12 34 56 78");
    expect(formatPhone("06 12 34 56 78", "raw", "FR")).toBe("06 12 34 56 78");
    expect(formatPhone("079 123 45 67", "international", "CH")).toBe("+41 79 123 45 67");
    expect(formatPhone("079 123 45 67", "local", "CH")).toBe("079 123 45 67");
  });

  it("keeps the country code of a number that belongs to no country", () => {
    expect(formatPhone("+80012345678", "local")).toBe("+800 1234 5678");
    expect(formatPhone("0080012345678", "local")).toBe("+800 1234 5678");
    expect(formatPhone("+80012345678", "international")).toBe("+800 1234 5678");
  });

  it("reads a leading 00 as a country code", () => {
    expect(formatPhone("0041 79 000 00 01", "international")).toBe("+41 79 000 00 01");
    expect(formatPhone("0041 79 000 00 01", "local")).toBe("079 000 00 01");
    expect(formatPhone("0033 1 99 00 12 34", "local")).toBe("01 99 00 12 34");
  });

  it("returns partial or too-short input untouched", () => {
    expect(formatPhone("079", "local")).toBe("079");
    expect(formatPhone("0793184", "local")).toBe("0793184");
    expect(formatPhone("+41 79", "local")).toBe("+41 79");
    expect(formatPhone("123", "local")).toBe("123");
    expect(formatPhone("079", "international", "CH")).toBe("079");
  });

  it("returns garbage untouched", () => {
    expect(formatPhone("abc", "local")).toBe("abc");
    expect(formatPhone("", "local")).toBe("");
    expect(formatPhone("   ", "local")).toBe("   ");
    expect(formatPhone("079 000 00 01 extra", "local")).toBe("079 000 00 01 extra");
    expect(formatPhone("vcard:+41790000001", "local")).toBe("vcard:+41790000001");
  });
});
