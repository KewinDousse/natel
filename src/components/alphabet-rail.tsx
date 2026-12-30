import type { CSSProperties, PointerEvent } from "react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n/react";
import { railIndexAt, railSlotOf, railSlots, railTarget } from "@/lib/contact-list";
import { cn } from "@/lib/utils";
import { LIST_TOOLBAR_ID } from "./virtual-sections";

// The slots share the rail's height (min-h-0 lets a cell shrink below its
// text), and each letter takes three quarters of its slot. With few letters, a
// slot stays as high as one of A–Z and #.
const CELL =
  "grid min-h-0 max-h-8 flex-1 place-items-center text-[length:min(100cqh/var(--rail-slots)*0.75,1rem)] lg:max-h-[max(100cqh/27,1.25rem)] lg:text-[length:min(100cqh/var(--rail-slots)*0.75,0.875rem)]";
const LINK =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
const PRESENT = "text-foreground transition-colors hover:text-brand";
const ABSENT = "pointer-events-none text-leader";
const CURRENT = "bg-selection text-selection-brand";

/** What a section must still show below the toolbar to be the current one: about half a row. */
const STILL_SHOWN = 28;

/** The letter of the section at the top of the list, or null while the list is hidden or empty. */
function letterAtTop(): string | null {
  const toolbar = document.getElementById(LIST_TOOLBAR_ID);
  if (!toolbar) return null;
  const line = toolbar.getBoundingClientRect().bottom + STILL_SHOWN;
  const sections = [...document.querySelectorAll<HTMLElement>('#list section[id^="g-"]')];
  const section = sections.find((each) => each.getBoundingClientRect().bottom > line);
  return section?.id.slice(2) ?? null;
}

/** Where a letter's section starts on the screen. */
function topOf(letter: string): number | undefined {
  return document.getElementById(`g-${letter}`)?.getBoundingClientRect().top;
}

/**
 * The index of the list's letters, A–Z and # for most books. Absent letters
 * are aria-hidden and out of the tab order; anchors jump without smooth
 * scrolling. Hidden entirely while a search is active.
 * On a short screen it shows some letters with a dot between two, as iOS does.
 * On touch, a tap or a finger sliding along the rail scrolls to the letter
 * under it, as native contact apps do, hidden letters included; the anchors
 * serve mouse and keyboard.
 * The letter at the top of the list is marked. A letter jumped to stays marked
 * until its section moves: near the end of the list, it can't reach the top.
 */
export function AlphabetRail({
  letters,
  present,
  hidden,
}: {
  letters: readonly string[];
  present: ReadonlySet<string>;
  hidden: boolean;
}) {
  const { t } = useI18n();
  const nav = useRef<HTMLElement>(null);
  const shown = useRef<string | null>(null);
  const touched = useRef(false);
  // Unmeasured (no ResizeObserver, as in jsdom), the rail shows every letter.
  const [height, setHeight] = useState<number | null>(null);

  useLayoutEffect(() => {
    const rail = nav.current;
    if (!rail || typeof ResizeObserver === "undefined") return;
    const measure = () => setHeight(rail.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(rail);
    return () => observer.disconnect();
  }, []);

  const [current, setCurrent] = useState<string | null>(null);
  // The letter jumped to, and where its section landed.
  const landed = useRef<{ letter: string; top: number | undefined } | null>(null);
  const follow = useCallback(() => {
    if (landed.current && topOf(landed.current.letter) !== landed.current.top) {
      landed.current = null;
    }
    setCurrent(landed.current?.letter ?? letterAtTop());
  }, []);
  // Captured, a scroll of the list's pane reaches the document as the page's does.
  useEffect(() => {
    document.addEventListener("scroll", follow, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", follow, { capture: true });
  }, [follow]);
  // Another sort, group or book, or a list shown again, moves the sections without a scroll.
  useLayoutEffect(follow);

  function jump(letter: string) {
    document.getElementById(`g-${letter}`)?.scrollIntoView();
    landed.current = { letter, top: topOf(letter) };
    setCurrent(letter);
  }

  const slots = height === null ? letters : railSlots(letters, height);

  // A dot's slot stands for the letters a short rail hides, so a finger still
  // reaches them all.
  function jumpTo(event: PointerEvent<HTMLElement>) {
    const first = event.currentTarget.firstElementChild?.getBoundingClientRect();
    const last = event.currentTarget.lastElementChild?.getBoundingClientRect();
    if (!first || !last || last.bottom <= first.top) return;
    const index = railIndexAt(
      letters,
      slots,
      (event.clientY - first.top) / (last.bottom - first.top),
    );
    if (index === undefined) return;
    const target = railTarget(letters, present, index);
    if (!target || target === shown.current) return;
    shown.current = target;
    jump(target);
  }

  const marked =
    current !== null && present.has(current) ? railSlotOf(letters, slots, current) : -1;

  return (
    <nav
      ref={nav}
      id="rail"
      hidden={hidden}
      // With no letter to jump to, the index is only a visual placeholder.
      aria-hidden={present.size === 0 || undefined}
      aria-label={t("index_label")}
      onPointerDown={(event) => {
        touched.current = event.pointerType !== "mouse";
        if (!touched.current) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        shown.current = null;
        jumpTo(event);
      }}
      // The browser retargets a tap's click to the nearest anchor, which would
      // override the finger's letter (a dot's hidden letter, say). A keyboard
      // click (detail 0) still follows its link, even after a slide.
      onClick={(event) => {
        const byFinger = touched.current && event.detail !== 0;
        touched.current = false;
        if (byFinger) event.preventDefault();
        if (byFinger || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const link = event.target instanceof Element && event.target.closest("a");
        const letter = link ? link.dataset.letter : undefined;
        // The link then scrolls to the same place, and sets the address.
        if (letter !== undefined) jump(letter);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) jumpTo(event);
      }}
      style={{ "--rail-slots": slots.length } as CSSProperties}
      className="fixed bottom-6 right-0 top-[calc(var(--header-h)+0.875rem)] z-10 flex touch-none select-none flex-col [-webkit-touch-callout:none] @container-size w-6 justify-center font-display font-bold leading-none lg:absolute lg:inset-y-0 lg:w-8 lg:bg-pane"
    >
      {slots.map((letter, slot) => {
        const isCurrent = slot === marked;
        if (letter === null) {
          return (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: a dot is only its place between two letters.
              key={`dot-${slot}`}
              aria-hidden="true"
              className={cn(CELL, isCurrent ? CURRENT : ABSENT)}
            >
              •
            </span>
          );
        }
        if (present.has(letter)) {
          return (
            <a
              key={letter}
              href={`#g-${letter}`}
              data-letter={letter}
              aria-current={isCurrent ? "location" : undefined}
              className={cn(CELL, LINK, isCurrent ? CURRENT : PRESENT)}
            >
              {letter}
            </a>
          );
        }
        // Absent letters are not navigable: a span, hidden from assistive tech.
        return (
          <span key={letter} data-letter={letter} aria-hidden="true" className={cn(CELL, ABSENT)}>
            {letter}
          </span>
        );
      })}
    </nav>
  );
}
