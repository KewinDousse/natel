/**
 * The readers `parse` uses to fill `Contact` (organisation, title, address,
 * birthday, note, groups, group card and dates), the group card accessors, and
 * `groupsOf`, which reads the groups of a card changed since its parse.
 */

import {
  addressPartsOf,
  type Birthday,
  type CardDate,
  type Contact,
  groupNameOf,
  type OtherDate,
  typesIn,
  type VCardAddress,
} from "../model/contact";
import { appleOmittedYear, commaJoinedOmitYear, isCommaJoinedOmitYear } from "./apple-birthday";
import {
  addressCodesOf,
  appleLabelOf,
  appleLabelProperty,
  groupOf,
  unescapeText,
  valueText,
} from "./fields";
import { dateIn, holdsNoDate, knowsType } from "./ical-workarounds";
import { componentOf, type RawComponent, type RawProperty } from "./raw";

/** @internal Read ORG first component from a raw component. */
export function readOrg(raw: RawComponent): string {
  const value = raw.getFirstPropertyValue("org");
  if (Array.isArray(value)) {
    const first = value[0];
    return typeof first === "string" ? first : "";
  }
  return typeof value === "string" ? value : "";
}

/**
 * @internal Read ORG from raw for display: its parts (org name and units)
 * joined with ", ".
 */
export function readOrgDisplay(raw: RawComponent): string {
  const value = raw.getFirstPropertyValue("org");
  if (Array.isArray(value)) {
    return value
      .filter((part): part is string => typeof part === "string" && part.length > 0)
      .join(", ");
  }
  return typeof value === "string" ? value : "";
}

/** @internal Read TITLE (job title) from a raw component. */
export function readTitle(raw: RawComponent): string {
  const value = raw.getFirstPropertyValue("title");
  return typeof value === "string" ? value : "";
}

/** @internal Read every ADR from a raw component, in order. */
export function readAddresses(raw: RawComponent): VCardAddress[] {
  return raw.getAllProperties("adr").map((prop) => readAddress(raw, prop));
}

function readAddress(raw: RawComponent, prop: RawProperty): VCardAddress {
  const jcal = prop.toJSON() as [string, Record<string, string | string[]>, string, unknown];
  const value = prop.getFirstValue();
  const params = { ...(jcal[1] ?? {}) };
  const rawParts = addressPartsOf(value);
  const label = appleLabelOf(raw, prop);
  const abadr = addressCodesOf(raw, groupOf(prop));
  return {
    source: { value, params, ...(abadr.length > 0 ? { abadr } : {}) },
    poBox: rawParts[0] ?? "",
    extended: rawParts[1] ?? "",
    street: rawParts[2] ?? "",
    locality: rawParts[3] ?? "",
    region: rawParts[4] ?? "",
    postalCode: rawParts[5] ?? "",
    country: rawParts[6] ?? "",
    extraParts: rawParts.slice(7),
    type: typesIn(params),
    ...(label === undefined ? {} : { label }),
  };
}

/**
 * @internal Read BDAY from a raw component. Partial dates are kept as-is: a
 * missing part is null, never a zero or invented value.
 */
