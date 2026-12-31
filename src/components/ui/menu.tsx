/**
 * Menu — the menu button every menu shares (DESIGN.md "Menus"): `useMenu`
 * holds the keyboard, the focus and what closes the menu; `Menu` and
 * `MenuItem` draw it. Each menu keeps its trigger's look and its position.
 */

import {
  type CSSProperties,
  createContext,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { isDialogOpen } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import { CheckIcon } from "./icons";

const ITEMS = '[role="menuitem"], [role="menuitemradio"]';

export function useMenu({
  disabled = false,
  preventScroll = false,
}: {
  /** The trigger opens nothing, but keeps the focus. */
  disabled?: boolean;
  /** For a menu that places itself on screen: taking the focus scrolls nothing. */
  preventScroll?: boolean;
} = {}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const close = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const menu = menuRef.current;
    const first =
      menu?.querySelector<HTMLElement>('[aria-checked="true"]') ??
      menu?.querySelector<HTMLElement>(ITEMS);
    first?.focus({ preventScroll });
    function onPointerDown(event: PointerEvent) {
      // The menu may be rendered outside the root, in a portal.
      const inside = [rootRef, menuRef].some(
        (ref) => event.target instanceof Node && ref.current?.contains(event.target),
      );
      if (!inside) setOpen(false);
    }
    // Wherever the focus is, and before the page: Escape would also cancel an
    // edit, clear a search or close the settings.
    function onEscape(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape" || isDialogOpen()) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onEscape, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onEscape, true);
    };
  }, [open, preventScroll, close]);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Tab") {
      // The browser then moves on from the trigger.
      close();
    } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>(ITEMS) ?? []);
      const at = items.indexOf(document.activeElement as HTMLElement);
      const next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? items.length - 1
            : (at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    }
  }

  return {
    open,
    close,
    rootRef,
    triggerRef,
    menuRef,
    triggerProps: {
      ref: triggerRef,
      type: "button",
      "aria-haspopup": "menu",
      "aria-expanded": open,
      "aria-controls": open ? menuId : undefined,
      // Not `disabled`: the focus a closing dialog gave back stays here.
      "aria-disabled": disabled || undefined,
      onClick: () => {
        if (open) close();
        else if (!disabled) setOpen(true);
      },
      onKeyDown: (event: KeyboardEvent) => {
        if (open || disabled || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
        event.preventDefault();
        setOpen(true);
      },
    },
    menuProps: {
      ref: menuRef,
      id: menuId,
      onKeyDown,
      // A press on the rule or the padding leaves the focus on its entry.
      onMouseDown: (event: MouseEvent) => event.preventDefault(),
      // A dialog can open over the menu, such as the group format question.
      onBlur: (event: FocusEvent) => {
        if (event.relatedTarget?.closest('[aria-modal="true"]')) setOpen(false);
      },
    },
  } as const;
}

const CloseMenu = createContext<() => void>(() => {});

export function Menu({
  menu,
  label,
  className,
  style,
  children,
}: {
  menu: ReturnType<typeof useMenu>;
  label: string;
  /** Where the menu sits, and its width. */
  className: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <CloseMenu value={menu.close}>
      <div
        {...menu.menuProps}
        role="menu"
        aria-label={label}
        style={style}
        className={cn("z-30 rounded-lg bg-popover py-1 shadow-float", className)}
      >
        {children}
      </div>
    </CloseMenu>
  );
}

export function MenuItem({
  checked,
  disabled = false,
  destructive = false,
  icon,
  detail,
  onSelect,
  children,
}: {
  /** For an entry that is one choice among others: whether it is the current one. */
  checked?: boolean;
  /** Does nothing, but the arrow keys still reach it, as the ARIA menu pattern has it. */
  disabled?: boolean;
  destructive?: boolean;
  icon?: ReactNode;
  /** At the right of an entry that isn't checked. */
  detail?: ReactNode;
  /** Runs once the menu is closed, so a dialog it opens gives the focus back to the trigger. */
  onSelect: () => void;
  children: ReactNode;
}) {
  const close = useContext(CloseMenu);
  return (
    <button
      type="button"
      {...(checked === undefined
        ? { role: "menuitem" }
        : { role: "menuitemradio", "aria-checked": checked })}
      tabIndex={-1}
      aria-disabled={disabled || undefined}
      onClick={() => {
        if (disabled) return;
        close();
        onSelect();
      }}
      className={cn(
        "flex min-h-11 w-full items-center gap-2 rounded-sm px-3 py-2 text-left text-sm font-semibold transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none aria-disabled:cursor-not-allowed aria-disabled:text-muted-foreground aria-disabled:hover:bg-transparent lg:min-h-10",
        destructive ? "text-destructive" : "text-foreground",
      )}
    >
      {icon}
      <span className="min-w-0">{children}</span>
      {checked ? (
        <CheckIcon className="ml-auto text-success" />
      ) : (
        detail !== undefined && (
          <span className="ml-auto shrink-0 font-normal text-muted-foreground tabular">
            {detail}
          </span>
        )
      )}
    </button>
  );
}
