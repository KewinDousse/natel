import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

/**
 * On phones a contact or the settings replace the list, and the page scrolls
 * them: coming back finds the list where it was left, as the browser's own back
 * does, unless `list` (its book, group or sort) now names another one.
 */
export function useListPosition(shown: boolean, list: string) {
  const router = useRouter();
  const now = useRef({ shown, list });
  now.current = { shown, list };
  useEffect(() => {
    let left: { list: string; top: number } | null = null;
    const unsubscribe = [
      router.subscribe("onBeforeNavigate", () => {
        if (now.current.shown) left = { list: now.current.list, top: window.scrollY };
      }),
      // After the router's own scroll to the top.
      router.subscribe("onRendered", () => {
        if (!now.current.shown || left === null) return;
        if (left.list === now.current.list) window.scrollTo(0, left.top);
        left = null;
      }),
    ];
    return () => {
      for (const stop of unsubscribe) stop();
    };
  }, [router]);
}
