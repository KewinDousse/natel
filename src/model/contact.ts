/**
 * Contact model.
 *
 * Properties the UI does not explicitly edit are preserved in `raw` and
 * written back unchanged on save.
 *
 * model/ never imports ical.js — vCard types here are minimal structural
 * interfaces (only the members src/vcard/ actually uses), so the architecture
 * boundary (ical.js → src/vcard/ only) is enforced at the import level.
 */

/** Minimal structural type for a vCard property. Only methods used by src/vcard/ are declared. */
export interface RawProperty {
  /** Lower case, as ical.js stores it. */
  readonly name: string;
  toJSON(): unknown;
  getFirstValue(): unknown;
  /** All values of a multi-value property (e.g. CATEGORIES). */
  getValues(): unknown[];
  setValues(values: unknown[]): void;
  resetType(type: string): void;
  getDefaultType(): string;
  setValue(value: unknown): void;
  setParameter(name: string, value: string | string[]): void;
  removeParameter(name: string): void;
}

/**
 * Minimal structural type for a vCard component.
 * Only methods and return shapes used by src/vcard/ are declared.
 */
export interface RawComponent {
  getFirstPropertyValue(name: string): unknown;
  getFirstProperty(name: string): RawProperty | null;
  getAllProperties(name?: string): RawProperty[];
  removeAllProperties(name: string): void;
  removeProperty(nameOrProp: string | RawProperty): boolean;
  addProperty(prop: RawProperty): unknown;
  toString(): string;
}

/** A single vCard property value as stored in EditableFields. */
export type ContactField = {
  value: string;
  /** Value type (e.g. "text", "phone-number", "binary"). */
  type?: string;
  /** Parameters, including "group" when present. */
  params?: Record<string, string | string[]>;
  /** The `X-ABLABEL` of the property's group (ADR 030), read-only. */
  label?: string;
  /** Set when the user picks a type instead of the label: the save drops that `X-ABLABEL`. */
  dropLabel?: true;
};

/** The subset of vCard properties the UI can edit. */
export type EditableFields = {
  fn: string;
  n: {
    family: string;
    given: string;
    additional: string;
    prefix: string;
    suffix: string;
  };
  tel: ContactField[];
  email: ContactField[];
  nickname: string;
  adr: VCardAddressField[];
  bday: VCardBirthdayField | null;
  org: string;
  title: string;
  url: string;
  /** Metadata of the first URL, preserved when its value is edited. */
  urlField?: ContactField;
  note: string;
  photo: PhotoEdit;
};

/**
 * The photo as edited (ADR 023). Only a replaced or removed photo touches
 * `PHOTO` on save; an unchanged one leaves every `PHOTO` as it was.
 */
export type PhotoEdit =
  | { kind: "unchanged" }
  | {
      kind: "replaced";
      mediaType: "image/jpeg" | "image/png" | "image/gif" | "image/webp";
      base64: string;
    }
  | { kind: "removed" };

/** A single ADR property as stored in EditableFields. */
export type VCardAddressField = {
  /** The ADR property as read, which a save writes back from: absent on a new address. */
  source?: AddressSource;
  poBox: string;
  extended: string;
  street: string;
  locality: string;
  region: string;
  postalCode: string;
  country: string;
  type: string[];
  /** Any extra components beyond the standard 7 (some clients add a
   *  formatted-address component). These are preserved as-is. */
  extraParts: string[];
  /** The `X-ABLABEL` of the property's group (ADR 030). */
  label?: string;
  /** Set when the user picks a type instead of the label: the save drops that `X-ABLABEL`. */
  dropLabel?: true;
  /** A label typed by the user, written as the property's `X-ABLABEL` (ADR 036). */
  customLabel?: string;
};

/**
 * An ADR property as parsed: its value and its parameters, group included.
 * An address carries it so a save writes it back whole, wherever the
 * property now sits on the card.
 */
export type AddressSource = {
  value: unknown;
  params: Record<string, string | string[]>;
  /** The `X-ABADR` values of its group, absent when it has none. */
  abadr?: string[];
};

/** A single BDAY property as stored in EditableFields. */
export type VCardBirthdayField = {
  source: string;
  year: number | null;
  month: number | null;
  day: number | null;
  /** jCal value type (e.g. "text", "date", "date-time"). When undefined the default date type applies. */
  valueType?: string;
};

/** An ADR property as read: its parts, type and label, with the property itself. */
export type VCardAddress = Omit<VCardAddressField, "source" | "dropLabel" | "customLabel"> & {
  source: AddressSource;
};

/** BDAY as plain date parts plus the raw stored text (used for copy). */
export type Birthday = {
  /** Property value as the parser normalises it: a date read in the extended
   *  form ("19870314" as "1987-03-14", "--0314" as "--03-14"), any other
   *  value as written ("Mai 1987", ADR 064). */
  source: string;
  year: number | null;
  month: number | null;
  day: number | null;
  /** jCal value type (e.g. "text", "date", "date-time"). When undefined the default date type applies. */
  valueType?: string;
};

/** A date a card records about itself, such as its `REV`. */
export type CardDate = {
  /** Local midnight for a date alone, local time for a time without a zone. */
  date: Date;
  /** False for a date alone. */
  hasTime: boolean;
};

/** A photo as the page shows it: base64 image data and its media type. */
export type Photo = { mediaType: string; base64: string };

/** A property the contact page neither shows nor edits, as its vCard line. */
export type UnshownProperty = {
  line: string;
  /** The `CREATED` or `X-CREATED` the page shows under the sections when the dates show. */
  created?: true;
};

