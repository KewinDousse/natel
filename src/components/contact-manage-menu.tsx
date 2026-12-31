/**
 * ContactManageMenu — the reading view's "Manage" button, three dots, and its menu
 * (DESIGN.md "Contact management"): export, move and delete.
 */

import { useI18n } from "@/i18n/react";
import { cn } from "@/lib/utils";
import { buttonClass } from "./ui/button";
import { ArrowRightIcon, DownloadIcon, MoreIcon, SpinnerIcon, TrashIcon } from "./ui/icons";
import { Menu, MenuItem, useMenu } from "./ui/menu";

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
  const menu = useMenu({ disabled: running });

  return (
    <div ref={menu.rootRef} className="relative shrink-0">
      <button
        {...menu.triggerProps}
        aria-label={t("manage_contact")}
        title={t("manage_contact")}
        className={buttonClass(
          { variant: "secondary", size: size === "sm" ? "icon-sm" : "icon" },
          cn(
            "aria-disabled:cursor-default aria-disabled:opacity-50 aria-disabled:hover:bg-secondary",
            // The small button sits on the phone's top bar.
            size === "sm" && "focus-visible:ring-offset-pane",
          ),
        )}
      >
        {running ? <SpinnerIcon className="size-4" /> : <MoreIcon className="size-5" />}
      </button>
      {menu.open && (
        <Menu
          menu={menu}
          label={t("manage_contact")}
          className="absolute right-0 top-[calc(100%+0.375rem)] w-max min-w-[13rem] max-w-[calc(100vw-1rem)]"
        >
          <MenuItem
            icon={<DownloadIcon className="size-4 shrink-0 text-muted-foreground" />}
            disabled={exporting}
            onSelect={onExport}
          >
            {t("export_contact")}
          </MenuItem>
          {onMove && (
            <MenuItem
              icon={<ArrowRightIcon className="size-4 shrink-0 text-muted-foreground" />}
              onSelect={onMove}
            >
              {t("move_contact")}
            </MenuItem>
          )}
          <hr className="my-1 border-t" />
          <MenuItem
            destructive
            icon={<TrashIcon className="size-4 shrink-0" />}
            onSelect={onDelete}
          >
            {t("delete_contact")}
          </MenuItem>
        </Menu>
      )}
    </div>
  );
}
