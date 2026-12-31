/**
 * ContactList — the directory list pane: the toolbar (count, group filter,
 * sort toggle), the letter sections (contact-row.tsx, or virtual-sections.tsx
 * for a large list) and the A–Z rail (alphabet-rail.tsx). Group, letter, sort
 * and search logic lives in src/lib/contact-list.ts; this file only composes
 * and styles it.
 */

import type { ReactNode } from "react";
import { useEffect, useMemo, useRef } from "react";
import { useArrowNavigation } from "@/hooks/use-arrow-navigation";
import { useHeightVar } from "@/hooks/use-height-var";
import { useOpenRowInView } from "@/hooks/use-open-row-in-view";
import { useI18n } from "@/i18n/react";
import { bookGroups, contactsInGroup, type GroupChoice, NO_GROUP } from "@/lib/contact-groups";
import { buildGroups, railLettersOf, type SortBy } from "@/lib/contact-list";
import { cn } from "@/lib/utils";
import type { Contact } from "@/model/contact";
import { usePreferences } from "@/store/preferences";
import { AlphabetRail } from "./alphabet-rail";
import { GroupSection } from "./contact-row";
import { GroupFilter } from "./group-filter";
import { EmptyBook, ListSkeleton, SignInAgain, StateBox } from "./list-states";
import { buttonClass, FOCUS_RING } from "./ui/button";
import { AlertIcon, RefreshIcon } from "./ui/icons";
import {
  type ContactListHandle,
  LIST_TOOLBAR_ID,
  usePrinting,
  VIRTUAL_ABOVE,
  VirtualSections,
} from "./virtual-sections";

/** Why the book shows no list: still loading, or a load that failed. */
export type ListLoad = { kind: "loading" } | { kind: "failed"; expired: boolean };

type ContactListProps = {
  /** Contacts of the selected book; undefined while the book is loading. */
  contacts: Contact[] | undefined;
  /** Discovery returned zero address books — dedicated state, no crash. */
  noBooks: boolean;
  /** While `contacts` is undefined: loading, or why it failed. */
  load: ListLoad;
  onRetry: () => void;
  onRetryCards?: () => void;
  /** Present once the book can take new contacts, for the empty book's actions. */
  onImport?: (file: File) => void;
  query: string;
  sortBy: SortBy;
  onSortBy: (sortBy: SortBy) => void;
  /** The book's group cards, which the group filter reads with CATEGORIES. */
  groupCards: Contact[];
  /** The group the list is filtered on, NO_GROUP for contacts in none, or null for every contact. */
  groupFilter: GroupChoice | null;
  onGroupFilter: (choice: GroupChoice | null) => void;
  skippedCount?: number;
  retrying?: boolean;
};

