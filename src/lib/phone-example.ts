/** Example numbers that show, in the settings, what each phone format does. */

import { type CountryCode, getCountryCallingCode, getExampleNumber } from "libphonenumber-js";
import examples from "libphonenumber-js/mobile/examples";
import { formatPhone, type PhoneFormat } from "./format-phone";

// Both are in ranges kept for fiction: they reach nobody.
const BRITISH = "+442079460958";
const FRENCH = "+33199001234";

/** A mobile number of `country` as `format` shows it to someone from there. */
export function ownExample(country: CountryCode, format: PhoneFormat): string | null {
  const number = getExampleNumber(country, examples);
  return number ? unbroken(formatPhone(number.number, format, country)) : null;
}

/** A number from another country than `country`, with its country code. */
export function foreignExample(country: CountryCode): string {
  const isBritish = getCountryCallingCode(country) === "44";
  return unbroken(formatPhone(isBritish ? FRENCH : BRITISH, "international", country));
}

/** No line break inside a number. */
function unbroken(number: string): string {
  return number.replaceAll(" ", "\u00a0").replaceAll("-", "\u2011");
}
