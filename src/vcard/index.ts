/**
 * vCard parse/serialise.
 *
 * The entry point of src/vcard/, the only folder that imports ical.js. UI code
 * imports parse/serialise from here, never from ical.js directly.
 *
 * EXTENSION (edit task): NICKNAME, ADR, BDAY, ORG, TITLE, URL, NOTE are now
 * part of the editable subset. Everything the UI does not edit round-trips
 * byte-preserved via raw.
 */

import ICAL from "ical.js";
import {
  type Contact,
  type ContactList,
  type EditableFields,
  isTypeKey,
  typesIn,
  type UnshownProperty,
} from "../model/contact";
import {
  addPropertyWithValue,
  appleLabelOf,
  appleLabelProperty,
  dropAppleLabel,
  freeGroup,
  groupOf,
  labelledField,
  nValueToStruct,
  propertyToField,
  replacePropertiesInPlace,
  valueText,
  versionOf,
} from "./fields";
import {
  decodeEscapedSemicolons,
  encodeVcard3Semicolons,
  joinSplitNotes,
  keepNonDatesAsWritten,
  keepNumbersAndBooleansAsWritten,
  keepTimestampsAsWritten,
  keepUrisAsWritten,
  keepVcard3OffsetsAsWritten,
  parseWithWrittenTypes,
  readContentLinesAsRfc6350,
  retypeEditedNumbersAndBooleans,
  retypeTextBirthdays,
  unescapeDataUriSemicolons,
} from "./ical-workarounds";
import { setParameter } from "./joined-types";
import { readPhoto, readPhotoWritable, updatePhotoProperty } from "./photo";
import { componentOf, type RawComponent, type RawProperty, rawCardOf } from "./raw";
import {
  groupCardOf,
  groupsOf,
  readAddresses,
  readBirthday,
  readCreated,
  readGroups,
  readIsGroup,
  readMembers,
  readNote,
  readOrg,
  readOrgDisplay,
  readRevision,
  readTitle,
} from "./read";
import {
  updateAddressProperties,
  updateBdayProperty,
  updateFirstStringProperty,
  updateNameProperty,
  updateNoteProperty,
  updateOrgProperty,
  updateStringProperty,
} from "./write";

// The address overwrite's property tests in tests/vcard/ read them here.
export { savedLabelOf, writesAddress } from "../model/contact";
export { sniffImageType } from "./photo";
export { groupCardOf, groupsOf, isGroupCard } from "./read";

// Reserve one octet for the continuation space (RFC 6350 §3.2).
ICAL.foldLength = 74;
decodeEscapedSemicolons();
keepUrisAsWritten();
readContentLinesAsRfc6350();
keepTimestampsAsWritten();
keepNonDatesAsWritten();
keepNumbersAndBooleansAsWritten();
encodeVcard3Semicolons();
keepVcard3OffsetsAsWritten();

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Parse vCard text into a Contact.
 *
 * `href` and `etag` are optional — they default to `""` so callers that only
 * have the body text can still construct a Contact. Throws on a text that is
 * not exactly one vCard, such as a calendar or two cards.
 */
