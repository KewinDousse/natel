import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/i18n/react";
import type { TranslationKey } from "@/i18n/setup";
import { buttonClass } from "./ui/button";
import { ChevronDownIcon, PlusIcon } from "./ui/icons";
import { Menu, MenuItem, useMenu } from "./ui/menu";

type InformationOption = { label: TranslationKey; onClick: () => void };

export function ContactEditorAdditions({ options }: { options: InformationOption[] }) {
  const { t } = useI18n();
  // The menu scrolls internally; focusing it must not move the form.
  const menu = useMenu({ preventScroll: true });
  const { open, triggerRef, menuRef } = menu;
  const [position, setPosition] = useState<{
    left: number;
    top: number;
    width: number;
    maxHeight: number;
  } | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const button = triggerRef.current;
    const panel = menuRef.current;
    if (!button || !panel) return;
    const bar = button.closest("article")?.querySelector("[data-contact-edit-bar]");
    const viewport = window.visualViewport;
    const place = () => {
      const bounds = button.getBoundingClientRect();
      const left = (viewport?.offsetLeft ?? 0) + 8;
      const top = (viewport?.offsetTop ?? 0) + 8;
      const right = left + (viewport?.width ?? window.innerWidth) - 16;
      const bottom =
        Math.min(
          (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight),
          bar?.getBoundingClientRect().top ?? window.innerHeight,
        ) - 8;
      const maxHeight = Math.max(0, bottom - top);
      const height = Math.min(panel.scrollHeight, maxHeight);
      const width = Math.min(bounds.width, right - left);
      setPosition({
        left: Math.max(left, Math.min(bounds.left, right - width)),
        top: Math.max(top, Math.min(bounds.top - 8 - height, bottom - height)),
        width,
        maxHeight,
      });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    if (bar) observer?.observe(bar);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
      observer?.disconnect();
    };
  }, [open, triggerRef, menuRef]);

  if (options.length === 0) return null;
  return (
    <div ref={menu.rootRef} className="relative w-fit max-w-full">
      <button
        {...menu.triggerProps}
        // Blur validation can move this control before its click.
        onMouseDown={(event) => event.preventDefault()}
        className={buttonClass(
          { variant: "ghost" },
          "-ml-3.5 h-11 justify-start rounded-md pl-3.5",
        )}
      >
        <PlusIcon />
        {t("add_information")}
        <ChevronDownIcon className="size-4" />
      </button>
      {open &&
        createPortal(
          <Menu
            menu={menu}
            label={t("add_information")}
            style={position ?? { left: 0, top: 0 }}
            className="fixed z-40 overflow-y-auto"
          >
            {options.map((option) => (
              <MenuItem key={option.label} onSelect={option.onClick}>
                {t(option.label)}
              </MenuItem>
            ))}
          </Menu>,
          menu.rootRef.current?.closest("article") ?? document.body,
        )}
    </div>
  );
}
