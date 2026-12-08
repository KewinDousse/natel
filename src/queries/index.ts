/**
 * TanStack Query hooks and the card helpers the UI needs, through which it
 * reaches src/dav and src/vcard (ADR 069).
 */

export type { DavAddressBook, DavAuth } from "@/dav/types";
export { DavError } from "@/dav/types";
export { newContact } from "@/vcard";
export { createQueryClient } from "./client";
export { cardConflict, conflictCard } from "./conflict";
export {
  applyCardGroupChanges,
  copyOf,
  createGroupCard,
  type GroupDelta,
  type GroupFailure,
  groupDelta,
  hasGroupChanges,
  overwriteGroupChange,
  retryGroupFailures,
  writeGroupChanges,
} from "./groupChanges";
export { type MoveOutcome, moveContact } from "./moveContact";
export { useAddressBooks } from "./useAddressBooks";
export { type LoadFullBookResult, loadFullBook, useContacts } from "./useContacts";
export { useCreateContact } from "./useCreateContact";
export { useDeleteContact } from "./useDeleteContact";
export { useLogin } from "./useLogin";
export { useMergeContacts } from "./useMergeContacts";
export { useMoveContact } from "./useMoveContact";
export { useRefetchCard } from "./useRefetchCard";
export { useUpdateContact } from "./useUpdateContact";
export { exportCardVcf, exportVcf, IncompleteExportError } from "./vcfExport";
export {
  EmptyImportError,
  type ImportFailure,
  type ImportFailureReason,
  type ImportPlan,
  type ImportResult,
  type PlannedCard,
  planImport,
  runImport,
} from "./vcfImport";
