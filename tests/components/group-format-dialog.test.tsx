/**
 * Component tests for the group format dialog (DESIGN.md "Group format
 * question" and "Group format setting", ADR 052), in both of its modes.
 */

import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GroupFormatDialog } from "@/components/group-format-dialog";
import { I18nProvider } from "@/i18n/react";

beforeEach(() => {
  cleanup();
  Object.defineProperty(window.navigator, "language", { get: () => "fr-FR", configurable: true });
  Object.defineProperty(window.navigator, "languages", {
    get: () => ["fr-FR"],
    configurable: true,
  });
});

const dialog = () => screen.getByRole("dialog");

describe("asked while adding a group", () => {
  function renderQuestion(onConfirm = vi.fn(), onCancel = vi.fn()) {
    render(
      <I18nProvider>
        <GroupFormatDialog
          book="Perso"
          group="Escalade"
          question={{ finding: "none", preselected: "cards", recommended: false }}
          onCancel={onCancel}
          onConfirm={onConfirm}
        />
      </I18nProvider>,
    );
    return { onConfirm, onCancel };
  }

  it("describes each format with the group being added", () => {
    renderQuestion();

    const cards = screen.getByRole("radio", { name: /^Fiches de groupe/ });
    const categories = screen.getByRole("radio", { name: /^Catégories sur chaque contact/ });
    expect(cards.closest("label")?.textContent).toContain(
      "Une fiche « Escalade » liste ses membres.",
    );
    expect(categories.closest("label")?.textContent).toContain(
      "Chaque membre porte l’étiquette « Escalade ».",
    );
  });

  it("names the apps whose default each format is", () => {
    renderQuestion();

    const cards = screen.getByRole("radio", { name: /^Fiches de groupe/ }).closest("label");
    const categories = screen
      .getByRole("radio", { name: /^Catégories sur chaque contact/ })
      .closest("label");
    expect(cards?.textContent).toContain("Contacts d’Apple");
    expect(cards?.textContent).toContain("DAVx⁵ par défaut");
    expect(categories?.textContent).toContain("Nextcloud Contacts");
    expect(categories?.textContent).toContain("DAVx⁵ en mode catégories");
  });

  it("tells DAVx⁵ users which format to pick, without an Automatic option", () => {
    renderQuestion();

    expect(
      within(dialog()).getByText(/^Avec DAVx⁵, choisissez le format de son mode de groupes/),
    ).toBeTruthy();
    expect(screen.queryByRole("radio", { name: /^Automatique/ })).toBeNull();
    expect(screen.getAllByRole("radio")).toHaveLength(2);
  });

  it("confirms the chosen format", async () => {
    const { onConfirm } = renderQuestion();
    const user = userEvent.setup();

    expect(screen.getByRole("radio", { name: /^Fiches de groupe/ })).toHaveProperty(
      "checked",
      true,
    );
    await user.click(screen.getByRole("radio", { name: /^Catégories sur chaque contact/ }));
    await user.click(screen.getByRole("button", { name: "Utiliser ce format" }));

    expect(onConfirm).toHaveBeenCalledWith("categories");
  });
});

describe("opened from settings", () => {
  function renderSetting(current: "cards" | "categories" | null) {
    const onConfirm = vi.fn();
    render(
      <I18nProvider>
        <GroupFormatDialog
          book="Perso"
          current={current}
          onCancel={vi.fn()}
          onConfirm={onConfirm}
        />
      </I18nProvider>,
    );
    return onConfirm;
  }

  it("names the book and checks its stored format", () => {
    renderSetting("categories");

    expect(screen.getByRole("dialog", { name: "Format des groupes de « Perso »" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: /^Catégories sur chaque contact/ })).toHaveProperty(
      "checked",
      true,
    );
  });

  it("describes the formats without a group name, and still warns DAVx⁵ users", () => {
    renderSetting(null);

    expect(
      screen.getByRole("radio", { name: /^Fiches de groupe/ }).closest("label")?.textContent,
    ).toContain("Une fiche à part liste les membres.");
    expect(
      within(dialog()).getByText(/^Avec DAVx⁵, choisissez le format de son mode de groupes/),
    ).toBeTruthy();
  });

  it("offers Automatic, checked when nothing is stored, and saves it as null", async () => {
    const onConfirm = renderSetting(null);
    const user = userEvent.setup();

    expect(screen.getByRole("radio", { name: /^Automatique/ })).toHaveProperty("checked", true);
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    expect(onConfirm).toHaveBeenCalledWith(null);
  });

  it("saves a format chosen in place of Automatic", async () => {
    const onConfirm = renderSetting(null);
    const user = userEvent.setup();

    await user.click(screen.getByRole("radio", { name: /^Fiches de groupe/ }));
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    expect(onConfirm).toHaveBeenCalledWith("cards");
  });
});