export function ContactList({
  contacts,
  noBooks,
  load,
  onRetry,
  onRetryCards,
  onImport,
  query,
  sortBy,
  onSortBy,
  groupCards,
  groupFilter,
  onGroupFilter,
  skippedCount = 0,
  retrying = false,
}: ContactListProps) {
  const { t } = useI18n();
  const { groups: bookGroupList, noGroupCount } = useMemo(
    () => bookGroups(contacts ?? [], groupCards),
    [contacts, groupCards],
  );
  // A group that no longer exists filters nothing, nor does NO_GROUP in a book without groups.
  const activeGroup =
    (groupFilter === NO_GROUP && bookGroupList.length > 0) ||
    bookGroupList.some((group) => group.name === groupFilter)
      ? groupFilter
      : null;
  const listed = useMemo(
    () =>
      activeGroup === null
        ? (contacts ?? [])
        : contactsInGroup(contacts ?? [], groupCards, activeGroup),
    [contacts, groupCards, activeGroup],
  );
  const phoneCountry = usePreferences((state) => state.phoneCountry);
  const groups = useMemo(
    () => buildGroups(listed, sortBy, query, phoneCountry),
    [listed, sortBy, query, phoneCountry],
  );
  const letters = useMemo(() => railLettersOf(contacts ?? [], sortBy), [contacts, sortBy]);
  // A group gone from the book ends the filter, which doesn't come back with it.
  useEffect(() => {
    if (contacts !== undefined && groupFilter !== null && activeGroup === null) {
      onGroupFilter(null);
    }
  }, [contacts, groupFilter, activeGroup, onGroupFilter]);
  const listHandle = useRef<ContactListHandle | null>(null);
  useOpenRowInView(contacts !== undefined, listHandle);
  const shown = groups.reduce((total, group) => total + group.contacts.length, 0);
  const searching = query.trim().length > 0;
  useArrowNavigation(groups);
  const printing = usePrinting();
  const warning = (
    <IncompleteBookWarning
      count={contacts === undefined ? 0 : skippedCount}
      retrying={retrying}
      onRetry={onRetryCards ?? onRetry}
    />
  );

  if (noBooks) {
    return (
      <ListShell warning={warning}>
        <StateBox title={t("no_books")} />
      </ListShell>
    );
  }
  if (contacts === undefined && load.kind === "failed") {
    return (
      <ListShell warning={warning}>
        {load.expired ? (
          <StateBox title={t("session_expired_title")} hint={t("session_expired_body")}>
            <SignInAgain />
          </StateBox>
        ) : (
          <StateBox title={t("load_failed_title")} hint={t("load_failed_body")}>
            <button type="button" onClick={onRetry} className={buttonClass()}>
              <RefreshIcon />
              {t("retry")}
            </button>
          </StateBox>
        )}
      </ListShell>
    );
  }

  // Loading keeps the toolbar and the rail: only the rows wait for the book.
  const loading = contacts === undefined;
  const count = contacts?.length ?? 0;
  // The No group pill already names the filter, so its count stays plain.
  const countLabel = loading
    ? t("loading_contacts")
    : searching
      ? shown === 0
        ? t("results_0")
        : shown === 1
          ? t("results_1")
          : t("results_n", { n: String(shown) })
      : activeGroup === null || activeGroup === NO_GROUP
        ? listed.length === 1
          ? t("count_1")
          : t("count", { n: String(listed.length) })
        : listed.length === 1
          ? t("count_in_group_1", { group: activeGroup })
          : t("count_in_group", { n: String(listed.length), group: activeGroup });

  const showIncompleteBook = count === 0 && skippedCount > 0;
  const showEmptyBook = !searching && count === 0 && !showIncompleteBook;
  const showEmptyGroup = !searching && !showEmptyBook && listed.length === 0;
  const showNoResults = searching && shown === 0;
  // Only a search with something to find in the other groups leads there.
  const foundElsewhere =
    showNoResults &&
    activeGroup !== null &&
    buildGroups(contacts ?? [], sortBy, query, phoneCountry).length > 0;
  const noResultsInGroup =
    activeGroup === NO_GROUP
      ? t("results_0_no_group")
      : t("results_0_in_group", { group: activeGroup ?? "" });
  const rail = (
    <AlphabetRail
      letters={letters}
      present={new Set(groups.map((g) => g.letter))}
      hidden={searching}
    />
  );

  return (
    <ListShell warning={warning} busy={loading}>
      <ListToolbar>
        <p className="mr-auto text-muted-foreground" aria-live="polite">
          <span className="tabular" aria-hidden={foundElsewhere || undefined}>
            {countLabel}
          </span>
          {foundElsewhere && <span className="sr-only">{noResultsInGroup}</span>}
        </p>
        {!loading && bookGroupList.length > 0 && (
          <GroupFilter
            groups={bookGroupList}
            noGroupCount={noGroupCount}
            selected={activeGroup}
            onSelect={onGroupFilter}
          />
        )}
        {/* The sort is a setting too: on phones the toolbar keeps the count and the filter. */}
        <SortToggle sortBy={sortBy} onSortBy={onSortBy} />
      </ListToolbar>

      {loading ? (
        <>
          <ListSkeleton />
          {rail}
        </>
      ) : showIncompleteBook ? null : showEmptyBook ? (
        <EmptyBook onImport={onImport} />
      ) : showEmptyGroup ? (
        <StateBox title={t(activeGroup === NO_GROUP ? "group_none_empty" : "group_empty")} />
      ) : foundElsewhere ? (
        <StateBox title={noResultsInGroup}>
          <button
            type="button"
            onClick={() => {
              onGroupFilter(null);
              // The button goes with the filter.
              document.getElementById("list")?.focus({ preventScroll: true });
            }}
            className={buttonClass()}
          >
            {t("search_all_groups")}
          </button>
        </StateBox>
      ) : showNoResults ? (
        <StateBox title={t("results_0")} hint={t("empty_hint")} />
      ) : (
        <>
          {shown > VIRTUAL_ABOVE && !printing ? (
            <VirtualSections groups={groups} query={query} sortBy={sortBy} handle={listHandle} />
          ) : (
            groups.map((group) => (
              <GroupSection key={group.letter} group={group} query={query} sortBy={sortBy} />
            ))
          )}
          {rail}
        </>
      )}
    </ListShell>
  );
}

