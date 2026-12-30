import { cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ContactView } from "@/components/contact-view";
import { I18nProvider } from "@/i18n/react";
import { parse } from "@/vcard";

function show(locale: "en" | "fr", ...lines: string[]) {
  localStorage.setItem("natel.preferences", JSON.stringify({ locale }));
  const onCopy = vi.fn();
  const text = ["BEGIN:VCARD", "VERSION:3.0", "FN:Lina Moret", ...lines, "END:VCARD"].join("\r\n");
  render(
    <I18nProvider>
      <ContactView
        contact={parse(text)}
        groups={[]}
        onEdit={vi.fn()}
        onAdd={vi.fn()}
        onCopy={onCopy}
        onGroup={vi.fn()}
        showDates={false}
      />
    </I18nProvider>,
  );
  return onCopy;
}

/** The title and the value of each section holding a date. */
function datesShown(): (string | null | undefined)[][] {
  return [...document.querySelectorAll("section")]
    .filter((section) => section.querySelector("time"))
    .map((section) => [
      section.querySelector("h2")?.textContent,
      section.querySelector("time")?.textContent,
    ]);
}

const WEDDING = ["item1.X-ABDATE:2015-06-20", "item1.X-ABLabel:_$!<Anniversary>!$_"];
const DATES = [
  ...WEDDING,
  "item2.X-ABDATE;X-APPLE-OMIT-YEAR=1604:1604-09-08",
  "item2.X-ABLabel:Chalet",
  "item3.X-ABDATE:circa 1987",
  "item3.X-ABLabel:_$!<Graduation>!$_",
  "X-ABDATE:2001-01-01",
  "item4.X-ABDATE:2002-02-02",
  "item4.X-ABLabel:_$!<Other>!$_",
];

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("other dates on the contact page", () => {
  it("titles each date with its label, in English", () => {
    show("en", ...DATES);
    expect(datesShown()).toEqual([
      ["Anniversary", "June 20, 2015"],
      ["Chalet", "September 8"],
      ["Graduation", "circa 1987"],
      ["Other date", "January 1, 2001"],
      ["Other date", "February 2, 2002"],
    ]);
  });

  it("tells the wedding anniversary from the birthday in French", () => {
    show("fr", "BDAY:1984-03-14", ...WEDDING);
    expect(datesShown()).toEqual([
      ["Anniversaire", "14 mars 1984"],
      ["Anniversaire de mariage", "20 juin 2015"],
    ]);
  });

  it("copies a date without the placeholder year, and has no edit button", async () => {
    const onCopy = show("en", ...DATES);
    const buttons = [...document.querySelectorAll("section:has(time) button")];
    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual(
      Array(5).fill("Copy date"),
    );
    await userEvent.click(screen.getAllByRole("button", { name: "Copy date" })[1] as HTMLElement);
    expect(onCopy).toHaveBeenCalledWith("--09-08");
  });

  it("shows no section without a date to read", () => {
    show("en", "X-ABDATE:");
    expect(datesShown()).toEqual([]);
  });
});
