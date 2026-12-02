/**
 * Component tests for the reading view's Manage menu: export, move and
 * delete, and where their failures show. Renders the real router with only
 * the dav layer and the file download mocked.
 */

import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DavError } from "@/dav";
import type { DavAddressBook, DavAuth, DavContactDetail } from "@/dav/types";
import { I18nProvider } from "@/i18n/react";
import { createQueryClient } from "@/queries";
import { routeTree } from "@/routeTree.gen";
import { usePreferences } from "@/store/preferences";
import { useSessionStore } from "@/store/session";

const mocks = vi.hoisted(() => ({
  discoverAddressBooks: vi.fn<(auth: DavAuth) => Promise<DavAddressBook[]>>(),
  listContacts:
    vi.fn<(auth: DavAuth, bookHref: string) => Promise<{ href: string; etag: string }[]>>(),
  fetchCards: vi.fn<(auth: DavAuth, hrefs: string[]) => Promise<DavContactDetail[]>>(),
  fetchCard: vi.fn<(auth: DavAuth, href: string) => Promise<DavContactDetail>>(),
  createCard:
    vi.fn<(auth: DavAuth, href: string, vcardText: string) => Promise<DavContactDetail>>(),
  updateCard: vi.fn(),
  deleteCard: vi.fn<(auth: DavAuth, href: string, etag: string) => Promise<void>>(),
  downloadText: vi.fn<(text: string, fileName: string) => void>(),
}));

vi.mock("@/dav", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/dav")>();
  return {
    ...actual,
    discoverAddressBooks: mocks.discoverAddressBooks,
    listContacts: mocks.listContacts,
    fetchCards: mocks.fetchCards,
    fetchCard: mocks.fetchCard,
    createCard: mocks.createCard,
    updateCard: mocks.updateCard,
    deleteCard: mocks.deleteCard,
    closeSession: async () => true,
  };
});

vi.mock("@/lib/vcf-file", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/vcf-file")>()),
  downloadText: mocks.downloadText,
}));

const AUTH: DavAuth = { username: "alice" };
const BOOK_A: DavAddressBook = {
  href: "https://dav.example.org/dav/books/a/",
  displayName: "Perso",
};
const BOOK_B: DavAddressBook = { href: "https://dav.example.org/dav/books/b/", displayName: "Pro" };
const JOHN_HREF = `${BOOK_A.href}john.vcf`;
const JANE_HREF = `${BOOK_A.href}jane.vcf`;

// As a server may hold it: a property Natel doesn't show, odd case and spacing.
const JOHN = [
  "BEGIN:VCARD",
  "VERSION:3.0",
  "UID:john",
  "fn:John Doe",
  "N:Doe;John;;;",
  "TEL;TYPE=CELL:+1-555-111-1111",
  "X-KEEP;X-P=1:as  written",
  "END:VCARD",
].join("\r\n");

/** The card and ETag the server answers with for John. */
let server: { text: string; etag: string };

beforeEach(async () => {
  cleanup();
  await new Promise((r) => setTimeout(r, 50));
  for (const [name, value] of [
    ["language", "fr-FR"],
    ["languages", ["fr-FR"]],
  ] as const) {
    Object.defineProperty(window.navigator, name, { get: () => value, configurable: true });
  }
  localStorage.clear();
  usePreferences.setState({ sortBy: "family", theme: null, showCardDates: false });
  useSessionStore.setState({ auth: AUTH, selectedBook: null });
  vi.resetAllMocks();
  server = { text: JOHN, etag: '"e"' };
  mocks.discoverAddressBooks.mockResolvedValue([BOOK_A, BOOK_B]);
  mocks.listContacts.mockImplementation(async (_auth, bookHref) =>
    bookHref === BOOK_A.href ? [{ href: JOHN_HREF, etag: server.etag }] : [],
  );
  mocks.fetchCards.mockImplementation(async (_auth, hrefs) =>
    hrefs.map((href) => ({ href, etag: server.etag, vcardText: server.text })),
  );
  mocks.fetchCard.mockImplementation(async (_auth, href) => ({
    href,
    etag: server.etag,
    vcardText: server.text,
  }));
  mocks.createCard.mockImplementation(async (_auth, href, vcardText) => ({
    href,
    etag: '"created"',
    vcardText,
  }));
  mocks.deleteCard.mockResolvedValue(undefined);
});