/** Its height sets `--list-toolbar-h`, under which the letters stick. */
function ListToolbar({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useHeightVar(ref, "--list-toolbar-h");
  return (
    <div
      ref={ref}
      id={LIST_TOOLBAR_ID}
      className="sticky top-[var(--header-h)] z-10 flex flex-wrap items-center gap-x-3 gap-y-1 bg-background px-2 pb-1 pt-3 text-sm lg:top-0"
    >
      {children}
    </div>
  );
}

function SortToggle({ sortBy, onSortBy }: { sortBy: SortBy; onSortBy: (sortBy: SortBy) => void }) {
  const { t } = useI18n();
  return (
    <fieldset
      aria-label={t("sort_label")}
      className="m-0 hidden items-center gap-1 border-0 p-0 sm:inline-flex"
    >
      <button
        type="button"
        aria-pressed={sortBy === "given"}
        onClick={() => onSortBy("given")}
        className={SORT_PILL}
      >
        {t("sort_given")}
      </button>
      <button
        type="button"
        aria-pressed={sortBy === "family"}
        onClick={() => onSortBy("family")}
        className={SORT_PILL}
      >
        {t("sort_family")}
      </button>
    </fieldset>
  );
}

function IncompleteBookWarning({
  count,
  retrying,
  onRetry,
}: {
  count: number;
  retrying: boolean;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  const hadFocus = useRef(false);
  useEffect(() => {
    if (count === 0 && hadFocus.current) {
      document.getElementById("list")?.focus();
      hadFocus.current = false;
    }
  }, [count]);
  return (
    <div aria-live="polite" data-incomplete-book>
      {count > 0 && (
        <div
          role="status"
          aria-label={t("book_incomplete")}
          className="mx-2 mt-3 rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm"
        >
          <p className="tabular flex gap-2 font-semibold">
            <AlertIcon className="mt-0.5 size-4 text-warning" />
            {t(count === 1 ? "book_skipped_1" : "book_skipped_n", { n: String(count) })}
          </p>
          <p className="mt-1 text-muted-foreground">{t("book_incomplete_body")}</p>
          <button
            type="button"
            aria-disabled={retrying || undefined}
            onFocus={() => {
              hadFocus.current = true;
            }}
            onBlur={() => {
              hadFocus.current = false;
            }}
            onClick={() => {
              if (!retrying) onRetry();
            }}
            className={buttonClass({ variant: "secondary", size: "sm" }, "mt-2")}
          >
            <RefreshIcon />
            {t(retrying ? "syncing" : "retry")}
          </button>
        </div>
      )}
    </div>
  );
}

function ListShell({
  children,
  warning,
  busy = false,
}: {
  children: ReactNode;
  warning: ReactNode;
  busy?: boolean;
}) {
  const { t } = useI18n();
  // From lg the list scrolls itself; its right margin keeps the scrollbar
  // clear of the rail, which sits outside it.
  // The scroll padding lands a row or a letter scrolled to below the toolbar.
  return (
    <nav
      id="list"
      aria-label={t("list_label")}
      aria-busy={busy || undefined}
      tabIndex={-1}
      className="pb-24 pl-2 pr-7 lg:mr-8 lg:h-full lg:scroll-pt-[var(--list-toolbar-h)] lg:overflow-y-auto lg:pb-10 lg:pr-2"
    >
      {warning}
      {children}
    </nav>
  );
}

/** The sort toggle's pills: small to look at, a full row high to tap. */
const SORT_PILL = cn(
  "relative rounded-full px-2 py-0.5 font-medium text-muted-foreground transition-colors after:absolute after:-inset-y-3 after:inset-x-0 after:content-[''] aria-pressed:bg-secondary aria-pressed:text-foreground",
  FOCUS_RING,
);
