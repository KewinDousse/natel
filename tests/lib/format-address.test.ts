import { describe, expect, it } from "vitest";
import { addressLinesOf } from "@/lib/format-address";

const EMPTY = {
  poBox: "",
  extended: "",
  street: "",
  postalCode: "",
  locality: "",
  region: "",
  country: "",
};

describe("addressLinesOf", () => {
  it("puts the region after the locality, on its line", () => {
    expect(
      addressLinesOf({
        ...EMPTY,
        extended: "Building C",
        street: "350 5th Avenue",
        postalCode: "10001",
        locality: "New York",
        region: "NY",
        country: "USA",
      }),
    ).toEqual(["Building C", "350 5th Avenue", "10001 New York, NY", "USA"]);
  });

  it("leaves no separator around a missing or blank part", () => {
    expect(addressLinesOf({ ...EMPTY, region: "NY" })).toEqual(["NY"]);
    expect(addressLinesOf({ ...EMPTY, postalCode: "10001", region: "NY" })).toEqual(["10001, NY"]);
    expect(addressLinesOf({ ...EMPTY, locality: "Lausanne", region: " " })).toEqual(["Lausanne"]);
    expect(addressLinesOf(EMPTY)).toEqual([]);
  });
});
