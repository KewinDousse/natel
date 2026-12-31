/**
 * Component tests for the contact EDIT mode.
 *
 * Renders the real router with the real vCard parse (only the dav layer is
 * mocked), in ?edit mode. Tests are kept simple and isolated to avoid
 * inter-test interference with TanStack Router memory history.
 */

import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ContactPage } from "@/components/contact-page";
import { DavError } from "@/dav";
import type { DavAddressBook, DavAuth } from "@/dav/types";
import { I18nProvider } from "@/i18n/react";
import { createQueryClient } from "@/queries";
import { routeTree } from "@/routeTree.gen";
import { usePreferences } from "@/store/preferences";
import { useSessionStore } from "@/store/session";
import { parse } from "@/vcard";

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const {
  mockDiscoverAddressBooks,
  mockListContacts,
  mockFetchCards,
  mockFetchCard,
  mockUpdateCard,
  mockDeleteCard,
} = vi.hoisted(() => ({
  mockDiscoverAddressBooks: vi.fn<(auth: DavAuth) => Promise<DavAddressBook[]>>(),
  mockListContacts:
    vi.fn<(auth: DavAuth, bookHref: string) => Promise<{ href: string; etag: string }[]>>(),
  mockFetchCards:
    vi.fn<
      (
        auth: DavAuth,
        hrefs: string[],
      ) => Promise<Array<{ href: string; etag: string; vcardText: string }>>
    >(),
  mockFetchCard:
    vi.fn<
      (auth: DavAuth, href: string) => Promise<{ href: string; etag: string; vcardText: string }>
    >(),
  mockUpdateCard:
    vi.fn<
      (
        auth: DavAuth,
        href: string,
        etag: string,
        vcardText: string,
      ) => Promise<{ href: string; etag: string }>
    >(),
  mockDeleteCard: vi.fn<(auth: DavAuth, href: string, etag: string) => Promise<void>>(),
}));

vi.mock("@/dav", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/dav")>();
  return {
    ...actual,
    discoverAddressBooks: mockDiscoverAddressBooks,
    listContacts: mockListContacts,
    fetchCards: mockFetchCards,
    fetchCard: mockFetchCard,
    updateCard: mockUpdateCard,
    deleteCard: mockDeleteCard,
    // Sign-outs the server confirms.
    closeSession: async () => true,
  };
});

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const AUTH: DavAuth = {
  username: "alice",
};

const BOOK_A: DavAddressBook = {
  href: "https://dav.example.org/dav/books/a/",
  displayName: "Perso",
};

const CARD_EDITABLE = [
  "BEGIN:VCARD",
  "VERSION:3.0",
  "UID:editable",
  "FN:John Doe",
  "N:Doe;John;;;",
  "TEL;TYPE=CELL:+1-555-111-1111",
  "TEL;TYPE=WORK:+1-555-222-2222",
  "EMAIL;TYPE=WORK:john@work.example",
  "EMAIL;TYPE=HOME:john@home.example",
  "ADR;TYPE=HOME:;;123 Main St;Springfield;;12345;US",
  "BDAY:1987-03-14",
  "END:VCARD",
].join("\r\n");

const CARD_MINIMAL = [
  "BEGIN:VCARD",
  "VERSION:3.0",
  "UID:minimal",
  "FN:Minimal",
  "N:Min;Minimal;;;",
  "END:VCARD",
].join("\r\n");

const CARD_BLANK_PHONE = [
  "BEGIN:VCARD",
  "VERSION:3.0",
  "UID:blankphone",
  "FN:Noa Blanc",
  "N:Blanc;Noa;;;",
  "TEL:",
  "END:VCARD",
].join("\r\n");

const CARD_TEXT_BDAY = [
  "BEGIN:VCARD",
  "VERSION:3.0",
  "UID:textbday",
  "FN:Text Bday",
  "N:Bday;Text;;;",
  "BDAY;VALUE=text:circa 1987",
  "END:VCARD",
].join("\r\n");

const CARD_ORG = [
  "BEGIN:VCARD",
  "VERSION:3.0",
  "UID:org",
  "FN:Garage du Lac",
  "N:;;;;",
  "ORG:Garage du Lac",
  "EMAIL;TYPE=INTERNET:info@garage.example",
  "X-SOCIALPROFILE;TYPE=mastodon:https://social.example/@garage",
  "END:VCARD",
].join("\r\n");

const cardWithUrl = (uid: string, url: string) =>
  [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `UID:${uid}`,
    `FN:${uid}`,
    `N:${uid};;;;`,
    `URL:${url}`,
    "END:VCARD",
  ].join("\r\n");

const CARD_REGION = [
  "BEGIN:VCARD",
  "VERSION:3.0",
  "UID:region",
  "FN:Ada Elm",
  "N:Elm;Ada;;;",
  "ADR;TYPE=WORK:;;1 Elm St;Austin;TX;73301;US",
  "END:VCARD",
].join("\r\n");

const CARD_ONE_PHONE = [
  "BEGIN:VCARD",
  "VERSION:3.0",
  "UID:onephone",
  "FN:Lia Roch",
  "N:Roch;Lia;;;",
  "TEL;TYPE=CELL:+41790001111",
  "ADR;TYPE=HOME:;;1 Elm St;Austin;;73301;US",
  "END:VCARD",
].join("\r\n");

const CARD_DATED = [
  "BEGIN:VCARD",
  "VERSION:3.0",
  "UID:dated",
  "FN:Lina Moret",
  "N:Moret;Lina;;;",
  "X-CREATED:20210418",
  "REV:2026-11-12T12:30:00Z",
  "END:VCARD",
].join("\r\n");

const CARDS: Record<string, string> = {
  dated: CARD_DATED,
  editable: CARD_EDITABLE,
  fburl: cardWithUrl("fburl", "fb://profile/0123456789"),
  bareurl: cardWithUrl("bareurl", "website.example"),
  region: CARD_REGION,
  minimal: CARD_MINIMAL,
  textbday: CARD_TEXT_BDAY,
  org: CARD_ORG,
  onephone: CARD_ONE_PHONE,
  blankphone: CARD_BLANK_PHONE,
};

// ---------------------------------------------------------------------------
// Setup helpers
// ---------------------------------------------------------------------------

function setLanguage(lang: string) {
  Object.defineProperty(window.navigator, "language", {
    get: () => lang,
    configurable: true,
  });
  Object.defineProperty(window.navigator, "languages", {
    get: () => [lang],
    configurable: true,
  });
}

function shimMatchMedia() {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string): MediaQueryList =>
      ({
        matches: true,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }) as unknown as MediaQueryList,
  });
}

function setupMocks() {
  mockDiscoverAddressBooks.mockResolvedValue([BOOK_A]);
  const entries = Object.entries(CARDS);
  mockListContacts.mockImplementation(async (_auth, bookHref) =>
    bookHref === BOOK_A.href
      ? entries.map(([uid]) => ({
          href: `https://dav.example.org/dav/books/a/${uid}.vcf`,
          etag: `"${uid}"`,
        }))
      : [],
  );
  mockFetchCards.mockImplementation(async (_auth, hrefs) =>
    hrefs.map((href) => ({
      href,
      etag: '"e"',
      vcardText: CARDS[href.split("/").at(-1)?.replace(".vcf", "") ?? ""] ?? "",
    })),
  );
  mockFetchCard.mockImplementation(async (_auth, href) => {
    const vcardText = CARDS[href.split("/").at(-1)?.replace(".vcf", "") ?? ""] ?? "";
    return { href, etag: '"e"', vcardText };
  });
  mockUpdateCard.mockImplementation(async (_auth, href, _etag, vcardText) => ({
    href,
    etag: '"new-etag"',
    vcardText,
  }));
  mockDeleteCard.mockResolvedValue(undefined);
}

beforeEach(async () => {
  cleanup();
  // Give async React cleanup time to settle
  await new Promise((r) => setTimeout(r, 50));
  setLanguage("fr-FR");
  shimMatchMedia();
  localStorage.clear();
  usePreferences.setState({ sortBy: "family", theme: null, showCardDates: false });
  useSessionStore.setState({ auth: null, selectedBook: null });
  vi.resetAllMocks();
  setupMocks();
});

function renderEditView(id: string) {
  return renderPage(`/contacts/a/${id}?edit=true`);
}

