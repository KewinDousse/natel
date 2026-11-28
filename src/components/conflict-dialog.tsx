/**
 * The edit conflict window (DESIGN.md "ETag conflict (412)", ADR 065): the
 * user picks what to keep, sees each changed field's two versions with the
 * one kept checked, then confirms. Nothing is written before that.
 */

import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useI18n } from "@/i18n/react";
import type { TranslationKey } from "@/i18n/setup";
import {
  addressKindOf,
  birthdayErrors,
  type CardConflict,
  type ConflictChoice,
  type ConflictFieldName,
  type ConflictOutcome,
  type ContactDraft,
  type DraftAddress,
  fromDraftBirthday,
  keptSide,
  replacedUnseen,
} from "@/lib/contact-edit";
import { addressLinesOf } from "@/lib/format-address";
import { formatBirthday } from "@/lib/format-birthday";
import type { Contact } from "@/model/contact";
import { type Photo, photoOf } from "@/vcard";
import { kindText } from "./contact-fields";
import { buttonClass } from "./ui/button";
import { Dialog, DialogTitle } from "./ui/dialog";
import { CheckIcon, SpinnerIcon, XIcon } from "./ui/icons";

const OUTCOMES: ConflictOutcome[] = ["merge", "mine", "theirs"];

/** The name's parts, and the website and its type, have a row each, as the merge writes them apart. */
const FIELD_TITLES: Record<ConflictFieldName, TranslationKey> = {
  given: "label_given",
  family: "label_family",
  org: "label_org",
  title: "label_title",
  tel: "s_phones",
  email: "s_emails",
  adr: "s_addresses",
  bday: "s_bday",
  url: "s_url",
  urlType: "label_url_type",
  nickname: "s_nickname",
  photo: "conflict_photo",
  note: "s_note",
};

