/**
 * Zustand session store — the signed-in user and UI state, in memory only.
 *
 * Invariant 3: the password is never held here, nor written to
 * localStorage, sessionStorage, cookies, or IndexedDB. natel-session keeps
 * it on the server side of the session cookie (ADR 032); a reload restores
 * the user from that session.
 *
 * On logout the in-memory DAV session cache is also cleared via
 * `clearCachedDavSessions()`, exported from `@/dav`, and the session ends on
 * the server.
 */
import { create } from "zustand";
import { clearCachedDavSessions, closeSession, currentSession, onUserChange } from "@/dav";
import type { DavAddressBook, DavAuth, SignIn } from "@/dav/types";
import { bookParam } from "@/lib/book-param";
import type { GroupChoice } from "@/lib/contact-groups";

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

export interface SessionState {
  /** The signed-in user, or null when logged out. */
  auth: DavAuth | null;
  /**
   * How to sign in while logged out: the form, or a message about the SSO
   * proxy (ADR 071), `signedOut` once its session ends here.
   */
  signIn: SignIn | "signedOut";
  /** Currently selected address book, or null when none selected. */
  selectedBook: DavAddressBook | null;
  /** The last sign-out wasn't confirmed by the server: the user is still signed in. */
  signOutFailed: boolean;
  /** The group the list is filtered on, NO_GROUP for contacts in none, or null for every contact. */
  groupFilter: GroupChoice | null;
  /** The browser's session became another user's: the page reloads without asking (ADR 072). */
  userChanged: boolean;
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export interface SessionActions {
  /** Sign the user in, once their session is open. */
  login: (auth: DavAuth) => void;
  /** Sign in from the session this browser already has, if any. */
  restore: () => Promise<void>;
  /**
   * End the session, then clear the user, selected book and DAV session
   * cache. When the server doesn't confirm it, nothing is cleared, since a
   * reload would sign the user back in: false, and signOutFailed is set.
   */
  logout: () => Promise<boolean>;
  /** Select or deselect the active address book; another book starts from every group. */
  selectBook: (book: DavAddressBook | null) => void;
  /** Filter the list on a group, on contacts in none with NO_GROUP, or on every contact with null. */
  setGroupFilter: (choice: GroupChoice | null) => void;
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export type SessionStore = SessionState & SessionActions;

export const useSessionStore = create<SessionStore>((set, get) => ({
  auth: null,
  signIn: "form",
  selectedBook: null,
  signOutFailed: false,
  groupFilter: null,
  userChanged: false,

  login: (auth: DavAuth) => {
    set({ auth, selectedBook: null, groupFilter: null });
  },

  restore: async () => {
    const read = await currentSession();
    if (typeof read === "string") set({ signIn: read });
    else get().login(read);
  },

  logout: async () => {
    if (!(await closeSession())) {
      // A change of user ends this tab's session already: the reload is on its way.
      set({ signOutFailed: !get().userChanged });
      return false;
    }
    clearCachedDavSessions();
    // The proxy would open a session again, not the form.
    const signIn = get().auth?.provider ? "signedOut" : "form";
    set({ auth: null, signIn, selectedBook: null, signOutFailed: false, groupFilter: null });
    return true;
  },

  selectBook: (book: DavAddressBook | null) => {
    set((state) =>
      state.selectedBook?.href === book?.href
        ? { selectedBook: book }
        : { selectedBook: book, groupFilter: null },
    );
  },

  setGroupFilter: (choice: GroupChoice | null) => {
    set({ groupFilter: choice });
  },
}));

// Reloading drops this tab's contacts and unsaved edits, then opens the new
// user's.
onUserChange(() => {
  useSessionStore.setState({ userChanged: true });
  globalThis.location.replace("/");
});

// ---------------------------------------------------------------------------
// Selectors
// ---------------------------------------------------------------------------

/** True when a user is authenticated (auth !== null). */
export function useIsLoggedIn(): boolean {
  return useSessionStore((s) => s.auth !== null);
}

/** The current DavAuth, or null when logged out. */
export function useAuth(): DavAuth | null {
  return useSessionStore((s) => s.auth);
}

/** The currently selected address book, or null. */
export function useSelectedBook(): DavAddressBook | null {
  return useSessionStore((s) => s.selectedBook);
}

/** The selected book's `$book` param, for links into it. */
export function useBookParam(): string | undefined {
  return useSessionStore((s) => (s.selectedBook ? bookParam(s.selectedBook) : undefined));
}
