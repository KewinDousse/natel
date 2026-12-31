/**
 * Tests for contact creation: the header's "+" link and /contacts/new, the
 * contact page on a blank card. `@/dav` is mocked (real DavError kept) and
 * the book starts empty, so the created card is the only one around.
 */

import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DavError } from "@/dav";
import type { DavAddressBook, DavAuth } from "@/dav/types";
import { I18nProvider } from "@/i18n/react";
import { createQueryClient } from "@/queries";
import { routeTree } from "@/routeTree.gen";
import { usePreferences } from "@/store/preferences";
import { useSessionStore } from "@/store/session";

const { mockDiscoverAddressBooks, mockListContacts, mockFetchCards, mockCreateCard } = vi.hoisted(
  () => ({
    mockDiscoverAddressBooks: vi.fn<(auth: DavAuth) => Promise<DavAddressBook[]>>(),
    mockListContacts:
      vi.fn<(auth: DavAuth, bookHref: string) => Promise<{ href: string; etag: string }[]>>(),
    mockFetchCards: vi.fn(async () => []),
    mockCreateCard:
      vi.fn<
        (auth: DavAuth, href: string, vcardText: string) => Promise<{ href: string; etag: string }>
      >(),
  }),
);

vi.mock("@/dav", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/dav")>();
  return {
    ...actual,
    discoverAddressBooks: mockDiscoverAddressBooks,
    listContacts: mockListContacts,
    fetchCards: mockFetchCards,
    createCard: mockCreateCard,
  };
});

const AUTH: DavAuth = { username: "alice" };
const BOOK: DavAddressBook = { href: "http://localhost:3000/dav/books/a/", displayName: "Perso" };

function setLanguage(lang: string) {
  Object.defineProperty(window.navigator, "language", { get: () => lang, configurable: true });
  Object.defineProperty(window.navigator, "languages", { get: () => [lang], configurable: true });
}

function renderApp(path: string) {
  useSessionStore.setState({ auth: AUTH, selectedBook: null });
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <I18nProvider>
        <RouterProvider router={router} />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return router;
}

/** The family and given name inputs of the (single) fiche. */
async function nameInputs(): Promise<[HTMLInputElement, HTMLInputElement]> {
  const article = await screen.findByRole("article");
  const family = within(article).getByLabelText<HTMLInputElement>("Nom");
  const given = within(article).getByLabelText<HTMLInputElement>("Prénom");
  return [family, given];
}

beforeEach(() => {
  setLanguage("fr-FR");
  vi.clearAllMocks();
  usePreferences.setState({ sortBy: "given" });
  mockDiscoverAddressBooks.mockResolvedValue([BOOK]);
  mockListContacts.mockResolvedValue([]);
});

describe("new contact", () => {
  it("opens a blank form in edit mode from the header's + link", async () => {
    const router = renderApp("/contacts");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("link", { name: "Nouveau contact" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/contacts/a/new"));
    const article = await screen.findByRole("article");
    expect(article.getAttribute("data-mode")).toBe("edit");
    const [family, given] = await nameInputs();
    expect(family.value).toBe("");
    expect(given.value).toBe("");
    expect(screen.getByRole("heading", { level: 1, name: "Nouveau contact" })).toBeTruthy();
    // Nothing exists on the server yet, so there is nothing to manage.
    expect(screen.queryByRole("button", { name: "Gérer" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Supprimer le contact" })).toBeNull();
  });

  it("creates a vCard 3.0 in the selected book and opens its page", async () => {
    mockCreateCard.mockImplementation(async (_auth, href, vcardText) => ({
      href,
      etag: '"e1"',
      vcardText,
    }));
    const router = renderApp("/contacts/a/new");
    const user = userEvent.setup();
    const [family, given] = await nameInputs();

    await user.type(family, "Fortune");
    await user.type(given, "Sarah");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() => expect(mockCreateCard).toHaveBeenCalledTimes(1));
    const [auth, href, vcard] = mockCreateCard.mock.calls[0] ?? [];
    expect(auth).toEqual(AUTH);
    expect(vcard).toContain("VERSION:3.0");
    expect(vcard).toContain("N:Fortune;Sarah;;;");
    expect(vcard).toContain("FN:Sarah Fortune");
    const uid = vcard?.match(/^UID:(.+)$/m)?.[1]?.trim();
    expect(uid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(href).toBe(`${BOOK.href}${uid}.vcf`);

    await waitFor(() => expect(router.state.location.pathname).toBe(`/contacts/a/${uid}`));
    const article = await screen.findByRole("article");
    expect(article.getAttribute("data-mode")).toBe("view");
    expect(screen.getByRole("heading", { level: 1, name: "Sarah Fortune" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Enregistré");
  });

  it("opens on the name, with a mobile and an email to fill in", async () => {
    mockCreateCard.mockImplementation(async (_auth, href, vcardText) => ({
      href,
      etag: '"e1"',
      vcardText,
    }));
    renderApp("/contacts/a/new");
    const user = userEvent.setup();
    const [, given] = await nameInputs();
    await waitFor(() => expect(document.activeElement).toBe(given));

    expect(screen.getByLabelText(/^Adresse .*mail \(Autre\)$/)).toBeTruthy();

    // Leaving the name blank to start with the number is no mistake yet.
    await user.type(screen.getByLabelText("Numéro de téléphone (Mobile)"), "+41790001111");
    expect(screen.queryByText("Indiquez un nom, un prénom ou une organisation.")).toBeNull();
    await user.type(given, "Sarah");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() => expect(mockCreateCard).toHaveBeenCalledTimes(1));
    const vcard = mockCreateCard.mock.calls[0]?.[2];
    expect(vcard).toMatch(/^TEL;TYPE=cell:\+41790001111$/im);
    expect(vcard).not.toMatch(/^EMAIL/m);
  });

  it("opens on the last name when the list sorts by it", async () => {
    usePreferences.setState({ sortBy: "family" });
    renderApp("/contacts/a/new");
    const [family] = await nameInputs();
    await waitFor(() => expect(document.activeElement).toBe(family));
  });

  it("requires a name before anything is sent", async () => {
    renderApp("/contacts/a/new");
    const user = userEvent.setup();
    await nameInputs();

    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    expect(await screen.findByText("Indiquez un nom, un prénom ou une organisation.")).toBeTruthy();
    expect(mockCreateCard).not.toHaveBeenCalled();
    // Once asked for, the name stays asked for.
    const given = screen.getByLabelText("Prénom");
    await waitFor(() => expect(document.activeElement).toBe(given));
    await user.tab();
    expect(screen.getByText("Indiquez un nom, un prénom ou une organisation.")).toBeTruthy();
  });

  it("goes back to the list on cancel", async () => {
    const router = renderApp("/contacts/a/new");
    const user = userEvent.setup();
    await nameInputs();

    await user.click(screen.getByRole("button", { name: "Annuler" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/contacts/a"));
    expect(mockCreateCard).not.toHaveBeenCalled();
  });

  it("reports a 412 as an existing card, not as an edit conflict", async () => {
    mockCreateCard.mockRejectedValue(new DavError("exists", "CONFLICT"));
    const router = renderApp("/contacts/a/new");
    const user = userEvent.setup();
    const [family] = await nameInputs();

    await user.type(family, "Fortune");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    expect(await screen.findByText(/Ce contact existe déjà sur le serveur/)).toBeTruthy();
    expect(screen.queryByText("Ce contact a été modifié ailleurs.")).toBeNull();
    expect(router.state.location.pathname).toBe("/contacts/a/new");
  });
});
