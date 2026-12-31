/**
 * GroupFilter — the list's group filter (DESIGN.md "Group filter", ADR 022): a
 * pill opening a menu of the book's groups, the chosen one checked. Once
 * filtered, the pill names the group (or "No group") and a × goes back to
 * every group.
 */

import { useI18n } from "@/i18n/react";
import { type BookGroup, type GroupChoice, NO_GROUP } from "@/lib/contact-groups";
import { cn } from "@/lib/utils";
import { FOCUS_RING } from "./ui/button";
import { ChevronDownIcon, XSmallIcon } from "./ui/icons";
import { Menu, MenuItem, useMenu } from "./ui/menu";

type GroupFilterProps = {
  groups: BookGroup[];
  /** How many contacts are in no group. */
  noGroupCount: number;
  /** The group shown, NO_GROUP for contacts in none, or null for every contact. */
  selected: GroupChoice | null;
  onSelect: (choice: GroupChoice | null) => void;
};

export function GroupFilter({ groups, noGroupCount, selected, onSelect }: GroupFilterProps) {
  const { t } = useI18n();
  const menu = useMenu();
  // "All groups" and "No group" come first, then each group in order.
  const entries: { choice: GroupChoice | null; count?: number }[] = [
    { choice: null },
    { choice: NO_GROUP, count: noGroupCount },
    ...groups.map((group) => ({ choice: group.name, count: group.count })),
  ];
  const nameOf = (choice: GroupChoice | null) =>
    choice === null ? t("group_all") : choice === NO_GROUP ? t("group_none") : choice;
  const label = nameOf(selected);
  const keyOf = (choice: GroupChoice | null) =>
    choice === null ? "all" : choice === NO_GROUP ? "none" : `group:${choice}`;
  const item = ({ choice, count }: (typeof entries)[number]) => (
    <MenuItem
      key={keyOf(choice)}
      checked={choice === selected}
      detail={count}
      onSelect={() => onSelect(choice)}
    >
      <span className="block truncate">{nameOf(choice)}</span>
    </MenuItem>
  );

  return (
    // On phones the menu spans the toolbar, which positions it.
    <div ref={menu.rootRef} className="min-w-0 sm:relative">
      <div
        className={cn(
          "inline-flex h-8 max-w-full items-center rounded-full",
          selected !== null && "bg-secondary pr-1",
        )}
      >
        <button
          {...menu.triggerProps}
          aria-label={t("group_filter_label", { name: label })}
          className={cn(
            "inline-flex h-8 min-w-0 max-w-full items-center gap-1 rounded-full px-2.5 text-sm font-medium transition-colors",
            FOCUS_RING,
            selected === null
              ? "text-muted-foreground hover:bg-muted hover:text-foreground"
              : "pl-3 pr-1 text-foreground",
          )}
        >
          <span className="truncate">{label}</span>
          {selected === null && (
            <ChevronDownIcon
              className={cn("size-4 shrink-0 transition-transform", menu.open && "rotate-180")}
            />
          )}
        </button>
        {selected !== null && (
          <button
            type="button"
            aria-label={t("group_filter_clear")}
            onClick={() => {
              onSelect(null);
              // The × goes with the filter: the focus stays on the trigger.
              menu.close();
            }}
            className={cn(
              "relative inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground after:absolute after:-inset-2 after:content-[''] hover:bg-muted hover:text-foreground",
              FOCUS_RING,
            )}
          >
            <XSmallIcon />
          </button>
        )}
      </div>

      {menu.open && (
        <Menu
          menu={menu}
          label={t("group_filter_menu")}
          className="absolute inset-x-0 top-[calc(100%+0.375rem)] max-h-[60vh] overflow-y-auto sm:inset-x-auto sm:right-0 sm:min-w-[13rem]"
        >
          {entries.slice(0, 2).map(item)}
          <hr className="my-1 border-t" />
          {entries.slice(2).map(item)}
        </Menu>
      )}
    </div>
  );
}