export function readBirthday(raw: RawComponent): Birthday | null {
  const prop = raw.getFirstProperty("bday");
  if (!prop) return null;
  const jcal = prop.toJSON() as [string, Record<string, string | string[]>, string, unknown];
  const source = String(jcal[3] ?? "");
  const valueType = jcal[2] || undefined;
  const joined = commaJoinedOmitYear(valueType, source);
  if (joined) return { source, valueType, ...joined };
  const noDate = { year: null, month: null, day: null };
  if (valueType === "text") return { source, valueType, ...noDate };
  if (holdsNoDate(raw, prop)) return { source: unescapeText(source), valueType: "text", ...noDate };
  const value = prop.getFirstValue();
  // ical.js's date object, with a null for a part the value leaves out.
  if (typeof value === "object" && value !== null && "year" in value) {
    const t = value as { year?: unknown; month?: unknown; day?: unknown };
    const parts = {
      year: typeof t.year === "number" ? t.year : null,
      month: typeof t.month === "number" ? t.month : null,
      day: typeof t.day === "number" ? t.day : null,
    };
    return { source, valueType, ...parts, year: appleOmittedYear(raw, jcal[1], parts) };
  }
  if (valueType === undefined) return { source, valueType, ...noDate };
  // A `VALUE` that names no value type, such as `DATE,X-OTHER=1`: the date its
  // value holds. Without one, or under a type that is no date, the value as text.
  const date =
    knowsType(raw, valueType) || isCommaJoinedOmitYear(valueType) ? undefined : dateIn(source);
  if (!date) return { source: unescapeText(source), valueType: "text", ...noDate };
  return { ...date, valueType, year: appleOmittedYear(raw, jcal[1], date) };
}

/** Apple's built-in label for the date `ANNIVERSARY` holds. */
const ANNIVERSARY_LABEL = "_$!<Anniversary>!$_";

/**
 * @internal Read every `ANNIVERSARY` and `X-ABDATE` with a value (ADR 080),
 * in the card's order, each with the properties it is read from: its own and
 * its group's `X-ABLABEL`.
 */
export function readOtherDates(raw: RawComponent): { date: OtherDate; props: RawProperty[] }[] {
  return raw
    .getAllProperties()
    .filter((prop) => prop.name === "anniversary" || prop.name === "x-abdate")
    .flatMap((prop) => {
      const value = readOtherDate(raw, prop);
      if (value.source.trim() === "") return [];
      const own = appleLabelProperty(raw, prop);
      const ownLabel = appleLabelOf(raw, prop);
      // A blank label names nothing: it stays among the details not shown.
      if (own && ownLabel?.trim())
        return { date: { ...value, label: ownLabel }, props: [prop, own] };
      const date = prop.name === "anniversary" ? { ...value, label: ANNIVERSARY_LABEL } : value;
      return { date, props: [prop] };
    });
}

function readOtherDate(raw: RawComponent, prop: RawProperty): Birthday {
  const [, params, valueType, value] = prop.toJSON() as [
    string,
    Record<string, string | string[]>,
    string,
    unknown,
  ];
  const written = String(value ?? "");
  const noDate = { year: null, month: null, day: null };
  if (valueType === "text") return { source: written, valueType, ...noDate };
  const joined = commaJoinedOmitYear(valueType, written);
  if (joined) return { source: written, valueType, ...joined };
  const date = isCommaJoinedOmitYear(valueType) ? undefined : dateIn(written);
  if (!date) return { source: unescapeText(written), valueType: "text", ...noDate };
  return { ...date, valueType, year: appleOmittedYear(raw, params, date) };
}

/**
 * @internal Read NOTE from a raw component, "" when absent. Whitespace,
 * line breaks included, is kept for pre-wrap display. ical.js reads a 3.0 NOTE as a
 * list split at each unescaped comma, which a loose exporter leaves in: join
 * it back into the text as written.
 */
export function readNote(raw: RawComponent): string {
  return (raw.getFirstProperty("note")?.getValues() ?? []).map(String).join(",");
}

/**
 * CATEGORIES (groups) values, flattened across all properties — so a card
 * with two CATEGORIES lines yields all values in order. Arrangement of the
 * values is display-only; nothing here ever writes to `raw`.
 */
export function groupsOf(contact: Contact): string[] {
  return readGroups(componentOf(contact.raw));
}

/** @internal Read every CATEGORIES value from a raw component. */
export function readGroups(raw: RawComponent): string[] {
  const groups: string[] = [];
  for (const prop of raw.getAllProperties("categories")) {
    for (const value of prop.getValues()) {
      const name = typeof value === "string" ? value.trim() : "";
      if (name.length > 0) groups.push(name);
    }
  }
  return groups;
}

