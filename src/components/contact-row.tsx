/** The list's letter sections and their rows, with search matches marked. */

import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/i18n/react";
import {
  type ContactGroup,
  contactIdOf,
  digitQueryOf,
  type HighlightSegment,
  hiddenMatchOf,
  isOrgCard,
  isUnnamed,
  namePartsOf,
  orderedNameOf,
  phoneDigitsOf,
  type RowValue,
  type SortBy,
  splitByQuery,
  textMatches,
  trailingValueOf,
} from "@/lib/contact-list";
import { formatPhone } from "@/lib/format-phone";
import { cn } from "@/lib/utils";
import type { Contact } from "@/model/contact";
import { usePreferences } from "@/store/preferences";
import { useBookParam } from "@/store/session";
import { BuildingAvatar, InitialsAvatar, PhotoAvatar } from "./photo-avatar";

export function GroupSection({
  group,
  query,
  sortBy,
}: {
  group: ContactGroup;
  query: string;
  sortBy: SortBy;
}) {
  // The list only has contacts once a book is selected.
  const book = useBookParam();
  if (book === undefined) return null;
  return (
    <SectionFrame letter={group.letter}>
      {/* biome-ignore lint/a11y/noRedundantRoles: DESIGN.md mandates <ul role="list"> */}
      <ul role="list" className="min-w-0">
        {group.contacts.map((contact) => (
          <li key={contact.href}>
            <ContactRow book={book} contact={contact} query={query} sortBy={sortBy} />
          </li>
        ))}
      </ul>
    </SectionFrame>
  );
}

/** A letter section around its list of rows. */
export function SectionFrame({ letter, children }: { letter: string; children: ReactNode }) {
  return (
    <section
      id={`g-${letter}`}
      className="grid scroll-mt-[calc(var(--header-h)+var(--list-toolbar-h)+0.125rem)] grid-cols-[2.75rem_1fr] border-t py-2 sm:grid-cols-[3rem_1fr] lg:scroll-mt-0"
    >
      <h2 className="sticky top-[calc(var(--header-h)+var(--list-toolbar-h))] self-start pl-2 pt-4 font-display text-letter font-bold leading-[0.8] text-brand sm:pt-3.5 lg:top-[calc(var(--list-toolbar-h)+0.5rem)]">
        {letter}
      </h2>
      {children}
    </section>
  );
}

/** A contact's row, inside the `<li>` its list gives it. */
export const ContactRow = memo(ContactRowContent);

