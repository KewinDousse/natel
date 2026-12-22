/**
 * SettingsPage — the account, display preferences (ADR 019), each book's
 * group format (ADR 052), shortcuts and app information, in the detail pane
 * on desktop and as its own screen on phones. One labelled select or
 * switch per preference; a change applies at once, with no save button.
 * Back on phones, or the cross, the gear or Esc on desktop, returns to the list.
 */

import { Link, useNavigate } from "@tanstack/react-router";
import { type ReactNode, useEffect, useState } from "react";
import { useListLink } from "@/hooks/use-list-link";
import { useSignOut } from "@/hooks/use-sign-out";
import { useI18n } from "@/i18n/react";
import { APP_REVISION, APP_VERSION } from "@/lib/app-info";
import type { SortBy } from "@/lib/contact-list";
import { IS_DEMO } from "@/lib/demo";
import type { PhoneFormat } from "@/lib/format-phone";
import type { GroupFormat } from "@/lib/group-format";
import { MAP_APPS, type MapApp } from "@/lib/map-link";
import type { Theme } from "@/lib/theme";
import { bookName } from "@/lib/vcf-file";
import { useAddressBooks } from "@/queries";
import { bookFormatKey, useGroupFormats } from "@/store/group-formats";
import { type AvatarShape, usePreferences } from "@/store/preferences";
import { useAuth } from "@/store/session";
import { SETTINGS_LINK_ID } from "./app-header";
import { GroupFormatDialog } from "./group-format-dialog";
import { InstallApp } from "./install-app";
import { openShortcuts } from "./keyboard-shortcuts";
import { LanguageSelect } from "./language-select";
import { MobileTopBar } from "./mobile-top-bar";
import { buttonClass, FOCUS_RING, fieldClass } from "./ui/button";
import { LogoutIcon, XIcon } from "./ui/icons";
import { NativeSelect } from "./ui/native-select";
import { Switch } from "./ui/switch";
import { UpdateStatus } from "./update-notice";

const SYSTEM = "system";
const AUTO = "auto";
const GUIDE_URL = "https://github.com/KewinDousse/natel/blob/main/docs/user-guide.md";
const BUG_REPORT_URL = "https://github.com/KewinDousse/natel/issues/new/choose";

/** Controls go away with the page: the gear that opened it takes the focus. */
function focusGear() {
  document.getElementById(SETTINGS_LINK_ID)?.focus();
}

