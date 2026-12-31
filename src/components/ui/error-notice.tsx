import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The box that says what failed (DESIGN.md "Error boxes"). Its text is red
 * unless a child sets another colour.
 */
export function ErrorNotice({
  title,
  icon,
  action,
  className,
  children,
}: {
  /** In bold, above the message. */
  title?: string;
  icon?: ReactNode;
  /** A small button at the right of the message, below it when they don't fit. */
  action?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-destructive/40 bg-destructive/5 px-4 text-sm text-destructive",
        title ? "py-3" : "py-2",
        className,
      )}
    >
      {icon && <span className="self-start">{icon}</span>}
      <div className="min-w-0 flex-1 basis-40">
        {title && <p className="font-semibold">{title}</p>}
        {children}
      </div>
      {action && <div className="ml-auto">{action}</div>}
    </div>
  );
}