async function renderPage(path: string) {
  useSessionStore.setState({ auth: AUTH, selectedBook: null });
  window.history.replaceState({}, "", path);
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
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
  return { router, article, queryClient };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("edit mode — enter/leave", () => {
  it("renders edit UI when ?edit is in the URL", async () => {
    const { article } = await renderEditView("editable");
    expect(article.getAttribute("data-mode")).toBe("edit");
    expect(screen.getByRole("button", { name: "Enregistrer" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Annuler" })).toBeTruthy();
  });

  it("renders view mode when ?edit is absent", async () => {
    useSessionStore.setState({ auth: AUTH, selectedBook: null });
    window.history.replaceState({}, "", "/contacts/a/editable");
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ["/contacts/a/editable"] }),
    });
    render(
      <QueryClientProvider client={createQueryClient()}>
        <I18nProvider>
          <RouterProvider router={router} />
        </I18nProvider>
      </QueryClientProvider>,
    );
    const article = await screen.findByRole("article");
    expect(article.getAttribute("data-mode")).toBe("view");
  });
});

describe("adding a phone from the reading view", () => {
  const ADD_PHONE = "Ajouter un téléphone";

  it("leaves without asking when nothing is typed", async () => {
    const { article } = await renderPage("/contacts/a/minimal");
    const user = userEvent.setup();
    await user.click(within(article).getByRole("button", { name: ADD_PHONE }));
    const added = await waitFor(() => {
      const input = article.querySelector('input[type="tel"]');
      expect(document.activeElement).toBe(input);
      return input;
    });
    expect(added).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("view"));
    expect(screen.queryByRole("dialog")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Modifier (E)" }));
    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("edit"));
    await act(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    expect(article.querySelector('input[type="tel"]')).toBeNull();
  });

  it("adds nothing when the history opens the form again", async () => {
    const { article, router } = await renderPage("/contacts/a/minimal");
    await userEvent.setup().click(within(article).getByRole("button", { name: ADD_PHONE }));
    await waitFor(() => expect(article.querySelector('input[type="tel"]')).not.toBeNull());
    await act(() =>
      router.navigate({ to: "/contacts/$book/$id", params: { book: "a", id: "minimal" } }),
    );
    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("view"));
    act(() => router.history.back());
    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("edit"));
    expect(article.querySelector('input[type="tel"]')).toBeNull();
  });

  it("opens the blank phone the card holds instead of adding a second one", async () => {
    const { article } = await renderPage("/contacts/a/blankphone");
    expect(within(article).getByRole("button", { name: ADD_PHONE })).toBeTruthy();
    expect(within(article).queryByRole("link", { name: "Appeler" })).toBeNull();
    expect(article.querySelector('a[href="tel:"]')).toBeNull();

    const user = userEvent.setup();
    await user.click(within(article).getByRole("button", { name: ADD_PHONE }));
    await waitFor(() =>
      expect(document.activeElement).toBe(article.querySelector('input[type="tel"]')),
    );
    expect(article.querySelectorAll('input[type="tel"]')).toHaveLength(1);
    await user.keyboard("0790001111");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(mockUpdateCard).toHaveBeenCalledTimes(1));
    expect(mockUpdateCard.mock.calls[0]?.[3].match(/^TEL.*$/gm)).toEqual(["TEL:0790001111"]);
  });

  it("focuses the added phone right after the only one was removed", async () => {
    const { article } = await renderEditView("onephone");
    const user = userEvent.setup();
    await user.click(within(article).getByRole("button", { name: "Supprimer le numéro" }));
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("view"));
    await user.click(await within(article).findByRole("button", { name: ADD_PHONE }));
    await waitFor(() => {
      const inputs = article.querySelectorAll<HTMLInputElement>('input[type="tel"]');
      expect(inputs).toHaveLength(1);
      expect(inputs[0]?.value).toBe("");
      expect(document.activeElement).toBe(inputs[0]);
    });
  });
});

describe("edit mode — add/remove fields", () => {
  it("shows add phone button and adds a row under the others, focused", async () => {
    const { article } = await renderEditView("editable");
    const addBtn = within(article).getByText("Ajouter un téléphone");
    const user = userEvent.setup();
    await user.click(addBtn);
    const telInputs = article.querySelectorAll('input[type="tel"]');
    expect(telInputs.length).toBe(3);
    await waitFor(() => expect(document.activeElement).toBe(telInputs[2]));
  });

  it("shows add email button and adds a row", async () => {
    const { article } = await renderEditView("editable");
    const addBtn = within(article).getByText("Ajouter un e\u2060-\u2060mail");
    const user = userEvent.setup();
    await user.click(addBtn);
    const emailInputs = article.querySelectorAll('input[type="email"]');
    expect(emailInputs.length).toBe(3);
  });

  it("saves another change without the phone left blank", async () => {
    const { article } = await renderEditView("minimal");
    const user = userEvent.setup();
    await user.click(within(article).getByText("Ajouter un téléphone"));
    // The added field takes the focus a frame later.
    await waitFor(() =>
      expect(document.activeElement).toBe(article.querySelector('input[type="tel"]')),
    );
    await user.type(within(article).getByLabelText("Prénom"), "e");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(mockUpdateCard).toHaveBeenCalledTimes(1));
    const sent = mockUpdateCard.mock.calls[0]?.[3];
    expect(sent).toContain("N:Min;Minimale;;;");
    expect(sent).not.toContain("TEL");
  });

  it("leaves without asking when the added phone is blank", async () => {
    const { article } = await renderEditView("minimal");
    const user = userEvent.setup();
    await user.click(within(article).getByText("Ajouter un téléphone"));
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("view"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(article.querySelector('a[href^="tel:"]')).toBeNull();
  });

  it("does not show a blank phone the card holds", async () => {
    const { article } = await renderEditView("blankphone");
    await userEvent.setup().click(screen.getByRole("button", { name: "Annuler" }));
    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("view"));
    expect(article.querySelector('a[href^="tel:"]')).toBeNull();
    expect(within(article).queryByRole("link", { name: "Appeler" })).toBeNull();
  });

  it("removes a tel row", async () => {
    const { article } = await renderEditView("editable");
    const user = userEvent.setup();
    const removeButtons = within(article).getAllByRole("button", { name: "Supprimer le numéro" });
    await user.click(removeButtons[0]!);
    const telInputs = article.querySelectorAll('input[type="tel"]');
    expect(telInputs.length).toBe(1);
  });

  it("shows add address button when no address", async () => {
    const { article } = await renderEditView("minimal");
    await userEvent
      .setup()
      .click(within(article).getByRole("button", { name: "Ajouter une information" }));
    expect(screen.getByRole("menuitem", { name: "Ajouter une adresse" })).toBeTruthy();
  });

  it("shows add birthday button when no birthday", async () => {
    const { article } = await renderEditView("minimal");
    await userEvent
      .setup()
      .click(within(article).getByRole("button", { name: "Ajouter une information" }));
    expect(screen.getByRole("menuitem", { name: "Ajouter un anniversaire" })).toBeTruthy();
  });
});

describe("edit mode — address type", () => {
  it("shows the address's own type in the select", async () => {
    const { article } = await renderEditView("editable");
    const section = article.querySelector("#sec-adr");
    const select = section?.querySelector("select");
    expect(select?.value).toBe("home");
  });
});

