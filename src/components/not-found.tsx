/**
 * What a page shows when its contact or its address doesn't exist (DESIGN.md
 * "Contact not found" and "Page not found"), with a way back to the list.
 */

import { Link } from "@tanstack/react-router";
import { useEffect } from "react";
import { useListLink } from "@/hooks/use-list-link";
import { useI18n } from "@/i18n/react";
import { cn } from "@/lib/utils";
import { StateBox } from "./list-states";
import { MobileTopBar } from "./mobile-top-bar";
import { buttonClass } from "./ui/button";
import { PAGE_COLUMN } from "./ui/page-column";

export function NotFoundState({ title, hint }: { title: string; hint: string }) {
  const { t } = useI18n();
  const list = useListLink();
  return (
    <>
      <MobileTopBar />
      <div className={cn(PAGE_COLUMN, "pb-10 pt-6 lg:pt-10")}>
        <StateBox pageTitle title={title} hint={hint}>
          <Link {...list} activeOptions={{ exact: true }} className={buttonClass()}>
            {t("back_to_list")}
          </Link>
        </StateBox>
      </div>
    </>
  );
}

/** An address that is no page of Natel. */
export function PageNotFound() {
  const { t } = useI18n();
  useEffect(() => {
    document.title = t("page_not_found_doc_title");
  }, [t]);
  return <NotFoundState title={t("page_not_found")} hint={t("page_not_found_body")} />;
}
