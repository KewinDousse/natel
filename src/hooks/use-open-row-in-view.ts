import { useParams } from "@tanstack/react-router";
import { type RefObject, useEffect, useRef } from "react";
import { type ContactListHandle, LIST_TOOLBAR_ID } from "@/components/virtual-sections";

/** How far `row` goes past what the list shows below its toolbar; 0 when it is in full view. */
function hiddenBy(row: Element): number {
  const { top, bottom } = row.getBoundingClientRect();
  const above = document.getElementById(LIST_TOOLBAR_ID)?.getBoundingClientRect().bottom ?? 0;
  const below = document.getElementById("list")?.getBoundingClientRect().bottom ?? 0;
  return Math.max(above - top, bottom - below, 0);
}

/**
 * Brings the open contact's row into the list's view once the list shows it:
 * a direct link, the browser's history or the arrow keys can open a contact
 * whose row is far down the list. A row already in view stays where it is.
 * Others come to the middle, but for the next one past an edge, which the
 * arrow keys bring just into view.
 */
export function useOpenRowInView(loaded: boolean, list: RefObject<ContactListHandle | null>) {
  const openId = useParams({ strict: false }).id;
  const arrived = useRef(false);
  useEffect(() => {
    if (!loaded) return;
    const arriving = !arrived.current;
    arrived.current = true;
    if (openId === undefined) return;
    const row = document.querySelector(
      `#list a[data-contact-id="${CSS.escape(openId)}"][data-status="active"]`,
    );
    // A virtual list has no row for a contact far from the viewport.
    if (row === null) {
      list.current?.reveal(openId);
      return;
    }
    const hidden = hiddenBy(row);
    // Two rows leave room for the space between two letters.
    const next = !arriving && hidden <= 2 * row.getBoundingClientRect().height;
    if (hidden > 0) row.scrollIntoView?.({ block: next ? "nearest" : "center" });
  }, [openId, loaded, list]);
}
