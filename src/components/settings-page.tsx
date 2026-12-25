/**
 * SettingsPage — the account, display preferences (ADR 019), each book's
 * group format (ADR 052), shortcuts and app information, in the detail pane
 * on desktop and as its own screen on phones. One labelled select or
 * checkbox per preference; a change applies at once, with no save button.
 * Back, or Esc on desktop, returns to the list.
 */

import { Link, useNavigate } from "@tanstack/react-router";
import type { CountryCode } from "libphonenumber-js";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { useSignOut } from "@/hooks/use-sign-out";
import { useI18n } from "@/i18n/react";
import { APP_REVISION, APP_VERSION } from "@/lib/app-info";
import type { SortBy } from "@/lib/contact-list";
import { IS_DEMO } from "@/lib/demo";
import { formatPhone, type PhoneFormat } from "@/lib/format-phone";
import type { GroupFormat } from "@/lib/group-format";
import { MAP_APPS, type MapApp } from "@/lib/map-link";
import type { Theme } from "@/lib/theme";
import { bookName } from "@/lib/vcf-file";
import { useAddressBooks } from "@/queries";
import { bookFormatKey, useGroupFormats } from "@/store/group-formats";
import {
  type AvatarShape,
  type LabelPosition,
  PHONE_COUNTRIES,
  usePreferences,
} from "@/store/preferences";
import { useAuth, useBookParam } from "@/store/session";
import { ReadingRow, ReadingSection } from "./contact-reading-fields";
import { GroupFormatDialog } from "./group-format-dialog";
import { InstallApp } from "./install-app";
import { openShortcuts } from "./keyboard-shortcuts";
import { LanguageSelect } from "./language-select";
import { MobileTopBar } from "./mobile-top-bar";
import { buttonClass, FOCUS_RING, fieldClass } from "./ui/button";
import { LogoutIcon } from "./ui/icons";
import { NativeSelect } from "./ui/native-select";
import { UpdateStatus } from "./update-notice";

const SYSTEM = "system";
const AUTO = "auto";
const PREVIEW_PHONE = "+41 79 000 00 01";
const BUG_REPORT_URL = "https://github.com/KewinDousse/natel/issues/new/choose";

