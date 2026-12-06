/**
 * A 412's conflict on saving a contact (ADR 065): the parts that compare and
 * copy the cards' properties as written, around src/lib/contact-edit.ts.
 */
import {
  applyDraft,
  type CardConflict,
  type ConflictOutcome,
  type ContactDraft,
  conflictBetween,
  type DirtyFields,
  outcomeTakes,
} from "@/lib/contact-edit";
import { CONTACT_LISTS, type Contact } from "@/model/contact";
import { changedLists, samePhotos, sameVersion, takeProperties } from "@/vcard";

/**
 * How `fetched`, the card read again after a 412, differs from `base`, the
 * one the draft was built from.
 */
export function cardConflict(base: Contact, fetched: Contact): CardConflict {
  return conflictBetween(base, fetched, {
    changedLists: changedLists(base, fetched, CONTACT_LISTS),
    samePhotos: samePhotos(base, fetched),
    sameVersion: sameVersion(base, fetched),
  });
}

/** The card a writing outcome puts onto the card read again, a copy of it. */
export function conflictCard(
  conflict: CardConflict,
  outcome: Exclude<ConflictOutcome, "theirs">,
  draft: ContactDraft,
  dirty: DirtyFields,
): Contact {
  const { only, takenBack } = outcomeTakes(conflict, outcome, draft, dirty);
  return applyDraft(takeProperties(conflict.fetched, conflict.base, takenBack), draft, only);
}