export function parse(text: string, href = "", etag = ""): Contact {
  const raw = new ICAL.Component(parseWithWrittenTypes(text));
  retypeTextBirthdays(raw);
  unescapeDataUriSemicolons(raw);
  joinSplitNotes(raw);
  retypeEditedProperties(raw);

  const uid = readUid(raw) ?? "";

  // --- FN ---
  const fnValue = raw.getFirstPropertyValue("fn");
  const fn = String(fnValue ?? "");

  // --- N ---
  const nProp = raw.getFirstProperty("n");
  const n = nProp
    ? nValueToStruct(nProp.getFirstValue())
    : { family: "", given: "", additional: "", prefix: "", suffix: "" };

  // --- TEL ---
  const telProps = raw.getAllProperties("tel");
  const tel = telProps.map((prop) => labelledField(raw, prop));

  // --- EMAIL ---
  const emailProps = raw.getAllProperties("email");
  const email = emailProps.map((prop) => labelledField(raw, prop));

  const fields: EditableFields = {
    fn,
    n,
    tel,
    email,
    nickname: String(raw.getFirstPropertyValue("nickname") ?? ""),
    adr: readAddresses(raw),
    bday: readBirthday(raw),
    org: readOrg(raw),
    title: readTitle(raw),
    url: firstValueText(raw, "url"),
    ...(raw.getFirstProperty("url")
      ? { urlField: labelledField(raw, raw.getFirstProperty("url") as RawProperty) }
      : {}),
    note: readNote(raw),
    photo: { kind: "unchanged" },
  };

  const created = readCreated(raw);
  return {
    href,
    etag,
    uid,
    fields,
    organization: readOrgDisplay(raw),
    groups: readGroups(raw),
    photo: readPhoto(raw),
    photoWritable: readPhotoWritable(raw),
    created: created?.date ?? null,
    revision: readRevision(raw),
    unshown: readUnshown(raw, created?.prop),
    isGroup: readIsGroup(raw),
    members: readMembers(raw),
    raw: rawCardOf(raw),
  };
}

/**
 * Properties Natel edits as text, every occurrence or the first only. BDAY
 * and PHOTO set their own type when edited.
 */
const EDITED_ALL = ["tel", "email", "adr", "categories"];
const EDITED_FIRST = ["fn", "n", "nickname", "org", "title", "url", "note"];

function retypeEditedProperties(raw: RawComponent): void {
  retypeEditedNumbersAndBooleans([
    ...EDITED_ALL.flatMap((name) => raw.getAllProperties(name)),
    ...EDITED_FIRST.flatMap((name) => raw.getFirstProperty(name) ?? []),
  ]);
}

/** Properties the contact page shows every occurrence of, and the card's framing. */
const SHOWN_ALL = new Set([
  ...EDITED_ALL,
  // The photo control shows one and replaces them all (ADR 023).
  "photo",
  "version",
  "uid",
  "rev",
  "prodid",
]);

/** Properties the contact page reads once: a later occurrence isn't shown. */
const SHOWN_FIRST = new Set([...EDITED_FIRST, "bday"]);

const COMPANIONS = ["x-ablabel", "x-abadr"];

/**
 * The lists of `lists` that `fetched` no longer holds as `read` did: their
 * properties, parameters and groups, and those groups' `X-ABLABEL` and
 * `X-ABADR`, in order. The overwrite writes only lists found unchanged
 * (ADR 038).
 */
export function changedLists(
  read: Contact,
  fetched: Contact,
  lists: readonly ContactList[],
): ContactList[] {
  return lists.filter((name) => propertiesKey(read, name) !== propertiesKey(fetched, name));
}

/** True when both cards hold the same `PHOTO` properties, as written. */
export function samePhotos(a: Contact, b: Contact): boolean {
  return propertiesKey(a, "photo") === propertiesKey(b, "photo");
}

/** A card's `name` properties as written, each with its group's `X-ABLABEL` and `X-ABADR`. */
function propertiesKey(contact: Contact, name: string): string {
  const raw = componentOf(contact.raw);
  return JSON.stringify(
    raw.getAllProperties(name).map((prop) => {
      const group = groupOf(prop);
      const companions = raw
        .getAllProperties()
        .filter(
          (other) =>
            COMPANIONS.includes(other.name) && group !== undefined && groupOf(other) === group,
        );
      return [prop.toJSON(), ...companions.map((other) => other.toJSON())];
    }),
  );
}

/**
 * True when both cards are read with the same types: the same `VERSION` 3.0
 * or 4.0, or neither, as with 2.1 or no `VERSION` (ADR 062).
 */
export function sameVersion(a: Contact, b: Contact): boolean {
  return versionOf(componentOf(a.raw)) === versionOf(componentOf(b.raw));
}

