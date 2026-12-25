/**
 * Phone-number display formatting.
 *
 * Uses libphonenumber-js (pre-approved) for display only. A valid number shows
 * as stored ("raw"), in its own country's national format ("local"), or in
 * international format, as the settings choose. A number stored without a
 * country code is only read with an explicitly chosen default country; with
 * none, it stays untouched. Any parse failure or uncertainty returns the raw
 * stored string untouched.
 *
 * tel: hrefs are built by valueHref from the RAW stored value; copy actions
 * and everything that touches the vCard keep it as is — this helper is
 * display only.
 */

import { type CountryCode, type PhoneNumber, parsePhoneNumberFromString } from "libphonenumber-js";

export type PhoneFormat = "raw" | "local" | "international";

/**
 * A phone number as each format displays it.
 *
 * - Valid numbers with a country code (+ or 00) → stored, national format of
 *   their country ("079 000 00 01", "(212) 555-0166"), or international format
 *   ("+41 79 000 00 01").
 * - Valid numbers that belong to no country (+800, +870…) → international
 *   format where relevant, since the country code is what identifies them.
 * - Numbers stored without a country code → raw unless a default country is
 *   chosen; then only international format uses it, and local stays raw rather
 *   than removing a prefix that was never written.
 * - Any parse failure, partial input, or uncertainty → raw string untouched.
 *
 * `extract: false` makes the parser require the whole string to be a phone
 * number, so stored values with stray characters never get parsed by prefix.
 */
export function phoneDisplays(
  raw: string,
  defaultCountry?: CountryCode | null,
): Record<PhoneFormat, string> {
  const untouched = { raw, local: raw, international: raw };
  const display = (number: PhoneNumber) => {
    const international = number.format("INTERNATIONAL");
    const local = number.country === undefined ? international : number.format("NATIONAL");
    return { raw, local, international };
  };
  const parsed = parsePhoneNumberFromString(raw, { extract: false });
  if (parsed?.isValid()) return display(parsed);
  if (/^\s*00/.test(raw)) {
    const international = parsePhoneNumberFromString(raw.replace(/^\s*00/, "+"), {
      extract: false,
    });
    if (international?.isValid()) return display(international);
  }
  if (!defaultCountry) return untouched;
  const assumed = parsePhoneNumberFromString(raw, { defaultCountry, extract: false });
  if (!assumed?.isValid()) return untouched;
  return { raw, local: raw, international: assumed.format("INTERNATIONAL") };
}

/** A phone number as `format` displays it (see phoneDisplays). */
export function formatPhone(
  raw: string,
  format: PhoneFormat,
  defaultCountry?: CountryCode | null,
): string {
  return phoneDisplays(raw, defaultCountry)[format];
}