function ContactRowContent({
  book,
  contact,
  query,
  sortBy,
}: {
  book: string;
  contact: Contact;
  query: string;
  sortBy: SortBy;
}) {
  const { family, given } = namePartsOf(contact);
  const { lead, rest, display } = orderedNameOf(contact, sortBy);
  const trailing = trailingValueOf(contact);
  const phoneCountry = usePreferences((state) => state.phoneCountry);
  const match = useMemo(
    () => hiddenMatchOf(contact, query, phoneCountry),
    [contact, query, phoneCountry],
  );
  const id = contactIdOf(contact);
  const orgCard = isOrgCard(contact);
  const unnamed = isUnnamed(contact);
  const { t } = useI18n();
  const fullName = unnamed ? t("contact_unnamed") : display;
  const contentRef = useRef<HTMLSpanElement>(null);
  const nameRef = useRef<HTMLSpanElement>(null);
  const valueRef = useRef<HTMLSpanElement>(null);
  const leaderRef = useRef<HTMLSpanElement>(null);
  const [showLeader, setShowLeader] = useState(true);

  useLayoutEffect(() => {
    const content = contentRef.current;
    const name = nameRef.current;
    const value = valueRef.current;
    const leader = leaderRef.current;
    if (!content || !name || !value || !leader || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const gap = Number.parseFloat(getComputedStyle(content).columnGap) || 0;
      const minimum = Number.parseFloat(getComputedStyle(leader).minWidth) || 0;
      // The name keeps its space before the leader gets its minimum width and gaps.
      setShowLeader(
        name.scrollWidth + value.getBoundingClientRect().width + minimum + 2 * gap <=
          content.clientWidth,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    observer.observe(name);
    observer.observe(value);
    return () => observer.disconnect();
  });

  const nameText = unnamed ? (
    <span className="italic text-muted-foreground">{t("contact_unnamed")}</span>
  ) : (
    <>
      <b className="font-semibold">
        <Marked value={lead} query={query} />
      </b>
      {rest && (
        <>
          {" "}
          <span>
            <Marked value={rest} query={query} />
          </span>
        </>
      )}
    </>
  );
  const name = (
    <span ref={nameRef} className="block min-w-0 truncate text-name" title={fullName}>
      {nameText}
    </span>
  );

  return (
    <>
      {/*
        The router's Link marks the active row with aria-current="page" and
        data-status="active"; the selection styles key on data-status, which
        only the active row carries.
      */}
      <Link
        to="/contacts/$book/$id"
        params={{ book, id }}
        data-contact-id={id}
        className={cn(
          "group relative flex min-h-[3.5rem] items-center gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-muted data-[status=active]:bg-selection data-[status=active]:text-selection-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:min-h-[3.25rem] sm:py-0",
          // Taller on phones: the image stays level with the section's letter.
          match && "max-sm:items-start max-sm:py-2",
        )}
      >
        <span
          aria-hidden="true"
          className="absolute top-1/2 left-0 h-5 w-[3px] -translate-y-1/2 rounded-full bg-brand opacity-0 transition-opacity group-data-[status=active]:opacity-100"
        />
        <PhotoAvatar
          contact={contact}
          lazy
          className="size-10 rounded-lg"
          fallback={
            orgCard ? (
              <BuildingAvatar className="size-10 rounded-lg" />
            ) : (
              <InitialsAvatar
                family={family}
                given={given}
                seed={contact.uid || contact.href}
                className="size-10 rounded-lg text-lg"
              />
            )
          }
        />
        <span ref={contentRef} className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-3">
          {match ? (
            <span className="block min-w-0 sm:flex-1">
              {name}
              <span
                className="block truncate text-sm tabular text-muted-foreground"
                title={match.kind === "tel" ? undefined : match.value}
              >
                <MarkedValue value={match} query={query} />
              </span>
            </span>
          ) : (
            name
          )}
          {trailing && !match && (
            <span
              ref={leaderRef}
              hidden={!showLeader}
              className="leader hidden sm:block"
              aria-hidden="true"
            />
          )}
          {trailing && (
            <span
              ref={valueRef}
              className={cn(
                "block truncate text-sm text-muted-foreground sm:shrink-0",
                trailing.kind === "tel" ? "tabular sm:text-foreground" : "sm:max-w-[42%]",
              )}
              title={trailing.kind === "tel" ? undefined : trailing.value}
            >
              <MarkedValue value={trailing} query={query} />
            </span>
          )}
        </span>
      </Link>
    </>
  );
}

/** A number, e-mail or organisation with the search's match marked. */
function MarkedValue({ value: { kind, value }, query }: { value: RowValue; query: string }) {
  if (kind === "tel") return <TelMarked value={value} query={query} />;
  return <MarkedInView value={value} query={query} />;
}

/**
 * Like Marked but for a value that may not fit its line: the text around the
 * first match is cut before the match is. A match across separators ("1234"
 * in "12 34") marks the whole value.
 */
function MarkedInView({ value, query }: { value: string; query: string }) {
  const segments = splitByQuery(value.replace(/\s+/g, " "), query);
  const first = segments.findIndex((segment) => segment.hit);
  const hit = segments[first];
  if (hit === undefined) return textMatches(value, query) ? <mark>{value}</mark> : value;
  return (
    <>
      {/* Read whole: the parts below are separate boxes. */}
      <span className="sr-only">{value}</span>
      <span
        aria-hidden="true"
        dir="auto"
        className="inline-flex max-w-full align-bottom whitespace-pre"
      >
        <CutFirst segments={segments.slice(0, first)} />
        <span className="min-w-0 overflow-hidden text-ellipsis">
          <mark>{hit.text}</mark>
        </span>
        <CutFirst segments={segments.slice(first + 1)} />
      </span>
    </>
  );
}

/**
 * Text beside a match, which gives up its width before the match does. It
 * keeps room for the ellipsis (min-w-5). Up to three letters are about that
 * wide, so they stay whole: cut, they would show no ellipsis.
 */
function CutFirst({ segments }: { segments: HighlightSegment[] }) {
  const length = segments.reduce((sum, { text }) => sum + text.length, 0);
  return (
    <span
      className={length > 3 ? "min-w-5 shrink-[99999] overflow-hidden text-ellipsis" : "shrink-0"}
    >
      <MarkedSegments segments={segments} />
    </span>
  );
}

/** <mark> around every fold-insensitive match inside `value`. */
function Marked({ value, query }: { value: string; query: string }) {
  const segments: HighlightSegment[] = splitByQuery(value, query);
  if (segments.length === 1 && !(segments[0]?.hit ?? false)) return <>{value}</>;
  return <MarkedSegments segments={segments} />;
}

/**
 * Like Marked but for phone numbers: a digit-only query that search matched
 * on this number (its stored or displayed digits) marks the entire formatted
 * value.
 */
function TelMarked({ value, query }: { value: string; query: string }) {
  const phoneFormat = usePreferences((state) => state.phoneFormat);
  const phoneCountry = usePreferences((state) => state.phoneCountry);
  const formatted = useMemo(
    () => formatPhone(value, phoneFormat, phoneCountry),
    [value, phoneFormat, phoneCountry],
  );
  const qDigits = digitQueryOf(query);
  const digitQuery = qDigits !== null;
  // Parsed only while a digit query is typed, and once per number then.
  const digits = useMemo(
    () => (digitQuery ? phoneDigitsOf(value, phoneCountry) : ""),
    [value, digitQuery, phoneCountry],
  );
  const segments = splitByQuery(formatted, query);
  if (segments.length > 1 || (segments[0]?.hit ?? false)) {
    return <MarkedSegments segments={segments} />;
  }
  if (qDigits !== null && digits.includes(qDigits)) {
    return <mark>{formatted}</mark>;
  }
  return <>{formatted}</>;
}

function MarkedSegments({ segments }: { segments: HighlightSegment[] }) {
  let offset = 0;
  return (
    <>
      {segments.map((segment) => {
        const start = offset;
        offset += segment.text.length;
        return segment.hit ? (
          <mark key={start}>{segment.text}</mark>
        ) : (
          <span key={start}>{segment.text}</span>
        );
      })}
    </>
  );
}