/**
 * A copy of `card` holding the properties `names` of `from`, an earlier
 * version of the same card, in place of its own, so a draft built from `from`
 * lands on them as a plain save would (ADR 065, a conflict outcome that
 * keeps the user's value).
 *
 * - A property taken brings its group, with the group's `X-ABLABEL` and `X-ABADR`.
 * - Another property of `card` in that group stays in it when `from` holds it there too.
 * - Otherwise it moves to a free group, with its own labels.
 * - Labels left in a group with no property go.
 * - Of a property the contact page shows once, only the first is taken; the card's others follow it.
 * - Neither card is changed.
 */
export function takeProperties(card: Contact, from: Contact, names: string[]): Contact {
  const source = componentOf(from.raw);
  const raw = componentOf(parse(componentOf(card.raw).toString(), card.href, card.etag).raw);
  const inGroup = (component: RawComponent, group: string) =>
    component.getAllProperties().filter((prop) => groupOf(prop) === group);
  // Shared by every name: a group one of them already brought is not moved again.
  const groups = new Set<string>();
  for (const name of names) {
    const own = raw.getAllProperties(name);
    const once = SHOWN_FIRST.has(name);
    const rest = once ? own.slice(1) : [];
    for (const prop of once ? own.slice(0, 1) : own) {
      const group = groupOf(prop);
      raw.removeProperty(prop);
      if (group === undefined) continue;
      const left = inGroup(raw, group);
      // The last property of a group takes its companions with it.
      if (left.every((other) => COMPANIONS.includes(other.name))) {
        for (const companion of left) raw.removeProperty(companion);
      }
    }
    const taking = source.getAllProperties(name);
    for (const prop of once ? taking.slice(0, 1) : taking) {
      const group = groupOf(prop);
      const first = group !== undefined && !groups.has(group);
      if (first) {
        groups.add(group);
        const held = inGroup(raw, group);
        const fromHeld = new Set(inGroup(source, group).map(ungroupedJCal));
        const others = held.filter((other) => !COMPANIONS.includes(other.name));
        if (others.every((other) => fromHeld.has(ungroupedJCal(other)))) {
          // The same group in both cards: what it holds stays, under `from`'s labels.
          for (const other of held) {
            if (COMPANIONS.includes(other.name)) raw.removeProperty(other);
          }
        } else {
          const to = freeGroup(raw, source);
          for (const other of held) other.setParameter("group", to);
        }
      }
      raw.addProperty(copyOf(prop));
      if (first) {
        for (const companion of inGroup(source, group)) {
          if (COMPANIONS.includes(companion.name)) raw.addProperty(copyOf(companion));
        }
      }
    }
    // Moved to the end, the property taken stays the first the page reads.
    for (const prop of rest) {
      raw.removeProperty(prop);
      raw.addProperty(prop);
    }
  }
  return parse(raw.toString(), card.href, card.etag);
}

/**
 * Appends to `card` the properties of `from` named by `names` that `card`
 * lacks (what the duplicate merge keeps of the losers): a property equal to
 * one `card` already holds is not appended, and a name shown as a single
 * value gains `from`'s first only when `card` holds none. A group taken
 * along keeps its label (ADR 030); when `card` already uses that group name
 * for other properties, the appended ones move to a free group with `from`'s
 * label copied. Nothing on `from` is changed.
 */
export function appendUnique(card: Contact, from: Contact, names: string[]): Contact {
  const { raw } = parse(card.raw.toString(), card.href, card.etag);
  const inGroup = (component: RawComponent, group: string) =>
    component.getAllProperties().filter((prop) => groupOf(prop) === group);
  const labelledGroups = new Set<string>();
  for (const name of names) {
    const own = raw.getAllProperties(name);
    const once = SHOWN_FIRST.has(name);
    if (once && own.length > 0) continue;
    const seen = new Set(own.map(ungroupedJCal));
    const taking = from.raw.getAllProperties(name);
    for (const prop of once ? taking.slice(0, 1) : taking) {
      const jcal = ungroupedJCal(prop);
      if (seen.has(jcal)) continue;
      seen.add(jcal);
      const group = groupOf(prop);
      const copy = copyOf(prop);
      let target = group;
      if (group !== undefined) {
        const usedElsewhere = inGroup(raw, group).some((other) => !COMPANIONS.includes(other.name));
        if (usedElsewhere) {
          target = freeGroup(raw, from.raw);
          copy.setParameter("group", target);
        }
      }
      raw.addProperty(copy);
      if (group !== undefined && target !== undefined && !labelledGroups.has(target)) {
        labelledGroups.add(target);
        for (const companion of inGroup(from.raw, group)) {
          if (!COMPANIONS.includes(companion.name)) continue;
          const already = inGroup(raw, target).some(
            (other) =>
              other.name === companion.name && ungroupedJCal(other) === ungroupedJCal(companion),
          );
          if (already) continue;
          const taken = copyOf(companion);
          if (target !== group) taken.setParameter("group", target);
          raw.addProperty(taken);
        }
      }
    }
  }
  return parse(raw.toString(), card.href, card.etag);
}

