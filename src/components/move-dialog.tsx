/**
 * MoveDialog — picks the book a contact moves to (ADR 021). Built like the
 * delete dialog: the other books as native radio buttons, none chosen at
 * first unless there is only one, "Déplacer" disabled until one is. While the
 * move runs nothing in it responds, so a second click can't start another
 * create.
 */

import { type ReactNode, useId, useRef, useState } from "react";
import { useI18n } from "@/i18n/react";
import { bookName } from "@/lib/vcf-file";
import type { DavAddressBook } from "@/queries";
import { buttonClass } from "./ui/button";
import { Dialog, DialogActions, DialogOption, DialogTitle } from "./ui/dialog";

export function MoveDialog({
  name,
  books,
  running,
  spinner,
  onCancel,
  onMove,
}: {
  /** The contact's name, as its page shows it. */
  name: string;
  /** The books the contact can go to: every book but its own. */
  books: DavAddressBook[];
  running: boolean;
  spinner: ReactNode;
  onCancel: () => void;
  onMove: (book: DavAddressBook) => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const groupsHintId = useId();
  const [chosen, setChosen] = useState<string | null>(
    books.length === 1 ? (books[0]?.href ?? null) : null,
  );
  const firstRef = useRef<HTMLInputElement>(null);
  const target = books.find((book) => book.href === chosen);

  return (
    <Dialog
      titleId={titleId}
      describedBy={groupsHintId}
      initialFocus={firstRef}
      busy={running}
      onDismiss={onCancel}
    >
      <DialogTitle id={titleId}>{t("move_title", { name })}</DialogTitle>
      <fieldset disabled={running} className="mt-4 space-y-1 border-0 p-0">
        <legend className="sr-only">{t("move_to")}</legend>
        {books.map((book, index) => (
          <DialogOption
            key={book.href}
            ref={index === 0 ? firstRef : undefined}
            type="radio"
            name="move-target"
            value={book.href}
            checked={chosen === book.href}
            onChange={() => setChosen(book.href)}
          >
            <span className="block truncate">{bookName(book)}</span>
          </DialogOption>
        ))}
      </fieldset>
      <p id={groupsHintId} className="mt-4 text-sm text-muted-foreground">
        {t("move_groups_hint")}
      </p>
      <DialogActions>
        <button
          type="button"
          onClick={onCancel}
          disabled={running}
          className={buttonClass({ variant: "secondary" })}
        >
          {t("cancel")}
        </button>
        <button
          type="button"
          onClick={() => target && onMove(target)}
          disabled={!target || running}
          className={buttonClass()}
        >
          {running ? (
            <>
              {spinner}
              {t("moving")}
            </>
          ) : (
            t("move_confirm")
          )}
        </button>
      </DialogActions>
    </Dialog>
  );
}