export function SettingsPage() {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const book = useBookParam();
  const signOut = useSignOut();
  const auth = useAuth();
  const {
    sortBy,
    setSortBy,
    theme,
    setTheme,
    mapApp,
    setMapApp,
    labelPosition,
    setLabelPosition,
    avatarShape,
    setAvatarShape,
    showCardDates,
    setShowCardDates,
    phoneFormat,
    setPhoneFormat,
    phoneDefaultCountry,
    setPhoneDefaultCountry,
  } = usePreferences();
  const countryOptions = useMemo(() => {
    const names = new Intl.DisplayNames([locale], { type: "region" });
    return PHONE_COUNTRIES.map((code) => ({ code, name: names.of(code) ?? code })).sort((a, b) =>
      a.name.localeCompare(b.name, locale),
    );
  }, [locale]);

  useEffect(() => {
    document.title = t("settings_doc_title");
  }, [t]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const desktop = window.matchMedia?.("(min-width: 64rem)").matches ?? false;
      if (event.key === "Escape" && desktop && !event.defaultPrevented) {
        void navigate(book ? { to: "/contacts/$book", params: { book } } : { to: "/contacts" });
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate, book]);

  return (
    <>
      <MobileTopBar label={t("settings")} />
      <div className="mx-auto w-full max-w-[44rem] px-5 pb-10 pt-6 sm:px-8 lg:px-10 lg:pt-10 xl:px-14">
        <h1 className="font-display text-title-sm font-bold leading-none sm:text-title lg:text-person">
          {t("settings")}
        </h1>

        <SettingsSection title={t("settings_account")}>
          {auth && (
            <p className="text-base lg:text-body">
              {t("signed_in_as")} <b className="font-bold">{auth.username}</b>
            </p>
          )}
          {/* Without the provider's sign-out page, the SSO proxy would sign the user straight back in. */}
          {(!auth?.provider || auth.provider.logoutUrl !== null) && (
            <button
              type="button"
              onClick={() => void signOut()}
              className={buttonClass({ variant: "outline" }, "pl-3")}
            >
              <LogoutIcon className="size-4" />
              {t("logout")}
            </button>
          )}
        </SettingsSection>

        <SettingsSection title={t("settings_display")}>
          <Field id="setting-language" label={t("lang_label")}>
            <LanguageSelect id="setting-language" className={fieldClass("h-12 lg:h-11")} />
          </Field>
          <Field id="setting-theme" label={t("theme_label")}>
            <NativeSelect
              id="setting-theme"
              value={theme ?? SYSTEM}
              onChange={(event) => {
                const value = event.target.value;
                setTheme(value === SYSTEM ? null : (value as Theme));
              }}
              className={fieldClass("h-12 lg:h-11")}
            >
              <option value={SYSTEM}>{t("theme_system")}</option>
              <option value="light">{t("theme_light")}</option>
              <option value="dark">{t("theme_dark")}</option>
            </NativeSelect>
          </Field>
        </SettingsSection>
        <SettingsSection title={t("settings_contact")}>
          <Field id="setting-sort" label={t("name_first")}>
            <NativeSelect
              id="setting-sort"
              value={sortBy}
              onChange={(event) => setSortBy(event.target.value as SortBy)}
              className={fieldClass("h-12 lg:h-11")}
            >
              <option value="given">{t("sort_given")}</option>
              <option value="family">{t("sort_family")}</option>
            </NativeSelect>
          </Field>
          <Field id="setting-avatar-shape" label={t("avatar_shape")}>
            <NativeSelect
              id="setting-avatar-shape"
              value={avatarShape}
              onChange={(event) => setAvatarShape(event.target.value as AvatarShape)}
              className={fieldClass("h-12 lg:h-11")}
            >
              <option value="round">{t("avatar_shape_round")}</option>
              <option value="square">{t("avatar_shape_square")}</option>
            </NativeSelect>
          </Field>
        </SettingsSection>
        <SettingsSection title={t("settings_contact_details")}>
          <Field id="setting-phone-format" label={t("phone_format")}>
            <NativeSelect
              id="setting-phone-format"
              aria-describedby="phone-format-hint"
              value={phoneFormat}
              onChange={(event) => setPhoneFormat(event.target.value as PhoneFormat)}
              className={fieldClass("h-12 lg:h-11")}
            >
              <option value="raw">{t("phone_format_raw")}</option>
              <option value="local">{t("phone_format_local")}</option>
              <option value="international">{t("phone_format_international")}</option>
            </NativeSelect>
            <p id="phone-format-hint" className="text-sm text-muted-foreground">
              {t("phone_format_hint")}
            </p>
          </Field>
          <Field id="setting-phone-country" label={t("phone_default_country")}>
            <NativeSelect
              id="setting-phone-country"
              aria-describedby="phone-country-hint"
              value={phoneDefaultCountry ?? ""}
              onChange={(event) =>
                setPhoneDefaultCountry(
                  event.target.value === "" ? null : (event.target.value as CountryCode),
                )
              }
              className={fieldClass("h-12 lg:h-11")}
            >
              <option value="">{t("phone_default_country_none")}</option>
              {countryOptions.map(({ code, name }) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </NativeSelect>
            <p id="phone-country-hint" className="text-sm text-muted-foreground">
              {t("phone_default_country_hint")}
            </p>
          </Field>
          <Field id="setting-label-position" label={t("label_position")}>
            <NativeSelect
              id="setting-label-position"
              aria-describedby="label-position-hint"
              value={labelPosition}
              onChange={(event) => setLabelPosition(event.target.value as LabelPosition)}
              className={fieldClass("h-12 lg:h-11")}
            >
              <option value="auto">{t("label_position_auto")}</option>
              <option value="left">{t("label_position_left")}</option>
              <option value="above">{t("label_position_above")}</option>
            </NativeSelect>
            <p id="label-position-hint" className="text-sm text-muted-foreground">
              {t("label_position_hint")}
            </p>
          </Field>
          <figure
            aria-label={t("settings_preview")}
            className="rounded-lg border bg-background p-4"
          >
            <figcaption className="mb-3 text-sm text-muted-foreground">
              {t("settings_preview")}
            </figcaption>
            <ReadingSection title={t("s_phones_1")} heading="h3">
              <ReadingRow label={t("t_cell")}>
                <span className="tabular font-bold">
                  {formatPhone(PREVIEW_PHONE, phoneFormat, phoneDefaultCountry)}
                </span>
              </ReadingRow>
            </ReadingSection>
          </figure>
          <Field id="setting-map" label={t("map_label")}>
            <NativeSelect
              id="setting-map"
              value={mapApp ?? AUTO}
              onChange={(event) => {
                const value = event.target.value;
                setMapApp(value === AUTO ? null : (value as MapApp));
              }}
              className={fieldClass("h-12 lg:h-11")}
            >
              <option value={AUTO}>{t("map_auto")}</option>
              {MAP_APPS.map((app) => (
                <option key={app} value={app}>
                  {t(`map_${app}`)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <label className="flex min-h-12 cursor-pointer items-center gap-3 text-sm font-bold lg:min-h-11">
            <input
              type="checkbox"
              checked={showCardDates}
              onChange={(event) => setShowCardDates(event.target.checked)}
              className={`size-4 shrink-0 accent-primary ${FOCUS_RING}`}
            />
            {t("card_dates_setting")}
          </label>
        </SettingsSection>

        <BookFormats />

        {/* Keys are for a keyboard: from lg, like the rest of the hints. */}
        <SettingsSection title={t("shortcuts_title")} className="hidden lg:block">
          <button
            type="button"
            onClick={openShortcuts}
            className={buttonClass({ variant: "outline" })}
          >
            {t("shortcuts_show")}
          </button>
        </SettingsSection>

        <SettingsSection title={t("settings_about")}>
          <p className="text-sm text-muted-foreground">
            {t("app_version", { version: APP_VERSION })}
            {APP_REVISION && (
              <>
                {" "}
                <span className="break-all">({APP_REVISION})</span>
              </>
            )}
          </p>
          {!IS_DEMO && <UpdateStatus />}
          <ul className="space-y-3 text-sm">
            <li>
              <Link
                to="/settings/help"
                className={`inline-flex min-h-10 items-center rounded-sm font-bold underline decoration-leader underline-offset-2 hover:decoration-foreground ${FOCUS_RING}`}
              >
                {t("help_guide")}
              </Link>
            </li>
            <li>
              <a
                href={BUG_REPORT_URL}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex min-h-10 items-center rounded-sm font-bold underline decoration-leader underline-offset-2 hover:decoration-foreground ${FOCUS_RING}`}
              >
                {t("help_bug")}
              </a>
            </li>
          </ul>
          <InstallApp />
        </SettingsSection>
      </div>
    </>
  );
}

/** Each book's group format (DESIGN.md "Group format setting"). */
function BookFormats() {
  const { t } = useI18n();
  const auth = useAuth();
  const { data: books = [] } = useAddressBooks(auth ?? undefined);
  const formats = useGroupFormats((state) => state.formats);
  const setFormat = useGroupFormats((state) => state.setFormat);
  const [editing, setEditing] = useState<string | null>(null);
  if (auth === null || books.length === 0) return null;
  const book = books.find((one) => one.href === editing);
  return (
    <SettingsSection title={t("settings_books")}>
      <p className="text-sm text-muted-foreground">{t("settings_books_hint")}</p>
      {books.map((one) => {
        const name = bookName(one);
        return (
          <div key={one.href} className="flex items-center justify-between gap-4">
            <span className="min-w-0">
              <span className="block text-sm font-bold">{name}</span>
              <span className="block text-sm text-muted-foreground">
                {t(`group_format_${formats[bookFormatKey(auth.username, one.href)] ?? "auto"}`)}
              </span>
            </span>
            <button
              type="button"
              aria-label={t("settings_books_edit", { book: name })}
              onClick={() => setEditing(one.href)}
              className={buttonClass({ variant: "outline" })}
            >
              {t("edit")}
            </button>
          </div>
        );
      })}
      {book && (
        <GroupFormatDialog
          book={bookName(book)}
          current={formats[bookFormatKey(auth.username, book.href)] ?? null}
          onCancel={() => setEditing(null)}
          onConfirm={(format: GroupFormat | null) => {
            setFormat(bookFormatKey(auth.username, book.href), format);
            setEditing(null);
          }}
        />
      )}
    </SettingsSection>
  );
}

function SettingsSection({
  title,
  className,
  children,
}: {
  title: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={className}>
      <h2 className="mt-10 mb-4 border-t pt-4 text-sm font-bold text-muted-foreground">{title}</h2>
      <div className="space-y-5">{children}</div>
    </section>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5 sm:grid sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)] sm:items-center sm:gap-x-6 sm:space-y-0 [&>p]:sm:col-start-2">
      <label htmlFor={id} className="block text-sm font-bold">
        {label}
      </label>
      {children}
    </div>
  );
}