describe("edit mode — addresses", () => {
  it("leaves letters to the keyboard for a postal code", async () => {
    await renderEditView("editable");
    expect(screen.getByLabelText("Code postal").getAttribute("inputmode")).toBeNull();
  });

  it("adds an address with a custom label and a complement, then saves both", async () => {
    const { article } = await renderEditView("editable");
    const user = userEvent.setup();
    const section = article.querySelector<HTMLElement>("#sec-adr");
    if (!section) throw new Error("no address section");

    await user.type(within(section).getByLabelText("Complément (c/o, bâtiment…)"), "c/o Vi");
    await user.click(within(section).getByRole("button", { name: "Ajouter une adresse" }));
    const streets = within(section).getAllByLabelText("Rue");
    expect(streets).toHaveLength(2);
    await waitFor(() => expect(document.activeElement).toBe(streets[1]));
    expect(within(article).getByRole("heading", { name: "Adresses" })).toBeTruthy();

    await user.type(streets[1] as HTMLElement, "Quai 2");
    await user.type(within(section).getAllByLabelText("Localité")[1] as HTMLElement, "Zaun");
    const types = within(section).getAllByRole("combobox", { name: "Type d’adresse" });
    await user.selectOptions(types[1] as HTMLElement, "Libellé…");
    await user.type(within(section).getByLabelText("Libellé"), "Atelier");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() => expect(mockUpdateCard).toHaveBeenCalledTimes(1));
    const sent = mockUpdateCard.mock.calls[0]?.[3] ?? "";
    expect(sent).toContain("ADR;TYPE=HOME:;c/o Vi;123 Main St;Springfield;;12345;US");
    expect(sent).toContain("ITEM1.ADR:;;Quai 2;Zaun;;;");
    expect(sent).toContain("ITEM1.X-ABLABEL:Atelier");
  });

  it("edits an address's region in its own field, between locality and country", async () => {
    const { article } = await renderEditView("editable");
    const user = userEvent.setup();
    const section = article.querySelector<HTMLElement>("#sec-adr");
    if (!section) throw new Error("no address section");

    const fields = within(section).getAllByRole("textbox");
    const region = within(section).getByLabelText("État ou région");
    const at = (label: string) => fields.indexOf(within(section).getByLabelText(label));
    expect(fields.indexOf(region)).toBe(at("Localité") + 1);
    expect(fields.indexOf(region)).toBe(at("Pays") - 1);

    await user.type(region, "IL");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() => expect(mockUpdateCard).toHaveBeenCalledTimes(1));
    expect(mockUpdateCard.mock.calls[0]?.[3]).toContain(
      "ADR;TYPE=HOME:;;123 Main St;Springfield;IL;12345;US",
    );
  });

  it("shows the region a card has, and replaces it alone", async () => {
    const { article } = await renderEditView("region");
    const user = userEvent.setup();
    const section = article.querySelector<HTMLElement>("#sec-adr");
    if (!section) throw new Error("no address section");

    const region = within(section).getByLabelText<HTMLInputElement>("État ou région");
    expect(region.value).toBe("TX");
    await user.clear(region);
    await user.type(region, "CA");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() => expect(mockUpdateCard).toHaveBeenCalledTimes(1));
    expect(mockUpdateCard.mock.calls[0]?.[3]).toContain(
      "ADR;TYPE=WORK:;;1 Elm St;Austin;CA;73301;US",
    );
  });

  it("removes an address, and offers to add one again once none is left", async () => {
    const { article } = await renderEditView("editable");
    const user = userEvent.setup();

    await user.click(within(article).getByRole("button", { name: "Supprimer l’adresse" }));
    expect(article.querySelector("#sec-adr")).toBeNull();
    await userEvent
      .setup()
      .click(within(article).getByRole("button", { name: "Ajouter une information" }));
    expect(screen.getByRole("menuitem", { name: "Ajouter une adresse" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() => expect(mockUpdateCard).toHaveBeenCalledTimes(1));
    expect(mockUpdateCard.mock.calls[0]?.[3]).not.toContain("ADR");
  });
});

describe("edit mode — validation", () => {
  it("rejects invalid email on save", async () => {
    await renderEditView("editable");
    const user = userEvent.setup();

    const emailInputs = await screen.findAllByDisplayValue("john@work.example");
    const firstEmail = emailInputs[0];
    if (!firstEmail) return;
    await user.clear(firstEmail);
    await user.type(firstEmail, "not-an-email");
    await user.tab();

    const saveBtn = screen.getByRole("button", { name: "Enregistrer" });
    await user.click(saveBtn);

    expect(await screen.findByText("Adresse e\u2060-\u2060mail invalide")).toBeTruthy();
    expect(mockUpdateCard).not.toHaveBeenCalled();
  });

  it.each([
    ["fburl", "fb://profile/0123456789"],
    ["bareurl", "website.example"],
  ])("saves other fields of a card whose website another client wrote (%s)", async (id, url) => {
    await renderEditView(id);
    const user = userEvent.setup();

    await user.type(screen.getAllByLabelText("Prénom")[0] as HTMLElement, "Ada");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() => expect(mockUpdateCard).toHaveBeenCalledTimes(1));
    expect(mockUpdateCard.mock.calls[0]?.[3]).toContain(`URL:${url}`);
  });

  it("saves a website typed without a scheme as an https URL", async () => {
    await renderEditView("fburl");
    const user = userEvent.setup();

    const website = screen.getByLabelText("Site web");
    await user.clear(website);
    await user.type(website, "website.example");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() => expect(mockUpdateCard).toHaveBeenCalledTimes(1));
    expect(mockUpdateCard.mock.calls[0]?.[3]).toContain("URL:https://website.example");
  });
});

describe("edit mode — name fields", () => {
  it("come in the order the list sorts by", async () => {
    usePreferences.setState({ sortBy: "given" });
    const { article } = await renderEditView("editable");
    const labels = within(article)
      .getAllByText(/^(Nom|Prénom)$/)
      .map((label) => label.textContent);
    expect(labels).toEqual(["Prénom", "Nom"]);
  });
});

describe("edit mode — field types", () => {
  it("shows Autre for an e-mail typed only INTERNET, and offers no Mobile for e-mails", async () => {
    await renderEditView("org");
    const select = screen.getByRole("combobox", { name: "Type d’adresse e\u2060-\u2060mail" });
    expect((select as HTMLSelectElement).value).toBe("");
    const options = within(select)
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(options).toEqual(["Domicile", "Travail", "Autre"]);
  });

  it("offers Mobile for phone numbers", async () => {
    await renderEditView("editable");
    const [select] = screen.getAllByRole("combobox", { name: "Type de numéro" });
    const options = within(select as HTMLElement)
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(options).toEqual(["Mobile", "Travail", "Domicile", "Autre"]);
  });
});

describe("edit mode — names", () => {
  it("saves a card that has only an organisation", async () => {
    await renderEditView("org");
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Fonction"), "Réparations");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() => expect(mockUpdateCard).toHaveBeenCalledTimes(1));
    const vcardText = mockUpdateCard.mock.calls[0]?.[3] ?? "";
    expect(vcardText).toContain("FN:Garage du Lac");
    expect(vcardText).toContain("ORG:Garage du Lac");
    expect(screen.queryByText("Indiquez un nom, un prénom ou une organisation.")).toBeNull();
  });

  it("asks for a name, a first name or an organisation when all three are empty", async () => {
    await renderEditView("minimal");
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText("Nom"));
    await user.clear(screen.getByLabelText("Prénom"));
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    expect(await screen.findByText("Indiquez un nom, un prénom ou une organisation.")).toBeTruthy();
    expect(mockUpdateCard).not.toHaveBeenCalled();
  });
});

describe("edit mode — fields to fix on save", () => {
  it("counts them in the bar and moves the focus to the first one", async () => {
    await renderEditView("editable");
    const user = userEvent.setup();
    const [email] = await screen.findAllByDisplayValue("john@work.example");
    if (!email) throw new Error("no e-mail field");
    await user.clear(email);
    await user.type(email, "not-an-email");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    expect(await screen.findByText("1 champ à corriger")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(email));
    expect(mockUpdateCard).not.toHaveBeenCalled();
  });
});

describe("edit mode — optional sections", () => {
  it("opens the website field from the information menu and focuses it", async () => {
    const { article } = await renderEditView("minimal");
    expect(within(article).queryByLabelText("Site web")).toBeNull();
    const user = userEvent.setup();
    await user.click(within(article).getByRole("button", { name: "Ajouter une information" }));
    await user.click(screen.getByRole("menuitem", { name: "Ajouter un site web" }));

    const url = within(article).getByLabelText("Site web");
    await waitFor(() => expect(document.activeElement).toBe(url));
    await user.click(within(article).getByRole("button", { name: "Ajouter une information" }));
    expect(screen.queryByRole("menuitem", { name: "Ajouter un site web" })).toBeNull();
  });

  it("opens the note from the information menu and focuses it", async () => {
    const { article } = await renderEditView("minimal");
    const user = userEvent.setup();
    await user.click(within(article).getByRole("button", { name: "Ajouter une information" }));
    await user.click(screen.getByRole("menuitem", { name: "Ajouter une note" }));

    const note = within(article).getByLabelText("Note");
    await waitFor(() => expect(document.activeElement).toBe(note));
  });
});

describe("edit mode — optional sections after a save", () => {
  it("shows a note saved earlier when the form opens again", async () => {
    const { article } = await renderEditView("minimal");
    const user = userEvent.setup();
    await user.click(within(article).getByRole("button", { name: "Ajouter une information" }));
    await user.click(screen.getByRole("menuitem", { name: "Ajouter une note" }));
    await user.type(within(article).getByLabelText("Note"), "Rappeler lundi");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("view"));

    await user.keyboard("e");
    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("edit"));
    expect((within(article).getByLabelText("Note") as HTMLTextAreaElement).value).toBe(
      "Rappeler lundi",
    );
    await user.click(within(article).getByRole("button", { name: "Ajouter une information" }));
    expect(screen.queryByRole("menuitem", { name: "Ajouter une note" })).toBeNull();
  });
});