export function SettingsPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const list = useListLink();
  const signOut = useSignOut();
  const auth = useAuth();
  const {
    sortBy,
    setSortBy,
    theme,
    setTheme,
    mapApp,
    setMapApp,
    avatarShape,
    setAvatarShape,
    showCardDates,
    setShowCardDates,
    phoneFormat,
    setPhoneFormat,
  } = usePreferences();

  useEffect(() => {
    document.title = t("settings_doc_title");
  }, [t]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const desktop = window.matchMedia?.("(min-width: 64rem)").matches ?? false;
      if (event.key === "Escape" && desktop && !event.defaultPrevented) {
        focusGear();
        void navigate(list);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate, list]);

  return (
    <>
      <MobileTopBar label={t("settings")} />
      <div className="mx-auto w-full max-w-[44rem] px-5 pb-10 pt-6 sm:px-8 lg:px-10 lg:pt-10 xl:px-14">
        <div className="flex items-center justify-between gap-4">
          <h1 className="font-display text-title-sm font-bold leading-none sm:text-page">
            {t("settings")}
          </h1>
          {/* Phones have the top bar's back link. */}
          <Link
            {...list}
            onClick={(event) => {
              const newTab = event.metaKey || event.ctrlKey || event.shiftKey;
              if (!newTab) focusGear();
            }}
            aria-label={t("settings_close")}
            title={t("settings_close")}
            className={buttonClass(
              { variant: "ghost", size: "icon" },
              "-mr-2.5 hidden lg:inline-flex",
            )}
          >
            <XIcon className="size-5" />
          </Link>
        </div>

        <SettingsSection title={t("settings_account")}>
          {auth && (
            <p className="text-base lg:text-body">
              {t("signed_in_as")} <b className="font-semibold">{auth.username}</b>
            </p>
          )}
          {/* Without the provider's sign-out page, the SSO proxy would sign the user straight back in. */}
          {(!auth?.provider || auth.provider.logoutUrl !== null) && (
            <button
              type="button"
              onClick={() => void signOut()}
              className={buttonClass({ variant: "secondary" }, "pl-3")}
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
          <Field id="setting-phone-format" label={t("phone_format")} hint={t("phone_format_hint")}>
            <NativeSelect
              id="setting-phone-format"
              aria-describedby="setting-phone-format-hint"
              value={phoneFormat}
              onChange={(event) => setPhoneFormat(event.target.value as PhoneFormat)}
              className={fieldClass("h-12 lg:h-11")}
            >
              <option value="local">{t("phone_format_local")}</option>
              <option value="international">{t("phone_format_international")}</option>
            </NativeSelect>
          </Field>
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
          <div className="flex items-center">
            <label
              htmlFor="setting-card-dates"
              className="flex min-h-12 flex-1 cursor-pointer items-center pr-6 text-sm font-semibold lg:min-h-11"
            >
              {t("card_dates_setting")}
            </label>
            <Switch id="setting-card-dates" checked={showCardDates} onChange={setShowCardDates} />
          </div>
        </SettingsSection>

        <BookFormats />

        {/* Keys are for a keyboard: from lg, like the rest of the hints. */}
        <SettingsSection title={t("shortcuts_title")} className="hidden lg:block">
          <button
            type="button"
            onClick={openShortcuts}
            className={buttonClass({ variant: "secondary" })}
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
              <a
                href={GUIDE_URL}
                hrefLang="en"
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex min-h-10 items-center rounded-sm font-semibold underline decoration-input underline-offset-2 hover:decoration-foreground ${FOCUS_RING}`}
              >
                {t("help_guide")}
              </a>
            </li>
            <li>
              <a
                href={BUG_REPORT_URL}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex min-h-10 items-center rounded-sm font-semibold underline decoration-input underline-offset-2 hover:decoration-foreground ${FOCUS_RING}`}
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
    <SettingsSection title={t("settings_group_format")}>
      <p className="text-sm text-muted-foreground">{t("settings_group_format_hint")}</p>
      {books.map((one) => {
        const name = bookName(one);
        return (
          <div key={one.href} className="flex items-center justify-between gap-4">
            <span className="min-w-0">
              <span className="block text-sm font-semibold">{name}</span>
              <span className="block text-sm text-muted-foreground">
                {t(`group_format_${formats[bookFormatKey(auth.username, one.href)] ?? "auto"}`)}
              </span>
            </span>
            <button
              type="button"
              aria-label={t("settings_group_format_change_label", { book: name })}
              onClick={() => setEditing(one.href)}
              className={buttonClass({ variant: "secondary" })}
            >
              {t("settings_group_format_change")}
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
      <h2 className="mt-10 mb-4 border-t pt-4 text-sm font-semibold text-muted-foreground">
        {title}
      </h2>
      <div className="space-y-5">{children}</div>
    </section>
  );
}

/** A narrow pane beside the list stacks it like a phone: the column's width decides, not the screen's. */
function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  /** Rendered as `<id>-hint`, for the control's `aria-describedby`. */
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="@container">
      <div className="space-y-1.5 @lg:grid @lg:grid-cols-[minmax(0,1fr)_18rem] @lg:items-start @lg:gap-x-6 @lg:space-y-0">
        <div className="@lg:pt-3">
          <label htmlFor={id} className="block text-sm font-semibold">
            {label}
          </label>
          {hint && (
            <p id={`${id}-hint`} className="mt-1 text-sm text-muted-foreground">
              {hint}
            </p>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}