/** A property's jCal without its group, to tell the same property in two cards. */
function ungroupedJCal(prop: RawProperty): string {
  // The jCal, not the line: a detached property would print with the iCalendar
  // design set, which throws on a multi-valued parameter such as TYPE=CELL,VOICE.
  const [name, params, ...rest] = prop.toJSON() as [string, Record<string, unknown>, ...unknown[]];
  const { group: _group, ...others } = params;
  return JSON.stringify([name, others, ...rest]);
}

/** A detached copy: a property belongs to one component, and the source card stays as it is. */
function copyOf(prop: RawProperty): ICAL.Property {
  // A property's toJSON is its jCal array.
  return new ICAL.Property(structuredClone(prop.toJSON()) as unknown[]);
}

/**
 * The card's properties the contact page neither shows nor edits, each as
 * its vCard line, for whoever wants to look: a save writes them back as they
 * are. `created` is the property the page shows as the creation date.
 */
function readUnshown(raw: RawComponent, created: RawProperty | undefined): UnshownProperty[] {
  const seen = new Set<string>();
  const labels = new Set<RawProperty>();
  for (const name of ["tel", "email", "adr", "url"]) {
    const properties = raw.getAllProperties(name);
    for (const prop of name === "url" ? properties.slice(0, 1) : properties) {
      if (appleLabelOf(raw, prop) === undefined) continue;
      const label = appleLabelProperty(raw, prop);
      if (label) labels.add(label);
    }
  }
  return (raw as unknown as ICAL.Component)
    .getAllProperties()
    .filter((prop) => {
      const name = prop.name.toLowerCase();
      if (labels.has(prop)) return false;
      if (SHOWN_ALL.has(name)) return false;
      if (!SHOWN_FIRST.has(name) || seen.has(name)) return true;
      seen.add(name);
      return false;
    })
    .map(
      (prop): UnshownProperty => ({
        line: prop.toICALString(),
        ...(prop === created ? { created: true } : {}),
      }),
    );
}

/**
 * Takes `name` out of the contact's CATEGORIES (ADR 022): only that value
 * goes, a property left empty is dropped, and the other values, parameters
 * and group prefix stay. Mutates `raw`; true when something changed.
 */
export function removeCategory(contact: Contact, name: string): boolean {
  const raw = componentOf(contact.raw);
  let changed = false;
  for (const prop of raw.getAllProperties("categories")) {
    const values = prop.getValues();
    const kept = values.filter((value) => String(value).trim() !== name);
    if (kept.length === values.length) continue;
    changed = true;
    if (kept.length === 0) raw.removeProperty(prop);
    else prop.setValues(kept);
  }
  return changed;
}

/**
 * Adds `name` to the contact's CATEGORIES (ADR 052), unless a value already
 * holds it. It joins the first CATEGORIES property, keeping its parameters
 * and group prefix, since Nextcloud Contacts reads only that one; a card
 * without one gets a new property. Mutates `raw`; true when something changed.
 */
