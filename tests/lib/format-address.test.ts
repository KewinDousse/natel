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
  it("puts the postcode before the town and the region after it, by default", () => {
    const address = {
      ...EMPTY,
      extended: "Bâtiment C",
      street: "Rue du Lac 1",
      postalCode: "1000",
      locality: "Lausanne",
      region: "VD",
    };
    const lines = ["Bâtiment C", "Rue du Lac 1", "1000 Lausanne, VD"];
    expect(addressLinesOf({ ...address, country: "Suisse" })).toEqual([...lines, "Suisse"]);
    expect(addressLinesOf(address)).toEqual(lines);
  });

  it("writes the town as the address's country does", () => {
    const newYork = { ...EMPTY, postalCode: "10001", locality: "New York", region: "NY" };
    expect(addressLinesOf({ ...newYork, country: "USA" })).toEqual(["New York, NY 10001", "USA"]);

    const ottawa = { ...EMPTY, postalCode: "K1A 0B1", locality: "Ottawa", region: "ON" };
    expect(addressLinesOf({ ...ottawa, country: "Canada" })).toEqual([
      "Ottawa ON K1A 0B1",
      "Canada",
    ]);

    const sydney = { ...EMPTY, postalCode: "2000", locality: "Sydney", region: "NSW" };
    expect(addressLinesOf({ ...sydney, country: "Australia" })).toEqual([
      "Sydney NSW 2000",
      "Australia",
    ]);

    const guildford = { ...EMPTY, postalCode: "GU1 3UW", locality: "Guildford", region: "Surrey" };
    expect(addressLinesOf({ ...guildford, country: "United Kingdom" })).toEqual([
      "Guildford",
      "Surrey",
      "GU1 3UW",
      "United Kingdom",
    ]);
  });

  it.each([
    [
      ["US", "USA", "U.S.A.", "United States", " The  United States ", "United States of America"],
      ["États-Unis", "États Unis", "États\u2010Unis", "États\u2011Unis d’Amérique"],
      ["Town, R 123"],
    ],
    [["CA", "CAN", "Canada", "AU", "AUS", "Australia"], ["Australie"], ["Town R 123"]],
    [
      [
        "GB",
        "GBR",
        "UK",
        "U.K.",
        "United Kingdom",
        "The United Kingdom",
        "Great Britain",
        "Great-Britain",
      ],
      ["Royaume-Uni", "Grande-Bretagne"],
      ["Town", "R", "123"],
    ],
    [
      ["England", "Scotland", "Wales", "Northern Ireland"],
      ["Angleterre", "Écosse", "Pays de Galles", "Irlande du Nord"],
      ["Town", "R", "123"],
    ],
  ])(
    "knows a country by its codes, its English names %j and its French ones",
    (english, french, lines) => {
      for (const country of [...english, ...french]) {
        const address = { ...EMPTY, postalCode: "123", locality: "Town", region: "R", country };
        expect(addressLinesOf(address)).toEqual([...lines, country]);
      }
    },
  );

  it("writes an American town without its state", () => {
    const address = { ...EMPTY, postalCode: "10001", locality: "New York", country: "USA" };
    expect(addressLinesOf(address)).toEqual(["New York 10001", "USA"]);
  });

  it("leaves no separator around a missing or blank part", () => {
    expect(addressLinesOf({ ...EMPTY, region: "NY" })).toEqual(["NY"]);
    expect(addressLinesOf({ ...EMPTY, postalCode: "10001", region: "NY" })).toEqual(["10001, NY"]);
    expect(addressLinesOf({ ...EMPTY, locality: "Lausanne", region: " " })).toEqual(["Lausanne"]);
    expect(addressLinesOf({ ...EMPTY, region: "NY", country: "USA" })).toEqual(["NY", "USA"]);
    expect(addressLinesOf({ ...EMPTY, locality: " ", country: "UK" })).toEqual(["UK"]);
    expect(addressLinesOf(EMPTY)).toEqual([]);
  });
});
