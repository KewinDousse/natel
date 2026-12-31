/**
 * The book's contact an imported card looks like though its UID differs
 * (ADR 042): the same name, e-mail address or phone number. Only a hint for
 * the import's preview; nothing is merged.
 */

import type { CountryCode } from "libphonenumber-js";
import type { Contact } from "@/model/contact";
import { fold } from "./contact-list";
import { readPhone } from "./format-phone";

function nameKey(contact: Contact): string | null {
  const key = fold(contact.fields.fn).replace(/\s+/g, " ").trim();
  return key === "" ? null : key;
}

function emailKey(value: string): string | null {
  const key = value.trim().toLowerCase();
  return key === "" ? null : key;
}

/**
 * The number in international form when it can be read, else its digits when
 * there are enough of them to tell numbers apart. Such a number only matches
 * when written the same way: a hint may miss, never invent a likeness.
 */
function phoneKey(value: string, country: CountryCode | null): string | null {
  const number = readPhone(value, country);
  if (number !== null) return number.number;
  const digits = value.replace(/\D/g, "");
  return digits.length >= 6 ? digits : null;
}

function keysOf(contact: Contact, country: CountryCode | null): string[] {
  const prefixed = (prefix: string, key: string | null) => (key === null ? [] : [prefix + key]);
  return [
    ...prefixed("n:", nameKey(contact)),
    ...contact.fields.email.flatMap((field) => prefixed("e:", emailKey(field.value))),
    ...contact.fields.tel.flatMap((field) => prefixed("t:", phoneKey(field.value, country))),
  ];
}

/** A lookup of `book`'s contacts by what an imported card may share with one. */
export function similarContactFinder(
  book: readonly Contact[],
  country: CountryCode | null,
): (card: Contact) => Contact | null {
  const index = new Map<string, Contact>();
  for (const contact of book) {
    if (contact.isGroup) continue;
    for (const key of keysOf(contact, country)) if (!index.has(key)) index.set(key, contact);
  }
  return (card) => {
    if (card.isGroup) return null;
    for (const key of keysOf(card, country)) {
      const match = index.get(key);
      if (match) return match;
    }
    return null;
  };
}
