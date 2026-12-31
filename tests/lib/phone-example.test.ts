import { describe, expect, it } from "vitest";
import { foreignExample, ownExample } from "@/lib/phone-example";

// Example numbers never break across lines.
const plain = (value: string | null) => value?.replaceAll("\u00a0", " ").replaceAll("\u2011", "-");

describe("ownExample", () => {
  it("shows a number of the chosen country in the chosen format", () => {
    expect(plain(ownExample("FR", "local"))).toBe("06 12 34 56 78");
    expect(plain(ownExample("FR", "international"))).toBe("+33 6 12 34 56 78");
    expect(plain(ownExample("CH", "local"))).toBe("078 123 45 67");
    expect(plain(ownExample("US", "local"))).toBe("(201) 555-0123");
  });
});

describe("foreignExample", () => {
  it("shows a number from another country than the chosen one", () => {
    expect(plain(foreignExample("FR"))).toBe("+44 20 7946 0958");
    expect(plain(foreignExample("GB"))).toBe("+33 1 99 00 12 34");
    // Jersey shares the United Kingdom's code.
    expect(plain(foreignExample("JE"))).toBe("+33 1 99 00 12 34");
  });
});