/** Opens the last of `entries`, with the others behind it in the history. */
async function renderPage(...entries: string[]) {
  const initialEntries = entries.length > 0 ? entries : ["/contacts/a/john"];
  window.history.replaceState({}, "", initialEntries.at(-1));
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries }),
  });
  const queryClient = createQueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <RouterProvider router={router} />
      </I18nProvider>
    </QueryClientProvider>,
  );
  const article = await screen.findByRole("article");
  return { router, article, queryClient, user: userEvent.setup() };
}

// jsdom applies no stylesheet: the phone's top bar and the wide screen's
// header both render their pill. The tests drive the first.
const manage = () => screen.getAllByRole("button", { name: "Gérer" })[0] as HTMLElement;
const entry = (name: string) => screen.getByRole("menuitem", { name });
const alert = () => screen.getByRole("alert");

/** A second contact in the book, to open while John's request runs. */
function addJane() {
  const jane = JOHN.replace("UID:john", "UID:jane")
    .replace("fn:John Doe", "fn:Jane Roe")
    .replace("N:Doe;John", "N:Roe;Jane");
  mocks.listContacts.mockImplementation(async (_auth, bookHref) =>
    bookHref === BOOK_A.href
      ? [
          { href: JOHN_HREF, etag: server.etag },
          { href: JANE_HREF, etag: '"j"' },
        ]
      : [],
  );
  mocks.fetchCards.mockImplementation(async (_auth, hrefs) =>
    hrefs.map((href) =>
      href === JANE_HREF
        ? { href, etag: '"j"', vcardText: jane }
        : { href, etag: server.etag, vcardText: server.text },
    ),
  );
}

/** A request left unanswered until the test settles it. */
function held<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const toast = () => screen.getByRole("status").textContent;

async function choose(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(manage());
  await user.click(entry(name));
}

async function confirmDelete(user: ReturnType<typeof userEvent.setup>) {
  await choose(user, "Supprimer le contact");
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Supprimer" }));
}

async function confirmMove(user: ReturnType<typeof userEvent.setup>) {
  await choose(user, "Déplacer vers un autre carnet");
  const dialog = screen.getByRole("dialog", { name: "Déplacer ce contact ?" });
  await user.click(within(dialog).getByRole("button", { name: "Déplacer" }));
}

describe("Manage menu", () => {
  it("sits beside Modifier in the top bar and in the reading view's header", async () => {
    await renderPage();
    const pills = screen.getAllByRole("button", { name: "Gérer" });
    expect(pills).toHaveLength(2);
    for (const pill of pills) {
      expect(pill.getAttribute("aria-haspopup")).toBe("menu");
      expect(pill.getAttribute("aria-expanded")).toBe("false");
      expect(pill.parentElement?.previousElementSibling?.textContent).toBe("Modifier");
    }
  });

  it("offers export, move, then delete last, and focuses the first entry", async () => {
    const { user } = await renderPage();
    await user.click(manage());

    expect(manage().getAttribute("aria-expanded")).toBe("true");
    const menu = screen.getByRole("menu", { name: "Gérer" });
    expect(manage().getAttribute("aria-controls")).toBe(menu.id);
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["Exporter", "Déplacer vers un autre carnet", "Supprimer le contact"]);
    expect(document.activeElement).toBe(entry("Exporter"));
    // The rule sets delete apart.
    expect(entry("Supprimer le contact").previousElementSibling?.tagName).toBe("HR");
  });

  it("moves between entries with the arrows, Home and End", async () => {
    const { user } = await renderPage();
    manage().focus();
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(entry("Exporter"));
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(entry("Déplacer vers un autre carnet"));
    await user.keyboard("{End}");
    expect(document.activeElement).toBe(entry("Supprimer le contact"));
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(entry("Exporter"));
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(entry("Supprimer le contact"));
    await user.keyboard("{Home}");
    expect(document.activeElement).toBe(entry("Exporter"));
  });

  it("closes on Esc and gives the focus back to its pill", async () => {
    const { user } = await renderPage();
    await user.click(manage());
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(manage());
  });

  it("closes on a press outside and on a second press on its pill", async () => {
    const { user, article } = await renderPage();
    await user.click(manage());
    await user.click(within(article).getByText("+1-555-111-1111"));
    expect(screen.queryByRole("menu")).toBeNull();

    await user.click(manage());
    await user.click(manage());
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("keeps the E key for itself while it has the focus", async () => {
    const { user, article } = await renderPage();
    await user.click(manage());
    await user.keyboard("e");
    await act(() => new Promise((r) => setTimeout(r, 100)));

    expect(article.getAttribute("data-mode")).toBe("view");
    expect(screen.getByRole("menu")).toBeTruthy();
  });

  it("offers no move with a single book", async () => {
    mocks.discoverAddressBooks.mockResolvedValue([BOOK_A]);
    const { user } = await renderPage();
    await user.click(manage());

    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Exporter",
      "Supprimer le contact",
    ]);
  });

  it("is absent from the form, which offers neither move nor delete", async () => {
    const { article } = await renderPage("/contacts/a/john?edit=true");
    expect(article.getAttribute("data-mode")).toBe("edit");

    expect(screen.queryByRole("button", { name: "Gérer" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Déplacer vers un autre carnet" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Supprimer le contact" })).toBeNull();
  });
});

