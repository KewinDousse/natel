/**
 * An on/off setting that applies at once (DESIGN.md "Switches"), named by its
 * `<label>`. An invisible extension makes its touch target 44px high.
 */

import { cn } from "@/lib/utils";
import { FOCUS_RING } from "./button";

export function Switch({
  id,
  checked,
  onChange,
}: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      // The transparent border and the system colour draw it when forced
      // colours drop the backgrounds.
      className={cn(
        "relative h-6 w-11 shrink-0 rounded-full border border-transparent px-px transition-colors after:absolute after:-inset-x-px after:-inset-y-[11px] after:content-['']",
        checked ? "bg-primary" : "bg-input",
        FOCUS_RING,
      )}
    >
      <span
        className={cn(
          "block size-5 rounded-full bg-background transition-transform forced-colors:bg-[ButtonText]",
          checked && "translate-x-5",
        )}
      />
    </button>
  );
}
