import type { VCardAddress } from "@/model/contact";

/** An address as it is written on an envelope: what the card has, line by line. */
export function addressLinesOf(
  address: Pick<
    VCardAddress,
    "poBox" | "extended" | "street" | "postalCode" | "locality" | "region" | "country"
  >,
): string[] {
  const town = joined([address.postalCode, address.locality], " ");
  return [
    address.poBox,
    address.extended,
    address.street,
    joined([town, address.region], ", "),
    address.country,
  ].filter((line) => line.trim().length > 0);
}

function joined(parts: string[], separator: string): string {
  return parts.filter((part) => part.trim().length > 0).join(separator);
}
