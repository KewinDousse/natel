/**
 * The group format question (DESIGN.md "Group format question", ADR 052
 * rule 4): asked when a group added in the form gets no format from rules
 * 1 to 3, and opened from settings to change a book's format.
 */
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { useI18n } from "@/i18n/react";
import type { TranslationKey } from "@/i18n/setup";
import { type FormatQuestion, GROUP_FORMATS, type GroupFormat } from "@/lib/group-format";
import { buttonClass } from "./ui/button";
import { Dialog, DialogActions, DialogTitle } from "./ui/dialog";

/** The average width of a bold label character, in drawing units. */
const CHAR_WIDTH = 3.7;
/** How far a label may be narrowed to fit its room before it gets an ellipsis. */
const MAX_SQUEEZE = 1.3;

/** A contact: head and shoulders. */
function Person({ x, y }: { x: number; y: number }) {
  return (
    <g className="fill-muted-foreground">
      <circle cx={x} cy={y - 1.8} r="2" />
      <path d={`M${x - 3.4} ${y + 4}a3.4 2.8 0 0 1 6.8 0z`} />
    </g>
  );
}

/**
 * Where the group lives, in ink: the header of one card listing three
 * contacts, or a tag on each of three contacts.
 */
function StorageDrawing({ format, name }: { format: GroupFormat; name: string }) {
  const chars = Array.from(name);
  const label = (x: number, y: number, room: number) => {
    // The shown text, ellipsis included, is still squeezed to the room when it overflows.
    const max = Math.floor((room / CHAR_WIDTH) * MAX_SQUEEZE);
    const shown = chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : name;
    return (
      <text
        x={x}
        y={y}
        textAnchor="middle"
        className="fill-background"
        fontSize="6.4"
        fontWeight="700"
        {...(Array.from(shown).length * CHAR_WIDTH > room
          ? { textLength: room, lengthAdjust: "spacingAndGlyphs" }
          : {})}
      >
        {shown}
      </text>
    );
  };
  return (
    <span className="flex h-20 w-24 shrink-0 items-center justify-center rounded-md bg-muted sm:h-24 sm:w-36">
      <svg viewBox="0 0 72 48" className="h-16 w-24 sm:h-20 sm:w-[7.5rem]" aria-hidden="true">
        {format === "cards" ? (
          <>
            <rect
              x="14"
              y="1"
              width="44"
              height="46"
              rx="5"
              className="fill-background stroke-muted-foreground"
              strokeWidth="1.5"
            />
            <path d="M14 13V6a5 5 0 0 1 5-5h34a5 5 0 0 1 5 5v7z" className="fill-foreground" />
            {label(36, 9.4, 38)}
            {[21, 30, 39].map((y) => (
              <g key={y}>
                <Person x={22} y={y} />
                <line
                  x1="29"
                  y1={y}
                  x2="50"
                  y2={y}
                  className="stroke-muted-foreground"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </g>
            ))}
          </>
        ) : (
          [1, 17, 33].map((y) => (
            <g key={y}>
              <rect
                x="2"
                y={y}
                width="68"
                height="14"
                rx="3.5"
                className="fill-background stroke-muted-foreground"
                strokeWidth="1.5"
              />
              <Person x={10} y={y + 7} />
              <line
                x1="17"
                y1={y + 7}
                x2="30"
                y2={y + 7}
                className="stroke-muted-foreground"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <rect x="36" y={y + 3} width="32" height="8" rx="4" className="fill-foreground" />
              {label(52, y + 9.3, 28)}
            </g>
          ))
        )}
      </svg>
    </span>
  );
}

/** The apps whose default is each format, named on pills under its text. */
const APPS: Record<GroupFormat, TranslationKey[]> = {
  cards: ["group_format_app_apple", "group_format_app_icloud", "group_format_app_davx5_default"],
  categories: ["group_format_app_nextcloud", "group_format_app_davx5_categories"],
};

type Choice = GroupFormat | "auto";

type Mode =
  | {
      /** Asked while adding a group (ADR 052 rule 4). */
      group: string;
      question: FormatQuestion;
      onConfirm: (format: GroupFormat) => void;
    }
  | {
      /** Opened from settings: the book's stored format, null for automatic. */
      current: GroupFormat | null;
      onConfirm: (format: GroupFormat | null) => void;
    };