describe("edit mode — information not shown", () => {
  it("lists the card's other properties in a dialog, as they are written", async () => {
    const { article } = await renderEditView("org");
    const user = userEvent.setup();
    await user.click(
      within(article).getByRole("button", { name: "1 autre information non affichée" }),
    );

    const dialog = await screen.findByRole("dialog", { name: "Informations non affichées" });
    expect(dialog.textContent).toContain(
      "X-SOCIALPROFILE;TYPE=mastodon:https://social.example/@garage",
    );
  });

  it("lists the creation date while the reading view hides it", async () => {
    const { article } = await renderEditView("dated");
    const user = userEvent.setup();
    await user.click(
      within(article).getByRole("button", { name: "1 autre information non affichée" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Informations non affichées" });
    expect(dialog.textContent).toContain("X-CREATED:20210418");
  });

  it("leaves out the creation date the reading view shows", async () => {
    usePreferences.setState({ showCardDates: true });
    const { article, router } = await renderEditView("dated");
    expect(within(article).queryByRole("button", { name: /non affichée/ })).toBeNull();
    await act(() => router.navigate({ to: "/contacts/a/dated" }));
    await waitFor(() =>
      expect(document.querySelector("[data-card-dates]")?.textContent).toBe(
        "Créé le 18 avril 2021 · Modifié le 12 novembre 2026",
      ),
    );
  });
});

describe("edit mode — birthday input", () => {
  it("labels the day, month and year fields visibly", async () => {
    await renderEditView("editable");

    for (const [label, value] of [
      ["Jour", "14"],
      ["Mois", "3"],
      ["Année", "1987"],
    ] as const) {
      const field = screen.getByLabelText(label) as HTMLInputElement;
      expect(field.value).toBe(value);
      expect(field.labels?.[0]?.textContent).toBe(label);
    }
  });

  it("keeps a non-numeric year as typed instead of clearing it", async () => {
    await renderEditView("editable");
    const user = userEvent.setup();

    const year = screen.getByDisplayValue("1987");
    await user.clear(year);
    await user.type(year, "19x");

    expect((year as HTMLInputElement).value).toBe("19x");
  });

  it("flags an invalid year on blur like day and month", async () => {
    await renderEditView("editable");
    const user = userEvent.setup();

    const year = screen.getByDisplayValue("1987");
    await user.clear(year);
    await user.type(year, "19x");
    await user.tab();

    expect(year.getAttribute("aria-invalid")).toBe("true");
    const message = await screen.findByText("Année invalide");
    expect(year.getAttribute("aria-describedby")).toBe(message.id);
  });

  it("refuses to save a day the month doesn't have", async () => {
    await renderEditView("editable");
    const user = userEvent.setup();

    const day = screen.getByPlaceholderText("JJ");
    await user.clear(day);
    await user.type(day, "31");
    const month = screen.getByPlaceholderText("MM");
    await user.clear(month);
    await user.type(month, "2");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    expect(day.getAttribute("aria-invalid")).toBe("true");
    expect(await screen.findByText("Jour invalide")).toBeTruthy();
    expect(mockUpdateCard).not.toHaveBeenCalled();
  });

  it("translates the date placeholders", async () => {
    setLanguage("en-US");
    await renderEditView("editable");
    expect(screen.getByPlaceholderText("DD")).toBeTruthy();
    expect(screen.getByPlaceholderText("MM")).toBeTruthy();
    expect(screen.getByPlaceholderText("YYYY")).toBeTruthy();
  });
});

describe("edit mode — dirty dialog", () => {
  it("shows discard dialog on cancel when dirty", async () => {
    await renderEditView("editable");
    const user = userEvent.setup();

    // Modify a field
    await user.type(screen.getByDisplayValue("John"), "x");

    const cancelBtn = screen.getByRole("button", { name: "Annuler" });
    await user.click(cancelBtn);

    expect(await screen.findByRole("heading", { name: /Abandonner/ })).toBeTruthy();
  });

  it("exits edit immediately on cancel when clean (no dialog)", async () => {
    // When the draft has no changes, cancel should exit edit mode without
    // showing the discard dialog — the beforeunload guard is gated on dirtiness.
    const { article } = await renderEditView("editable");
    const user = userEvent.setup();

    // Make NO changes — draft is clean
    const cancelBtn = screen.getByRole("button", { name: "Annuler" });
    await user.click(cancelBtn);

    // No discard dialog should appear; article should switch to view mode
    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("view"));
  });

  it("drops the edit param from the URL when leaving edit mode", async () => {
    const { router, article } = await renderEditView("editable");
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Annuler" }));

    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("view"));
    expect(router.state.location.pathname).toBe("/contacts/a/editable");
    expect(router.state.location.search).not.toHaveProperty("edit");
  });
});

describe("edit mode — discard dialog keyboard", () => {
  async function openDiscard() {
    await renderEditView("editable");
    const user = userEvent.setup();
    await user.type(screen.getByDisplayValue("John"), "x");
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    await screen.findByRole("dialog");
    return user;
  }

  it("focuses Continuer l’édition first and keeps Tab inside the dialog", async () => {
    const user = await openDiscard();
    const keep = screen.getByRole("button", { name: /continuer/i });
    const abandon = screen.getByRole("button", { name: /^abandonner$/i });
    expect(document.activeElement).toBe(keep);

    await user.tab();
    expect(document.activeElement).toBe(abandon);
    await user.tab();
    expect(document.activeElement).toBe(keep);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(abandon);
  });

  it("closes on Esc and stays in edit mode with the draft kept", async () => {
    const user = await openDiscard();
    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("article").getAttribute("data-mode")).toBe("edit");
    expect(screen.getByDisplayValue("Johnx")).toBeTruthy();
  });
});

describe("edit mode — beforeunload guard (review item 4)", () => {
  it("does not crash with beforeunload enabled while dirty", async () => {
    // With enableBeforeUnload now at its default (true), the component
    // registers a beforeunload listener while dirty. jsdom doesn't fire it,
    // but the registration must not throw and the blocker must still work.
    const { article } = await renderEditView("editable");

    const user = userEvent.setup();
    await user.type(screen.getByDisplayValue("John"), "x");

    // Article is still in edit mode — no crash from the listener registration
    expect(article.getAttribute("data-mode")).toBe("edit");

    // The blocker should still block navigation (cancel shows discard dialog)
    const cancelBtn = screen.getByRole("button", { name: "Annuler" });
    await user.click(cancelBtn);
    expect(await screen.findByRole("heading", { name: /Abandonner/ })).toBeTruthy();
  });
});

describe("edit mode — ignoreBlocker on intentional exit (review item 4)", () => {
  it("Abandonner closes the dialog and exits edit once (no second dialog)", async () => {
    const { article } = await renderEditView("editable");
    const user = userEvent.setup();

    // Make the draft dirty
    await user.type(screen.getByDisplayValue("John"), "x");

    // Click Cancel to open the discard dialog
    const cancelBtn = screen.getByRole("button", { name: "Annuler" });
    await user.click(cancelBtn);
    expect(await screen.findByRole("heading", { name: /Abandonner/ })).toBeTruthy();

    // Click Abandonner — navigates with ignoreBlocker: true
    const abandonBtn = screen.getByRole("button", { name: /abandonner/i });
    await user.click(abandonBtn);

    // The dialog should close and the article should switch to view mode
    await waitFor(() => {
      expect(article.getAttribute("data-mode")).toBe("view");
    });
    // No second dialog should appear
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("edit mode — save error", () => {
  it.each([
    ["NETWORK", /Erreur réseau : la modification a peut-être quand même été enregistrée/],
    ["TIMEOUT", /la modification a peut-être quand même été enregistrée/],
  ] as const)("says what a %s error means for the save", async (code, message) => {
    mockUpdateCard.mockRejectedValueOnce(new DavError("No save", code));
    await renderEditView("editable");
    const user = userEvent.setup();

    await user.type(screen.getByDisplayValue("John"), "x");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() => expect(screen.getByText(message)).toBeTruthy());
  });

  it("offers to sign in again in a new tab, then saves the form kept here", async () => {
    mockUpdateCard.mockRejectedValueOnce(new DavError("Expired", "AUTH"));
    await renderEditView("editable");
    const user = userEvent.setup();

    await user.type(screen.getByDisplayValue("John"), "x");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    expect(await screen.findByText(/^Votre session a expiré/)).toBeTruthy();
    const link = screen.getByRole("link", { name: "Se reconnecter" });
    expect(link.getAttribute("href")).toBe("/login");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(screen.getByDisplayValue("Johnx")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(mockUpdateCard).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText(/^Votre session a expiré/)).toBeNull());
  });

  it("says the server refused a card for its size, and how large it was", async () => {
    mockUpdateCard.mockRejectedValueOnce(
      new DavError("Too large", "TOO_LARGE", undefined, 7_000_000),
    );
    const { article } = await renderEditView("editable");
    const user = userEvent.setup();

    await user.type(screen.getByDisplayValue("John"), "x");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() =>
      expect(screen.getByText(/refusé ce contact pour sa taille \(6,7\s?Mo\)/)).toBeTruthy(),
    );
    expect(article.getAttribute("data-mode")).toBe("edit");
  });

  it("hedges about the size when the connection dropped on a large card", async () => {
    mockUpdateCard.mockRejectedValueOnce(
      new DavError("Lost", "MAYBE_TOO_LARGE", undefined, 1_900_000),
    );
    const { article } = await renderEditView("editable");
    const user = userEvent.setup();

    await user.type(screen.getByDisplayValue("John"), "x");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() =>
      expect(screen.getByText(/connexion a coupé.*\(1,9\s?Mo\).*peut-être refusé/)).toBeTruthy(),
    );
    expect(screen.queryByText(/refusé ce contact pour sa taille/)).toBeNull();
    expect(article.getAttribute("data-mode")).toBe("edit");
  });
});

