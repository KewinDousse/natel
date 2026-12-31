import { fold } from "@/lib/contact-list";
import type { VCardAddress } from "@/model/contact";

type AddressParts = Pick<
  VCardAddress,
  "poBox" | "extended" | "street" | "postalCode" | "locality" | "region" | "country"
>;

type TownLines = (address: AddressParts) => string[];

const postcodeFirst: TownLines = ({ postalCode, locality, region }) => [
  joined([joined([postalCode, locality], " "), region], ", "),
];

const american: TownLines = ({ postalCode, locality, region }) => [
  joined([joined([locality, region], ", "), postalCode], " "),
];

const postcodeLast: TownLines = ({ postalCode, locality, region }) => [
  joined([locality, region, postalCode], " "),
];

const british: TownLines = ({ postalCode, locality, region }) => [locality, region, postalCode];

/**
 * Some countries that write the postcode after the town, by the names a card
 * may give them: it holds free text, not a country code.
 */
const TOWN_LINES = new Map<string, TownLines>([
  ...named(american, [
    "us",
    "usa",
    "united states",
    "united states of america",
    "etats unis",
    "etats unis d'amerique",
  ]),
  ...named(postcodeLast, ["ca", "can", "canada", "au", "aus", "australia", "australie"]),
  ...named(british, [
    "gb",
    "gbr",
    "uk",
    "united kingdom",
    "great britain",
    "england",
    "scotland",
    "wales",
    "northern ireland",
    "royaume uni",
    "grande bretagne",
    "angleterre",
    "ecosse",
    "pays de galles",
    "irlande du nord",
  ]),
]);

/** An address as it is written on an envelope: what the card has, line by line. */
export function addressLinesOf(address: AddressParts): string[] {
  const townLines = TOWN_LINES.get(countryKeyOf(address.country)) ?? postcodeFirst;
  return [
    address.poBox,
    address.extended,
    address.street,
    ...townLines(address),
    address.country,
  ].filter((line) => line.trim().length > 0);
}

function named(lines: TownLines, names: string[]): [string, TownLines][] {
  return names.map((name) => [name, lines]);
}

/** "U.S.A.", "États‑Unis" and "united  states" as TOWN_LINES spells them. */
function countryKeyOf(country: string): string {
  return fold(country)
    .replaceAll(".", "")
    .replaceAll("’", "'")
    .replace(/[\s\u2010\u2011-]+/g, " ")
    .trim()
    .replace(/^the /, "");
}

function joined(parts: string[], separator: string): string {
  return parts.filter((part) => part.trim().length > 0).join(separator);
}
