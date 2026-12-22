/**
 * ContactManageMenu — the reading view's "Manage" pill and its menu
 * (DESIGN.md "Contact management"): export, move and delete. A plain menu
 * button like the book switcher: Escape closes and gives the focus back to
 * the trigger, arrow keys move between items, a press outside closes.
 */

import { type KeyboardEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { useI18n } from "@/i18n/react";
import { cn } from "@/lib/utils";
import { buttonClass } from "./ui/button";
import { ArrowRightIcon, ChevronDownIcon, DownloadIcon, SpinnerIcon, TrashIcon } from "./ui/icons";

const ITEMS = '[role="menuitem"]';

const ITEM_CLASS =
  "flex min-h-11 w-full items-center gap-2 rounded-sm px-3 py-2 text-left text-sm font-semibold transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none";

export function ContactManageMenu({
  onExport,
  exporting,
  onMove,
  onDelete,
  running,
  size = "md",
}: {
  onExport: () => void;
  /** True while the card is fetched for an export: the entry starts no other. */
  exporting: boolean;
  /** Absent when the account has a single book. */
  onMove?: () => void;
  onDelete: () => void;
  /** True while a move or a delete runs: the menu doesn't open. */
  running: boolean;
  size?: "sm" | "md";
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  const close = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    rootRef.current?.querySelector<HTMLButtonElement>(ITEMS)?.focus();
    function onPointerDown(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && !rootRef.current?.contains(target)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      // Not also a cleared search or a closed dialog.
      event.stopPropagation();
      close();
    } else if (event.key === "Tab") {
      close();
    } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      const items = Array.from(rootRef.current?.querySelectorAll<HTMLButtonElement>(ITEMS) ?? []);
      const at = items.indexOf(document.activeElement as HTMLButtonElement);
      const next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? items.length - 1
            : (at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    }
  }

  // The trigger takes the focus first, so a dialog the entry opens gives it
  // back there when it closes.
  const run = (action: () => void) => {
    close();
    action();
  };

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        // Not `disabled`: the focus a closing dialog gave back stays here.
        aria-disabled={running || undefined}
        onClick={() => {
          if (!running) setOpen((value) => !value);
        }}
        onKeyDown={(event) => {
          if (!open && !running && event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className={buttonClass(
          { variant: "secondary", size },
          cn(
            "gap-1 aria-disabled:cursor-default aria-disabled:opacity-50 aria-disabled:hover:bg-secondary",
            // The small pill sits on the phone's top bar.
            size === "sm" ? "pl-3.5 pr-2.5 focus-visible:ring-offset-pane" : "pr-3",
          ),
        )}
      >
        {t("manage_contact")}
        {running ? (
          <SpinnerIcon className="size-4" />
        ) : (
          <ChevronDownIcon className={cn("size-4 transition-transform", open && "rotate-180")} />
        )}
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={t("manage_contact")}
          onKeyDown={onMenuKeyDown}
          className="absolute right-0 top-[calc(100%+0.375rem)] z-30 w-max min-w-[13rem] max-w-[calc(100vw-1rem)] rounded-lg bg-popover py-1 shadow-float"
        >
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            aria-disabled={exporting || undefined}
            onClick={() => {
              if (!exporting) run(onExport);
            }}
            className={cn(
              ITEM_CLASS,
              "text-foreground aria-disabled:cursor-not-allowed aria-disabled:text-muted-foreground aria-disabled:hover:bg-transparent",
            )}
          >
            <DownloadIcon className="size-4 shrink-0 text-muted-foreground" />
            {t("export_contact")}
          </button>
          {onMove && (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => run(onMove)}
              className={cn(ITEM_CLASS, "text-foreground")}
            >
              <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground" />
              {t("move_contact")}
            </button>
          )}
          <hr className="my-1 border-t" />
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            onClick={() => run(onDelete)}
            className={cn(ITEM_CLASS, "text-destructive")}
          >
            <TrashIcon className="size-4 shrink-0" />
            {t("delete_contact")}
          </button>
        </div>
      )}
    </div>
  );
}