describe("Manage — export", () => {
  it("fetches the card again and saves the server's text under the contact's name", async () => {
    const { user } = await renderPage();
    // Changed on the server since the list loaded: the file has that version.
    server = { text: JOHN.replace("as  written", "as  rewritten"), etag: '"e2"' };
    await choose(user, "Exporter");

    await waitFor(() => expect(mocks.downloadText).toHaveBeenCalledTimes(1));
    expect(mocks.fetchCard).toHaveBeenCalledWith(AUTH, JOHN_HREF);
    expect(mocks.downloadText).toHaveBeenCalledWith(`${server.text}\r\n`, "John Doe.vcf");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(manage());
  });

  it("shows the export failure toast and saves nothing when the card can't be fetched", async () => {
    mocks.fetchCard.mockRejectedValue(new DavError("offline", "NETWORK"));
    const { user } = await renderPage();
    await choose(user, "Exporter");

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Échec de l’export. Réessayez dans un instant.",
      ),
    );
    expect(mocks.downloadText).not.toHaveBeenCalled();
  });

  it("starts no second export while the card is being fetched", async () => {
    let answer: (detail: DavContactDetail) => void = () => {};
    mocks.fetchCard.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { user } = await renderPage();
    await choose(user, "Exporter");
    await waitFor(() => expect(mocks.fetchCard).toHaveBeenCalledTimes(1));

    await user.click(manage());
    expect(entry("Exporter").getAttribute("aria-disabled")).toBe("true");
    await user.click(entry("Exporter"));
    expect(mocks.fetchCard).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("menu")).toBeTruthy();

    await act(async () => answer({ href: JOHN_HREF, etag: '"e"', vcardText: JOHN }));
    await waitFor(() => expect(mocks.downloadText).toHaveBeenCalledTimes(1));
    expect(entry("Exporter").getAttribute("aria-disabled")).toBeNull();
  });
});