describe("edit mode — conflict window (ADR 065)", () => {
  const elsewhere = (vcardText: string, etag = '"elsewhere"') =>
    mockFetchCard.mockResolvedValue({
      href: "https://dav.example.org/dav/books/a/editable.vcf",
      etag,
      vcardText,
    });
  const conflictDialog = () =>
    screen.findByRole("dialog", { name: /Ce contact a changé ailleurs/ });
  const backButton = () => screen.getByRole("button", { name: "Revenir à l’édition" });

  async function saveTheGivenName() {
    mockUpdateCard.mockRejectedValueOnce(new DavError("Conflict", "CONFLICT"));
    const page = await renderEditView("editable");
    const user = userEvent.setup();
    await user.type(screen.getByDisplayValue("John"), "x");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    return { ...page, user };
  }

  /** One version of a value: its lines, « vide » when there are none, then ✓ when it is kept. */
  const valueText = (value: HTMLElement) => {
    const lines = [...value.querySelectorAll("span.block, img")].map((line) =>
      line instanceof HTMLImageElement ? line.alt : line.textContent,
    );
    const kept = value.textContent?.includes("(gardé)") ? " ✓" : "";
    return `${lines.length > 0 ? lines.join("\n") : "vide"}${kept}`;
  };
  /** Each row of the window's values: the field, then the user's version, then the other. */
  const valueRows = async () =>
    within(await conflictDialog())
      .getAllByRole("term")
      .map((term) => [
        term.textContent,
        ...within(term.parentElement as HTMLElement)
          .getAllByRole("definition")
          .map(valueText),
      ]);

  it("reads the card again and opens the window with the merge checked, writing nothing", async () => {
    elsewhere(CARD_EDITABLE.replace("BDAY:1987-03-14", "BDAY:1988-03-14"));
    await saveTheGivenName();

    const dialog = await conflictDialog();
    const merge = within(dialog).getByRole("radio", { name: /Fusionner/ });
    expect(merge).toHaveProperty("checked", true);
    expect(document.activeElement).toBe(merge);
    expect(mockFetchCard).toHaveBeenCalledTimes(1);
    expect(mockUpdateCard).toHaveBeenCalledTimes(1);
    // Only the way out and the confirmation, in that order.
    expect(
      within(dialog)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["Revenir à l’édition", "Enregistrer la fusion"]);
  });

  it.each([
    ["the button", async (user: ReturnType<typeof userEvent.setup>) => user.click(backButton())],
    ["Escape", async (user: ReturnType<typeof userEvent.setup>) => user.keyboard("{Escape}")],
  ])("goes back to the form with %s, keeping the draft and writing nothing", async (_, back) => {
    elsewhere(CARD_EDITABLE.replace("BDAY:1987-03-14", "BDAY:1988-03-14"));
    const { article, user } = await saveTheGivenName();
    await conflictDialog();

    await back(user);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(article.getAttribute("data-mode")).toBe("edit");
    expect(screen.getByDisplayValue("Johnx")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Enregistrer" }));
    expect(mockUpdateCard).toHaveBeenCalledTimes(1);

    // The next save sends the version edited's ETag again, so it meets the conflict again.
    mockUpdateCard.mockRejectedValueOnce(new DavError("Conflict", "CONFLICT"));
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await conflictDialog();
    expect(mockUpdateCard.mock.calls[1]?.[2]).toBe(mockUpdateCard.mock.calls[0]?.[2]);
  });

  it("saves the merge onto the card read again, with its ETag", async () => {
    elsewhere(CARD_EDITABLE.replace("+1-555-222-2222", "+1-555-999-9999"), '"fresh"');
    const { article, user } = await saveTheGivenName();
    await user.click(await screen.findByRole("button", { name: "Enregistrer la fusion" }));

    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("view"));
    const [, , etag, vcardText] = mockUpdateCard.mock.calls[1] ?? [];
    expect(etag).toBe('"fresh"');
    expect(vcardText).toContain("N:Doe;Johnx;;;");
    expect(vcardText).toContain("TEL;TYPE=WORK:+1-555-999-9999");
    expect(vcardText).not.toContain("+1-555-222-2222");
  });

  it("saves the user's version of every field onto the card read again", async () => {
    elsewhere(
      CARD_EDITABLE.replace("+1-555-222-2222", "+1-555-999-9999").replace(
        "BDAY:1987-03-14",
        "BDAY:1988-03-14",
      ),
      '"fresh"',
    );
    const { article, user } = await saveTheGivenName();
    await user.click(
      within(await conflictDialog()).getByRole("radio", { name: /Garder ma version/ }),
    );
    await user.click(screen.getByRole("button", { name: "Enregistrer ma version" }));

    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("view"));
    const [, , etag, vcardText] = mockUpdateCard.mock.calls[1] ?? [];
    expect(etag).toBe('"fresh"');
    expect(vcardText).toContain("N:Doe;Johnx;;;");
    expect(vcardText).toContain("+1-555-222-2222");
    expect(vcardText).toMatch(/BDAY[^:]*:1987-?03-?14/);
    expect(vcardText).not.toContain("+1-555-999-9999");
  });

  it.each([
    ["the merge", async () => {}, "Enregistrer la fusion"],
    [
      "the user's version",
      async (user: ReturnType<typeof userEvent.setup>) =>
        user.click(
          within(await conflictDialog()).getByRole("radio", { name: /Garder ma version/ }),
        ),
      "Enregistrer ma version",
    ],
  ])("writes for %s exactly the values the window ticks", async (_, choose, confirm) => {
    elsewhere(
      CARD_EDITABLE.replace("+1-555-222-2222", "+1-555-999-9999").replace(
        "BDAY:1987-03-14",
        "BDAY:1988-03-14",
      ),
      '"fresh"',
    );
    const { user } = await saveTheGivenName();
    await choose(user);
    const rows = await valueRows();
    await user.click(screen.getByRole("button", { name: confirm }));
    await waitFor(() => expect(mockUpdateCard).toHaveBeenCalledTimes(2));

    // How each shown value reads in the vCard written.
    const written = new Map<string, (line: string) => RegExp>([
      ["Prénom", (line) => new RegExp(`^N:Doe;${line};`, "m")],
      ["Téléphones", (line) => new RegExp(`^TEL[^:]*:\\${line.split(" ")[0]}`, "m")],
      [
        "Anniversaire",
        (line) =>
          ({
            "14 mars 1987": /^BDAY[^:]*:1987-?03-?14/m,
            "14 mars 1988": /^BDAY[^:]*:1988-?03-?14/m,
          })[line] ?? /^$/,
      ],
    ]);
    const vcardText = String(mockUpdateCard.mock.calls[1]?.[3]);
    expect(rows.map(([field]) => field)).toEqual([...written.keys()]);
    for (const [field, mine = "", theirs = ""] of rows) {
      const toPattern = written.get(field ?? "");
      if (!toPattern) continue;
      const kept = (mine.endsWith(" ✓") ? mine : theirs).replace(/ ✓$/, "").split("\n");
      const dropped = (mine.endsWith(" ✓") ? theirs : mine).split("\n");
      for (const line of kept) expect(vcardText).toMatch(toPattern(line));
      for (const line of dropped.filter((line) => !kept.includes(line))) {
        expect(vcardText).not.toMatch(toPattern(line));
      }
    }
  });

  it("leaves edit mode without a write or a discard prompt on keeping the other version", async () => {
    elsewhere(CARD_EDITABLE.replace("BDAY:1987-03-14", "BDAY:1988-03-14"));
    const { article, user } = await saveTheGivenName();
    await user.click(
      within(await conflictDialog()).getByRole("radio", { name: /Garder l’autre version/ }),
    );
    await user.click(screen.getByRole("button", { name: "Abandonner mes modifications" }));

    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("view"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mockUpdateCard).toHaveBeenCalledTimes(1);
  });

  it("reads the card again and opens the window again on a second 412", async () => {
    mockUpdateCard.mockRejectedValue(new DavError("Conflict", "CONFLICT"));
    elsewhere(CARD_EDITABLE.replace("BDAY:1987-03-14", "BDAY:1988-03-14"));
    const { user } = await saveTheGivenName();
    await user.click(await screen.findByRole("button", { name: "Enregistrer la fusion" }));

    await waitFor(() => expect(mockFetchCard).toHaveBeenCalledTimes(2));
    expect(await conflictDialog()).toBeTruthy();
    expect(mockUpdateCard).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/inattendue/)).toBeNull();
  });

  it("gives the focus back to Save when a confirmed outcome fails", async () => {
    elsewhere(CARD_EDITABLE.replace("BDAY:1987-03-14", "BDAY:1988-03-14"));
    const { user } = await saveTheGivenName();
    mockUpdateCard.mockRejectedValueOnce(new DavError("Offline", "NETWORK"));
    await user.click(await screen.findByRole("button", { name: "Enregistrer la fusion" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Enregistrer" })),
    );
    expect(screen.getByDisplayValue("Johnx")).toBeTruthy();
  });

  it("keeps the draft and writes nothing when the card can't be read again", async () => {
    mockFetchCard.mockRejectedValue(new DavError("Offline", "NETWORK"));
    await saveTheGivenName();

    expect(await screen.findByText(/Natel n’a pas pu le relire/)).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByDisplayValue("Johnx")).toBeTruthy();
    expect(mockUpdateCard).toHaveBeenCalledTimes(1);
  });

  it("offers to sign in again when the session expires before the card is read again", async () => {
    mockFetchCard.mockRejectedValue(new DavError("Expired", "AUTH"));
    await saveTheGivenName();

    expect(await screen.findByRole("link", { name: "Se reconnecter" })).toBeTruthy();
    expect(screen.queryByText(/Natel n’a pas pu le relire/)).toBeNull();
    expect(screen.getByDisplayValue("Johnx")).toBeTruthy();
  });

  it("keeps saving while it reads the card again", async () => {
    let answer: (card: { href: string; etag: string; vcardText: string }) => void = () => {};
    mockFetchCard.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const { user } = await saveTheGivenName();

    await waitFor(() => expect(mockFetchCard).toHaveBeenCalled());
    const save = screen.getByRole("button", { name: /Enregistre/ }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    await user.click(save);
    answer({ href: "editable", etag: '"elsewhere"', vcardText: CARD_EDITABLE });

    expect(await conflictDialog()).toBeTruthy();
    expect(mockUpdateCard).toHaveBeenCalledTimes(1);
  });

  it("refuses the merge when the phones changed on both sides (ADR 038), checking the user's version", async () => {
    elsewhere(CARD_EDITABLE.replace("+1-555-222-2222", "+1-555-333-3333"));
    mockUpdateCard.mockRejectedValueOnce(new DavError("Conflict", "CONFLICT"));
    await renderEditView("editable");
    const user = userEvent.setup();
    await user.type(screen.getByDisplayValue("+1-555-111-1111"), "9");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    const dialog = await conflictDialog();
    expect(within(dialog).getByRole("radio", { name: /Fusionner/ })).toHaveProperty(
      "disabled",
      true,
    );
    expect(
      within(dialog).getByText(/Indisponible : modifications ici et ailleurs \(Téléphones\)\./),
    ).toBeTruthy();
    expect(within(dialog).getByRole("radio", { name: /Garder ma version/ })).toHaveProperty(
      "checked",
      true,
    );
  });

  it("refuses the user's version when the other one has another vCard version", async () => {
    elsewhere(
      CARD_EDITABLE.replace("VERSION:3.0", "VERSION:4.0").replace(
        "BDAY:1987-03-14",
        "BDAY:1988-03-14",
      ),
    );
    await saveTheGivenName();

    const dialog = await conflictDialog();
    expect(within(dialog).getByRole("radio", { name: /Garder ma version/ })).toHaveProperty(
      "disabled",
      true,
    );
    expect(within(dialog).getByText(/autre format de vCard/)).toBeTruthy();
  });

  it("shows both versions of each field, checking the one the merge keeps", async () => {
    elsewhere(CARD_EDITABLE.replace("BDAY:1987-03-14", "BDAY:1988-03-14"));
    await saveTheGivenName();

    expect(await valueRows()).toEqual([
      ["Prénom", "Johnx ✓", "John"],
      ["Anniversaire", "14 mars 1987", "14 mars 1988 ✓"],
    ]);
  });

  it("moves the checks with the outcome chosen", async () => {
    elsewhere(CARD_EDITABLE.replace("BDAY:1987-03-14", "BDAY:1988-03-14"));
    const { user } = await saveTheGivenName();

    await user.click(
      within(await conflictDialog()).getByRole("radio", { name: /Garder ma version/ }),
    );
    expect(await valueRows()).toEqual([
      ["Prénom", "Johnx ✓", "John"],
      ["Anniversaire", "14 mars 1987 ✓", "14 mars 1988"],
    ]);
    await user.click(screen.getByRole("radio", { name: /Garder l’autre version/ }));
    expect(await valueRows()).toEqual([
      ["Prénom", "Johnx", "John ✓"],
      ["Anniversaire", "14 mars 1987", "14 mars 1988 ✓"],
    ]);
  });

  it("keeps the draft's value of a field changed on both sides for the merge", async () => {
    elsewhere(CARD_EDITABLE.replace("N:Doe;John;;;", "N:Doe;Johnny;;;"));
    await saveTheGivenName();

    expect(await valueRows()).toEqual([["Prénom", "Johnx ✓", "Johnny"]]);
  });

  it("keeps the other name part changed elsewhere, in the form's name order", async () => {
    elsewhere(CARD_EDITABLE.replace("N:Doe;John;;;", "N:Doer;John;;;"));
    const { user } = await saveTheGivenName();

    expect(await valueRows()).toEqual([
      ["Nom", "Doe", "Doer ✓"],
      ["Prénom", "Johnx ✓", "John"],
    ]);
    act(() => usePreferences.setState({ sortBy: "given" }));
    expect((await valueRows()).map(([field]) => field)).toEqual(["Prénom", "Nom"]);
    await user.click(screen.getByRole("button", { name: "Enregistrer la fusion" }));
    await waitFor(() => expect(mockUpdateCard).toHaveBeenCalledTimes(2));
    expect(mockUpdateCard.mock.calls[1]?.[3]).toContain("N:Doer;Johnx;;;");
  });

  it("shows a change to a row's type alone", async () => {
    elsewhere(
      CARD_EDITABLE.replace(
        "EMAIL;TYPE=WORK:john@work.example",
        "EMAIL;TYPE=HOME:john@work.example",
      ),
    );
    await saveTheGivenName();

    expect(await valueRows()).toContainEqual([
      "E⁠-⁠mails",
      "john@work.example (Travail)\njohn@home.example (Domicile)",
      "john@work.example (Domicile)\njohn@home.example (Domicile) ✓",
    ]);
  });

  it("shows a birthday held as text elsewhere", async () => {
    elsewhere(CARD_EDITABLE.replace("BDAY:1987-03-14", "BDAY:circa 1980"));
    await saveTheGivenName();

    expect(await valueRows()).toContainEqual(["Anniversaire", "14 mars 1987", "circa 1980 ✓"]);
  });

  it("shows a two-digit year as typed rather than as 19xx", async () => {
    elsewhere(CARD_EDITABLE.replace("END:VCARD", "ORG:Acme\r\nEND:VCARD"));
    mockUpdateCard.mockRejectedValueOnce(new DavError("Conflict", "CONFLICT"));
    await renderEditView("editable");
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText("Année"));
    await user.type(screen.getByLabelText("Année"), "19");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    expect(await valueRows()).toContainEqual(["Anniversaire", "14 mars 19 ✓", "14 mars 1987"]);
  });

  it("shows an address with its type, and a website and its type in rows of their own", async () => {
    elsewhere(
      CARD_EDITABLE.replace("ADR;TYPE=HOME:;;123 Main St", "ADR;TYPE=WORK:;;9 Side St").replace(
        "END:VCARD",
        "URL;TYPE=WORK:https://elsewhere.example\r\nEND:VCARD",
      ),
    );
    await saveTheGivenName();

    const rows = await valueRows();
    expect(rows).toContainEqual([
      "Adresses",
      "123 Main St, Springfield 12345, US (Domicile)",
      "9 Side St, Springfield 12345, US (Travail) ✓",
    ]);
    expect(rows).toContainEqual(["Site web", "vide", "https://elsewhere.example ✓"]);
    expect(rows).toContainEqual(["Type de site web", "vide", "Travail ✓"]);
  });

  it("shows a website's type changed alone elsewhere", async () => {
    elsewhere(cardWithUrl("bareurl", "website.example").replace("URL:", "URL;TYPE=HOME:"));
    mockUpdateCard.mockRejectedValueOnce(new DavError("Conflict", "CONFLICT"));
    await renderEditView("bareurl");
    const user = userEvent.setup();
    await user.type(screen.getByDisplayValue("bareurl"), "x");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    const rows = await valueRows();
    expect(rows.map(([title]) => title)).not.toContain("Site web");
    expect(rows).toContainEqual(["Type de site web", "Autre", "Domicile ✓"]);
  });

  it("shows an Apple label and a custom address label as the row's type", async () => {
    elsewhere(
      CARD_EDITABLE.replace(
        "EMAIL;TYPE=HOME:john@home.example",
        "item1.EMAIL:john@club.example\r\nitem1.X-ABLabel:Club",
      ).replace(
        "ADR;TYPE=HOME:;;123 Main St;Springfield;;12345;US",
        "item2.ADR:;;9 Side St;Springfield;;12345;US\r\nitem2.X-ABLabel:Chalet",
      ),
    );
    await saveTheGivenName();

    const rows = await valueRows();
    expect(rows).toContainEqual([
      "E⁠-⁠mails",
      "john@work.example (Travail)\njohn@home.example (Domicile)",
      "john@work.example (Travail)\njohn@club.example (Club) ✓",
    ]);
    expect(rows).toContainEqual([
      "Adresses",
      "123 Main St, Springfield 12345, US (Domicile)",
      "9 Side St, Springfield 12345, US (Chalet) ✓",
    ]);
  });

  it("leaves out a field whose two versions read the same", async () => {
    elsewhere(CARD_EDITABLE.replace("END:VCARD", "ORG:Acme\r\nEND:VCARD"));
    mockUpdateCard.mockRejectedValueOnce(new DavError("Conflict", "CONFLICT"));
    await renderEditView("editable");
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Organisation"), "Acme");
    await user.type(screen.getByDisplayValue("John"), "x");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    expect(await valueRows()).toEqual([["Prénom", "Johnx ✓", "John"]]);
  });

  it("keeps the row of a list whose parameters alone changed elsewhere, since an outcome replaces it", async () => {
    elsewhere(CARD_EDITABLE.replace("TEL;TYPE=CELL:", "TEL;TYPE=CELL,PREF:"));
    mockUpdateCard.mockRejectedValueOnce(new DavError("Conflict", "CONFLICT"));
    await renderEditView("editable");
    const user = userEvent.setup();
    await user.type(screen.getByDisplayValue("John"), "x");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    const phones = "+1-555-111-1111 (Mobile)\n+1-555-222-2222 (Travail)";
    expect(await valueRows()).toContainEqual([
      "Téléphones",
      phones,
      `${phones}\nAutres détails différents ✓`,
    ]);
  });

  it("names a website's label in the user's version", async () => {
    const labelled = CARD_EDITABLE.replace(
      "END:VCARD",
      "item1.URL:https://john.example\r\nitem1.X-ABLABEL:_$!<HomePage>!$_\r\nEND:VCARD",
    );
    const original = CARDS.editable;
    CARDS.editable = labelled;
    try {
      elsewhere(
        labelled.replace(/item1\.URL:(.*)\r\nitem1\.X-ABLABEL:.*\r\n/, "URL;TYPE=work:$1\r\n"),
      );
      mockUpdateCard.mockRejectedValueOnce(new DavError("Conflict", "CONFLICT"));
      await renderEditView("editable");
      const user = userEvent.setup();
      await user.type(screen.getByDisplayValue("John"), "x");
      await user.click(screen.getByRole("button", { name: "Enregistrer" }));

      expect(await valueRows()).toContainEqual(["Type de site web", "Page d’accueil", "Travail ✓"]);
    } finally {
      CARDS.editable = original ?? "";
    }
  });

  it("shows a website label changed elsewhere that reads the same on both sides", async () => {
    const labelled = (label: string) =>
      CARD_EDITABLE.replace(
        "END:VCARD",
        `item1.URL:https://john.example\r\nitem1.X-ABLABEL:${label}\r\nEND:VCARD`,
      );
    const original = CARDS.editable;
    CARDS.editable = labelled("Page d’accueil");
    try {
      elsewhere(labelled("_$!<HomePage>!$_"));
      mockUpdateCard.mockRejectedValueOnce(new DavError("Conflict", "CONFLICT"));
      await renderEditView("editable");
      const user = userEvent.setup();
      await user.type(screen.getByDisplayValue("John"), "x");
      await user.click(screen.getByRole("button", { name: "Enregistrer" }));

      expect(await valueRows()).toContainEqual([
        "Type de site web",
        "Page d’accueil",
        "Page d’accueil\nAutres détails différents ✓",
      ]);
    } finally {
      CARDS.editable = original ?? "";
    }
  });

  it("says so when every field changed reads the same on both sides", async () => {
    elsewhere(CARD_EDITABLE.replace("END:VCARD", "ORG:Acme\r\nEND:VCARD"));
    mockUpdateCard.mockRejectedValueOnce(new DavError("Conflict", "CONFLICT"));
    await renderEditView("editable");
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Organisation"), "Acme");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    const dialog = await conflictDialog();
    expect(within(dialog).getByText(/affichent les mêmes valeurs/)).toBeTruthy();
    expect(within(dialog).queryByRole("term")).toBeNull();
  });
});