export function ConflictDialog({
  conflict,
  choice,
  draft,
  saving,
  onBack,
  onConfirm,
}: {
  conflict: CardConflict;
  choice: ConflictChoice;
  draft: ContactDraft;
  /** A writing outcome is on its way: nothing can be chosen again. */
  saving: boolean;
  onBack: () => void;
  onConfirm: (outcome: ConflictOutcome) => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const titleId = useId();
  const legendId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const checkedRef = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<ConflictOutcome>(choice.initial);

  useEffect(() => {
    checkedRef.current?.focus();
  }, []);

  // While the outcome is written every control is disabled; the panel keeps the focus.
  useEffect(() => {
    if (saving) panelRef.current?.focus();
  }, [saving]);
  const keepFocus = (event: KeyboardEvent) => {
    if (saving && event.key === "Tab") event.preventDefault();
  };

  const refusal: Partial<Record<ConflictOutcome, string>> = {
    merge: t("conflict_merge_refused", {
      sections: choice.lists.map((list) => t(FIELD_TITLES[list])).join(", "),
    }),
    mine: t("conflict_mine_refused"),
  };
  // Photos are compared as base64, too heavy to redo on each choice.
  const rows = useMemo(
    () =>
      choice.rows.flatMap((row) => {
        const mine =
          row.field === "photo"
            ? photoLines(minePhoto(draft, conflict.base))
            : valueLines(row.field, draft, conflict.base, i18n, !row.edited);
        const theirs =
          row.field === "photo"
            ? photoLines(photoOf(conflict.fetched))
            : valueLines(row.field, conflict.theirs, conflict.fetched, i18n, true);
        if (sameKey(mine) !== sameKey(theirs)) return [{ ...row, mine, theirs }];
        // A list, photo or website label that changed elsewhere but reads the same still gets replaced.
        if (!replacedUnseen(row.field, conflict)) return [];
        return [{ ...row, mine, theirs: [...theirs, i18n.t("conflict_details")] }];
      }),
    [choice.rows, conflict, draft, i18n],
  );

  return (
    <Dialog
      titleId={titleId}
      describedBy={legendId}
      panelRef={panelRef}
      onDismiss={saving ? undefined : onBack}
      busy={saving}
      onKeyDown={keepFocus}
      className="relative sm:max-w-lg"
    >
      <button
        type="button"
        onClick={onBack}
        disabled={saving}
        aria-label={t("close")}
        className={buttonClass({ variant: "ghost", size: "icon-sm" }, "absolute top-4 right-4")}
      >
        <XIcon />
      </button>
      <div className="pr-10">
        <DialogTitle id={titleId}>{t("conflict_dialog_title")}</DialogTitle>
      </div>
      <fieldset className="mt-4 grid min-w-0 gap-2 border-0 p-0" disabled={saving}>
        <legend id={legendId} className="mb-2 text-sm text-muted-foreground">
          {t("conflict_legend")}
        </legend>
        {OUTCOMES.map((outcome) => {
          const offered = choice.offered[outcome];
          return (
            <label
              key={outcome}
              className={`grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-2.5 gap-y-0.5 rounded-[10px] border px-3 py-2.5 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-foreground ${
                chosen === outcome ? "border-foreground bg-accent" : "border-border"
              } ${offered ? "cursor-pointer" : "text-muted-foreground"}`}
            >
              <input
                ref={outcome === choice.initial ? checkedRef : undefined}
                type="radio"
                name="conflict-outcome"
                value={outcome}
                checked={chosen === outcome}
                disabled={!offered}
                onChange={() => setChosen(outcome)}
                className="mt-[3px] size-[18px] accent-primary focus:outline-none"
              />
              <span className="font-bold">{t(`conflict_${outcome}`)}</span>
              <span className="col-start-2 text-sm text-muted-foreground">
                {offered ? t(`conflict_${outcome}_hint`) : refusal[outcome]}
              </span>
            </label>
          );
        })}
      </fieldset>

      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">{t("conflict_same")}</p>
      ) : (
        <div className="mt-4 text-sm">
          <div aria-hidden className={`${ROW} pb-2 text-xs text-muted-foreground`}>
            <span className="max-sm:hidden" />
            <span>{t("conflict_mine_column")}</span>
            <span>{t("conflict_theirs_column")}</span>
          </div>
          <dl>
            {rows.map((row) => {
              const kept = keptSide(row, chosen, choice, conflict, draft);
              return (
                <div key={row.field} className={`${ROW} border-t border-border py-2`}>
                  <dt className="font-medium max-sm:col-span-2">{t(FIELD_TITLES[row.field])}</dt>
                  <ConflictValue
                    side={t("conflict_mine_column")}
                    lines={row.mine}
                    kept={kept === "mine"}
                  />
                  <ConflictValue
                    side={t("conflict_theirs_column")}
                    lines={row.theirs}
                    kept={kept === "theirs"}
                  />
                </div>
              );
            })}
          </dl>
        </div>
      )}

      {/* The confirmation sits on top on phones, as drawn in DESIGN.md. */}
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={onBack}
          disabled={saving}
          className={buttonClass({ variant: "ghost", size: "lg" }, "text-foreground")}
        >
          {t("conflict_back")}
        </button>
        <button
          type="button"
          onClick={() => onConfirm(chosen)}
          disabled={saving}
          className={buttonClass({ size: "lg" })}
        >
          {saving && <SpinnerIcon />}
          {t(`conflict_save_${chosen}`)}
        </button>
      </div>
    </Dialog>
  );
}

/** A row of the values: the field above its two versions on phones, beside them from `sm`. */
const ROW =
  "grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-3 gap-y-1 sm:grid-cols-[7.5rem_minmax(0,1fr)_minmax(0,1fr)]";

/** One line of a value: text, or a photo's image. */
type Line = string | { photo: Photo };

function sameKey(lines: Line[]): string {
  return JSON.stringify(lines);
}

