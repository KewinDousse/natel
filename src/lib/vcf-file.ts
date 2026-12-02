/**
 * File side of the .vcf export (ADR 020): the file's name, and handing the
 * built text to the browser as a download.
 */

import { hrefSegment } from "./book-param";

/**
 * `<book>.vcf`, after the book's display name, else the last segment of its
 * href, with characters file systems refuse replaced by `_`.
 */
export function exportFileName(book: { displayName: string; href: string }): string {
  return `${safeBase(bookName(book), "contacts")}.vcf`;
}

/** `<name>.vcf` for one contact's card, after the name its page shows. */
export function contactFileName(name: string): string {
  return `${safeBase(name, "contact")}.vcf`;
}

/** A book's display name, else the last segment of its href. */
export function bookName(book: { displayName: string; href: string }): string {
  return book.displayName.trim() || hrefSegment(book.href) || "contacts";
}

/** Trimmed of the dots and spaces Windows drops or refuses at the ends. */
function safeBase(name: string, fallback: string): string {
  const cleaned = name
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are refused too
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .replace(/^[.\s]+|[.\s]+$/g, "");
  return cleaned || fallback;
}

/** Save `text` as `fileName` through a temporary link. */
export function downloadText(text: string, fileName: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/vcard;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  // Revoked a moment later: some browsers start the download asynchronously.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