export function addCategory(contact: Contact, name: string): boolean {
  if (groupsOf(contact).includes(name)) return false;
  const raw = componentOf(contact.raw);
  const first = raw.getFirstProperty("categories");
  if (first) {
    const values = first.getValues();
    // A blank value is no group: it isn't kept ahead of the name.
    const blank = values.every((value) => String(value).trim() === "");
    first.setValues(blank ? [name] : [...values, name]);
    return true;
  }
  const prop = new ICAL.Property("categories");
  prop.setValues([name]);
  raw.addProperty(prop);
  return true;
}

/** The member value for a UID: `urn:uuid:<UID>`, never doubling the prefix. */
function memberValue(uid: string): string {
  return /^urn:uuid:/i.test(uid) ? uid : `urn:uuid:${uid}`;
}

/** The member property a group card uses, else the one of its version. */
function memberPropertyOf(card: Contact): string {
  const raw = componentOf(card.raw);
  if (raw.getAllProperties("x-addressbookserver-member").length > 0) {
    return "x-addressbookserver-member";
  }
  if (raw.getAllProperties("member").length > 0) return "member";
  return String(raw.getFirstPropertyValue("version") ?? "") === "4.0"
    ? "member"
    : "x-addressbookserver-member";
}

/** Adds the UID to a group card's members, unless it is there. Mutates `raw`. */
export function addMember(card: Contact, uid: string): boolean {
  const bare = uid.trim().replace(/^urn:uuid:/i, "");
  if (groupCardOf(card).members.includes(bare)) return false;
  addPropertyWithValue(
    componentOf(card.raw),
    new ICAL.Property(memberPropertyOf(card)),
    memberValue(uid.trim()),
  );
  return true;
}

/** Removes every member line naming the UID from a group card. Mutates `raw`. */
export function removeMember(card: Contact, uid: string): boolean {
  const raw = componentOf(card.raw);
  const bare = uid.trim().replace(/^urn:uuid:/i, "");
  let changed = false;
  for (const name of ["member", "x-addressbookserver-member"]) {
    for (const prop of raw.getAllProperties(name)) {
      const value = valueText(raw, prop)
        .trim()
        .replace(/^urn:uuid:/i, "");
      if (value === bare) {
        raw.removeProperty(prop);
        changed = true;
      }
    }
  }
  return changed;
}

/**
 * A new group card (ADR 022): vCard 3.0 with a fresh UID, `FN`, `N`,
 * `X-ADDRESSBOOKSERVER-KIND:group` and one member.
 */
export function newGroupCard(name: string, memberUid: string): Contact {
  const card = parse(
    ["BEGIN:VCARD", "VERSION:3.0", `UID:${randomUuid()}`, "END:VCARD", ""].join("\r\n"),
  );
  const raw = componentOf(card.raw);
  const fn = new ICAL.Property("fn");
  fn.setValue(name);
  raw.addProperty(fn);
  const n = new ICAL.Property("n");
  n.setValue([name, "", "", "", ""]);
  raw.addProperty(n);
  const kind = new ICAL.Property("x-addressbookserver-kind");
  kind.setValue("group");
  raw.addProperty(kind);
  addMember(card, memberUid);
  return parse(raw.toString());
}

function firstValueText(raw: RawComponent, name: string): string {
  const prop = raw.getFirstProperty(name);
  return prop ? valueText(raw, prop) : "";
}

/** A card's text, fields untouched, ended as RFC 6350 requires. */
export function serialiseRaw(contact: Contact): string {
  return cardText(componentOf(contact.raw));
}

/**
 * The component's text with the line break after `END:VCARD` that RFC 6350
 * §3.3 requires, which ical.js leaves out.
 */
function cardText(raw: RawComponent): string {
  return `${raw.toString()}\r\n`;
}

/**
 * Moves the card's `REV` to `now` before it is written, as RFC 6350 §6.7.4
 * has the writer do; a card without one gets none. Mutates `raw`.
 */