function ConflictValue({ side, lines, kept }: { side: string; lines: Line[]; kept: boolean }) {
  const { t } = useI18n();
  let content: ReactNode;
  if (lines.length === 0) content = <span className="italic">{t("conflict_empty")}</span>;
  else {
    content = lines.map((line, index) =>
      typeof line === "string" ? (
        // biome-ignore lint/suspicious/noArrayIndexKey: two phones can read alike, and lines never reorder.
        <span key={index} className="block">
          {line}
        </span>
      ) : (
        <img
          key="photo"
          src={`data:${line.photo.mediaType};base64,${line.photo.base64}`}
          alt={t("conflict_photo")}
          className={`size-10 rounded-full object-cover ${kept ? "" : "opacity-50"}`}
        />
      ),
    );
  }
  return (
    <dd
      className={`flex min-w-0 gap-1 break-words ${
        kept ? "font-bold text-foreground" : "pl-5 text-muted-foreground line-through"
      }`}
    >
      {kept && <CheckIcon className="mt-0.5 size-4 shrink-0" />}
      <span className="min-w-0">
        <span className="sr-only">{t("conflict_side", { side })} </span>
        {content}
        {kept && <span className="sr-only"> {t("conflict_kept")}</span>}
      </span>
    </dd>
  );
}

/** The photo the user's version has: the one chosen in the form, else the version edited's. */
function minePhoto(draft: ContactDraft, base: Contact): Photo | null {
  if (draft.photo.kind === "replaced") {
    return { mediaType: draft.photo.mediaType, base64: draft.photo.base64 };
  }
  return draft.photo.kind === "removed" ? null : photoOf(base);
}

function photoLines(photo: Photo | null): Line[] {
  return photo === null ? [] : [{ photo }];
}

type Translate = ReturnType<typeof useI18n>["t"];

/**
 * A field's value as the form shows it, one line per phone, e-mail or address,
 * each with its type, `card` being the one the draft was built from, which
 * holds the website's label. `showBirthdayText` shows a birthday held as text alone,
 * which the form has no parts for.
 */
function valueLines(
  field: Exclude<ConflictFieldName, "photo">,
  draft: ContactDraft,
  card: Contact,
  { t, locale }: { t: Translate; locale: string },
  showBirthdayText: boolean,
): string[] {
  const text = (value: string) => (value.trim().length > 0 ? [value] : []);
  const withKind = (value: string, kind: string) =>
    kind.length > 0 ? `${value} (${kind})` : value;
  switch (field) {
    case "tel":
    case "email":
      return draft[field].flatMap((row) =>
        text(row.value).map((value) => withKind(value, kindText(row.type, row._orig.label, t))),
      );
    case "adr":
      return draft.adr.flatMap((adr) =>
        text(addressLinesOf(adr).join(", ")).map((value) =>
          withKind(value, addressKindText(adr, t)),
        ),
      );
    case "urlType":
      return draft.url.trim().length === 0
        ? []
        : text(kindText(draft.urlType ?? "", card.fields.urlField?.label, t));
    case "bday":
      return birthdayLines(draft.bday, { t, locale }, showBirthdayText);
    default:
      return text(draft[field]);
  }
}

function birthdayLines(
  draftBday: ContactDraft["bday"],
  { t, locale }: { t: Translate; locale: string },
  showBirthdayText: boolean,
): string[] {
  if (draftBday === null) return [];
  const bday = fromDraftBirthday(draftBday);
  if (bday.year === null && bday.month === null && bday.day === null) {
    return showBirthdayText && draftBday.source.trim().length > 0 ? [draftBday.source] : [];
  }
  // Parts the save refuses can't be formatted.
  if (Object.keys(birthdayErrors(draftBday, true)).length === 0) {
    return [formatBirthday(bday, locale)];
  }
  const parts: [string, TranslationKey][] = [
    [draftBday.day, "label_bday_day"],
    [draftBday.month, "label_bday_month"],
    [draftBday.year, "label_bday_year"],
  ];
  return [
    parts
      .filter(([value]) => value.trim().length > 0)
      .map(([value, label]) => `${t(label)} ${value.trim()}`)
      .join(", "),
  ];
}

function addressKindText(adr: DraftAddress, t: Translate): string {
  const kind = addressKindOf(adr);
  if (kind === "custom") return adr.customLabel?.trim() ?? "";
  return kindText(kind, adr.label, t);
}
