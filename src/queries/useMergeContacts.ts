/**
 * useMergeContacts — runs a duplicate group's merge and keeps the book's
 * cache in step: the kept card takes the saved version's place and the
 * merged-away cards drop out, as with any other mutation.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { DavAddressBook, DavAuth } from "@/dav/types";
import type { Contact } from "@/model/contact";
import { contactsKey } from "./keys";
import { mergeInto } from "./mergeContacts";
import type { LoadFullBookResult } from "./useContacts";

export function useMergeContacts(auth: DavAuth, book: DavAddressBook) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      winner,
      others,
      names,
    }: {
      winner: Contact;
      others: readonly Contact[];
      names: readonly string[];
    }) => mergeInto(auth, winner, others, names),
    onSuccess: (saved, { winner, others }) => {
      const removed = new Set(others.map((other) => other.href));
      queryClient.setQueryData<LoadFullBookResult>(
        contactsKey(auth, book),
        (old) =>
          old && {
            ...old,
            contacts: old.contacts
              .filter((card) => !removed.has(card.href))
              .map((card) => (card.href === winner.href ? saved : card)),
          },
      );
    },
  });
}