export type Contact = {
  /** Resource URL on the server. */
  href: string;
  /** Last known ETag. */
  etag: string;
  uid: string;
  /** The subset the UI edits. */
  fields: EditableFields;
  // The values below are read from the card when it is parsed, for the
  // views: a change to `raw` leaves them as read.
  /** ORG as shown: every part, joined with ", ". */
  organization: string;
  /** CATEGORIES values, every property's, in order. */
  groups: string[];
  /** The photo to show (ADR 023), null when no `PHOTO` qualifies. */
  photo: Photo | null;
  /** Whether a new photo can be written: on a 3.0 or 4.0 card only (ADR 023). */
  photoWritable: boolean;
  /** From the first readable `CREATED` or `X-CREATED`. */
  created: CardDate | null;
  /** From `REV`. */
  revision: CardDate | null;
  /** In the card's order. */
  unshown: UnshownProperty[];
  /** A group card (ADR 022): `KIND:group` or `X-ADDRESSBOOKSERVER-KIND:group`, in any case. */
  isGroup: boolean;
  /** The UIDs `MEMBER` and `X-ADDRESSBOOKSERVER-MEMBER` name, without `urn:uuid:`. */
  members: string[];
  /** The full parsed component, kept as-is for properties the UI never touches. */
  raw: RawComponent;
};

type TypedProp = { params?: Record<string, string | string[]> };

/**
 * TYPE parameter values of a TEL/EMAIL/ADR property, lowercased. Handles
 * both spellings ical.js emits (lowercase `type` on parsed cards) and the
 * uppercase `TYPE` constructed models use, plus string/array forms.
 */
export function typeValuesOf(typed: TypedProp): string[] {
  return typesIn(typed.params ?? {}).map((value) => value.toLowerCase());
}

/**
 * The key that holds a property's TYPE values: `type`, `TYPE`, or the key
 * that joins a 3.0 or 4.0 line's bare parameters to it, such as `home;type`
 * (DECISIONS.md 068).
 */
export const isTypeKey = (key: string) => /(^|;)type$/i.test(key);

/** The TYPE values among a property's parameters, as written. */
export function typesIn(params: Record<string, string | string[]>): string[] {
  return Object.entries(params)
    .filter(([key]) => isTypeKey(key))
    .flatMap(([, held]) => [held].flat())
    .filter((value) => value !== "");
}

/** The phone, e-mail and address lists, as the overwrite compares them (ADR 038). */
export const CONTACT_LISTS = ["tel", "email", "adr"] as const;
export type ContactList = (typeof CONTACT_LISTS)[number];

/**
 * The parameters with these TYPE values. The bare parameters of joined keys
 * stay, joined to one key, with an empty value once no type is left, since
 * ical.js writes no parameter without a value.
 */
export function withTypes(
  params: Record<string, string | string[]>,
  types: string[],
): Record<string, string | string[]> {
  const next = { ...params };
  const bare: string[] = [];
  for (const key of Object.keys(next).filter(isTypeKey)) {
    bare.push(...key.split(";").slice(0, -1));
    delete next[key];
  }
  const [only] = types;
  const value = types.length > 1 ? types : only;
  if (bare.length > 0) {
    const key = [...bare, "type"].join(";");
    next[key] = value ?? "";
  } else if (value !== undefined) next.type = value;
  return next;
}

/**
 * An ADR value's parts as text: the seven of RFC 6350, empty when absent,
 * then any extra ones. A value that isn't structured is its first part, as
 * for N.
 */
export function addressPartsOf(value: unknown): string[] {
  const parts = structuredValue(value).map((part) => String(part ?? ""));
  return [...Array.from({ length: 7 }, (_, i) => parts[i] ?? ""), ...parts.slice(7)];
}

/** A value as its parts: one that isn't structured is its first part. */
export function structuredValue(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  return value === undefined || value === null ? [] : [value];
}

/** False for an address the user emptied, or a new one left blank: a save drops it. */
export function writesAddress(adr: VCardAddressField): boolean {
  const parts = editedParts(adr);
  if (parts.some((part) => part.length > 0)) return true;
  return adr.source !== undefined && sameParts(addressPartsOf(adr.source.value), parts);
}

/** The label an address is saved with: one being typed, else the card's unless a type replaces it. */
export function savedLabelOf(adr: VCardAddressField): string | undefined {
  const custom = adr.customLabel?.trim();
  if (custom !== undefined) return custom.length > 0 ? custom : undefined;
  return adr.dropLabel ? undefined : adr.label;
}

/** The parts of an address as edited, in ADR order. */
export function editedParts(adr: VCardAddressField): string[] {
  return [
    adr.poBox,
    adr.extended,
    adr.street,
    adr.locality,
    adr.region,
    adr.postalCode,
    adr.country,
    ...adr.extraParts,
  ];
}

/** Whether two lists of address parts match. */
export function sameParts(a: readonly string[], b: readonly string[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * The lines a save writes back unseen. With `datesShown`, the page shows the
 * creation date under the sections, so its property is left out.
 */
export function unshownLinesOf(
  unshown: UnshownProperty[],
  { datesShown }: { datesShown: boolean },
): string[] {
  return unshown.filter((prop) => !(datesShown && prop.created)).map((prop) => prop.line);
}

/** A group card's name (ADR 022): its FN, else its N, else its UID, trimmed. */
export function groupNameOf(contact: Contact): string {
  const fn = contact.fields.fn.trim();
  const { n: parts } = contact.fields;
  const n = [parts.prefix, parts.given, parts.additional, parts.family, parts.suffix]
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .join(" ");
  return fn || n || contact.uid.trim();
}
