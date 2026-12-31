/**
 * The edit form's building blocks: a labelled field, a value row with its
 * type menu and remove button, an error line, and the groups editor.
 */

import { type ReactNode, type RefObject, useEffect, useId, useRef } from "react";
import { useI18n } from "@/i18n/react";
import { cn } from "@/lib/utils";
import { fieldClass } from "./ui/button";
import { XSmallIcon } from "./ui/icons";

export function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className="block text-sm font-semibold">
        {label}
      </label>
      {children(id)}
    </div>
  );
}

/**
 * A value with its type menu and its remove button, on one line when the
 * field keeps 10rem; on a narrow phone the field takes its own line, under
 * the menu and the button. An address, `wide`, always does on phones.
 */
export function EditRow({
  type,
  remove,
  error,
  wide = false,
  children,
}: {
  type: ReactNode;
  remove?: ReactNode;
  error?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="@container flex flex-wrap items-start gap-x-2 gap-y-1.5">
      <div className="w-[6.5rem] shrink-0 sm:w-[7.5rem]">{type}</div>
      <div
        className={cn(
          "min-w-40 flex-1",
          // 20rem holds the phone's 6.5rem menu, a 10rem field, the button and their gaps.
          remove && "@max-[20rem]:order-1 @max-[20rem]:basis-full",
          wide && "max-sm:order-1 max-sm:basis-full",
        )}
      >
        {children}
        {error}
      </div>
      {/* Without a button, the same room keeps the fields aligned with the others. */}
      {remove ? (
        <div className={cn("shrink-0 @max-[20rem]:ml-auto", wide && "max-sm:ml-auto")}>
          {remove}
        </div>
      ) : (
        <div aria-hidden="true" className="hidden w-10 shrink-0 sm:block" />
      )}
    </div>
  );
}

export function ErrorText({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="mt-1 text-sm text-destructive">
      {children}
    </p>
  );
}

const LEAVES_FORM = "[data-leaves-form], a[href]:not([target='_blank'])";

/**
 * Groups in edit mode (DESIGN.md): the chips gain a ×, and an "Ajouter un
 * groupe" input ends the line, suggesting the book's other group names.
 * Enter adds the typed name; leaving the field adds it only when
 * `joinsOnBlur` says so, and otherwise leaves it typed. A name still typed
 * when the form is left, through a link opening in this tab, a control marked
 * `data-leaves-form` or a dialog taking the focus (the discard dialog asks
 * about leaving), is dropped rather than added.
 */
export function GroupsEditor({
  names,
  suggestions,
  onChange,
  value,
  onValueChange,
  joinsOnBlur,
  inputRef,
}: {
  names: string[];
  suggestions: string[];
  onChange: (names: string[]) => void;
  /** The name typed in the input, which a save also adds. */
  value: string;
  onValueChange: (value: string) => void;
  joinsOnBlur: (name: string) => boolean;
  /** The "Ajouter un groupe" input, for a caller that gives it the focus back. */
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const { t } = useI18n();
  const listId = useId();
  // A pointer press lands before the blur it causes.
  const leaving = useRef(false);
  useEffect(() => {
    const mark = (event: PointerEvent) => {
      leaving.current =
        event.target instanceof Element && event.target.closest(LEAVES_FORM) !== null;
    };
    document.addEventListener("pointerdown", mark, true);
    return () => document.removeEventListener("pointerdown", mark, true);
  }, []);

  function add() {
    const name = value.trim();
    if (name.length > 0 && !names.includes(name)) onChange([...names, name]);
    onValueChange("");
  }

  return (
    <ul className="flex flex-wrap items-center gap-2 py-1.5">
      {names.map((name) => (
        <li
          key={name}
          className="inline-flex h-8 items-center gap-1 rounded-md bg-secondary pl-3 pr-1 text-sm text-secondary-foreground"
        >
          {name}
          <button
            type="button"
            aria-label={t("remove_group", { name })}
            onClick={() => {
              onChange(names.filter((other) => other !== name));
              // The chip and its button go: the focus moves to the input.
              inputRef.current?.focus();
            }}
            className="relative inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground after:absolute after:-inset-2 after:content-[''] hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <XSmallIcon />
          </button>
        </li>
      ))}
      <li className="min-w-0 grow sm:grow-0">
        <input
          ref={inputRef}
          type="text"
          value={value}
          list={listId}
          aria-label={t("add_group")}
          placeholder={t("add_group")}
          onChange={(event) => onValueChange(event.target.value)}
          onKeyDown={(event) => {
            // ⌘/Ctrl + Enter is the save shortcut, which adds the name itself.
            if (event.key === "Enter" && !event.metaKey && !event.ctrlKey) {
              event.preventDefault();
              add();
            }
          }}
          onFocus={() => {
            leaving.current = false;
          }}
          onBlur={(event) => {
            const next = event.relatedTarget;
            if (
              leaving.current ||
              (next instanceof Element &&
                next.closest(`${LEAVES_FORM}, [aria-modal="true"]`) !== null)
            ) {
              onValueChange("");
              return;
            }
            if (joinsOnBlur(value.trim())) add();
          }}
          className={fieldClass("h-11 min-w-44 sm:w-56 sm:text-sm lg:text-sm")}
        />
        <datalist id={listId}>
          {suggestions
            .filter((name) => !names.includes(name))
            .map((name) => (
              <option key={name} value={name} />
            ))}
        </datalist>
      </li>
    </ul>
  );
}
