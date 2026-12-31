import type { Ref } from "react";

/** The hidden picker of a .vcf file, opened with `click()`. */
export function VcfFileInput({
  ref,
  onFile,
}: {
  ref: Ref<HTMLInputElement>;
  onFile: (file: File) => void;
}) {
  return (
    <input
      ref={ref}
      type="file"
      accept=".vcf,text/vcard,text/x-vcard"
      hidden
      onChange={(event) => {
        const file = event.target.files?.[0];
        // The same file can be chosen again.
        event.target.value = "";
        if (file) onFile(file);
      }}
    />
  );
}