describe("edit mode — save success", () => {
  it("returns to view mode with the saved toast, no error", async () => {
    const { article } = await renderEditView("editable");
    const user = userEvent.setup();

    await user.type(screen.getByDisplayValue("John"), "x");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("view"));
    expect(screen.getByRole("status").textContent).toBe("Enregistré");
    expect(screen.queryByText(/inattendue/)).toBeNull();
  });
});

describe("edit mode — background refetch", () => {
  // The list query refetches in the background (window focus after its
  // staleTime). The draft was built from the version loaded before: writes
  // must still carry that version's ETag, so the server answers 412 instead
  // of taking the draft over the other client's change.
  async function refetchWithServerChange(queryClient: ReturnType<typeof createQueryClient>) {
    mockFetchCards.mockImplementation(async (_auth, hrefs) =>
      hrefs.map((href) => {
        const uid = href.split("/").at(-1)?.replace(".vcf", "") ?? "";
        const text = CARDS[uid] ?? "";
        return {
          href,
          etag: '"e2"',
          vcardText:
            uid === "editable"
              ? text
                  .replace("+1-555-222-2222", "+1-555-999-9999")
                  .replace("END:VCARD", "X-OTHER-CLIENT:added\r\nEND:VCARD")
              : text,
        };
      }),
    );
    await act(async () => {
      await queryClient.refetchQueries();
    });
  }

  it("saves with the ETag the edit started from", async () => {
    const { queryClient } = await renderEditView("editable");
    const user = userEvent.setup();

    await refetchWithServerChange(queryClient);
    await user.type(screen.getByDisplayValue("John"), "x");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() => expect(mockUpdateCard).toHaveBeenCalled());
    const [, , etag, text] = mockUpdateCard.mock.calls[0] ?? [];
    expect(etag).toBe('"e"');
    // The draft is applied to the version it was built from, not to the
    // refetched one: nothing of the other client's version is taken over.
    expect(text).not.toContain("X-OTHER-CLIENT");
  });

  it("takes the latest version as base when edit mode starts again", async () => {
    const { article } = await renderEditView("editable");
    const user = userEvent.setup();

    await user.type(screen.getByDisplayValue("John"), "x");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("view"));

    const [editButton] = screen.getAllByRole("button", { name: /^Modifier/ });
    if (editButton) await user.click(editButton);
    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("edit"));
    await user.type(screen.getByDisplayValue("Johnx"), "y");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() => expect(mockUpdateCard).toHaveBeenCalledTimes(2));
    expect(mockUpdateCard.mock.calls[1]?.[2]).toBe('"new-etag"');
  });

  it("starts the next save from the version the write left, not the one sent", async () => {
    // The card read back after the PUT holds a note another client wrote since.
    mockUpdateCard.mockImplementationOnce(async (_auth, href, _etag, vcardText) => ({
      href,
      etag: '"after-other-client"',
      vcardText: vcardText.replace("END:VCARD", "NOTE:from another client\r\nEND:VCARD"),
    }));
    const { article } = await renderEditView("editable");
    const user = userEvent.setup();

    await user.type(screen.getByDisplayValue("John"), "x");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("view"));
    expect(within(article).getByText("from another client")).toBeTruthy();

    const [editButton] = screen.getAllByRole("button", { name: /^Modifier/ });
    if (editButton) await user.click(editButton);
    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("edit"));
    await user.type(screen.getByDisplayValue("Johnx"), "y");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() => expect(mockUpdateCard).toHaveBeenCalledTimes(2));
    expect(mockUpdateCard.mock.calls[1]?.[2]).toBe('"after-other-client"');
    expect(mockUpdateCard.mock.calls[1]?.[3]).toContain("NOTE:from another client");
  });
});

