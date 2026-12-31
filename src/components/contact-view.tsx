/**
 * ContactView — the contact page in reading mode (DESIGN.md "Contact page").
 * Laid out for reading, separately from the edit form: only what the card
 * has, or how to add a phone or an e-mail when it has neither, in compact
 * rows, each address as one block. "Modifier", `E` or a section's
 * pencil switch to the form; "Gérer" holds what is done to the whole card.
 */

import { Fragment, type ReactNode } from "react";
import { useI18n } from "@/i18n/react";
import type { TranslationKey } from "@/i18n/setup";
import { appleBuiltInOf } from "@/lib/contact-edit";
import { isWebUrl, valueHref } from "@/lib/contact-links";
import {
  hasValue,
  isOrgCard,
  isUnnamed,
  namePartsOf,
  orderedNameOf,
  primaryNumberOf,
} from "@/lib/contact-list";
import { addressLinesOf } from "@/lib/format-address";
import { ageOf, birthdayCopyText, birthdayDateTime, formatBirthday } from "@/lib/format-birthday";
import { cardDateTime, formatCardDate } from "@/lib/format-card-date";
import { formatPhone } from "@/lib/format-phone";
import { deviceMapApp, mapLinkOf } from "@/lib/map-link";
import { cn } from "@/lib/utils";
import { type CardDate, type Contact, typeValuesOf } from "@/model/contact";
import { usePreferences } from "@/store/preferences";
import {
  AddFieldButton,
  appleLabelText,
  CopyButton,
  SectionEditButton,
  TypeLabel,
} from "./contact-fields";
import { ReadingRow as Row, ReadingSection as Section } from "./contact-reading-fields";
import { BuildingAvatar, InitialsAvatar, PhotoAvatar } from "./photo-avatar";
import { buttonClass, FOCUS_RING } from "./ui/button";
import { MailIcon, MessageIcon, PhoneIcon } from "./ui/icons";
import { PAGE_COLUMN } from "./ui/page-column";

