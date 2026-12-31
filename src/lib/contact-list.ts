/**
 * Pure contact-list logic: folding, grouping, sorting, search matching,
 * highlighting, and route-id mapping. No React, no I/O — fully unit-tested.
 */

import type { CountryCode } from "libphonenumber-js";
import { phoneDisplays } from "@/lib/format-phone";
import { fnv1a } from "@/lib/hash";
import { indexLetterOf, indexLetters, nameOrder, OTHER_GROUP } from "@/lib/index-letters";
import { type Contact, type ContactField, typeValuesOf } from "@/model/contact";

export type SortBy = "family" | "given";

/** A value of the card a row can show besides the name. */
export type RowValue = { kind: "tel" | "email" | "org"; value: string };

export type ContactGroup = { letter: string; contacts: Contact[] };

export type HighlightSegment = { text: string; hit: boolean };

export type SearchTarget = { folded: string; digits: string };

// ---------------------------------------------------------------------------
// Normalisation
// ---------------------------------------------------------------------------

/**
 * Accent-insensitive fold: NFD + strip combining marks + lowercase, plus the
 * three letters NFD does not decompose (ł, ø, đ). Mirrors the mockup's `fold`.
 */
export function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replaceAll("ł", "l")
    .replaceAll("ø", "o")
    .replaceAll("đ", "d");
}

// ---------------------------------------------------------------------------
// Contact display helpers
// ---------------------------------------------------------------------------

export type NameParts = { family: string; given: string; display: string };

/**
 * Directory-grammar name: N.family / N.given, falling back to FN when the
 * structured name is empty. `display` is the full name for `title`/search.
 */
export function namePartsOf(contact: Contact): NameParts {
  const { family, given } = contact.fields.n;
  if (family || given) {
    const display = [family, given].filter((part) => part.length > 0).join(" ");
    return { family, given, display };
  }
  return { family: contact.fields.fn, given: "", display: contact.fields.fn };
}

/** A contact's page name: its own (FN), else built from its parts, else its organisation; "" for none. */
export function pageNameOf(contact: Contact): string {
  return contact.fields.fn.trim() || namePartsOf(contact).display || contact.organization;
}

/**
 * Whether a card has neither a name nor an organisation: the list and the
 * contact page then show "Contact sans nom", muted and in italics.
 */
export function isUnnamed(contact: Contact): boolean {
  return namePartsOf(contact).display.length === 0 && contact.organization.length === 0;
}

/**
 * A card for an organisation rather than a person: no name of a person, and
 * its organisation as its only name (the shape iOS and Android give a
 * company's card). Units after the organisation's name don't count.
 */
export function isOrgCard(contact: Contact): boolean {
  const { family, given } = contact.fields.n;
  if (family || given) return false;
  const org = contact.fields.org.trim();
  const fn = contact.fields.fn.trim();
  return org.length > 0 && (fn.length === 0 || fold(fn) === fold(org));
}

/**
 * Sort key for the current toggle: family or given name. Falls back to the
 * display name so cards without a structured name still sort by their FN.
 */
export function sortKeyOf(contact: Contact, sortBy: SortBy): string {
  const parts = namePartsOf(contact);
  const key = sortBy === "family" ? parts.family : parts.given;
  return key || parts.display;
}

/**
 * The group the A–Z rail scrolls to for the letter at `index`: that letter
 * when the list has it, else the next present one, else the last one before
 * it, so a finger on an absent letter still lands next to it.
 */
export function railTarget(
  letters: readonly string[],
  present: ReadonlySet<string>,
  index: number,
): string | undefined {
  return (
    letters.slice(index).find((letter) => present.has(letter)) ??
    letters
      .slice(0, index)
      .reverse()
      .find((letter) => present.has(letter))
  );
}

/** The A–Z rail's letters, top to bottom, for the whole book, so a group filter only greys some. */
export function railLettersOf(contacts: Contact[], sortBy: SortBy, lang?: string): string[] {
  return indexLetters(
    contacts.map((contact) => indexLetterOf(sortKeyOf(contact, sortBy), lang)),
    lang,
  );
}

