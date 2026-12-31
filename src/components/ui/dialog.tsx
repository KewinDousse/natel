/**
 * Dialog — the modal shell every dialog shares (DESIGN.md "States", Dialogs):
 * dimmed backdrop, bottom sheet on phones and centred panel from `sm`, a
 * `font-display` title, Tab kept inside the panel, and the focus given on
 * opening and given back on closing. Each dialog keeps its own Esc handling
 * and actions.
 */

import {
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
} from "react";
import { cn } from "@/lib/utils";

const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * What Tab stops on inside `root`, in order: a radio group counts once, at
 * its checked radio or, with none checked, its first.
 */
function tabbables(root: HTMLElement): HTMLElement[] {
  const found = Array.from(root.querySelectorAll<HTMLElement>(TABBABLE));
  return found.filter((el) => {
    if (el.closest("[hidden], [inert]")) return false;
    if (!(el instanceof HTMLInputElement) || el.type !== "radio" || el.name === "") return true;
    const group = found.filter(
      (other): other is HTMLInputElement =>
        other instanceof HTMLInputElement && other.type === "radio" && other.name === el.name,
    );
    const checked = group.find((radio) => radio.checked);
    return el === (checked ?? group[0]);
  });
}

/** Keeps Tab and Shift+Tab cycling through the panel's controls. */
function trapTab(event: KeyboardEvent, panel: HTMLElement | null) {
  if (event.key !== "Tab" || panel === null) return;
  const stops = tabbables(panel);
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (first === undefined || last === undefined) {
    event.preventDefault();
    return;
  }
  const active = document.activeElement;
  const inside = active instanceof HTMLElement && stops.includes(active);
  if (!inside) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  } else if (event.shiftKey && active === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}

export function Dialog({
  titleId,
  describedBy,
  initialFocus,
  returnFocusTo,
  onDismiss,
  onKeyDown,
  busy = false,
  className,
  children,
}: {
  titleId: string;
  /** The id of the text that says what the dialog is about, when there is one. */
  describedBy?: string;
  /** What takes the focus when the dialog opens; the panel by default. */
  initialFocus?: RefObject<HTMLElement | null>;
  /**
   * Takes the focus when the dialog closes. Omitted, or with an empty ref:
   * what had it before. Null: the page decides.
   */
  returnFocusTo?: RefObject<HTMLElement | null> | null;
  /** A click on the backdrop; without it, the backdrop does nothing. */
  onDismiss?: () => void;
  /** Runs before Tab is trapped. */
  onKeyDown?: (event: KeyboardEvent) => void;
  /** Nothing in the dialog responds: the panel holds the focus, Tab included. */
  busy?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: only opening and closing move the focus.
  useEffect(() => {
    const previous = document.activeElement;
    (initialFocus ?? panelRef).current?.focus();
    return () => {
      if (returnFocusTo === null) return;
      const target = returnFocusTo?.current ?? previous;
      if (target instanceof HTMLElement) target.focus();
    };
  }, []);

  useEffect(() => {
    if (busy) panelRef.current?.focus();
  }, [busy]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={describedBy}
      aria-busy={busy || undefined}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (busy && event.key === "Tab") event.preventDefault();
        if (!event.defaultPrevented) trapTab(event, panelRef.current);
      }}
      onClick={(event) => {
        if (onDismiss && !busy && event.target === event.currentTarget) onDismiss();
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 duration-200 animate-in fade-in-0 sm:items-center dark:bg-black/60"
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="document"
        className={cn(
          "max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-xl bg-background p-6 shadow-overlay duration-200 animate-in slide-in-from-bottom-2 focus:outline-none sm:rounded-xl",
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}

export function DialogTitle({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="font-display text-2xl font-bold leading-tight text-balance break-words">
      {children}
    </h2>
  );
}

/**
 * The actions row, the main action last: on top of the stack on phones, on the
 * right from `sm`.
 */
export function DialogActions({ children }: { children: ReactNode }) {
  return (
    <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{children}</div>
  );
}

/** A radio button or a checkbox of a dialog, on a line of its own. */
export function DialogOption({
  className,
  children,
  ...input
}: ComponentProps<"input"> & { type: "radio" | "checkbox" }) {
  return (
    <label
      className={cn(
        "flex min-h-10 cursor-pointer items-center gap-3 rounded-md px-2 text-sm font-semibold hover:bg-muted",
        className,
      )}
    >
      <input {...input} className="size-4 shrink-0 accent-primary" />
      <span className="min-w-0">{children}</span>
    </label>
  );
}
