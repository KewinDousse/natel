/**
 * Phone numbers as the display, the search and the import's look-alikes read
 * them, with libphonenumber-js (pre-approved). A valid number shows without its
 * country code when it is from the chosen country ("local", the default), in
 * international format, or as stored ("raw"), as the settings choose. Any parse
 * failure or uncertainty returns the raw stored string untouched.
 *
 * tel: hrefs are built by valueHref from the RAW stored value; copy actions
 * and everything that touches the vCard keep it as is.
 */

import { type CountryCode, type PhoneNumber, parsePhoneNumberFromString } from "libphonenumber-js";

export type PhoneFormat = "raw" | "local" | "international";

/**
 * The valid phone number `raw` holds, or null. One stored without a country
 * code (+ or a leading 00) is read as a number of `country`, and is null
 * without one: nothing in it says where it is from (ADR 085).
 *
 * A leading 00 stands for + in most countries, not in all: Hong Kong dials
 * 001 65… for Singapore, where 00 1 65… is American. A number that reads both
 * ways is null.
 */
export function readPhone(raw: string, country: CountryCode | null): PhoneNumber | null {
  const asDialled = parseValid(raw, country);
  const withPlus = raw.replace(/^[\s(]*00\)?/, "+");
  if (withPlus === raw) return asDialled;
  const asCountryCode = parseValid(withPlus, country);
  if (asDialled && asCountryCode && asDialled.number !== asCountryCode.number) return null;
  return asDialled ?? asCountryCode;
}

/**
 * `extract: false` makes the parser require the whole string to be a phone
 * number, so stored values with stray characters never get parsed by prefix.
 */
function parseValid(value: string, country: CountryCode | null): PhoneNumber | null {
  const number = parsePhoneNumberFromString(value, {
    defaultCountry: country ?? undefined,
    extract: false,
  });
  return number?.isValid() ? number : null;
}

/**
 * A phone number as each format displays it, and in its own country's national
 * format, which search reads too. Local leaves out the country code only when
 * the rest still reads as the same number in `country`: a number from elsewhere
 * could otherwise pass for one of that country (ADR 085).
 */
export function phoneDisplays(
  raw: string,
  country: CountryCode | null,
): Record<PhoneFormat | "national", string> {
  const number = readPhone(raw, country);
  if (number === null) return { raw, local: raw, international: raw, national: raw };
  const international = number.format("INTERNATIONAL");
  // A number that belongs to no country (+800, +870…) has no national format.
  const national = number.country === undefined ? international : number.format("NATIONAL");
  const isLocal = country !== null && readPhone(national, country)?.number === number.number;
  return { raw, local: isLocal ? national : international, international, national };
}

/** A phone number as `format` displays it (see phoneDisplays). */
export function formatPhone(raw: string, format: PhoneFormat, country: CountryCode | null): string {
  return phoneDisplays(raw, country)[format];
}
