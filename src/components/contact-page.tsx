/**
 * ContactPage — the contact page (DESIGN.md "Contact page"): the reading
 * view with its Manage menu, or the edit form with its bottom bar, and their
 * dialogs. `?edit` in the URL reflects and drives the mode. NewContactPage is
 * the form on a blank card. The page owns the draft, the saves, the export,
 * move and delete, and their outcomes; ContactView and ContactEditor only
 * render.
 */

import { useQueryClient } from "@tanstack/react-query";
import { Link, useParams, useRouter } from "@tanstack/react-router";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { useContactGroupEdits } from "@/hooks/use-contact-group-edits";
import { useContactNavigation } from "@/hooks/use-contact-navigation";
import { useEditShortcuts } from "@/hooks/use-edit-shortcuts";
import { useListLink } from "@/hooks/use-list-link";
import { usePhotoChoice } from "@/hooks/use-photo-choice";
import { type I18nContextValue, useI18n } from "@/i18n/react";
import { bookParam } from "@/lib/book-param";
import {
  applyDraft,
  buildDraft,
  buildNewDraft,
  type CardConflict,
  type ConflictOutcome,
  type ContactDraft,
  conflictChoice,
  dirtyDiff,
  isDirty,
  isValid,
  rebaseDraft,
  type ValidationErrors,
  validateDraft,
} from "@/lib/contact-edit";
import { contactGroupNames } from "@/lib/contact-groups";
import { contactById, contactIdOf, pageNameOf } from "@/lib/contact-list";
import { draftReducer } from "@/lib/draft-reducer";
import {
  type BookGroupFormats,
  bookGroupFormats,
  formatQuestion,
  type GroupFormat,
  groupNames,
  membershipFormat,
} from "@/lib/group-format";
import { isDesktop } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import { bookName, contactFileName, downloadText } from "@/lib/vcf-file";
import { type Contact, unshownLinesOf } from "@/model/contact";
import {
  applyCardGroupChanges,
  cardConflict,
  conflictCard,
  copyOf,
  type DavAddressBook,
  type DavAuth,
  DavError,
  exportCardVcf,
  hasGroupChanges,
  newContact,
  useAddressBooks,
  useCreateContact,
  useDeleteContact,
  useMoveContact,
  useRefetchCard,
  useUpdateContact,
} from "@/queries";
import { useBookFormat } from "@/store/group-formats";
import { usePreferences } from "@/store/preferences";
import { useAuth, useSelectedBook, useSessionStore } from "@/store/session";
import { ConflictDialog } from "./conflict-dialog";
import { ConfirmDialog, UnshownPropertiesDialog } from "./contact-dialogs";
import { ContactEditBar, type SaveError } from "./contact-edit-bar";
import { ContactEditor } from "./contact-editor";
import { ContactManageMenu } from "./contact-manage-menu";
import { ContactManageNotice, type ManageFailure } from "./contact-manage-notice";
import { ContactView } from "./contact-view";
import { GroupFormatDialog } from "./group-format-dialog";
import { StateBox } from "./list-states";
import { MobileTopBar } from "./mobile-top-bar";
import { MoveDialog } from "./move-dialog";
import { PhotoCropDialog } from "./photo-crop-dialog";
import { buttonClass } from "./ui/button";
import { SpinnerIcon, TrashIcon } from "./ui/icons";
import { PAGE_COLUMN } from "./ui/page-column";
import { useToast } from "./ui/toast";
import { isExpired, writeErrorText } from "./write-error";

const NO_GROUPS: BookGroupFormats = { cards: new Set(), categories: new Set(), complete: true };

type ContactPageProps = {
  /** Contacts of the selected book; undefined while the book is loading. */
  contacts: Contact[] | undefined;
  /** Group cards of the selected book (ADR 022). */
  groupCards: Contact[];
  /** How many of the book's cards could not be read. */
  skipped: number;
  /** The /contacts/$book/$id route parameter. */
  id: string;
  /** True when ?edit is in the URL. */
  edit?: boolean;
};

/**
 * The page for one contact. While the book is loading it renders nothing —
 * the same quiet blank the list pane shows. Once loaded, an id outside the
 * book gets an honest not-found state.
 */
export function ContactPage({ contacts, groupCards, skipped, id, edit = false }: ContactPageProps) {
  const auth = useAuth();
  // The contact shown last, and the id a save is moving it to. A UID given on
  // save changes the contact's id; the route and the cached card change in
  // different ticks, and in between the page keeps the card by its href.
  const shown = useRef<{ href: string; id: string; nextId?: string } | null>(null);
  const groupFormats = useMemo(
    () => bookGroupFormats(contacts ?? [], groupCards, skipped),
    [contacts, groupCards, skipped],
  );
  if (contacts === undefined || auth === null) return null;
  let contact = contactById(contacts, id);
  const last = shown.current;
  if (contact === undefined && last && (id === last.id || id === last.nextId)) {
    contact = contacts.find((card) => card.href === last.href);
  }
  if (contact === undefined) return <NotFoundView />;
  if (contactIdOf(contact) === id) shown.current = { href: contact.href, id };
  const href = contact.href;
  // Keyed by contact so draft, errors and in-flight saves never carry over.
  return (
    <ContactFiche
      key={href}
      auth={auth}
      contact={contact}
      groupCards={groupCards}
      groupSuggestions={groupNames(groupFormats)}
      groupFormats={groupFormats}
      edit={edit}
      onIdChange={(nextId) => {
        shown.current = { href, id: shown.current?.id ?? id, nextId };
      }}
    />
  );
}

