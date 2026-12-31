import { useMemo } from "react";
import { useBookParam } from "@/store/session";

/** Link target of the selected book's list, for the ways out of a page. */
export function useListLink() {
  const book = useBookParam();
  return useMemo(
    () =>
      book
        ? ({ to: "/contacts/$book", params: { book } } as const)
        : ({ to: "/contacts" } as const),
    [book],
  );
}
