/**
 * DedupDialog — the book's duplicate groups and their merge (the issue's
 * review screen): each group lists its cards, the user picks which one is
 * kept, and Merge adds what the others hold to it before deleting them.
 * Nothing is written until Merge; every write is conditional, so a card
 * edited elsewhere fails with a conflict instead of being overwritten
 * (invariant 5). Skipped groups stay put for the next session.
 */

import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { useI18n } from "@/i18n/react";
import { type DuplicateGroup, findDuplicateGroups, groupKey, MERGE_NAMES } from "@/lib/dedup";
import type { Contact } from "@/model/contact";
import { type DavAddressBook, type DavAuth, DavError, useMergeContacts } from "@/queries";
import { buttonClass } from "./ui/button";
import { Dialog, DialogActions, DialogTitle } from "./ui/dialog";
import { ImageIcon } from "./ui/icons";
import { useToast } from "./ui/toast";

const REASON_LABELS = {
  name: "dedup_reason_name",
  email: "dedup_reason_email",
  phone: "dedup_reason_phone",
} as const;

export function DedupDialog({
  book,
  bookName,
  contacts,
  auth,
  onClose,
}: {
  book: DavAddressBook;
  bookName: string;
  /** The book's loaded contacts; the book's own parse already skipped what it couldn't read. */
  contacts: readonly Contact[];
  auth: DavAuth;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const showToast = useToast();
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const mergeContacts = useMergeContacts(auth, book);
  const [merging, setMerging] = useState(false);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const [picked, setPicked] = useState<Record<string, number>>({});

  const groups = useMemo(() => findDuplicateGroups(contacts), [contacts]);
  const shown = groups.filter((group) => !dismissed.has(groupKey(group)));
  const cards = shown.reduce((total, group) => total + group.members.length, 0);

  useEffect(() => {
    const previous = document.activeElement;
    panelRef.current?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  useEffect(() => {
    if (!merging) closeRef.current?.focus();
  }, [merging]);

  function onKeyDown(event: KeyboardEvent) {
    event.stopPropagation();
    if (event.key === "Escape" && !merging) {
      event.preventDefault();
      onClose();
    }
  }

  async function merge(group: DuplicateGroup, winner: Contact): Promise<boolean> {
    setMerging(true);
    try {
      await mergeContacts.mutateAsync({
        winner,
        others: group.members,
        names: MERGE_NAMES,
      });
      setDismissed((old) => new Set([...old, groupKey(group)]));
      return true;
    } catch (error) {
      showToast(
        error instanceof DavError && error.code === "CONFLICT"
          ? t("dedup_conflict")
          : t("dedup_failed"),
      );
      return false;
    } finally {
      setMerging(false);
    }
  }

  function winnerOf(group: DuplicateGroup): Contact {
    const key = groupKey(group);
    const index = picked[key] ?? group.members.indexOf(group.winner);
    return group.members[index] ?? group.winner;
  }

  async function mergeAllExact(): Promise<void> {
    let merged = 0;
    for (const group of [...shown]) {
      if (!group.strong || group.members.length !== 2) continue;
      if (await merge(group, winnerOf(group))) merged += 1;
    }
    if (merged > 0) showToast(t("dedup_merged", { n: String(merged) }));
  }

  const exactCount = shown.filter((group) => group.strong && group.members.length === 2).length;

  return (
    <Dialog
      titleId={titleId}
      panelRef={panelRef}
      busy={merging}
      onDismiss={merging ? undefined : onClose}
      onKeyDown={onKeyDown}
    >
      <DialogTitle id={titleId}>{t("dedup_title", { name: bookName })}</DialogTitle>
      <div aria-live="polite">
        {shown.length === 0 && (
          <p className="mt-4 text-sm text-muted-foreground">{t("dedup_none")}</p>
        )}
        {shown.length > 0 && (
          <p className="mt-4 text-sm tabular text-muted-foreground">
            {merging
              ? t("dedup_merging")
              : t("dedup_intro", { groups: String(shown.length), cards: String(cards) })}
          </p>
        )}
        <ul className="mt-2 max-h-[50vh] space-y-3 overflow-y-auto">
          {shown.map((group) => {
            const key = groupKey(group);
            const winner = winnerOf(group);
            return (
              <li key={key} className="rounded-lg border p-3">
                <p className="flex flex-wrap items-center gap-x-2 text-xs font-bold text-muted-foreground">
                  {group.strong && (
                    <span className="rounded-full bg-muted px-2 py-0.5">
                      {t("dedup_badge_uid")}
                    </span>
                  )}
                  {group.reasons.map((reason) => (
                    <span key={reason} className="rounded-full bg-muted px-2 py-0.5">
                      {t(REASON_LABELS[reason])}
                    </span>
                  ))}
                </p>
                <ul className="mt-1">
                  {group.members.map((member, index) => {
                    const kept = member.href === winner.href;
                    const name =
                      member.fields.fn.trim() === "" ? t("dedup_no_name") : member.fields.fn;
                    const extra = [
                      ...member.fields.tel.slice(0, 2).map((field) => field.value),
                      ...member.fields.email.slice(0, 2).map((field) => field.value),
                    ].join(" · ");
                    return (
                      <li key={member.href}>
                        <label className="flex min-h-10 cursor-pointer items-center gap-3 rounded-md px-2 py-1 text-sm hover:bg-muted">
                          <input
                            type="radio"
                            name={`winner-${key}`}
                            checked={kept}
                            disabled={merging}
                            onChange={() => setPicked((old) => ({ ...old, [key]: index }))}
                            className="size-4 shrink-0 accent-primary"
                          />
                          {member.photo !== null && (
                            <ImageIcon className="size-3.5 shrink-0 text-muted-foreground" />
                          )}
                          <span className="min-w-0 truncate font-bold">
                            {name}
                            {member.organization === "" ? "" : ` — ${member.organization}`}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-muted-foreground">
                            {extra}
                          </span>
                          {kept && (
                            <span className="shrink-0 text-xs font-bold text-success">
                              {t("dedup_kept")}
                            </span>
                          )}
                        </label>
                      </li>
                    );
                  })}
                </ul>
                <div className="mt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={merging}
                    onClick={() => setDismissed((old) => new Set([...old, key]))}
                    className={buttonClass({ variant: "outline" })}
                  >
                    {t("dedup_keep_both")}
                  </button>
                  <button
                    type="button"
                    disabled={merging}
                    onClick={() => void merge(group, winner)}
                    className={buttonClass()}
                  >
                    {t("dedup_merge")}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      <DialogActions>
        {exactCount > 0 && (
          <button
            type="button"
            disabled={merging}
            onClick={() => void mergeAllExact()}
            className={buttonClass({ variant: "outline" })}
          >
            {t("dedup_all_exact")} ({String(exactCount)})
          </button>
        )}
        <button ref={closeRef} type="button" onClick={onClose} className={buttonClass()}>
          {t("close")}
        </button>
      </DialogActions>
    </Dialog>
  );
}