/** The creation form: a blank card saved into the selected book. */
export function NewContactPage() {
  const auth = useAuth();
  const book = useSelectedBook();
  if (auth === null || book === null) return null;
  return <NewContactFiche auth={auth} bookHref={book.href} />;
}

function NewContactFiche({ auth, bookHref }: { auth: DavAuth; bookHref: string }) {
  const createContact = useCreateContact(auth, bookHref);
  const [contact] = useState(newContact);
  return (
    <ContactFiche
      auth={auth}
      contact={contact}
      groupCards={[]}
      groupSuggestions={[]}
      groupFormats={NO_GROUPS}
      edit
      onCreate={createContact.mutateAsync}
    />
  );
}

/** The name the page shows for `card`. */
function nameOf(card: Contact, t: I18nContextValue["t"]): string {
  return pageNameOf(card) || t("contact_unnamed");
}

// ---------------------------------------------------------------------------
// Not-found state
// ---------------------------------------------------------------------------

function NotFoundView() {
  const { t } = useI18n();
  const list = useListLink();
  return (
    <>
      <MobileTopBar />
      <div className={cn(PAGE_COLUMN, "pb-10 pt-6 lg:pt-10")}>
        <StateBox title={t("contact_not_found")} hint={t("contact_not_found_body")}>
          <Link {...list} activeOptions={{ exact: true }} className={buttonClass()}>
            {t("back_to_list")}
          </Link>
        </StateBox>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

/**
 * Custom component that manages edit state for a single contact.
 * Extracted as a separate component so hooks are in a stable order.
 * With `onCreate`, the contact is not on the server yet: saving creates it,
 * and cancelling goes back to the list.
 */
function ContactFiche({
  auth,
  contact,
  groupCards,
  groupSuggestions,
  groupFormats,
  edit,
  onCreate,
  onIdChange,
}: {
  auth: DavAuth;
  contact: Contact;
  groupCards: Contact[];
  /** Every group name of the book, for "Ajouter un groupe". */
  groupSuggestions: string[];
  /** How the book stores its groups, for ADR 052's rules. */
  groupFormats: BookGroupFormats;
  edit: boolean;
  onCreate?: (contact: Contact) => Promise<Contact>;
  /** Called before a save moves the contact to another id. */
  onIdChange?: (id: string) => void;
}) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const { book } = useParams({ from: "/_directory/contacts/$book" });
  const isNew = onCreate !== undefined;
  const updateContact = useUpdateContact(auth);
  const deleteContact = useDeleteContact(auth);
  const moveContact = useMoveContact(auth);
  const refetchCard = useRefetchCard(auth);
  const queryClient = useQueryClient();

  const pageName = isNew ? t("new_contact") : nameOf(contact, t);
  const groups = useMemo(() => contactGroupNames(contact, groupCards), [contact, groupCards]);

  useEffect(() => {
    document.title = isNew
      ? t("new_contact_doc_title")
      : t("contact_doc_title", { name: pageName });
  }, [isNew, pageName, t]);

  // Route id for navigation
  const routeId = contactIdOf(contact);

  // Edit state
  // The version the draft was built from. A background refetch can replace
  // `contact` while editing; writes still go against this version and its
  // ETag, so a change made elsewhere meanwhile comes back as a 412 instead of
  // being written over.
  const [editBase, setEditBase] = useState(contact);
  const startDraft = isNew ? buildNewDraft : buildDraft;
  const initialDraft = useMemo(() => startDraft(contact), [contact, startDraft]);
  const [draft, dispatch] = useReducer(draftReducer, initialDraft);
  // The draft as it is now, for a save that ends after it changed.
  const draftRef = useRef(draft);
  useEffect(() => {
    draftRef.current = draft;
  });
  const [errors, setErrors] = useState<ValidationErrors>({});
  // Fields the last save attempt found to correct, for the bottom bar.
  const [invalidCount, setInvalidCount] = useState(0);
  // A save's 412 (ADR 065): the card read again, and a key that opens a new
  // window for each one.
  const [conflict, setConflict] = useState<{ card: CardConflict; key: number } | null>(null);
  // The Manage command whose dialog is open, with the card as shown when it
  // opened: a refetch behind the dialog must not change the version, and the
  // ETag, the command goes against.
  const [managing, setManaging] = useState<{ command: "delete" | "move"; card: Contact } | null>(
    null,
  );
  // What stopped the last move or delete, for the reading view.
  const [manageFailure, setManageFailure] = useState<ManageFailure | null>(null);
  const [exporting, setExporting] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "deleting" | "moving">("idle");
  const busy = saveStatus !== "idle";
  // An in-flight save's result can be dropped, which is harmless; a delete's
  // or a move's can't: the card would vanish with the page left on it.
  const deleting = saveStatus === "deleting" || saveStatus === "moving";
  const selectedBook = useSelectedBook();
  const setGroupFilter = useSessionStore((state) => state.setGroupFilter);
  const booksQuery = useAddressBooks(auth);
  const otherBooks = useMemo(
    () => (booksQuery.data ?? []).filter((book) => book.href !== selectedBook?.href),
    [booksQuery.data, selectedBook],
  );
  const [saveError, setSaveError] = useState<SaveError | null>(null);
  const showToast = useToast();
  const [showUnshown, setShowUnshown] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const changePhotoRef = useRef<HTMLButtonElement>(null);

  // Bumped whenever edit mode ends, so late results are ignored.
  const editSession = useRef(0);
  const {
    editGroups,
    draftGroups,
    setDraftGroups,
    groupFailures,
    delta,
    reset: resetGroups,
    clearFailures: clearGroupFailures,
    save: saveGroups,
    overwrite: overwriteGroups,
  } = useContactGroupEdits(auth, groups, groupCards, editSession);

  // Each added group's format (ADR 052): CATEGORIES on the contact's own
  // card, group cards, or none yet, which the question settles.
  const {
    format: bookFormat,
    key: formatKey,
    setFormat,
  } = useBookFormat(auth.username, selectedBook?.href);
  // An answer with no book to keep it for holds for this page.
  const [answered, setAnswered] = useState<GroupFormat | null>(null);
  const chosenFormat = bookFormat ?? answered;
  const { categoryAdded, cardGroupAdded, unresolved } = useMemo(() => {
    const added = { cards: [] as string[], categories: [] as string[], none: [] as string[] };
    for (const name of delta.added) {
      added[membershipFormat(name, groupFormats, chosenFormat) ?? "none"].push(name);
    }
    return {
      categoryAdded: added.categories,
      cardGroupAdded: added.cards.length > 0,
      unresolved: added.none,
    };
  }, [delta, groupFormats, chosenFormat]);
  // A name the edit started with, kept or taken out and typed again, is no new membership.
  const needsFormat = useCallback(
    (name: string) =>
      !editGroups.includes(name) && membershipFormat(name, groupFormats, chosenFormat) === null,
    [editGroups, groupFormats, chosenFormat],
  );
  // The group the question is about, and the save waiting for the answer
  // with what started it.
  const [asking, setAsking] = useState<string | null>(null);
  const [heldSave, setHeldSave] = useState<{ from: HTMLElement | null } | null>(null);
  const groupInputRef = useRef<HTMLInputElement>(null);
  // A name typed in the group field and not yet added.
  const [groupText, setGroupText] = useState("");

  const dirty = useMemo(() => dirtyDiff(editBase, draft), [editBase, draft]);
  const hasChanges = isDirty(dirty) || hasGroupChanges(delta);
  const sortBy = usePreferences((state) => state.sortBy);
  const choice = useMemo(
    () => (conflict ? conflictChoice(conflict.card, dirty, sortBy) : null),
    [conflict, dirty, sortBy],
  );

  // Draft and base are taken from the current version when edit mode starts,
  // and deliberately not refreshed while editing. A layout effect, so the form
  // is never seen, nor its first field looked for, on an earlier draft.
  const prevEdit = useRef(edit);
  /** The field to open the form on, when the reading view asked to add one. */
  const adding = useRef<"tel" | "email" | null>(null);
  useLayoutEffect(() => {
    if (edit && !prevEdit.current) {
      setManageFailure(null);
      setEditBase(contact);
      const rebuilt = buildDraft(contact);
      dispatch({ type: "REBUILD", draft: rebuilt });
      // A blank line the card holds takes the value, rather than a second one.
      const field = adding.current;
      adding.current = null;
      if (field && rebuilt[field].length === 0) {
        dispatch({ type: field === "tel" ? "ADD_TEL" : "ADD_EMAIL" });
      }
      resetGroups(groups);
    }
    prevEdit.current = edit;
  }, [edit, contact, groups, resetGroups]);

  useEffect(
    () => () => {
      editSession.current++;
    },
    [],
  );

  // What a move's or a delete's answer finds: the reading view, whose notice
  // shows a failure, or the form or no page, where only the toast can.
  const stage = useRef<"view" | "form" | "gone">(edit ? "form" : "view");
  useEffect(() => {
    stage.current = edit ? "form" : "view";
    return () => {
      stage.current = "gone";
    };
  }, [edit]);

  const [chosenPhoto, setChosenPhoto, handlePhotoFile] = usePhotoChoice(editSession);

  // `savedId` is the contact to land on after a save; without it, a new
  // contact has nothing to show and goes back to the list.
  const exitEdit = useCallback(
    (savedId?: string) => {
      editSession.current++;
      dispatch({ type: "REBUILD", draft: startDraft(contact) });
      setDraftGroups(groups);
      clearGroupFailures();
      setErrors({});
      setInvalidCount(0);
      setConflict(null);
      setShowUnshown(false);
      setAsking(null);
      setHeldSave(null);
      setAnswered(null);
      setGroupText("");
      setChosenPhoto(null);
      setSaveError(null);
      setSaveStatus("idle");
      if (isNew && savedId === undefined) {
        router.navigate({
          to: "/contacts/$book",
          params: { book },
          replace: true,
          ignoreBlocker: true,
        });
        return;
      }
      router.navigate({
        to: "/contacts/$book/$id",
        params: { book, id: savedId ?? routeId },
        search: {},
        replace: true,
        ignoreBlocker: true,
      });
    },
    [
      contact,
      startDraft,
      groups,
      router,
      routeId,
      isNew,
      setChosenPhoto,
      setDraftGroups,
      clearGroupFailures,
      book,
    ],
  );

  const {
    enterEdit,
    handleCancel,
    showDiscard,
    setShowDiscard,
    closeDiscard,
    discard,
    blockerActive,
  } = useContactNavigation({
    edit,
    hasChanges,
    book,
    routeId,
    onExit: exitEdit,
  });

  // When the blocker fires, show the discard dialog. A group still waiting
  // for its format stays, and Save asks about it.
  useEffect(() => {
    if (blockerActive) {
      setChosenPhoto(null);
      setAsking(null);
      setHeldSave(null);
      setShowDiscard(true);
    }
  }, [blockerActive, setChosenPhoto, setShowDiscard]);

  // The form never opens under a move or a delete in flight: its result
  // would take the page away with what was typed.
  const startEdit = useCallback(
    (sectionId?: string, row: "tel" | "email" | null = null) => {
      if (busy) return;
      adding.current = row;
      enterEdit(sectionId, row !== null);
    },
    [busy, enterEdit],
  );

  const handleToggleEdit = useCallback(() => {
    if (edit) exitEdit();
    else startEdit();
  }, [edit, exitEdit, startEdit]);

  // The question's answers. Dismissing takes the group back out of the form;
  // either way the focus goes back to the group field. A save that goes on
  // gives it back to what started it, if that took the focus: Safari and iOS
  // don't focus a pressed button, and the group field would open the keyboard.
  const dismissQuestion = useCallback(() => {
    const name = asking;
    setAsking(null);
    setHeldSave(null);
    if (name !== null) setDraftGroups((names) => names.filter((other) => other !== name));
    groupInputRef.current?.focus();
  }, [asking, setDraftGroups]);
  const closeAnswered = useCallback(() => {
    setAsking(null);
    (heldSave ? heldSave.from : groupInputRef.current)?.focus();
  }, [heldSave]);
  const answerQuestion = useCallback(
    (format: GroupFormat) => {
      if (formatKey !== null) setFormat(formatKey, format);
      else setAnswered(format);
      closeAnswered();
    },
    [formatKey, setFormat, closeAnswered],
  );

  // A group added with Enter asks for its format at once (ADR 052, rule 4).
  // While a save, a move or a delete runs, Save asks instead.
  const changeGroups = useCallback(
    (names: string[]) => {
      const added = names.find((name) => !draftGroups.includes(name));
      setDraftGroups(names);
      if (added !== undefined && !busy && needsFormat(added)) setAsking(added);
    },
    [draftGroups, setDraftGroups, busy, needsFormat],
  );

  const saveRef = useRef<HTMLButtonElement>(null);
  const conflictOpen = conflict !== null;
  const conflictWasOpen = useRef(false);
  // Save was disabled while the window ran, so the focus has nothing to go back to.
  useEffect(() => {
    if (conflictWasOpen.current && !conflictOpen) saveRef.current?.focus();
    conflictWasOpen.current = conflictOpen;
  }, [conflictOpen]);

  // Esc closes the open dialog (edit conflict, photo, delete, move, discard or
  // the group format question), otherwise it cancels editing; on the reading
  // view, with no dialog, it does nothing.
  const handleEscape = useCallback(() => {
    if (conflict !== null) {
      if (!busy) setConflict(null);
    } else if (asking !== null) {
      dismissQuestion();
    } else if (chosenPhoto !== null) {
      setChosenPhoto(null);
    } else if (showUnshown) {
      setShowUnshown(false);
    } else if (managing !== null) {
      setManaging(null);
    } else if (showDiscard) {
      closeDiscard();
    } else if (edit) {
      handleCancel();
    }
  }, [
    conflict,
    busy,
    asking,
    dismissQuestion,
    chosenPhoto,
    setChosenPhoto,
    showUnshown,
    managing,
    showDiscard,
    closeDiscard,
    edit,
    handleCancel,
  ]);

  // Validate on blur
  const handleBlurValidate = useCallback(() => {
    const validation = validateDraft(draft, dirty);
    // The form opens in the name: leaving it blank to start elsewhere is no mistake yet.
    if (isNew && errors.name === undefined) delete validation.name;
    setErrors(validation);
    if (invalidCount > 0) setInvalidCount(Object.keys(validation).length);
  }, [draft, dirty, invalidCount, isNew, errors.name]);

  // After the contact's card: its group changes, then the end of the save.
  // Group changes that fail leave the save in place and stay pending, in
  // edit mode, with the bottom bar saying which and why.
  const finishSave = useCallback(
    async (
      saved: Contact,
      savedId: string,
      session: number,
      pending: typeof delta,
      inCategories: string[],
      sent: ContactDraft,
    ) => {
      // Staying in edit mode on the saved card: the draft follows it, keeping
      // only what was typed during the save.
      const keepEditing = () => {
        setEditBase(saved);
        dispatch({ type: "REBUILD", draft: rebaseDraft(sent, draftRef.current, saved) });
      };
      if (hasGroupChanges(pending) && !selectedBook) {
        keepEditing();
        setSaveError({ kind: "error", text: t("err_save_unexpected") });
        setSaveStatus("idle");
        return;
      }
      if (hasGroupChanges(pending) && selectedBook) {
        const complete = await saveGroups(saved.uid, pending, inCategories, session);
        if (session !== editSession.current) return;
        if (!complete) {
          keepEditing();
          setSaveStatus("idle");
          return;
        }
      }
      showToast(t("saved"));
      exitEdit(savedId);
    },
    [selectedBook, saveGroups, showToast, t, exitEdit],
  );

  // Runs one save attempt and maps its outcome onto the bottom bar. `put`
  // writes the contact's card and resolves to the saved version, or to null
  // when nothing on it changed. Results that settle after edit mode has
  // ended are dropped.
  const runSave = useCallback(
    async (sent: ContactDraft, put: () => Promise<Contact | null>) => {
      const session = editSession.current;
      const pending = delta;
      const inCategories = categoryAdded;
      setSaveStatus("saving");
      setSaveError(null);
      clearGroupFailures();
      let saved: Contact;
      try {
        saved = (await put()) ?? editBase;
      } catch (err) {
        if (session !== editSession.current) return;
        if (err instanceof DavError && err.code === "CONFLICT" && !isNew) {
          // Still saving: nothing is offered until the card is read again.
          let fetched: Contact;
          try {
            fetched = await refetchCard(editBase.href);
          } catch (readErr) {
            if (session !== editSession.current) return;
            setConflict(null);
            setSaveError(
              isExpired(readErr)
                ? { kind: "expired" }
                : { kind: "error", text: t("conflict_unread") },
            );
            setSaveStatus("idle");
            return;
          }
          if (session !== editSession.current) return;
          const card = cardConflict(editBase, fetched);
          setConflict((open) => ({ card, key: (open?.key ?? 0) + 1 }));
        } else {
          setConflict(null);
          // A 412 on a create means a card already has this UID's href, most
          // likely an earlier attempt whose answer was lost: the list should
          // be reloaded instead.
          setSaveError(
            isExpired(err)
              ? { kind: "expired" }
              : {
                  kind: "error",
                  text:
                    err instanceof DavError && err.code === "CONFLICT"
                      ? t("err_create_exists")
                      : writeErrorText(err, "save", t, locale),
                },
          );
        }
        setSaveStatus("idle");
        return;
      }
      if (session !== editSession.current) return;
      setConflict(null);
      const savedId = contactIdOf(saved);
      // A UID given for a first group changes the contact's route: the page
      // (keyed by href) follows it while the group cards are written.
      if (!isNew && savedId !== routeId) {
        onIdChange?.(savedId);
        router.navigate({
          to: "/contacts/$book/$id",
          params: { book, id: savedId },
          search: { edit: true },
          replace: true,
          ignoreBlocker: true,
        });
      }
      await finishSave(saved, savedId, session, pending, inCategories, sent);
    },
    [
      t,
      isNew,
      delta,
      categoryAdded,
      editBase,
      finishSave,
      router,
      routeId,
      onIdChange,
      locale,
      refetchCard,
      clearGroupFailures,
      book,
    ],
  );

  const applyGroupChanges = useCallback(
    (card: Contact): Contact =>
      applyCardGroupChanges(card, { removed: delta.removed, added: categoryAdded }, cardGroupAdded),
    [delta, categoryAdded, cardGroupAdded],
  );

  // Save — applies the draft to a detached copy: serialise() mutates `raw`
  // in place, so re-parsing keeps the cached contact intact on failure. The
  // card is written only when something on it changed.
  const handleSave = useCallback(async () => {
    // A name still typed joins first, and a group without a format yet holds
    // the save until the question is answered.
    const typed = groupText.trim();
    if (typed !== "" || unresolved.length > 0) {
      const active = document.activeElement;
      setHeldSave({
        from: active instanceof HTMLElement && active !== document.body ? active : null,
      });
      if (typed !== "") {
        setGroupText("");
        setDraftGroups((names) => (names.includes(typed) ? names : [...names, typed]));
      }
      const ask = typed !== "" && needsFormat(typed) ? typed : unresolved[0];
      if (ask !== undefined) setAsking((name) => name ?? ask);
      return;
    }
    const validation = validateDraft(draft, dirty);
    setErrors(validation);
    setInvalidCount(Object.keys(validation).length);
    if (!isValid(validation)) {
      // The first field to correct may be out of sight, far above the bar.
      requestAnimationFrame(() => {
        const field = document.querySelector<HTMLElement>('article [aria-invalid="true"]');
        field?.scrollIntoView?.({ block: "center" });
        field?.focus({ preventScroll: true });
      });
      return;
    }

    await runSave(draft, async () => {
      const categories = editBase.groups;
      const cardChanges =
        isNew ||
        isDirty(dirty) ||
        delta.removed.some((name) => categories.includes(name)) ||
        categoryAdded.length > 0 ||
        (cardGroupAdded && editBase.uid.trim() === "");
      if (!cardChanges) return null;
      const detached = applyGroupChanges(applyDraft(copyOf(editBase), draft));
      if (onCreate !== undefined) return await onCreate(detached);
      return await updateContact.mutateAsync(detached);
    });
  }, [
    groupText,
    unresolved,
    needsFormat,
    setDraftGroups,
    draft,
    dirty,
    delta,
    categoryAdded,
    cardGroupAdded,
    editBase,
    isNew,
    applyGroupChanges,
    updateContact,
    runSave,
    onCreate,
  ]);

  // A refetch can give the group a format, from another client's change. A held
  // save then asks about the next group still waiting, if any.
  useEffect(() => {
    if (asking === null || unresolved.includes(asking)) return;
    const next = unresolved[0];
    if (heldSave !== null && next !== undefined) setAsking(next);
    else closeAnswered();
  }, [asking, unresolved, heldSave, closeAnswered]);

  // Once answered, the save that waited goes on.
  useEffect(() => {
    if (heldSave !== null && asking === null && unresolved.length === 0) {
      setHeldSave(null);
      void handleSave();
    }
  }, [heldSave, asking, unresolved, handleSave]);

  useEditShortcuts({
    edit,
    busy,
    deleting,
    onToggleEdit: handleToggleEdit,
    onEscape: handleEscape,
    onSave: handleSave,
  });

  // Conflict — reload by invalidating the contact query and exiting edit
  const handleConflictReload = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ["contacts"] });
    exitEdit();
  }, [queryClient, exitEdit]);

  // The outcome the user confirmed in the conflict window (ADR 065). Both
  // writing outcomes go on the card read again, with its ETag.
  const handleConflictConfirm = useCallback(
    async (outcome: ConflictOutcome) => {
      if (conflict === null) return;
      if (outcome === "theirs") {
        handleConflictReload();
        return;
      }
      const card = conflict.card;
      await runSave(draft, async () =>
        updateContact.mutateAsync(applyGroupChanges(conflictCard(card, outcome, draft, dirty))),
      );
    },
    [conflict, handleConflictReload, draft, dirty, applyGroupChanges, updateContact, runSave],
  );

  // A group card changed elsewhere (ADR 022, as ADR 013): fetch each failed
  // one again and apply only this contact's change to it; a group card that
  // couldn't be created is tried again.
  const handleGroupOverwrite = useCallback(async () => {
    const session = editSession.current;
    setSaveStatus("saving");
    const complete = await overwriteGroups(editBase.uid, session);
    if (session !== editSession.current) return;
    setSaveStatus("idle");
    // Changes made since the failure are still the user's to save.
    if (complete && !isDirty(dirty)) {
      showToast(t("saved"));
      exitEdit(routeId);
    }
  }, [overwriteGroups, dirty, editBase, showToast, t, exitEdit, routeId]);

  // Delete — a conditional DELETE with the ETag of the version shown when the
  // confirmation opened, so a card changed elsewhere since is never deleted
  // unseen (412). The list stays free meanwhile: the answer may find another
  // page, and then says in a toast which contact it is about.
  const handleDelete = useCallback(
    async (card: Contact) => {
      setManaging(null);
      setSaveStatus("deleting");
      setManageFailure(null);
      try {
        await deleteContact.mutateAsync(card);
      } catch (err) {
        if (stage.current !== "gone") setSaveStatus("idle");
        if (stage.current === "view") {
          setManageFailure(
            err instanceof DavError && err.code === "CONFLICT"
              ? { kind: "conflict", command: "delete" }
              : { kind: "error", text: writeErrorText(err, "delete", t, locale) },
          );
        } else {
          const uncertain =
            err instanceof DavError && (err.code === "NETWORK" || err.code === "TIMEOUT");
          showToast(
            t(uncertain ? "delete_uncertain" : "delete_not_done", { name: nameOf(card, t) }),
          );
        }
        return;
      }
      showToast(t("deleted"));
      if (stage.current === "gone") return;
      editSession.current++;
      router.navigate({
        to: "/contacts/$book",
        params: { book },
        replace: true,
        ignoreBlocker: true,
      });
    },
    [deleteContact, router, showToast, t, locale, book],
  );

  // Move (ADR 021) — the card as the server has it goes to the other book,
  // then leaves this one. After a failure the page stays on the reading view,
  // with the message above the contact. The browser's history can leave the
  // page meanwhile: the answer then goes to a toast, as a delete's does.
  const handleMove = useCallback(
    async (card: Contact, target: DavAddressBook) => {
      if (!selectedBook) return;
      setSaveStatus("moving");
      setManageFailure(null);
      const outcome = await moveContact.mutateAsync({
        contact: card,
        sourceBook: selectedBook,
        targetBook: target,
      });
      const found = stage.current;
      if (found !== "gone") {
        setManaging(null);
        // The page may stay mounted on the moved card (same UID), so it has to
        // leave this move's state behind.
        setSaveStatus("idle");
      }
      if (outcome.kind === "moved") {
        showToast(t("moved_to", { name: bookName(target) }));
        if (found === "gone") return;
        editSession.current++;
        router.navigate({
          to: "/contacts/$book/$id",
          params: { book: bookParam(target), id: contactIdOf(outcome.contact) },
          replace: true,
          ignoreBlocker: true,
        });
        return;
      }
      if (found !== "view") {
        const uncertain =
          outcome.kind === "create_uncertain" ||
          outcome.kind === "in_both" ||
          outcome.kind === "delete_uncertain";
        showToast(t(uncertain ? "move_uncertain" : "move_not_done", { name: nameOf(card, t) }));
        return;
      }

      const fail = (text: string) => setManageFailure({ kind: "error", text });
      switch (outcome.kind) {
        case "stale":
          setManageFailure({ kind: "conflict", command: "move" });
          break;
        case "failed":
          fail(writeErrorText(outcome.error, "move", t, locale));
          break;
        case "exists":
          fail(t("err_move_exists"));
          break;
        case "create_uncertain":
          fail(t("err_move_create_uncertain"));
          break;
        case "delete_refused":
          if (outcome.error.code === "AUTH") fail(t("err_save_auth"));
          else setManageFailure({ kind: "conflict", command: "move" });
          break;
        case "in_both":
          fail(t("err_move_in_both"));
          break;
        case "delete_uncertain":
          fail(t("err_move_delete_uncertain"));
          break;
      }
    },
    [moveContact, selectedBook, router, showToast, t, locale],
  );

  const closeManageFailure = useCallback(() => {
    setManageFailure(null);
    titleRef.current?.focus();
  }, []);

  // After a 412 on a move or a delete: the reading view shows the card as the
  // server has it now, or that it is gone.
  const handleManageReload = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ["contacts"] });
    closeManageFailure();
  }, [queryClient, closeManageFailure]);

  // Export — the card fetched again and saved as the server returned it
  // (ADR 020), under the name the page shows. The menu starts no second one
  // while `exporting`.
  const handleExport = useCallback(async () => {
    setExporting(true);
    try {
      downloadText(await exportCardVcf(auth, contact.href), contactFileName(pageName));
    } catch {
      showToast(t("export_failed"));
    } finally {
      setExporting(false);
    }
  }, [auth, contact.href, pageName, showToast, t]);

  // Copy handler
  const handleCopy = useCallback(
    async (value: string) => {
      try {
        await navigator.clipboard.writeText(value);
        showToast(t("copied"));
      } catch {
        // silent
      }
    },
    [t, showToast],
  );

  // On phones the list is another screen: show it.
  const handleGroup = useCallback(
    (name: string) => {
      setGroupFilter(name);
      if (!isDesktop()) void router.navigate({ to: "/contacts/$book", params: { book } });
    },
    [setGroupFilter, router, book],
  );

  const manageMenu = (size: "sm" | "md") => (
    <ContactManageMenu
      size={size}
      onExport={() => void handleExport()}
      exporting={exporting}
      onMove={
        otherBooks.length > 0 ? () => setManaging({ command: "move", card: contact }) : undefined
      }
      onDelete={() => setManaging({ command: "delete", card: contact })}
      running={busy}
    />
  );

  const canChangePhoto = editBase.photoWritable;
  const showsPhoto =
    draft.photo.kind === "replaced" ||
    (draft.photo.kind === "unchanged" && editBase.photo !== null);

  const showCardDates = usePreferences((state) => state.showCardDates);
  // What a save writes back unseen, from the version edited.
  const unshown = useMemo(
    () => unshownLinesOf(editBase.unshown, { datesShown: showCardDates }),
    [editBase, showCardDates],
  );

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    // In edit mode the page fills the screen, so the bottom bar sits at its foot
    // even when the form is short.
    <article
      aria-labelledby="fiche-title"
      data-mode={edit ? "edit" : "view"}
      className={edit ? "flex min-h-dvh flex-col lg:min-h-full" : undefined}
    >
      {edit ? (
        <MobileTopBar label={isNew ? t("new_contact") : t("edit_label")} />
      ) : (
        <MobileTopBar onEdit={() => startEdit()} editDisabled={busy} manage={manageMenu("sm")} />
      )}
      {/* Takes the focus of a notice that goes away. */}
      <h1 ref={titleRef} id="fiche-title" tabIndex={-1} className="sr-only">
        {pageName}
      </h1>
      <div id="fiche-top" />

      {edit ? (
        <ContactEditor
          contact={editBase}
          isNew={isNew}
          draft={draft}
          dispatch={dispatch}
          errors={errors}
          onBlurValidate={handleBlurValidate}
          groups={
            isNew
              ? null
              : {
                  names: draftGroups,
                  suggestions: groupSuggestions,
                  onChange: changeGroups,
                  value: groupText,
                  onValueChange: setGroupText,
                  joinsOnBlur: (name) => !needsFormat(name),
                  inputRef: groupInputRef,
                }
          }
          photo={{
            canChange: canChangePhoto,
            shown: showsPhoto,
            inputRef: photoInputRef,
            buttonRef: changePhotoRef,
            onFile: (file) => void handlePhotoFile(file),
          }}
          unknownCount={unshown.length}
          onShowUnknown={() => setShowUnshown(true)}
        />
      ) : (
        <ContactView
          contact={contact}
          groups={groups}
          onEdit={startEdit}
          onAdd={(field) => startEdit(`sec-${field}`, field)}
          editDisabled={busy}
          manage={manageMenu("md")}
          notice={
            manageFailure && (
              <ContactManageNotice
                failure={manageFailure}
                onReload={handleManageReload}
                onClose={closeManageFailure}
              />
            )
          }
          onCopy={handleCopy}
          onGroup={handleGroup}
          showDates={showCardDates}
        />
      )}

      {edit && (
        <ContactEditBar
          groupFailures={groupFailures}
          saveError={saveError}
          invalidCount={invalidCount}
          saving={saveStatus === "saving"}
          busy={busy}
          // The browser's history can open the form under a delete or a move.
          deleting={deleting}
          onCancel={handleCancel}
          onSave={() => void handleSave()}
          saveRef={saveRef}
          onReload={handleConflictReload}
          onGroupOverwrite={() => void handleGroupOverwrite()}
        />
      )}

      {conflict && choice && (
        <ConflictDialog
          key={conflict.key}
          conflict={conflict.card}
          choice={choice}
          draft={draft}
          saving={saveStatus === "saving"}
          onBack={() => setConflict(null)}
          onConfirm={(outcome) => void handleConflictConfirm(outcome)}
        />
      )}

      {chosenPhoto && (
        <PhotoCropDialog
          chosen={chosenPhoto}
          returnFocusTo={changePhotoRef}
          onCancel={() => setChosenPhoto(null)}
          onUse={(photo) => {
            dispatch({ type: "SET_PHOTO", value: { kind: "replaced", ...photo } });
            setChosenPhoto(null);
          }}
        />
      )}

      {showUnshown && (
        <UnshownPropertiesDialog lines={unshown} onClose={() => setShowUnshown(false)} />
      )}

      {managing?.command === "delete" && (
        <ConfirmDialog
          title={t("delete_title", { name: pageName })}
          body={t("delete_body")}
          continueLabel={t("cancel")}
          confirmLabel={t("delete_confirm")}
          confirmIcon={<TrashIcon />}
          onContinue={() => setManaging(null)}
          onConfirm={() => void handleDelete(managing.card)}
        />
      )}

      {managing?.command === "move" && (
        <MoveDialog
          name={pageName}
          books={otherBooks}
          running={saveStatus === "moving"}
          spinner={<SpinnerIcon />}
          onCancel={() => setManaging(null)}
          onMove={(target) => void handleMove(managing.card, target)}
        />
      )}

      {asking !== null && (
        <GroupFormatDialog
          // A question moved to the next group starts over: its own preselection and focus.
          key={asking}
          book={selectedBook ? bookName(selectedBook) : ""}
          group={asking}
          question={formatQuestion(groupFormats)}
          onCancel={dismissQuestion}
          onConfirm={answerQuestion}
        />
      )}

      {showDiscard && (
        <ConfirmDialog
          title={t("discard_title")}
          continueLabel={t("discard_continue")}
          confirmLabel={t("discard_abandon")}
          onContinue={closeDiscard}
          onConfirm={discard}
        />
      )}
    </article>
  );
}
