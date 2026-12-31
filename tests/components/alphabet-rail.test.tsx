import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AlphabetRail } from "@/components/alphabet-rail";
import { LIST_TOOLBAR_ID } from "@/components/virtual-sections";
import { I18nProvider } from "@/i18n/react";

/** The height of each letter's section, stacked from the toolbar's bottom, at 0. */
let heights: Record<string, number>;

function List() {
  const letters = Object.keys(heights);
  return (
    <I18nProvider>
      <div id={LIST_TOOLBAR_ID} />
      <div id="list">
        {letters.map((letter) => (
          <section key={letter} id={`g-${letter}`} />
        ))}
      </div>
      <AlphabetRail letters={letters} present={new Set(letters)} hidden={false} />
    </I18nProvider>
  );
}

beforeEach(() => {
  // At the end of its scroll, the list doesn't move on a jump.
  Element.prototype.scrollIntoView = () => {};
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const letters = Object.keys(heights);
    const index = letters.indexOf(this.id.replace(/^g-/, ""));
    const top = letters.slice(0, Math.max(index, 0)).reduce((sum, l) => sum + (heights[l] ?? 0), 0);
    return new DOMRect(0, top, 0, heights[letters[index] ?? ""] ?? 0);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("keeps a letter jumped to marked, until a sort with the same letters moves its section", () => {
  heights = { A: 100, B: 100, C: 100 };
  const { rerender } = render(<List />);
  const marked = () => document.querySelector('[aria-current="location"]')?.textContent;
  expect(marked()).toBe("A");

  fireEvent.click(screen.getByRole("link", { name: "C" }));
  rerender(<List />);
  expect(marked()).toBe("C");

  heights = { A: 10, B: 150, C: 100 };
  rerender(<List />);
  expect(marked()).toBe("B");
});