/**
 * @internal True for a group card (ADR 022): `KIND:group` (vCard 4.0) or
 * `X-ADDRESSBOOKSERVER-KIND:group` (Apple's 3.0 form), in any case.
 */
export function readIsGroup(raw: RawComponent): boolean {
  return ["kind", "x-addressbookserver-kind"].some((name) =>
    raw.getAllProperties(name).some(
      (prop) =>
        String(prop.getFirstValue() ?? "")
          .trim()
          .toLowerCase() === "group",
    ),
  );
}

/** True for a group card (ADR 022), as `raw` holds it now. */
export function isGroupCard(contact: Contact): boolean {
  return readIsGroup(componentOf(contact.raw));
}

/**
 * @internal The UIDs of `MEMBER` and `X-ADDRESSBOOKSERVER-MEMBER`, with or
 * without `urn:uuid:`.
 */
export function readMembers(raw: RawComponent): string[] {
  const members: string[] = [];
  for (const prop of [
    ...raw.getAllProperties("member"),
    ...raw.getAllProperties("x-addressbookserver-member"),
  ]) {
    const value = valueText(raw, prop).trim();
    if (value.length > 0) members.push(value.replace(/^urn:uuid:/i, ""));
  }
  return members;
}

/** A group card's name and the UIDs of its members (ADR 022), as `raw` holds them now. */
export function groupCardOf(contact: Contact): { name: string; members: string[] } {
  return { name: groupNameOf(contact), members: readMembers(componentOf(contact.raw)) };
}

// A date, basic or extended, then an optional time down to the hour, fraction and zone.
const CARD_DATE =
  /^(\d{4})-?(\d{2})-?(\d{2})(?:T(\d{2})(?::?(\d{2})(?::?(\d{2})([.,]\d+)?)?)?(?:(Z)|([+-]\d{2})(?::?(\d{2}))?)?)?$/i;

/**
 * A `REV`, `CREATED` or `X-CREATED` value as a date, or null when it isn't
 * one: clients write them with or without separators, zone or time.
 */
function parseCardDate(text: string): CardDate | null {
  const match = CARD_DATE.exec(text.trim());
  if (!match) return null;
  const [, year = "", month = "", day = "", hour = "00", minute = "00", second = "00"] = match;
  const [fraction, utc, offsetHour, offsetMinute = "00"] = match.slice(7);
  // ECMAScript rolls 31 April over to 1 May, and 24:00 over to the next day.
  const utcDay = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (utcDay.getUTCDate() !== Number(day) || Number(hour) > 23) return null;
  const ms = fraction ? `.${fraction.slice(1, 4).padEnd(3, "0")}` : "";
  const zone = utc ? "Z" : offsetHour ? `${offsetHour}:${offsetMinute}` : "";
  // Without a zone, ECMAScript reads a date and time as local time.
  const date = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}${ms}${zone}`);
  return Number.isNaN(date.getTime()) ? null : { date, hasTime: match[4] !== undefined };
}

/** The value of a property as the card writes it, or as ical.js normalised it. */
function cardDateOf(prop: RawProperty): CardDate | null {
  const jcal = prop.toJSON() as [string, unknown, string, unknown];
  return typeof jcal[3] === "string" ? parseCardDate(jcal[3]) : null;
}

/**
 * @internal When the card was last changed: its `REV` (RFC 6350 §6.7.4), or
 * null without a readable one.
 */
export function readRevision(raw: RawComponent): CardDate | null {
  const rev = raw.getFirstProperty("rev");
  return rev ? cardDateOf(rev) : null;
}

/**
 * When the card was created: its first readable `CREATED` or `X-CREATED`,
 * which some clients write though RFC 6350 has no such property, with that
 * property. Read-only.
 */
export function readCreated(raw: RawComponent): { prop: RawProperty; date: CardDate } | null {
  for (const prop of [...raw.getAllProperties("created"), ...raw.getAllProperties("x-created")]) {
    const date = cardDateOf(prop);
    if (date) return { prop, date };
  }
  return null;
}