describe("Manage — delete", () => {
  it("asks for confirmation and sends a conditional DELETE", async () => {
    const { user, router } = await renderPage();
    await choose(user, "Supprimer le contact");
    const dialog = screen.getByRole("dialog", { name: "Supprimer John Doe ?" });
    expect(mocks.deleteCard).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Supprimer" }));

    await waitFor(() => expect(mocks.deleteCard).toHaveBeenCalledWith(AUTH, JOHN_HREF, '"e"'));
    await waitFor(() => expect(router.state.location.pathname).toBe("/contacts/a"));
    expect(screen.getByRole("status").textContent).toBe("Contact supprimé");
  });

  it("does nothing when the confirmation is cancelled, and gives the focus back to the pill", async () => {
    const { user, article } = await renderPage();
    await choose(user, "Supprimer le contact");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Annuler" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mocks.deleteCard).not.toHaveBeenCalled();
    expect(article.getAttribute("data-mode")).toBe("view");
    expect(document.activeElement).toBe(manage());
  });

  it("closes the confirmation on Esc and stays on the reading view", async () => {
    const { user, article, router } = await renderPage();
    await choose(user, "Supprimer le contact");
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mocks.deleteCard).not.toHaveBeenCalled();
    expect(article.getAttribute("data-mode")).toBe("view");
    expect(router.state.location.pathname).toBe("/contacts/a/john");
  });

  it("ignores E behind the confirmation", async () => {
    const { user, article } = await renderPage();
    await choose(user, "Supprimer le contact");
    await user.keyboard("e");
    await act(() => new Promise((r) => setTimeout(r, 100)));

    expect(article.getAttribute("data-mode")).toBe("view");
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("deletes with the ETag of the version shown when the confirmation opened", async () => {
    const { user, queryClient } = await renderPage();
    await choose(user, "Supprimer le contact");

    // Another client changes the card, and the list refetches behind the dialog.
    server = { text: JOHN.replace("111-1111", "999-9999"), etag: '"e2"' };
    await act(async () => {
      await queryClient.refetchQueries();
    });
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Supprimer" }));

    await waitFor(() => expect(mocks.deleteCard).toHaveBeenCalled());
    expect(mocks.deleteCard.mock.calls[0]?.[2]).toBe('"e"');
  });

  it("shows the conflict on the reading view with only a reload on 412, and stays on the contact", async () => {
    mocks.deleteCard.mockRejectedValueOnce(new DavError("Conflict", "CONFLICT"));
    const { user, router, article } = await renderPage();
    await confirmDelete(user);

    await waitFor(() =>
      expect(alert().textContent).toContain("Ce contact a été modifié ailleurs."),
    );
    expect(alert().textContent).toContain(
      "Rechargez-le pour voir les modifications avant de le supprimer.",
    );
    expect(article.contains(alert())).toBe(true);
    expect(within(alert()).getAllByRole("button")).toHaveLength(1);
    expect(within(alert()).getByRole("button", { name: "Recharger" })).toBeTruthy();
    expect(article.getAttribute("data-mode")).toBe("view");
    expect(router.state.location.pathname).toBe("/contacts/a/john");
    expect(mocks.deleteCard).toHaveBeenCalledTimes(1);
  });

  it("reloads the book on Recharger, shows the other version and drops the conflict", async () => {
    mocks.deleteCard.mockRejectedValueOnce(new DavError("Conflict", "CONFLICT"));
    const { user, article } = await renderPage();
    await confirmDelete(user);
    server = { text: JOHN.replace("111-1111", "999-9999"), etag: '"e2"' };
    await user.click(await screen.findByRole("button", { name: "Recharger" }));

    await within(article).findByText("+1-555-999-9999");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));

    // The next delete goes against the version now shown.
    await confirmDelete(user);
    await waitFor(() => expect(mocks.deleteCard).toHaveBeenLastCalledWith(AUTH, JOHN_HREF, '"e2"'));
  });

  it.each([
    ["NETWORK", /Erreur réseau\s: le contact a peut-être quand même été supprimé/],
    ["TIMEOUT", /le contact a peut-être quand même été supprimé/],
  ] as const)(
    "says on the reading view what a %s error means for the deletion",
    async (code, message) => {
      mocks.deleteCard.mockRejectedValueOnce(new DavError("No deletion", code));
      const { user, article, router } = await renderPage();
      await confirmDelete(user);

      await waitFor(() => expect(alert().textContent).toMatch(message));
      expect(article.getAttribute("data-mode")).toBe("view");
      expect(router.state.location.pathname).toBe("/contacts/a/john");
      expect(within(alert()).queryByRole("button", { name: "Recharger" })).toBeNull();

      await user.click(within(alert()).getByRole("button", { name: "Fermer" }));
      expect(screen.queryByRole("alert")).toBeNull();
    },
  );

  it("opens neither the form nor the menu while the DELETE is in flight", async () => {
    let finish: () => void = () => {};
    mocks.deleteCard.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const { user, article, router } = await renderPage();
    await confirmDelete(user);
    await waitFor(() => expect(mocks.deleteCard).toHaveBeenCalled());

    expect(manage().getAttribute("aria-disabled")).toBe("true");
    await user.click(manage());
    expect(screen.queryByRole("menu")).toBeNull();
    for (const edit of screen.getAllByRole("button", { name: /^Modifier( \(E\))?$/ })) {
      expect(edit).toHaveProperty("disabled", true);
    }
    expect(within(article).getByRole("button", { name: "Modifier le téléphone" })).toHaveProperty(
      "disabled",
      true,
    );
    // Away from the pill, which keeps the E key for its menu.
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    await user.keyboard("e");
    await user.keyboard("{Escape}");
    await act(() => new Promise((r) => setTimeout(r, 100)));
    expect(article.getAttribute("data-mode")).toBe("view");
    expect(router.state.location.pathname).toBe("/contacts/a/john");

    await act(async () => finish());
    await waitFor(() => expect(router.state.location.pathname).toBe("/contacts/a"));
    expect(screen.getByRole("status").textContent).toBe("Contact supprimé");
  });

  it("removes the failure box when another delete starts, and shows that one's failure", async () => {
    const second = held<void>();
    mocks.deleteCard
      .mockRejectedValueOnce(new DavError("Conflict", "CONFLICT"))
      .mockImplementationOnce(() => second.promise);
    const { user } = await renderPage();
    await confirmDelete(user);
    await waitFor(() => expect(alert().textContent).toContain("modifié ailleurs"));

    await confirmDelete(user);
    await waitFor(() => expect(mocks.deleteCard).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("alert")).toBeNull();

    await act(async () => second.reject(new DavError("offline", "NETWORK")));
    await waitFor(() => expect(alert().textContent).toMatch(/Erreur réseau/));
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(alert().textContent).not.toContain("modifié ailleurs");
  });

  it("says in a toast that the contact is deleted when its answer finds another contact open", async () => {
    addJane();
    const answer = held<void>();
    mocks.deleteCard.mockImplementationOnce(() => answer.promise);
    const { user, router } = await renderPage();
    await confirmDelete(user);
    await waitFor(() => expect(mocks.deleteCard).toHaveBeenCalled());
    await user.click(screen.getByRole("link", { name: /Jane/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/contacts/a/jane"));

    await act(async () => answer.resolve());
    await waitFor(() => expect(toast()).toBe("Contact supprimé"));
    expect(router.state.location.pathname).toBe("/contacts/a/jane");
  });

  it.each([
    ["CONFLICT", "«\u00a0John Doe\u00a0» n’a pas été supprimé"],
    ["NETWORK", "«\u00a0John Doe\u00a0» n’a peut-être pas été supprimé"],
  ] as const)(
    "names the contact in a toast when a %s refusal finds another contact open",
    async (code, message) => {
      addJane();
      const answer = held<void>();
      mocks.deleteCard.mockImplementationOnce(() => answer.promise);
      const { user, router } = await renderPage();
      await confirmDelete(user);
      await waitFor(() => expect(mocks.deleteCard).toHaveBeenCalled());
      await user.click(screen.getByRole("link", { name: /Jane/ }));
      await waitFor(() => expect(router.state.location.pathname).toBe("/contacts/a/jane"));

      await act(async () => answer.reject(new DavError("No deletion", code)));
      await waitFor(() => expect(toast()).toBe(message));
      expect(screen.queryByRole("alert")).toBeNull();
      expect(router.state.location.pathname).toBe("/contacts/a/jane");
    },
  );

  // The form's buttons refuse a delete in flight, but the browser's Back
  // can still land on an earlier `?edit` entry of the same contact.
  it("keeps Annuler and Esc off in a form the history opened under the DELETE", async () => {
    const answer = held<void>();
    mocks.deleteCard.mockImplementationOnce(() => answer.promise);
    const { user, router, article } = await renderPage(
      "/contacts/a/john?edit=true",
      "/contacts/a/john",
    );
    await confirmDelete(user);
    await waitFor(() => expect(mocks.deleteCard).toHaveBeenCalled());
    act(() => router.history.back());
    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("edit"));

    expect(screen.getByRole("button", { name: "Annuler" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "Enregistrer" })).toHaveProperty("disabled", true);
    await user.keyboard("{Escape}");
    expect(article.getAttribute("data-mode")).toBe("edit");

    await act(async () => answer.resolve());
    await waitFor(() => expect(router.state.location.pathname).toBe("/contacts/a"));
    expect(toast()).toBe("Contact supprimé");
  });

  it("doesn't ask about a group added under the DELETE, and Save asks once it failed", async () => {
    const answer = held<void>();
    mocks.deleteCard.mockImplementationOnce(() => answer.promise);
    const { user, router, article } = await renderPage(
      "/contacts/a/john?edit=true",
      "/contacts/a/john",
    );
    await confirmDelete(user);
    await waitFor(() => expect(mocks.deleteCard).toHaveBeenCalled());
    act(() => router.history.back());
    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("edit"));
    await user.type(screen.getByRole("combobox", { name: "Ajouter un groupe" }), "Club{Enter}");

    expect(screen.getByRole("button", { name: /Retirer de «\s?Club\s?»/ })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => answer.reject(new DavError("offline", "NETWORK")));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Enregistrer" })).toHaveProperty("disabled", false),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByRole("dialog", { name: /Comment stocker les groupes/ })).toBeTruthy();
    expect(mocks.updateCard).not.toHaveBeenCalled();
  });

  it("says in a toast that the delete failed when its answer finds the form open", async () => {
    const answer = held<void>();
    mocks.deleteCard.mockImplementationOnce(() => answer.promise);
    const { user, router, article } = await renderPage(
      "/contacts/a/john?edit=true",
      "/contacts/a/john",
    );
    await confirmDelete(user);
    await waitFor(() => expect(mocks.deleteCard).toHaveBeenCalled());
    act(() => router.history.back());
    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("edit"));

    await act(async () => answer.reject(new DavError("Conflict", "CONFLICT")));
    // The form's bar has a status of its own.
    await waitFor(() =>
      expect(screen.getAllByRole("status").map((status) => status.textContent)).toContain(
        "«\u00a0John Doe\u00a0» n’a pas été supprimé",
      ),
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Annuler" })).toHaveProperty("disabled", false),
    );
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("view"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("drops the conflict when the form opens, and saving then meets the edit conflict window", async () => {
    mocks.deleteCard.mockRejectedValueOnce(new DavError("Conflict", "CONFLICT"));
    mocks.updateCard.mockRejectedValueOnce(new DavError("Conflict", "CONFLICT"));
    const { user, article } = await renderPage();
    await confirmDelete(user);
    await waitFor(() => expect(alert()).toBeTruthy());

    await user.click(screen.getByRole("button", { name: "Modifier (E)" }));
    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("edit"));
    expect(screen.queryByText(/modifié ailleurs/)).toBeNull();

    await user.type(screen.getByDisplayValue("John"), "x");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(
      await screen.findByRole("dialog", { name: /Ce contact a changé ailleurs/ }),
    ).toBeTruthy();
    expect(mocks.updateCard.mock.calls[0]?.[2]).toBe('"e"');
  });
});

describe("Manage — move", () => {
  it("moves the card as the server has it, then opens it in the target book", async () => {
    const { user, router } = await renderPage();
    await choose(user, "Déplacer vers un autre carnet");
    const dialog = screen.getByRole("dialog", { name: "Déplacer ce contact ?" });
    // The only other book is chosen already, and the groups warning describes the dialog.
    expect(within(dialog).getByRole("radio", { name: "Pro" })).toHaveProperty("checked", true);
    expect(dialog.getAttribute("aria-describedby")).toBeTruthy();
    expect(mocks.createCard).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Déplacer" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/contacts/b/john"));
    expect(mocks.createCard).toHaveBeenCalledWith(AUTH, `${BOOK_B.href}john.vcf`, `${JOHN}\r\n`);
    expect(mocks.deleteCard).toHaveBeenCalledWith(AUTH, JOHN_HREF, '"e"');
    expect(screen.getByRole("status").textContent).toBe("Déplacé vers « Pro »");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes the dialog on Esc without moving", async () => {
    const { user } = await renderPage();
    await choose(user, "Déplacer vers un autre carnet");
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mocks.fetchCard).not.toHaveBeenCalled();
    expect(mocks.createCard).not.toHaveBeenCalled();
  });

  it("writes nothing and shows the conflict on the reading view when the card changed elsewhere", async () => {
    const { user, router, article } = await renderPage();
    server = { text: JOHN.replace("111-1111", "999-9999"), etag: '"e2"' };
    await confirmMove(user);

    await waitFor(() =>
      expect(alert().textContent).toContain("Ce contact a été modifié ailleurs."),
    );
    expect(alert().textContent).toContain(
      "Rechargez-le pour voir les modifications avant de le déplacer.",
    );
    expect(article.contains(alert())).toBe(true);
    expect(within(alert()).getAllByRole("button")).toHaveLength(1);
    expect(mocks.createCard).not.toHaveBeenCalled();
    expect(mocks.deleteCard).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(router.state.location.pathname).toBe("/contacts/a/john");

    await user.click(within(alert()).getByRole("button", { name: "Recharger" }));
    await within(article).findByText("+1-555-999-9999");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("moves the version shown when the dialog opened, not one refetched behind it", async () => {
    const { user, queryClient } = await renderPage();
    await choose(user, "Déplacer vers un autre carnet");
    server = { text: JOHN.replace("111-1111", "999-9999"), etag: '"e2"' };
    await act(async () => {
      await queryClient.refetchQueries();
    });
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Déplacer" }));

    await waitFor(() => expect(alert().textContent).toContain("avant de le déplacer"));
    expect(mocks.createCard).not.toHaveBeenCalled();
  });

  it("says on the reading view that nothing moved after a network error", async () => {
    mocks.fetchCard.mockRejectedValue(new DavError("offline", "NETWORK"));
    const { user, router, article } = await renderPage();
    await confirmMove(user);

    await waitFor(() =>
      expect(alert().textContent).toContain("Erreur réseau : rien n’a été déplacé."),
    );
    expect(article.contains(alert())).toBe(true);
    expect(mocks.createCard).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe("/contacts/a/john");
    expect(article.getAttribute("data-mode")).toBe("view");
  });

  it("shows the conflict when the source refuses the delete, after undoing the copy", async () => {
    mocks.deleteCard.mockRejectedValueOnce(new DavError("Conflict", "CONFLICT"));
    const { user } = await renderPage();
    await confirmMove(user);

    await waitFor(() => expect(alert().textContent).toContain("avant de le déplacer"));
    expect(mocks.deleteCard).toHaveBeenNthCalledWith(1, AUTH, JOHN_HREF, '"e"');
    expect(mocks.deleteCard).toHaveBeenNthCalledWith(
      2,
      AUTH,
      `${BOOK_B.href}john.vcf`,
      '"created"',
    );
  });

  it("says the contact may be in both books when the delete's answer is lost", async () => {
    mocks.deleteCard.mockRejectedValueOnce(new DavError("offline", "NETWORK"));
    const { user } = await renderPage();
    await confirmMove(user);

    await waitFor(() => expect(alert().textContent).toMatch(/peut-être encore dans celui-ci/));
    expect(mocks.deleteCard).toHaveBeenCalledTimes(1);
  });

  it("keeps the dialog, without response, while the move runs", async () => {
    let answer: (detail: DavContactDetail) => void = () => {};
    mocks.fetchCard.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { user, router } = await renderPage();
    await confirmMove(user);

    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-busy")).toBe("true");
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBe(dialog);

    await act(async () => answer({ href: JOHN_HREF, etag: '"e"', vcardText: JOHN }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/contacts/b/john"));
  });

  // The dialog covers the list while the move runs: only the browser's
  // history leaves the page.
  it("says in a toast where the contact went when its answer finds another contact open", async () => {
    addJane();
    const read = held<DavContactDetail>();
    mocks.fetchCard.mockImplementationOnce(() => read.promise);
    const { user, router } = await renderPage();
    await confirmMove(user);
    await waitFor(() => expect(mocks.fetchCard).toHaveBeenCalled());
    await act(() =>
      router.navigate({ to: "/contacts/$book/$id", params: { book: "a", id: "jane" } }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await act(async () => read.resolve({ href: JOHN_HREF, etag: '"e"', vcardText: JOHN }));
    await waitFor(() => expect(toast()).toBe("Déplacé vers «\u00a0Pro\u00a0»"));
    expect(mocks.deleteCard).toHaveBeenCalledWith(AUTH, JOHN_HREF, '"e"');
    expect(router.state.location.pathname).toBe("/contacts/a/jane");
  });

  it.each([
    ["nothing moved", false, "«\u00a0John Doe\u00a0» n’a pas été déplacé"],
    [
      "the delete's answer is lost",
      true,
      "«\u00a0John Doe\u00a0» est peut-être dans les deux carnets",
    ],
  ] as const)(
    "names the contact in a toast when %s and another contact is open",
    async (_case, copied, message) => {
      addJane();
      const read = held<DavContactDetail>();
      mocks.fetchCard.mockImplementationOnce(() => read.promise);
      mocks.deleteCard.mockRejectedValueOnce(new DavError("offline", "NETWORK"));
      const { user, router } = await renderPage();
      await confirmMove(user);
      await waitFor(() => expect(mocks.fetchCard).toHaveBeenCalled());
      await act(() =>
        router.navigate({ to: "/contacts/$book/$id", params: { book: "a", id: "jane" } }),
      );
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

      await act(async () => {
        if (copied) read.resolve({ href: JOHN_HREF, etag: '"e"', vcardText: JOHN });
        else read.reject(new DavError("offline", "NETWORK"));
      });
      await waitFor(() => expect(toast()).toBe(message));
      expect(mocks.createCard).toHaveBeenCalledTimes(copied ? 1 : 0);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(router.state.location.pathname).toBe("/contacts/a/jane");
    },
  );
});
