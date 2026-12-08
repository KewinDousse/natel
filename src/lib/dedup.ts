/**
 * Duplicate detection for one address book (the "Find duplicates" review).
 *
 * Contacts are candidates when they share a UID, a name, an e-mail address
 * or a phone number — the same keys as the import preview's hints (ADR 042),
 * extended with the UID, which says likeness outright. A value more than
 * `maxShared` contacts hold (a shared office number, an org-wide e-mail)
 * carries no signal and is ignored; UIDs are never cut off. Pure: the parsed
 * contacts in, groups out; nothing is written and no I/O happens here.
 */

import type { Contact } from "@/model/contact";
import { emailKey, nameKey, phoneKey } from "./import-similar";

/** The property names a merge copies from the other cards. */
export const MERGE_NAMES = ["tel", "email", "url", "nickname", "org", "title", "note"];

export type DuplicateReason = "name" | "email" | "phone";

export type DuplicateGroup = {
  /** Two or more contacts the rules above tie together. */
  members: Contact[];
  /** The card a merge keeps by default: the richest, newest or longest. */
  winner: Contact;
  /** Some members share a UID: the likeness is outright, not a hint. */
  strong: boolean;
  /** Which values tie them, for the review's badges. */
  reasons: DuplicateReason[];
};

/** A stable identity for a group, to remember what the user skipped. */
export function groupKey(group: DuplicateGroup): string {
  return group.members
    .map((member) => member.href)
    .sort()
    .join("|");
}

function keysOf(contact: Contact): string[] {
  const prefixed = (prefix: string, key: string | null) => (key === null ? [] : [prefix + key]);
  const uid = contact.uid.trim().toLowerCase();
  return [
    ...prefixed("u:", uid.length >= 8 ? uid : null),
    ...prefixed("n:", nameKey(contact)),
    ...contact.fields.email.flatMap((field) => prefixed("e:", emailKey(field.value))),
    ...contact.fields.tel.flatMap((field) => prefixed("t:", phoneKey(field.value))),
  ];
}

function reasonOf(key: string): DuplicateReason | null {
  if (key.startsWith("n:")) return "name";
  if (key.startsWith("e:")) return "email";
  if (key.startsWith("t:")) return "phone";
  return null;
}

/** The richness a merged card gains from each field; the default keeper. */
function richness(contact: Contact): number {
  const f = contact.fields;
  return (
    (contact.photo === null ? 0 : 3) +
    contact.fields.tel.length * 2 +
    f.email.length * 2 +
    (f.adr.length > 0 ? 2 : 0) +
    (f.org === "" ? 0 : 1) +
    (f.title === "" ? 0 : 1) +
    (f.url === "" ? 0 : 1) +
    (f.nickname === "" ? 0 : 1) +
    (f.note === "" ? 0 : 1) +
    (f.bday === null ? 0 : 1)
  );
}

function richerThan(a: Contact, b: Contact): boolean {
  const score = richness(a) - richness(b);
  if (score !== 0) return score > 0;
  const when = (a.revision?.date.getTime() ?? 0) - (b.revision?.date.getTime() ?? 0);
  if (when !== 0) return when > 0;
  const size = a.raw.toString().length - b.raw.toString().length;
  if (size !== 0) return size > 0;
  return a.href < b.href;
}

/**
 * The book's duplicate groups, the certain ones first. Group cards take part
 * in no merge: a group is not a person, and its MEMBER list lives elsewhere.
 */
export function findDuplicateGroups(contacts: readonly Contact[], maxShared = 5): DuplicateGroup[] {
  const people = contacts.filter((contact) => !contact.isGroup);
  const byKey = new Map<string, number[]>();
  people.forEach((contact, index) => {
    for (const key of keysOf(contact)) {
      const at = byKey.get(key);
      if (at === undefined) byKey.set(key, [index]);
      else at.push(index);
    }
  });

  const parent = new Map<number, number>();
  for (let i = 0; i < people.length; i += 1) parent.set(i, i);
  const find = (x: number): number => {
    let root = x;
    while ((parent.get(root) ?? root) !== root) root = parent.get(root) ?? root;
    let at = x;
    while ((parent.get(at) ?? at) !== root) {
      const next = parent.get(at) ?? at;
      parent.set(at, root);
      at = next;
    }
    return root;
  };

  for (const [key, indexes] of byKey) {
    if (indexes.length < 2) continue;
    if (!key.startsWith("u:") && indexes.length > maxShared) continue;
    const first = indexes[0] ?? -1;
    for (const next of indexes.slice(1)) {
      const rootA = find(first);
      const rootB = find(next);
      if (rootA !== rootB) parent.set(rootB, rootA);
    }
  }

  const clusters = new Map<number, number[]>();
  for (let i = 0; i < people.length; i += 1) {
    const root = find(i);
    const at = clusters.get(root);
    if (at === undefined) clusters.set(root, [i]);
    else at.push(i);
  }

  const groups: DuplicateGroup[] = [];
  for (const indexes of clusters.values()) {
    if (indexes.length < 2) continue;
    const inGroup = new Set(indexes);
    const reasons = new Set<DuplicateReason>();
    let strong = false;
    for (const [key, at] of byKey) {
      const held = at.filter((index) => inGroup.has(index));
      if (held.length < 2) continue;
      if (key.startsWith("u:")) {
        strong = true;
        continue;
      }
      if (held.length > maxShared) continue;
      const reason = reasonOf(key);
      if (reason !== null) reasons.add(reason);
    }
    const members = indexes.map((index) => people[index]) as Contact[];
    const winner = members.reduce((best, member) => (richerThan(member, best) ? member : best));
    groups.push({ members, winner, strong, reasons: [...reasons] });
  }
  return groups.sort((a, b) =>
    Number(b.strong) - Number(a.strong) ||
    b.members.length - a.members.length ||
    groupKey(a) < groupKey(b)
      ? -1
      : groupKey(a) > groupKey(b)
        ? 1
        : 0,
  );
}