describe("free-text birthday (VALUE=text on vCard 3.0)", () => {
  it("shows the contact and its birthday text in view mode", async () => {
    useSessionStore.setState({ auth: AUTH, selectedBook: null });
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ["/contacts/a/textbday"] }),
    });
    render(
      <QueryClientProvider client={createQueryClient()}>
        <I18nProvider>
          <RouterProvider router={router} />
        </I18nProvider>
      </QueryClientProvider>,
    );
    const article = await screen.findByRole("article");
    expect(within(article).getByText("circa 1987")).toBeTruthy();
  });

  it.each([
    ["the merge", "Fusionner", "Enregistrer la fusion"],
    ["the user's version", "Garder ma version", "Enregistrer ma version"],
  ])("keeps the birthday intact when saving %s after a conflict", async (_, outcome, confirm) => {
    mockUpdateCard.mockRejectedValueOnce(new DavError("Conflict", "CONFLICT"));
    await renderEditView("textbday");
    const user = userEvent.setup();

    await user.type(screen.getByDisplayValue("Text"), "x");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await user.click(await screen.findByRole("radio", { name: new RegExp(outcome) }));
    await user.click(screen.getByRole("button", { name: confirm }));

    await waitFor(() => expect(mockUpdateCard).toHaveBeenCalledTimes(2));
    const [, , etag, vcardText] = mockUpdateCard.mock.calls[1] ?? [];
    expect(etag).toBe('"e"');
    expect(vcardText).toContain("BDAY;VALUE=TEXT:circa 1987");
    expect(screen.queryByText(/inattendue/)).toBeNull();
  });
});