export function stampRevision(contact: Contact, now: Date = new Date()): void {
  const raw = componentOf(contact.raw);
  const rev = raw.getFirstProperty("rev");
  if (!rev) return;
  const instant = now.toISOString().replace(/\.\d+Z$/, "Z");
  if (raw.getFirstPropertyValue("version") === "4.0") {
    // A timestamp has no VALUE parameter to write, and is held as written
    // (ADR 057): the basic form RFC 6350 §4.3.5 shows, to the second.
    rev.resetType("timestamp");
    rev.setValue(instant.replace(/[-:]/g, ""));
  } else {
    rev.resetType("date-time");
    rev.setValue(instant);
  }
}

/** Gives a contact without a UID a fresh one (ADR 022). Mutates `raw`. */
export function ensureUid(contact: Contact): Contact {
  if (contact.uid.trim().length > 0) return contact;
  const raw = componentOf(contact.raw);
  const uid = randomUuid();
  // A blank UID line gets the value: a card has at most one UID.
  const existing = raw.getFirstProperty("uid");
  if (existing) {
    existing.setValue(uid);
  } else {
    const prop = new ICAL.Property("uid");
    prop.setValue(uid);
    raw.addProperty(prop);
  }
  return { ...contact, uid };
}

/**
 * A blank contact for the creation form: vCard 3.0 (ADR 008) with a fresh
 * UID, not yet on the server (empty href and ETag).
 */
export function newContact(): Contact {
  return parse(["BEGIN:VCARD", "VERSION:3.0", `UID:${randomUuid()}`, "END:VCARD", ""].join("\r\n"));
}

/**
 * A random v4 UUID. getRandomValues, unlike randomUUID, also exists outside
 * secure contexts, e.g. a Natel served over plain HTTP on a LAN.
 */
function randomUuid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * The cards of a .vcf file, each as its exact text from `BEGIN:VCARD` to its
 * `END:VCARD`, line endings as in the file (ADR 020: the original text is
 * what an import sends). A byte order mark and anything between cards are
 * dropped. A card missing its `END:VCARD` ends where the next card begins,
 * and is kept as it is for the parser to reject; only a vCard 2.1 `AGENT`
 * nests a card inside another.
 */
export function splitCards(fileText: string): string[] {
  const lines = fileText.replace(/^\uFEFF/, "").match(/[^\r\n]*(?:\r\n|\n|\r|$)/g) ?? [];
  const cards: string[] = [];
  let current: string[] = [];
  let depth = 0;
  let previous = "";
  for (const line of lines) {
    if (line.length === 0) continue;
    const content = line.trimEnd().toUpperCase();
    if (content === "BEGIN:VCARD") {
      if (depth > 0 && !/^(?:[\w-]+\.)?AGENT[;:]/.test(previous)) {
        cards.push(current.join(""));
        current = [];
        depth = 0;
      }
      depth += 1;
    }
    previous = content;
    if (depth > 0) current.push(line);
    if (content === "END:VCARD" && depth > 0) {
      depth -= 1;
      if (depth === 0) {
        cards.push(current.join(""));
        current = [];
      }
    }
  }
  if (current.length > 0) cards.push(current.join(""));
  return cards;
}

/**
 * What an import needs to know of a card: its UID as parse reads it (null
 * when it has none), and a name to report it by. Throws when ical.js can't
 * read it as a vCard.
 */
export function readImportCard(cardText: string): { uid: string | null; name: string } {
  const raw = new ICAL.Component(parseWithWrittenTypes(cardText));
  joinSplitNotes(raw);
  retypeEditedProperties(raw);
  const uid = readUid(raw);
  const fn = String(raw.getFirstPropertyValue("fn") ?? "").trim();
  const n = raw.getFirstProperty("n");
  const parts = n ? nValueToStruct(n.getFirstValue()) : null;
  const name = fn || [parts?.given, parts?.family].filter(Boolean).join(" ");
  return { uid, name };
}

/**
 * A card's UID as ical.js reads it (unescaped), null without one. Shared by
 * parse and the import, so both sides of ADR 020's exact comparison match.
 */
function readUid(raw: RawComponent): string | null {
  const prop = raw.getFirstProperty("uid");
  return prop ? String(prop.getFirstValue() ?? "") : null;
}