/** Height in px of a rail slot whose letter, at three quarters of it, stays at 11px. */
export const RAIL_SLOT_MIN = 15;

/**
 * What the A–Z rail shows of `letters` in `height` px: all of them when they
 * fit a slot of `RAIL_SLOT_MIN`, else letters alternating with dots (`null`),
 * from the first to the last, spread evenly, as iOS collapses its index.
 */
export function railSlots(letters: readonly string[], height: number): (string | null)[] {
  const fit = Math.floor(height / RAIL_SLOT_MIN);
  if (fit >= letters.length) return [...letters];
  // An odd count, so the sequence starts and ends on a letter.
  const count = fit % 2 === 1 ? fit : fit - 1;
  if (count < 3) return [];
  const kept = (count + 1) / 2;
  const last = letters.length - 1;
  return Array.from({ length: count }, (_, slot) =>
    slot % 2 === 1 ? null : (letters[Math.round(((slot / 2) * last) / (kept - 1))] ?? null),
  );
}

/**
 * The index in `letters` of the letter at `fraction` (0 at the top, 1 at
 * the bottom) of a rail showing `slots`: a letter's slot gives that letter, and
 * a dot's slot spreads the letters it stands for, so a finger reaches them all.
 */
export function railIndexAt(
  letters: readonly string[],
  slots: readonly (string | null)[],
  fraction: number,
): number | undefined {
  if (slots.length === 0) return undefined;
  const at = Math.min(Math.max(fraction, 0), 1) * slots.length;
  const slot = Math.min(slots.length - 1, Math.floor(at));
  const letter = slots[slot];
  if (letter !== null && letter !== undefined) return letters.indexOf(letter);
  const before = letters.indexOf(slots[slot - 1] ?? "");
  const after = letters.indexOf(slots[slot + 1] ?? "");
  const hidden = after - before - 1;
  if (before < 0 || hidden <= 0) return undefined;
  return before + 1 + Math.min(hidden - 1, Math.floor((at - slot) * hidden));
}

/** The slot showing `letter` among `slots`: its own, or the dot that stands for it; -1 without one. */
export function railSlotOf(
  letters: readonly string[],
  slots: readonly (string | null)[],
  letter: string,
): number {
  const index = letters.indexOf(letter);
  if (index === -1) return -1;
  const next = slots.findIndex((each) => each !== null && letters.indexOf(each) >= index);
  return next === -1 || slots[next] === letter ? next : next - 1;
}

/**
 * A row's name in the order of the sort toggle: the part the list is sorted
 * by leads (and is set bold), so "Fortune Sarah" by last name, "Sarah Fortune"
 * by first name. A missing part leaves the other one to lead alone.
 */
export function orderedNameOf(
  contact: Contact,
  sortBy: SortBy,
): { lead: string; rest: string; display: string } {
  const { family, given } = namePartsOf(contact);
  const [first, second] = sortBy === "family" ? [family, given] : [given, family];
  const lead = first || second;
  const rest = first ? second : "";
  return { lead, rest, display: [lead, rest].filter((part) => part.length > 0).join(" ") };
}

/**
 * Trailing row value, per DESIGN.md priority: first TEL with TYPE=cell →
 * first TEL → first EMAIL → ORG (muted). Values are displayed as stored, and
 * a blank line on the card counts as absent, as on the contact's page.
 */
export function trailingValueOf(contact: Contact): RowValue | null {
  const phone = primaryNumberOf(contact.fields.tel.filter(hasValue));
  if (phone) return { kind: "tel", value: phone.value };
  const firstEmail = contact.fields.email.find(hasValue);
  if (firstEmail) return { kind: "email", value: firstEmail.value };
  const org = contact.organization;
  if (org.length > 0) return { kind: "org", value: org };
  return null;
}

/** False for a TEL or EMAIL line the card holds without a value. */
export function hasValue(field: ContactField): boolean {
  return field.value.trim().length > 0;
}

/** True when a TEL/EMAIL has TYPE=cell among its params (case-insensitive). */
function isCellType(field: ContactField): boolean {
  return typeValuesOf(field).includes("cell");
}

/**
 * The detail page's primary number, per DESIGN.md: first TEL with TYPE=cell,
 * else the first TEL. Pass only the phones to show: a blank one could win.
 */
