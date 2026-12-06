/**
 * Group writes of a contact's save (ADR 022). The contact's own card is
 * written first by the caller; this writes the group cards: an added name
 * gets a member line in the first group card of that name (by href), or a
 * new group card; a removed name comes out of every group card listing the
 * contact. A failure leaves the other groups written.
 */
import { cardHref, createCard, fetchCard, updateCard } from "@/dav";
import { type DavAuth, DavError } from "@/dav/types";
import type { Contact } from "@/model/contact";
import {
  addCategory,
  addMember,
  ensureUid,
  groupCardOf,
  newGroupCard,
  parse,
  removeCategory,
  removeMember,
  serialiseRaw,
  stampRevision,
} from "@/vcard";

export type GroupDelta = { added: string[]; removed: string[] };

/**
 * A group change not written: which name, the card it concerns, and why.
 * `newCard` is the group card a create tried to write: a retry writes that
 * same card at the same href, so a create whose answer was lost can't leave
 * two groups of one name.
 */
export type GroupFailure = {
  name: string;
  kind: "add" | "remove";
  cardHref: string;
  newCard?: Contact;
  error: unknown;
};

export type GroupWriteResult = {
  /** Group cards written or created, with their new ETags, for the cache. */
  written: Contact[];
  failures: GroupFailure[];
};

/** The names added and removed between two sets of group names. */
export function groupDelta(before: string[], after: string[]): GroupDelta {
  return {
    added: after.filter((name) => !before.includes(name)),
    removed: before.filter((name) => !after.includes(name)),
  };
}

export function hasGroupChanges(delta: GroupDelta): boolean {
  return delta.added.length > 0 || delta.removed.length > 0;
}

function bareUid(uid: string): string {
  return uid.trim().replace(/^urn:uuid:/i, "");
}

/**
 * The contact's own card with its group changes: the `CATEGORIES` values
 * removed and added, and a UID when it gets its first member line. Mutates
 * `card`.
 */
export function applyCardGroupChanges(
  card: Contact,
  categories: { removed: string[]; added: string[] },
  needsUid: boolean,
): Contact {
  for (const name of categories.removed) removeCategory(card, name);
  for (const name of categories.added) addCategory(card, name);
  return needsUid ? ensureUid(card) : card;
}

/** A detached copy, so a failed write leaves the cached card untouched. */
export function copyOf(card: Contact): Contact {
  return parse(serialiseRaw(card), card.href, card.etag);
}

async function put(auth: DavAuth, card: Contact): Promise<Contact> {
  stampRevision(card);
  const saved = await updateCard(auth, card.href, card.etag, serialiseRaw(card));
  return parse(saved.vcardText, saved.href, saved.etag);
}

/** Creates a new group card at its href with If-None-Match: * (ADR 016). */
export async function createGroupCard(auth: DavAuth, card: Contact): Promise<Contact> {
  const created = await createCard(auth, card.href, serialiseRaw(card));
  return parse(created.vcardText, created.href, created.etag);
}

export async function writeGroupChanges(
  auth: DavAuth,
  bookHref: string,
  uid: string,
  delta: GroupDelta,
  groupCards: Contact[],
  /** New group cards of earlier failed creates, by name, to write again as they were. */
  retries: ReadonlyMap<string, Contact> = new Map(),
): Promise<GroupWriteResult> {
  const member = bareUid(uid);
  const byName = (name: string) =>
    groupCards
      .filter((card) => groupCardOf(card).name === name)
      .sort((a, b) => (a.href < b.href ? -1 : a.href > b.href ? 1 : 0));
  const result: GroupWriteResult = { written: [], failures: [] };

  for (const name of delta.added) {
    const cards = byName(name);
    if (cards.some((card) => groupCardOf(card).members.includes(member))) continue;
    const first = cards[0];
    if (first) {
      try {
        const card = copyOf(first);
        addMember(card, uid);
        result.written.push(await put(auth, card));
      } catch (error) {
        result.failures.push({ name, kind: "add", cardHref: first.href, error });
      }
      continue;
    }
    const fresh = retries.get(name) ?? newGroupCard(name, uid);
    const card = { ...fresh, href: fresh.href || cardHref(bookHref, fresh.uid) };
    try {
      result.written.push(await createGroupCard(auth, card));
    } catch (error) {
      result.failures.push({ name, kind: "add", cardHref: card.href, newCard: card, error });
    }
  }

  for (const name of delta.removed) {
    const listing = byName(name).filter((card) => groupCardOf(card).members.includes(member));
    for (const listed of listing) {
      try {
        const card = copyOf(listed);
        removeMember(card, uid);
        result.written.push(await put(auth, card));
      } catch (error) {
        result.failures.push({ name, kind: "remove", cardHref: listed.href, error });
      }
    }
  }
  return result;
}

/**
 * "Écraser avec ma version" for a group card (ADR 022, as ADR 013): fetch it
 * again and apply only this contact's change to the fresh version; nothing
 * is written when it already has it.
 */
export async function overwriteGroupChange(
  auth: DavAuth,
  href: string,
  uid: string,
  kind: "add" | "remove",
): Promise<Contact> {
  const fresh = await fetchCard(auth, href);
  const card = parse(fresh.vcardText, href, fresh.etag);
  const changed = kind === "add" ? addMember(card, uid) : removeMember(card, uid);
  return changed ? await put(auth, card) : card;
}

/**
 * Writes again the group changes a save left failed (ADR 022, as ADR 013).
 * A group card that couldn't be created is created again at the same href:
 * a 412 then means an earlier try landed, and that card only needs this
 * contact as member. A created card leaves `retries`.
 */
export async function retryGroupFailures(
  auth: DavAuth,
  failures: GroupFailure[],
  uid: string,
  retries: Map<string, Contact>,
): Promise<{ written: Contact[]; remaining: GroupFailure[] }> {
  const written: Contact[] = [];
  const remaining: GroupFailure[] = [];
  for (const failure of failures) {
    try {
      if (failure.newCard) {
        try {
          written.push(await createGroupCard(auth, failure.newCard));
        } catch (err) {
          if (!(err instanceof DavError && err.code === "CONFLICT")) throw err;
          written.push(await overwriteGroupChange(auth, failure.cardHref, uid, failure.kind));
        }
        retries.delete(failure.name);
      } else {
        written.push(await overwriteGroupChange(auth, failure.cardHref, uid, failure.kind));
      }
    } catch (error) {
      remaining.push({ ...failure, error });
    }
  }
  return { written, remaining };
}
