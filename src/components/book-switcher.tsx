/**
 * BookSwitcher — pill with the current address book's name + chevron; opens a
 * menu listing the books, the current one checked. Below a separator, the menu
 * exports the selected book and imports a .vcf file into it (ADR 020).
 */

import { useRef } from "react";
import { useI18n } from "@/i18n/react";
import { cn } from "@/lib/utils";
import { bookName } from "@/lib/vcf-file";
import type { DavAddressBook } from "@/queries";
import { FOCUS_RING } from "./ui/button";
import { ChevronDownIcon, DownloadIcon, UploadIcon } from "./ui/icons";
import { Menu, MenuItem, useMenu } from "./ui/menu";

type BookSwitcherProps = {
  books: DavAddressBook[];
  selectedBook: DavAddressBook | null;
  onSelect: (book: DavAddressBook) => void;
  /** False while the selected book shows no contact. */
  canExport: boolean;
  /** False while the selected book is loading: known cards couldn't be told apart. */
  canImport: boolean;
  onExport: () => void;
  onImport: (file: File) => void;
};

export function BookSwitcher({
  books,
  selectedBook,
  onSelect,
  canExport,
  canImport,
  onExport,
  onImport,
}: BookSwitcherProps) {
  const { t } = useI18n();
  const menu = useMenu();
  const fileRef = useRef<HTMLInputElement>(null);

  // On phones the menu spans the sticky header, not the trigger: a long book
  // name would otherwise push it off the screen.
  return (
    <div ref={menu.rootRef} className="min-w-10 sm:relative">
      <button
        {...menu.triggerProps}
        // The book's name is the visible label, so it is in the accessible one.
        aria-label={t("book_label_current", { name: selectedBook ? bookName(selectedBook) : "" })}
        className={cn(
          "inline-flex h-8 min-w-0 max-w-full items-center gap-1 rounded-full px-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
          FOCUS_RING,
        )}
      >
        <span className="truncate">{selectedBook?.displayName ?? ""}</span>
        <ChevronDownIcon
          className={cn("size-4 shrink-0 transition-transform", menu.open && "rotate-180")}
        />
      </button>

      {menu.open && (
        <Menu
          menu={menu}
          label={t("book_label")}
          className="absolute inset-x-4 top-14 sm:inset-x-auto sm:left-0 sm:top-[calc(100%+0.375rem)] sm:min-w-[13rem]"
        >
          {books.map((book) => (
            <MenuItem
              key={book.href}
              checked={book.href === selectedBook?.href}
              onSelect={() => onSelect(book)}
            >
              <span className="block truncate">{book.displayName || book.href}</span>
            </MenuItem>
          ))}
          <hr className="my-1 border-t" />
          <MenuItem
            icon={<DownloadIcon className="size-4 shrink-0 text-muted-foreground" />}
            disabled={!canExport}
            onSelect={onExport}
          >
            <span className="block truncate">
              {t("menu_export", { name: selectedBook ? bookName(selectedBook) : "" })}
            </span>
          </MenuItem>
          <MenuItem
            icon={<UploadIcon className="size-4 shrink-0 text-muted-foreground" />}
            disabled={!canImport}
            // Inside the click, which browsers require of a file picker.
            onSelect={() => fileRef.current?.click()}
          >
            <span className="block truncate">{t("menu_import")}</span>
          </MenuItem>
        </Menu>
      )}
      <input
        ref={fileRef}
        type="file"
        accept=".vcf,text/vcard,text/x-vcard"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onImport(file);
        }}
      />
    </div>
  );
}