export function GroupFormatDialog(
  props: {
    /** The book's display name. */
    book: string;
    onCancel: () => void;
  } & Mode,
) {
  const { book, onCancel } = props;
  const { t } = useI18n();
  const titleId = useId();
  const introId = useId();
  const asking = "question" in props ? props : null;
  // A book with no group yet gives no reason to prefer either format, so it says nothing.
  const finding = asking?.question.finding;
  const initial: Choice =
    "question" in props ? props.question.preselected : (props.current ?? "auto");
  const [chosen, setChosen] = useState<Choice>(initial);
  const checkedRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  // In settings the focus goes back to what opened the dialog; while a group
  // is being added, the contact page decides where it goes.
  const settings = asking === null;
  useEffect(() => {
    const previous = document.activeElement;
    checkedRef.current?.focus();
    return () => {
      if (settings && previous instanceof HTMLElement) previous.focus();
    };
  }, [settings]);
  const choices: Choice[] = asking ? [...GROUP_FORMATS] : ["auto", ...GROUP_FORMATS];
  const confirm = () => {
    if (!("question" in props)) props.onConfirm(chosen === "auto" ? null : chosen);
    else if (chosen !== "auto") props.onConfirm(chosen);
  };
  // The contact page owns Esc while a group is being added; in settings,
  // preventDefault keeps the page's own Esc from leaving settings.
  const onKeyDown = (event: KeyboardEvent) => {
    if (asking || event.key !== "Escape") return;
    event.preventDefault();
    onCancel();
  };

  return (
    <Dialog
      titleId={titleId}
      describedBy={introId}
      panelRef={panelRef}
      onDismiss={onCancel}
      onKeyDown={onKeyDown}
      className="sm:max-w-xl"
    >
      <DialogTitle id={titleId}>
        {t(asking ? "group_format_title" : "group_format_settings_title", { book })}
      </DialogTitle>
      <p id={introId} className="mt-3 text-sm">
        {t("group_format_intro")}
        {finding && finding !== "none" && ` ${t(`group_format_found_${finding}`)}`}
      </p>
      <fieldset className="mt-4 grid gap-3 border-0 p-0">
        <legend className="sr-only">{t("group_format_legend")}</legend>
        {choices.map((value) => (
          <label
            key={value}
            className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${
              chosen === value ? "border-foreground ring-1 ring-foreground" : "hover:bg-muted/50"
            }`}
          >
            <input
              ref={value === initial ? checkedRef : undefined}
              type="radio"
              name="group-format"
              value={value}
              checked={chosen === value}
              onChange={() => setChosen(value)}
              className="mt-0.5 size-4 shrink-0 accent-primary"
            />
            <span className="min-w-0 grow">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-bold">
                {t(`group_format_${value}`)}
                {asking?.question.recommended && value === asking.question.preselected && (
                  <span className="rounded-full bg-secondary px-2 py-0.5 text-caption font-bold text-secondary-foreground">
                    {t("group_format_recommended")}
                  </span>
                )}
              </span>
              {value === "auto" ? (
                <span className="mt-0.5 block text-sm">{t("group_format_auto_hint")}</span>
              ) : (
                <>
                  <span className="mt-0.5 block text-sm">
                    {asking
                      ? t(`group_format_${value}_named`, { group: asking.group })
                      : t(`group_format_${value}_hint`)}
                  </span>
                  <span className="sr-only">{t("group_format_apps")}</span>
                  <span className="mt-2 flex flex-wrap gap-1.5">
                    {APPS[value].map((app) => (
                      <span
                        key={app}
                        className="rounded-full bg-muted px-2 py-0.5 text-caption text-muted-foreground"
                      >
                        {t(app)}
                      </span>
                    ))}
                  </span>
                </>
              )}
            </span>
            {value !== "auto" && (
              <StorageDrawing
                format={value}
                name={asking ? asking.group : t("group_format_example")}
              />
            )}
          </label>
        ))}
      </fieldset>
      <p className="mt-4 text-sm">{t("group_format_davx5")}</p>
      <p className="mt-4 text-sm text-muted-foreground">
        {t(asking ? "group_format_kept" : "group_format_kept_settings")}
      </p>
      <DialogActions>
        <button type="button" onClick={onCancel} className={buttonClass({ variant: "outline" })}>
          {t("cancel")}
        </button>
        <button type="button" onClick={confirm} className={buttonClass()}>
          {t(asking ? "group_format_confirm" : "save")}
        </button>
      </DialogActions>
    </Dialog>
  );
}
