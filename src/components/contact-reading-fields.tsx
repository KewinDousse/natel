import { Children, createContext, type ReactNode, useContext } from "react";
import { cn } from "@/lib/utils";

const SectionAction = createContext<ReactNode>(undefined);

export function ReadingSection({
  id,
  title,
  action,
  children,
}: {
  id?: string;
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className="group/section relative border-t pt-1 xl:grid xl:grid-cols-[8.5rem_minmax(0,1fr)] xl:items-baseline xl:gap-x-3 xl:border-0 xl:pt-0"
    >
      <div className="flex min-h-9 items-center py-1.5">
        <h2 className="min-w-0 break-words text-body font-semibold">{title}</h2>
      </div>
      <div className="min-w-0">
        {Children.map(children, (child, index) => (
          <SectionAction value={index === 0 ? action : undefined}>{child}</SectionAction>
        ))}
      </div>
    </section>
  );
}

export function ReadingRow({
  label,
  action,
  children,
}: {
  label?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  const editAction = useContext(SectionAction);
  return (
    <div className="group/row flex min-h-11 items-center gap-x-2 py-1.5">
      <div className="flex min-w-0 flex-1 flex-col gap-x-3 gap-y-0.5 xl:flex-row xl:items-baseline">
        {label !== undefined && (
          <div
            data-contact-label
            className="shrink-0 break-words text-sm text-muted-foreground xl:w-[5.5rem]"
          >
            {label}
          </div>
        )}
        <div data-contact-value className="min-w-0 max-w-full flex-1">
          {children}
        </div>
      </div>
      {/* The section's action: on the title's line, from `xl` just before the copy button. */}
      <div
        className={cn(
          "shrink-0 xl:size-9",
          editAction === undefined ? "hidden xl:block" : "absolute right-0 top-1 xl:static",
          // With no copy button to line up with, it stays at the top of a long note.
          action === undefined && "xl:self-start",
        )}
      >
        {editAction}
      </div>
      {action !== undefined && (
        <div className="shrink-0 max-sm:[@media(hover:none)]:hidden">{action}</div>
      )}
    </div>
  );
}
