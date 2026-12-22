import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** An alert box of the contact page: a title in bold, then what it offers. */
export function Notice({
  title,
  className,
  children,
}: {
  title: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3",
        className,
      )}
    >
      <p className="text-sm font-semibold text-destructive">{title}</p>
      {children}
    </div>
  );
}
