import { createFileRoute, redirect } from "@tanstack/react-router";
import { directoryPath } from "@/lib/directory-path";
import { useSessionStore } from "@/store/session";

/**
 * Sign-out as a navigation, so an unsaved edit's blocker gets to ask first:
 * the session is cleared only once the router actually leaves the page.
 * When the server doesn't confirm the sign-out, the user goes back to the
 * page they were on, still signed in (useSignOut says so). With `resume`,
 * signing in again returns to that page.
 *
 * A session the SSO proxy opened (ADR 071) ends at the provider's sign-out
 * page, since the proxy would open it again; to sign in again, the page the
 * user was on reloads, which does.
 */
export const Route = createFileRoute("/logout")({
  validateSearch: (search: Record<string, unknown>): { back?: string; resume?: true } => {
    // A page of the directory only: an invalid `back` is overwritten, since
    // the root passes every param on.
    return {
      back: typeof search.back === "string" ? directoryPath(search.back) : undefined,
      resume: search.resume === true ? true : undefined,
    };
  },
  beforeLoad: async ({ search }) => {
    const { auth, logout } = useSessionStore.getState();
    if (await logout()) {
      const provider = auth?.provider;
      if (provider) {
        const leaveTo = search.resume ? (search.back ?? "/contacts") : provider.logoutUrl;
        if (leaveTo !== null) globalThis.location.assign(leaveTo);
      }
      throw redirect({
        to: "/login",
        search: search.resume ? { redirect: search.back } : {},
        replace: true,
      });
    }
    throw redirect({ href: search.back ?? "/contacts", replace: true });
  },
});
