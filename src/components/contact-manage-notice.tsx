/**
 * What stopped a move or a delete started from the Manage menu, at the top of
 * the reading view (DESIGN.md "Contact management").
 */

import { useEffect, useRef } from "react";
import { useI18n } from "@/i18n/react";
import { buttonClass } from "./ui/button";
import { ErrorNotice } from "./ui/error-notice";

export type ManageFailure =
  /** A 412: only reloading makes sense, there is no version to push. */
  { kind: "conflict"; command: "delete" | "move" } | { kind: "error"; text: string };

export function ContactManageNotice({
  failure,
  onReload,
  onClose,
}: {
  failure: ManageFailure;
  onReload: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);

  // The command may have started far down the page.
  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: "center" });
  }, []);

  return (
    <div ref={ref} className="mb-5">
      {failure.kind === "conflict" ? (
        <ErrorNotice title={t("conflict_title")}>
          <p className="mt-1">
            {t(failure.command === "move" ? "conflict_move_hint" : "conflict_delete_hint")}
          </p>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={onReload} className={buttonClass({ size: "sm" })}>
              {t("conflict_reload")}
            </button>
          </div>
        </ErrorNotice>
      ) : (
        <ErrorNotice
          action={
            <button
              type="button"
              onClick={onClose}
              className={buttonClass({ variant: "secondary", size: "sm" })}
            >
              {t("close")}
            </button>
          }
        >
          {failure.text}
        </ErrorNotice>
      )}
    </div>
  );
}
