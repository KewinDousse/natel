import type { VCardAddress } from "@/model/contact";

/** An address as it is written on an envelope: what the card has, line by line. */
export function addressLinesOf(
  address: Pick<
    VCardAddress,
    "poBox" | "extended" | "street" | "postalCode" | "locality" | "region" | "country"
  >,
): string[] {
  return [
    address.poBox,
    address.extended,
    address.street,
    [address.postalCode, address.locality].filter((part) => part.length > 0).join(" "),
    address.region,
    address.country,
  ].filter((line) => line.trim().length > 0);
}
