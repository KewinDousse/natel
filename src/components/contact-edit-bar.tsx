/**
 * The edit form's sticky bottom bar (DESIGN.md "Contact page"): Annuler and
 * Enregistrer, and above them whatever stops a save, so the form itself never
 * moves.
 */

import { Link } from "@tanstack/react-router";
import type { Ref } from "react";
import { useI18n } from "@/i18n/react";
import type { TranslationKey } from "@/i18n/setup";
import { DavError, type GroupFailure } from "@/queries";
import { buttonClass } from "./ui/button";
import { ErrorNotice } from "./ui/error-notice";
import { SpinnerIcon } from "./ui/icons";
import { isExpired } from "./write-error";

/** The same column as the form, so the buttons line up with its right edge. */
const COLUMN = "mx-auto w-full max-w-[44rem] px-5 sm:px-8 lg:px-10 xl:px-14";

/** What stopped a save; an expired session comes with a way to sign in again. */
export type SaveError = { kind: "error"; text: string } | { kind: "expired" };

export function ContactEditBar({
  groupFailures,
  saveError,
  invalidCount,
  saving,
  busy,
  deleting,
  onCancel,
  onSave,
  saveRef,
  onReload,
  onGroupOverwrite,
}: {
  groupFailures: GroupFailure[];
  saveError: SaveError | null;
  /** Fields a save attempt found to correct, 0 when none. */
  invalidCount: number;
  saving: boolean;
  busy: boolean;
  deleting: boolean;
  onCancel: () => void;
  onSave: () => void;
  saveRef?: Ref<HTMLButtonElement>;
  onReload: () => void;
  onGroupOverwrite: () => void;
}) {
  const { t } = useI18n();
  const groupConflict = groupFailures.some(
    (f) => f.error instanceof DavError && f.error.code === "CONFLICT",
  );
  const expired = saveError?.kind === "expired" || groupFailures.some((f) => isExpired(f.error));

  return (
    <div
      data-contact-edit-bar
      className="sticky bottom-0 z-30 mt-auto border-t bg-background py-3 shadow-float"
    >
      <div className={COLUMN}>
        {groupFailures.length > 0 && (
          <ErrorNotice title={t("groups_not_saved")} className="mb-3">
            <ul className="mt-1">
              {groupFailures
                .filter(
                  (f, i, all) => all.findIndex((g) => g.name === f.name && g.kind === f.kind) === i,
                )
                .map((failure) => (
                  <li key={`${failure.kind}-${failure.name}`}>
                    {failure.name} · {t(groupErrorKey(failure.error))}
                  </li>
                ))}
            </ul>
            {groupConflict && (
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={onReload}
                  disabled={busy}
                  className={buttonClass({ size: "sm" })}
                >
                  {t("conflict_reload")}
                </button>
                <button
                  type="button"
                  onClick={onGroupOverwrite}
                  disabled={busy}
                  className={buttonClass({ variant: "secondary", size: "sm" })}
                >
                  {t("conflict_overwrite")}
                </button>
              </div>
            )}
          </ErrorNotice>
        )}

        {expired && (
          <ErrorNotice
            className="mb-3"
            // Another tab: this one keeps the form, and its next save follows the new session.
            action={
              <Link
                to="/login"
                target="_blank"
                className={buttonClass({ variant: "secondary", size: "sm" })}
              >
                {t("sign_in_again")}
              </Link>
            }
          >
            {t("err_save_expired")}
          </ErrorNotice>
        )}

        {saveError?.kind === "error" && (
          <ErrorNotice className="mb-3">{saveError.text}</ErrorNotice>
        )}

        <div className="flex items-center gap-3">
          <p role="status" className="min-w-0 flex-1 text-sm text-destructive">
            {invalidCount > 0 &&
              (invalidCount === 1
                ? t("fix_fields_1")
                : t("fix_fields", { n: String(invalidCount) }))}
          </p>
          <button
            type="button"
            onClick={onCancel}
            disabled={deleting}
            data-leaves-form
            className={buttonClass({ variant: "secondary" })}
          >
            {t("cancel")}
          </button>
          <button
            ref={saveRef}
            type="button"
            onClick={onSave}
            disabled={busy}
            className={buttonClass()}
          >
            {saving ? (
              <>
                <SpinnerIcon />
                {t("saving")}
              </>
            ) : (
              t("save")
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Why a group change was not written, for the bottom bar. */
function groupErrorKey(err: unknown): TranslationKey {
  if (err instanceof DavError && err.code === "CONFLICT") return "group_err_conflict";
  if (err instanceof DavError && err.code === "NETWORK") return "group_err_network";
  if (err instanceof DavError && err.code === "TIMEOUT") return "group_err_timeout";
  if (isExpired(err)) return "group_err_auth";
  return "group_err_refused";
}