export function primaryNumberOf(phones: ContactField[]): ContactField | null {
  return phones.find(isCellType) ?? phones[0] ?? null;
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

const searchTargets = new WeakMap<Contact, { country: CountryCode | null; target: SearchTarget }>();

/**
 * Precomputed search text. `folded`: the folded name, emails and org.
 * `digits`: the same with digitsOf's separators stripped, followed by each
 * number's digit forms (see phoneDigitsOf). Phones are only in `digits`, so
 * they match only digit queries of 3 digits or more. Cached per contact, since
 * the list filters on every keystroke and parsing numbers is costly.
 */
export function searchTargetOf(contact: Contact, country: CountryCode | null): SearchTarget {
  const cached = searchTargets.get(contact);
  if (cached?.country === country) return cached.target;
  const parts = namePartsOf(contact);
  // Both orders, since the list shows "Given Family" when sorted by first name.
  const reversed = parts.family && parts.given ? `${parts.given} ${parts.family}` : "";
  const text = [
    parts.display,
    reversed,
    ...contact.fields.email.map((email) => email.value),
    contact.organization,
  ]
    .filter((part) => part.length > 0)
    .join(" ");
  // "|" survives digitsOf, so no digit match spans two numbers.
  const phones = contact.fields.tel
    .map((tel) => tel.value)
    .filter((value) => value.length > 0)
    .map((value) => `|${phoneDigitsOf(value, country)}`)
    .join("");
  const target = { folded: fold(text), digits: `${digitsOf(text)}${phones}` };
  searchTargets.set(contact, { country, target });
  return target;
}

/** Text with the separators a phone number may carry stripped, for digit matching. */
function digitsOf(text: string): string {
  return fold(text).replace(/[\s.()+-]/g, "");
}

/**
 * A number's digits as stored, in its country's national format, and in
 * international format with its + written 00, so a number is found by any of
 * them, whichever the settings show.
 */
export function phoneDigitsOf(value: string, country: CountryCode | null): string {
  const { national, international } = phoneDisplays(value, country);
  const plus = international.startsWith("+") ? "00" : "";
  // "|" keeps the forms apart, so no match spans two of them.
  return `${digitsOf(value)}|${national.replace(/\D/g, "")}|${plus}${international.replace(/\D/g, "")}`;
}

/**
 * The digits of a query that matches phone numbers: digits only, at least 3
 * (a single "1" would match every number). Null for any other query.
 */
export function digitQueryOf(rawQuery: string): string | null {
  const qDigits = digitsOf(rawQuery.trim());
  return qDigits.length > 2 && /^\d+$/.test(qDigits) ? qDigits : null;
}

/**
 * Match a raw query against a contact's search target: accent-insensitive
 * substring on the folded text, plus digit-substring matching when the query
 * is digits only. Letters never match phone fields, and a digit query shorter
 * than 3 digits is ignored (a single "1" would match every number).
 */
export function matchesQuery(target: SearchTarget, rawQuery: string): boolean {
  const q = fold(rawQuery.trim());
  if (q.length === 0) return true;
  if (target.folded.includes(q)) return true;
  const qDigits = digitQueryOf(rawQuery);
  return qDigits !== null && target.digits.includes(qDigits);
}

/** Whether a query finds this name, e-mail or organisation. */
export function textMatches(text: string, query: string): boolean {
  if (query.trim().length === 0) return false;
  return matchesQuery({ folded: fold(text), digits: digitsOf(text) }, query);
}

/**
 * The value that explains why a search found this contact, when neither the
 * name nor the trailing value on its row does. Null when they do, without a
 * query, or when the match spans several values.
 */
export function hiddenMatchOf(
  contact: Contact,
  query: string,
  country: CountryCode | null,
): RowValue | null {
  // Null for a text query, so that no number is parsed then: it is costly.
  const digits = digitQueryOf(query);
  const matches = ({ kind, value }: RowValue) =>
    kind === "tel"
      ? digits !== null && phoneDigitsOf(value, country).includes(digits)
      : textMatches(value, query);
  const { family, given, display } = namePartsOf(contact);
  if (textMatches(display, query) || textMatches(`${given} ${family}`, query)) return null;
  const trailing = trailingValueOf(contact);
  if (trailing && matches(trailing)) return null;
  const values: RowValue[] = [
    ...contact.fields.tel.map(({ value }): RowValue => ({ kind: "tel", value })),
    ...contact.fields.email.map(({ value }): RowValue => ({ kind: "email", value })),
    { kind: "org", value: contact.organization },
  ];
  return values.find(matches) ?? null;
}

/**
 * Split a value into highlight segments around every fold-insensitive match.
 * Folded indices are mapped back to original character ranges, so a search
 * for "elis" marks the whole "Élise" even though the match covers 4 of 6
 * code points.
 */
export function splitByQuery(value: string, query: string): HighlightSegment[] {
  const q = fold(query.trim());
  if (q.length === 0 || value.length === 0) return [{ text: value, hit: false }];

  let folded = "";
  const map: number[] = [];
  for (let i = 0; i < value.length; i++) {
    for (const ch of fold(value[i] ?? "")) {
      folded += ch;
      map.push(i);
    }
  }

  const segments: HighlightSegment[] = [];
  let cursor = 0;
  let searchFrom = 0;
  while (searchFrom <= folded.length) {
    const at = folded.indexOf(q, searchFrom);
    if (at < 0) break;
    const a = map[at] ?? 0;
    const b = (map[at + q.length - 1] ?? a) + 1;
    if (a > cursor) segments.push({ text: value.slice(cursor, a), hit: false });
    segments.push({ text: value.slice(a, b), hit: true });
    cursor = b;
    searchFrom = at + q.length;
  }
  if (cursor < value.length) segments.push({ text: value.slice(cursor), hit: false });
  return segments.length > 0 ? segments : [{ text: value, hit: false }];
}

// ---------------------------------------------------------------------------
// Grouping / sorting
// ---------------------------------------------------------------------------

/**
 * Filter by query and group into letter sections, both the sections and their
 * contacts in the order of the browser's language, with the "#" group last.
 */
export function buildGroups(
  contacts: Contact[],
  sortBy: SortBy,
  query: string,
  country: CountryCode | null,
  lang?: string,
): ContactGroup[] {
  const order = nameOrder(lang);
  // Without a query every contact shows, so no search target is built.
  const visible =
    query.trim().length === 0
      ? contacts
      : contacts.filter((contact) => matchesQuery(searchTargetOf(contact, country), query));
  const sorted = visible
    .map((contact) => ({ contact, key: sortKeyOf(contact, sortBy) }))
    .sort((a, b) => order(a.key, b.key));

  const byLetter = new Map<string, Contact[]>();
  for (const { contact, key } of sorted) {
    const letter = indexLetterOf(key, lang);
    const list = byLetter.get(letter);
    if (list) list.push(contact);
    else byLetter.set(letter, [contact]);
  }
  const other = byLetter.get(OTHER_GROUP);
  byLetter.delete(OTHER_GROUP);
  const groups = [...byLetter]
    .map(([letter, contacts]) => ({ letter, contacts }))
    .sort((a, b) => order(a.letter, b.letter));
  if (other) groups.push({ letter: OTHER_GROUP, contacts: other });
  return groups;
}

// ---------------------------------------------------------------------------
// Route ids
// ---------------------------------------------------------------------------

/** URL-safe characters that need no encoding in a path segment. */
const URL_SAFE_ID = /^[A-Za-z0-9._~-]+$/;

/**
 * Stable, URL-safe id for the /contacts/$book/$id route. Uses the vCard UID when it
 * is already URL-safe; otherwise a 32-bit FNV-1a hash of the uid/href, which
 * DAVx⁵ and Baïkal never produce (they use UUIDs).
 */
export function contactIdOf(contact: Contact): string {
  if (contact.uid.length > 0 && URL_SAFE_ID.test(contact.uid)) return contact.uid;
  return `h${fnv1a(contact.uid || contact.href)}`;
}

export function contactById(contacts: Contact[], id: string): Contact | undefined {
  return contacts.find((contact) => contactIdOf(contact) === id);
}