/**
 * A card text given a `UID:` line just before its `END:VCARD`, in the card's
 * own line ending, the value escaped as vCard text. Nothing else of the text
 * changes.
 */
export function withUid(cardText: string, uid: string): string {
  const eol = /\r\n|\n|\r/.exec(cardText)?.[0] ?? "\r\n";
  const end = cardText.search(/END:VCARD[ \t]*(?:\r\n|\n|\r)?$/i);
  if (end === -1) return cardText;
  const value = uid
    .replace(/[\\,;]/g, (char) => `\\${char}`)
    .replace(/\r?\n/g, "\\n")
    .replace(/\r/g, "");
  return `${cardText.slice(0, end)}UID:${value}${eol}${cardText.slice(end)}`;
}

/** A fresh random UID, as newContact gives a new card. */
export function newUid(): string {
  return randomUuid();
}

/**
 * Serialise a Contact back to vCard text.
 *
 * Applies the editable fields onto `contact.raw`, then serialises the full
 * component. Properties the UI never touches are emitted exactly as parsed.
 */
export function serialise(contact: Contact): string {
  const raw = componentOf(contact.raw);
  const { fields } = contact;

  // --- Update FN ---
  let fnProp = raw.getFirstProperty("fn");
  if (!fnProp) {
    const prop = new ICAL.Property("fn");
    raw.addProperty(prop);
    fnProp = prop;
  }
  fnProp.setValue(fields.fn);

  // --- Update N ---
  updateNameProperty(raw, fields.n);

  // --- Update TEL properties in place ---
  replacePropertiesInPlace(raw, "tel", fields.tel);

  // --- Update EMAIL properties in place ---
  replacePropertiesInPlace(raw, "email", fields.email);

  // --- Update NICKNAME ---
  updateStringProperty(raw, "nickname", fields.nickname);

  // --- Update ADR properties, each in place ---
  updateAddressProperties(raw, fields.adr);
  // After the addresses, which compare their labels with the card's.
  for (const field of [...fields.tel, ...fields.email]) {
    if (field.dropLabel) dropAppleLabel(raw, field.params?.group ?? field.params?.GROUP);
  }
  if (fields.urlField?.dropLabel) {
    const prop = raw.getFirstProperty("url");
    if (prop) dropAppleLabel(raw, groupOf(prop));
  }

  // --- Update BDAY (first property only) ---
  updateBdayProperty(raw, fields.bday);

  // --- Update ORG (first property only, first component) ---
  updateOrgProperty(raw, fields.org);

  // --- Update TITLE ---
  updateStringProperty(raw, "title", fields.title);

  // --- Update URL (first property only) ---
  const url = raw.getFirstProperty("url");
  updateFirstStringProperty(raw, "url", fields.url);
  const editedUrl = url
    ? raw.getAllProperties("url").includes(url)
      ? url
      : null
    : raw.getFirstProperty("url");
  if (editedUrl && fields.urlField) {
    const params = fields.urlField.params ?? {};
    const current = propertyToField(editedUrl).params ?? {};
    if (JSON.stringify(typesIn(params)) !== JSON.stringify(typesIn(current))) {
      for (const key of Object.keys(current).filter(isTypeKey)) editedUrl.removeParameter(key);
      for (const [key, value] of Object.entries(params)) {
        if (isTypeKey(key)) setParameter(editedUrl, key, value);
      }
    }
  }

  // --- Update NOTE (first property only) ---
  updateNoteProperty(raw, fields.note);

  // --- Update PHOTO, only when replaced or removed ---
  updatePhotoProperty(raw, fields.photo);

  // The saved Contact is also the query cache's value.
  fields.tel = raw.getAllProperties("tel").map((prop) => labelledField(raw, prop));
  fields.email = raw.getAllProperties("email").map((prop) => labelledField(raw, prop));
  fields.adr = readAddresses(raw);
  const savedUrl = raw.getFirstProperty("url");
  fields.urlField = savedUrl ? labelledField(raw, savedUrl) : undefined;
  fields.url = firstValueText(raw, "url");

  return cardText(raw);
}
