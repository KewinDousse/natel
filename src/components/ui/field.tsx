/** What a labelled form field shares: its label and its error line. */

import { type ReactNode, useId } from "react";
import { cn } from "@/lib/utils";

export function Field({
  id: givenId,
  label,
  children,
}: {
  /** A fixed id, for a field password managers may know by it. */
  id?: string;
  label: string;
  children: (id: string) => ReactNode;
}) {
  const ownId = useId();
  const id = givenId ?? ownId;
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className="block text-sm font-semibold">
        {label}
      </label>
      {children(id)}
    </div>
  );
}

export function ErrorText({
  id,
  className,
  children,
}: {
  id: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <p id={id} className={cn("mt-1 text-sm text-destructive", className)}>
      {children}
    </p>
  );
}