export function ContactView({
  contact,
  groups,
  onEdit,
  onAdd,
  editDisabled,
  manage,
  notice,
  onCopy,
  onGroup,
  showDates,
}: {
  contact: Contact;
  /** The contact's groups, from its card and the book's group cards. */
  groups: string[];
  /** Opens the form, on a section when one is named. */
  onEdit: (section?: string) => void;
  /** Opens the form with an empty phone or e-mail, focused. */
  onAdd: (field: "tel" | "email") => void;
  /** True while a move or a delete runs. */
  editDisabled?: boolean;
  /** The "Gérer" menu, beside "Modifier" on wide screens. */
  manage?: ReactNode;
  /** What stopped a move or a delete, above the contact. */
  notice?: ReactNode;
  onCopy: (value: string) => void;
  /** Filters the list on a group. */
  onGroup: (name: string) => void;
  /** Whether the card's dates show under the sections, as the settings choose. */
  showDates: boolean;
}) {
  const { t, locale } = useI18n();
  const parts = namePartsOf(contact);
  const orgCard = isOrgCard(contact);
  const jobTitle = contact.fields.title;
  const org = contact.organization;
  // A blank line on the card has nothing to read.
  const phones = contact.fields.tel.filter(hasValue);
  const emails = contact.fields.email.filter(hasValue);
  const primary = primaryNumberOf(phones);
  const firstEmail = emails[0];
  const addresses = contact.fields.adr
    .map((address) => ({ address, lines: addressLinesOf(address) }))
    .filter(({ lines }) => lines.length > 0);
  const mapApp = usePreferences((state) => state.mapApp) ?? deviceMapApp(navigator.userAgent);
  const phoneFormat = usePreferences((state) => state.phoneFormat);
  const phoneCountry = usePreferences((state) => state.phoneCountry);
  const birthday = contact.fields.bday;
  const otherDates = contact.otherDates;
  const note = contact.fields.note;
  const nickname = contact.fields.nickname;
  // An organisation's card is already named after it: only its units remain.
  const orgLine = orgCard ? org.slice(contact.fields.org.length).replace(/^,\s*/, "") : org;
  const subtitle = [jobTitle, orgLine].filter((part) => part.length > 0).join(" · ");
  const age = birthday ? ageOf(birthday, new Date()) : null;

  return (
    <div className={cn("@container", PAGE_COLUMN, "pb-16 pt-4 sm:pt-6 lg:pt-10")}>
      {notice}
      <div data-contact-identity className="contact-identity">
        <div className="col-span-2 row-start-1 hidden h-(--commands) items-start gap-2 justify-self-end lg:flex">
          <button
            type="button"
            onClick={() => onEdit()}
            disabled={editDisabled}
            aria-label={t("edit_kbd")}
            className={buttonClass({ variant: "secondary" })}
          >
            {t("edit")}
          </button>
          {manage}
        </div>
        <PhotoAvatar
          contact={contact}
          className={AVATAR_CLASS}
          fallback={
            orgCard ? (
              <BuildingAvatar className={AVATAR_CLASS} />
            ) : (
              <InitialsAvatar
                family={parts.family}
                given={parts.given}
                seed={contact.uid || contact.href}
                className={cn(AVATAR_CLASS, "text-(length:--initials) leading-none")}
              />
            )
          }
        />
        <ContactName contact={contact} unnamed={isUnnamed(contact)} />
        <div className="col-start-2 row-start-3 min-w-0 break-words text-base text-muted-foreground lg:text-body">
          {subtitle && <p className="mt-2">{subtitle}</p>}
          {nickname && (
            <p className={subtitle ? "mt-1" : "mt-2"}>{t("nickname_quoted", { nickname })}</p>
          )}
        </div>
      </div>

      {(primary || firstEmail) && (
        <div className="mt-5 flex flex-wrap gap-2">
          {primary && (
            <a href={valueHref("tel", primary.value)} className={buttonClass({}, "pl-3.5")}>
              <PhoneIcon />
              {t("call")}
            </a>
          )}
          {primary && (
            <a
              href={valueHref("sms", primary.value)}
              className={buttonClass({ variant: "secondary" }, "pl-3.5")}
            >
              <MessageIcon />
              {t("sms")}
            </a>
          )}
          {firstEmail && (
            <a
              href={valueHref("mailto", firstEmail.value)}
              className={buttonClass({ variant: "secondary" }, "pl-3.5")}
            >
              <MailIcon />
              {t("write")}
            </a>
          )}
        </div>
      )}

      <div className="mt-6 space-y-2 xl:space-y-1">
        {phones.length === 0 &&
          emails.length === 0 &&
          ABSENT_FIELDS.map(([field, title, add]) => (
            <Section key={field} id={`sec-${field}`} title={t(title)}>
              <AddFieldButton label={t(add)} onClick={() => onAdd(field)} disabled={editDisabled} />
            </Section>
          ))}
        {phones.length > 0 && (
          <Section
            id="sec-tel"
            title={t(phones.length > 1 ? "s_phones" : "s_phones_1")}
            action={
              <SectionEditButton
                label={t(phones.length > 1 ? "edit_phones" : "edit_phones_1")}
                onClick={() => onEdit("sec-tel")}
                disabled={editDisabled}
              />
            }
          >
            {keyed(phones, fieldKey).map(([key, field]) => (
              <Row
                key={key}
                label={<TypeLabel types={typeValuesOf(field)} label={field.label} />}
                action={<CopyButton label={t("copy_tel")} onCopy={() => onCopy(field.value)} />}
              >
                <a
                  href={valueHref("tel", field.value)}
                  className={cn(
                    "block truncate tabular hover:underline",
                    field === primary ? "text-lg font-semibold sm:text-xl" : "lg:text-body",
                  )}
                >
                  {formatPhone(field.value, phoneFormat, phoneCountry)}
                </a>
              </Row>
            ))}
          </Section>
        )}

        {emails.length > 0 && (
          <Section
            id="sec-email"
            title={t(emails.length > 1 ? "s_emails" : "s_emails_1")}
            action={
              <SectionEditButton
                label={t(emails.length > 1 ? "edit_emails" : "edit_emails_1")}
                onClick={() => onEdit("sec-email")}
                disabled={editDisabled}
              />
            }
          >
            {keyed(emails, fieldKey).map(([key, field]) => (
              <Row
                key={key}
                label={<TypeLabel types={typeValuesOf(field)} label={field.label} />}
                action={<CopyButton label={t("copy_email")} onCopy={() => onCopy(field.value)} />}
              >
                <a
                  href={valueHref("mailto", field.value)}
                  className="block break-words hover:underline lg:text-body"
                >
                  {field.value}
                </a>
              </Row>
            ))}
          </Section>
        )}

        {addresses.length > 0 && (
          <Section
            id="sec-adr"
            title={t(addresses.length > 1 ? "s_addresses" : "s_address")}
            action={
              <SectionEditButton
                label={t(addresses.length > 1 ? "edit_addresses" : "edit_address")}
                onClick={() => onEdit("sec-adr")}
                disabled={editDisabled}
              />
            }
          >
            {keyed(addresses, ({ lines }) => lines.join("\n")).map(([key, { address, lines }]) => {
              const map = mapLinkOf(address, mapApp);
              return (
                <Row
                  key={key}
                  label={<TypeLabel types={address.type} label={address.label} />}
                  action={
                    <CopyButton label={t("copy_adr")} onCopy={() => onCopy(lines.join(", "))} />
                  }
                >
                  {map === null ? (
                    <AddressBlock lines={lines} />
                  ) : (
                    <a
                      href={map.href}
                      target={map.newTab ? "_blank" : undefined}
                      rel={map.newTab ? "noopener noreferrer" : undefined}
                      aria-label={t("adr_map", { address: lines.join(", ") })}
                      className="block hover:underline"
                    >
                      <AddressBlock lines={lines} />
                    </a>
                  )}
                </Row>
              );
            })}
          </Section>
        )}

        {contact.fields.url.length > 0 && (
          <Section
            id="sec-url"
            title={t("s_url")}
            action={
              <SectionEditButton
                label={t("edit_url")}
                onClick={() => onEdit("sec-url")}
                disabled={editDisabled}
              />
            }
          >
            <Row
              label={
                contact.fields.urlField?.label === undefined ? undefined : (
                  <TypeLabel
                    types={typeValuesOf(contact.fields.urlField)}
                    label={contact.fields.urlField.label}
                  />
                )
              }
            >
              {/* Another scheme could open a local application. */}
              {isWebUrl(contact.fields.url) ? (
                <a
                  href={contact.fields.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block break-words hover:underline lg:text-body"
                >
                  {contact.fields.url}
                </a>
              ) : (
                <span className="block break-words lg:text-body">{contact.fields.url}</span>
              )}
            </Row>
          </Section>
        )}
        <div
          className={cn(
            "space-y-2 xl:space-y-1",
            (birthday || otherDates.length > 0 || groups.length > 0 || note.length > 0) &&
              "xl:mt-6 xl:border-t xl:pt-3",
          )}
        >
          {birthday && birthday.source.length > 0 && (
            <Section
              id="sec-bday"
              title={t("s_bday")}
              action={
                <SectionEditButton
                  label={t("edit_bday")}
                  onClick={() => onEdit("sec-bday")}
                  disabled={editDisabled}
                />
              }
            >
              <Row
                action={
                  <CopyButton
                    label={t("copy_bday")}
                    onCopy={() => onCopy(birthdayCopyText(birthday))}
                  />
                }
              >
                <span className="lg:text-body">
                  <time dateTime={birthdayDateTime(birthday)}>
                    {formatBirthday(birthday, locale)}
                  </time>
                  {age !== null && (
                    <span className="text-muted-foreground">
                      {"\u00a0· "}
                      {t(age === 1 ? "age_1" : "age", { n: String(age) })}
                    </span>
                  )}
                </span>
              </Row>
            </Section>
          )}

          {keyed(otherDates, ({ label, source }) => `${label}\u0000${source}`).map(
            ([key, date]) => (
              <Section key={key} title={dateTitle(date.label, t)}>
                <Row
                  action={
                    <CopyButton
                      label={t("copy_bday")}
                      onCopy={() => onCopy(birthdayCopyText(date))}
                    />
                  }
                >
                  <time
                    dateTime={birthdayDateTime(date)}
                    className="block break-words lg:text-body"
                  >
                    {formatBirthday(date, locale)}
                  </time>
                </Row>
              </Section>
            ),
          )}

          {groups.length > 0 && (
            <Section title={t("s_groups")}>
              <ul className="flex flex-wrap gap-2 py-1.5">
                {groups.map((group) => (
                  <li key={group}>
                    <button
                      type="button"
                      aria-label={t("group_show", { name: group })}
                      onClick={() => onGroup(group)}
                      // The chip stays 32px high; its target reaches 40px.
                      className={cn(
                        "relative inline-flex h-8 min-w-10 items-center justify-center rounded-md bg-secondary px-3 text-sm text-secondary-foreground underline-offset-2 after:absolute after:inset-x-0 after:-inset-y-1 after:content-[''] hover:underline",
                        FOCUS_RING,
                      )}
                    >
                      {group}
                    </button>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {note.length > 0 && (
            <Section
              id="sec-note"
              title={t("s_note")}
              action={
                <SectionEditButton
                  label={t("edit_note")}
                  onClick={() => onEdit("sec-note")}
                  disabled={editDisabled}
                />
              }
            >
              <Row>
                <p className="whitespace-pre-wrap break-words leading-relaxed lg:text-body">
                  {note}
                </p>
              </Row>
            </Section>
          )}
        </div>
      </div>

      {showDates && <CardDates created={contact.created} revised={contact.revision} />}
    </div>
  );
}

/** When the card was created and last changed, as the card records them. */
function CardDates({ created, revised }: { created: CardDate | null; revised: CardDate | null }) {
  const { t, locale } = useI18n();
  const dates = [
    { key: "card_created", value: created },
    { key: "card_revised", value: revised },
  ] as const;
  const shown = dates.flatMap(({ key, value }) => (value === null ? [] : [{ key, value }]));
  if (shown.length === 0) return null;
  return (
    <p data-card-dates className="mt-8 text-sm text-muted-foreground tabular">
      {shown.map(({ key, value }, index) => (
        <Fragment key={key}>
          {index > 0 && " · "}
          <span className="whitespace-nowrap">
            {t(key)} <time dateTime={cardDateTime(value)}>{formatCardDate(value, locale)}</time>
          </span>
        </Fragment>
      ))}
    </p>
  );
}

/** A date's label as a title: "Other", Apple's or for lack of a label, wouldn't say of what. */
function dateTitle(label: string | undefined, t: (key: TranslationKey) => string): string {
  return label === undefined || appleBuiltInOf(label)?.toLowerCase() === "other"
    ? t("s_other_date")
    : appleLabelText(label, t);
}

/** Each item with a key of its own, even when two items are the same. */
function keyed<T>(items: readonly T[], keyOf: (item: T) => string): [string, T][] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const base = keyOf(item);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return [count === 0 ? base : `${base}\u0000${count}`, item];
  });
}

function fieldKey(field: { value: string; params?: unknown }): string {
  return `${field.value}\u0000${JSON.stringify(field.params ?? {})}`;
}

function AddressBlock({ lines }: { lines: string[] }) {
  return (
    <address className="not-italic leading-snug lg:text-body">
      {keyed(lines, (line) => line).map(([key, line], index) => (
        <span key={key} className="block break-words">
          {index > 0 && " "}
          {line}
        </span>
      ))}
    </address>
  );
}

const ABSENT_FIELDS = [
  ["tel", "s_phones_1", "add_phone"],
  ["email", "s_emails_1", "add_email"],
] as const;

const AVATAR_CLASS =
  "col-start-1 row-start-2 my-[calc(var(--photo)/-2)] size-(--photo) self-center rounded-xl";

const NAME_CLASS =
  "col-start-2 row-start-2 min-w-0 break-words text-3xl font-bold leading-tight tracking-tight text-balance sm:text-4xl";

/** The contact's name, large, in the text face, in the order the list sorts by. */
function ContactName({ contact, unnamed }: { contact: Contact; unnamed: boolean }) {
  const { t } = useI18n();
  const sortBy = usePreferences((state) => state.sortBy);
  const { family, given, display } = namePartsOf(contact);

  if (unnamed) {
    return (
      <p aria-hidden="true" className={cn(NAME_CLASS, "italic text-muted-foreground")}>
        {t("contact_unnamed")}
      </p>
    );
  }
  return (
    <p aria-hidden="true" className={NAME_CLASS}>
      {family && given ? orderedNameOf(contact, sortBy).display : display || contact.fields.org}
    </p>
  );
}