describe("contact page without a session", () => {
  it("renders nothing when auth is missing", () => {
    useSessionStore.setState({ auth: null });
    const { container } = render(
      <I18nProvider>
        <ContactPage
          contacts={[parse(CARD_MINIMAL, "minimal.vcf", '"e"')]}
          groupCards={[]}
          skipped={0}
          id="minimal"
        />
      </I18nProvider>,
    );
    expect(container.innerHTML).toBe("");
  });
});

describe("toast timing", () => {
  it("gives a repeated toast its own full display time", async () => {
    useSessionStore.setState({ auth: AUTH, selectedBook: null });
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ["/contacts/a/editable"] }),
    });
    render(
      <QueryClientProvider client={createQueryClient()}>
        <I18nProvider>
          <RouterProvider router={router} />
        </I18nProvider>
      </QueryClientProvider>,
    );
    const article = await screen.findByRole("article");
    const user = userEvent.setup();
    const copy = within(article).getAllByRole("button", { name: "Copier le numéro" })[0];
    if (!copy) throw new Error("no copy button");

    const advance = (ms: number) =>
      act(async () => {
        vi.advanceTimersByTime(ms);
      });
    // Only the timers the toast uses.
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout"] });
    try {
      await user.click(copy);
      await screen.findByText("Copié");
      await advance(2000);
      await user.click(copy);
      await advance(1000);
      // 3 s after the first toast, but only 1 s after the second one.
      expect(screen.queryByText("Copié")).not.toBeNull();
      await advance(2000);
      expect(screen.queryByText("Copié")).toBeNull();
    } finally {
      // jsdom may have a frame waiting on a faked timer: dropped with it, no
      // later test in this file would get a frame.
      await new Promise((resolve) => requestAnimationFrame(resolve));
      vi.useRealTimers();
    }
  });
});

describe("edit mode — cancel during an in-flight save", () => {
  it("drops a conflict that settles after leaving edit mode", async () => {
    let rejectPut: (err: unknown) => void = () => {};
    mockUpdateCard.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectPut = reject;
        }),
    );
    const { router, article } = await renderEditView("editable");
    const user = userEvent.setup();

    await user.type(screen.getByDisplayValue("John"), "x");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    await user.click(await screen.findByRole("button", { name: /^abandonner$/i }));
    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("view"));

    await act(async () => {
      rejectPut(new DavError("Conflict", "CONFLICT"));
    });
    await act(async () => {
      await router.navigate({
        to: "/contacts/$book/$id",
        params: { book: "a", id: "editable" },
        search: { edit: true },
      });
    });

    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("edit"));
    expect(screen.queryByText(/modifié ailleurs/)).toBeNull();
    expect(screen.getByRole("button", { name: "Enregistrer" })).toHaveProperty("disabled", false);
  });
});

describe("view mode — E shortcut", () => {
  // Lets a navigation the key may have triggered land before asserting.
  const settle = () => act(() => new Promise((r) => setTimeout(r, 100)));

  async function renderView() {
    useSessionStore.setState({ auth: AUTH, selectedBook: null });
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ["/contacts/a/editable"] }),
    });
    render(
      <QueryClientProvider client={createQueryClient()}>
        <I18nProvider>
          <RouterProvider router={router} />
        </I18nProvider>
      </QueryClientProvider>,
    );
    return screen.findByRole("article");
  }

  it("opens the form on a section from its pencil, focused on its first value", async () => {
    const article = await renderView();
    const user = userEvent.setup();
    await user.click(within(article).getByRole("button", { name: "Modifier les téléphones" }));

    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("edit"));
    await waitFor(() =>
      expect(document.activeElement).toBe(within(article).getByDisplayValue("+1-555-111-1111")),
    );
  });

  it("offers a Modifier pill in the mobile top bar, even on a name-only card", async () => {
    useSessionStore.setState({ auth: AUTH, selectedBook: null });
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ["/contacts/a/minimal"] }),
    });
    render(
      <QueryClientProvider client={createQueryClient()}>
        <I18nProvider>
          <RouterProvider router={router} />
        </I18nProvider>
      </QueryClientProvider>,
    );
    const article = await screen.findByRole("article");

    await userEvent.setup().click(within(article).getByRole("button", { name: "Modifier" }));

    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("edit"));
    expect(within(article).getAllByText("Modification").length).toBeGreaterThan(0);
  });

  it("enters edit mode on a plain E", async () => {
    const article = await renderView();
    await userEvent.setup().keyboard("e");
    await waitFor(() => expect(article.getAttribute("data-mode")).toBe("edit"));
  });

  it.each(["{Control>}e{/Control}", "{Meta>}e{/Meta}", "{Alt>}e{/Alt}"])(
    "ignores %s",
    async (keys) => {
      const article = await renderView();
      await userEvent.setup().keyboard(keys);
      await settle();
      expect(article.getAttribute("data-mode")).toBe("view");
    },
  );

  it("ignores auto-repeat", async () => {
    const article = await renderView();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "e", repeat: true }));
    await settle();
    expect(article.getAttribute("data-mode")).toBe("view");
  });
});

describe("switching contacts", () => {
  it("shows the new contact's values when moving between contacts in edit mode", async () => {
    const { router } = await renderEditView("editable");
    expect(screen.getByDisplayValue("John")).toBeTruthy();

    await act(async () => {
      await router.navigate({
        to: "/contacts/$book/$id",
        params: { book: "a", id: "minimal" },
        search: { edit: true },
      });
    });

    await waitFor(() => expect(screen.getByDisplayValue("Minimal")).toBeTruthy());
    expect(screen.queryByDisplayValue("John")).toBeNull();
  });
});

describe("edit mode — leaving for the settings, where signing out is, with unsaved changes", () => {
  it("asks first, and keeping the edit keeps the session", async () => {
    const { router } = await renderEditView("editable");
    const user = userEvent.setup();
    await user.type(screen.getByDisplayValue("John"), "x");

    await user.click(screen.getByRole("link", { name: "Paramètres" }));
    expect(await screen.findByRole("heading", { name: /Abandonner/ })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Continuer l’édition" }));
    expect(useSessionStore.getState().auth).toEqual(AUTH);
    expect(router.state.location.pathname).toBe("/contacts/a/editable");
    expect(screen.getByDisplayValue("Johnx")).toBeTruthy();
  });

  it("signs out once the changes are discarded", async () => {
    const { router, queryClient } = await renderEditView("editable");
    const user = userEvent.setup();
    await user.type(screen.getByDisplayValue("John"), "x");

    await user.click(screen.getByRole("link", { name: "Paramètres" }));
    await user.click(await screen.findByRole("button", { name: "Abandonner" }));
    await user.click(await screen.findByRole("button", { name: "Se déconnecter" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(useSessionStore.getState().auth).toBeNull();
    await waitFor(() => expect(queryClient.getQueryCache().getAll()).toHaveLength(0));
  });
});
