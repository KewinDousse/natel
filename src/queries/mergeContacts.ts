/**
 * mergeContacts — the merge behind the duplicate review: the kept card gains
 * every value the others hold that it lacks (appendUnique), is written back
 * with a conditional PUT, and the others are deleted conditionally after it.
 * A card edited elsewhere fails its own conditional write with
 * DavError(CONFLICT), as every save does (invariant 5); the merge never
 * retries blindly.
 */

import { deleteCard, updateCard } from "@/dav";
import type { DavAuth } from "@/dav/types";
import type { Contact } from "@/model/contact";
import { appendUnique, parse, serialise, stampRevision } from "@/vcard";

/**
 * Merge `others` into `winner` and return the winner as the server left it.
 * The winner is written first, so a conflict at worst leaves the duplicate
 * standing as it was, never a half-empty card.
 */
export async function mergeInto(
  auth: DavAuth,
  winner: Contact,
  others: readonly Contact[],
  names: readonly string[],
): Promise<Contact> {
  const losers = others.filter((other) => other.href !== winner.href);
  let merged = winner;
  for (const other of losers) merged = appendUnique(merged, other, [...names]);
  if (merged === winner) {
    for (const other of losers) await deleteCard(auth, other.href, other.etag);
    return winner;
  }
  stampRevision(merged);
  const written = await updateCard(auth, merged.href, merged.etag, serialise(merged));
  const saved = parse(written.vcardText, written.href, written.etag);
  for (const other of losers) await deleteCard(auth, other.href, other.etag);
  return saved;
}
