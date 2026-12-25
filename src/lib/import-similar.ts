/**
 * The book's contact an imported card looks like though its UID differs
 * (ADR 042): the same name, e-mail address or phone number. Only a hint for
 * the import's preview; nothing is merged.
 */

import { type CountryCode, parsePhoneNumberFromString } from "libphonenumber-js";
import type { Contact } from "@/model/contact";
import { fold } from "./contact-list";

function nameKey(contact: Contact): string | null {
  const key = fold(contact.fields.fn).replace(/\s+/g, " ").trim();
  return key === "" ? null : key;
}

function emailKey(value: string): string | null {
  const key = value.trim().toLowerCase();
  return key === "" ? null : key;
}

/**
 * The number in international form, with national numbers read using the
 * explicitly chosen default country, else its digits when there are enough of
 * them to tell numbers apart. Such a number only matches when written the same
 * way: a hint may miss, never invent a likeness.
 */
function phoneKey(value: string, defaultCountry?: CountryCode | null): string | null {
  const parsed = parsePhoneNumberFromString(value, {
    defaultCountry: defaultCountry ?? undefined,
    extract: false,
  });
  if (parsed?.isValid()) return parsed.number;
  const digits = value.replace(/\D/g, "");
  return digits.length >= 6 ? digits : null;
}

function keysOf(contact: Contact, defaultCountry?: CountryCode | null): string[] {
  const prefixed = (prefix: string, key: string | null) => (key === null ? [] : [prefix + key]);
  return [
    ...prefixed("n:", nameKey(contact)),
    ...contact.fields.email.flatMap((field) => prefixed("e:", emailKey(field.value))),
    ...contact.fields.tel.flatMap((field) => prefixed("t:", phoneKey(field.value, defaultCountry))),
  ];
}

/** A lookup of `book`'s contacts by what an imported card may share with one. */
export function similarContactFinder(
  book: readonly Contact[],
  defaultCountry?: CountryCode | null,
): (card: Contact) => Contact | null {
  const index = new Map<string, Contact>();
  for (const contact of book) {
    if (contact.isGroup) continue;
    for (const key of keysOf(contact, defaultCountry)) if (!index.has(key)) index.set(key, contact);
  }
  return (card) => {
    if (card.isGroup) return null;
    for (const key of keysOf(card, defaultCountry)) {
      const match = index.get(key);
      if (match) return match;
    }
    return null;
  };
}
