/**
 * Contact edit state — pure logic for building drafts, detecting changes,
 * validating fields, and applying edits back to a Contact; and which of its
 * values the contact page turns into links, and how.
 *
 * All functions are pure and fully unit-testable. No React, no I/O.
 */

import {
  CONTACT_LISTS,
  type Contact,
  type ContactField,
  type ContactList,
  type PhotoEdit,
  savedLabelOf,
  typesIn,
  type VCardAddressField,
  type VCardBirthdayField,
  withTypes,
  writesAddress,
} from "@/model/contact";
import { isUri, websiteUri } from "./contact-links";
import type { SortBy } from "./contact-list";

// ---------------------------------------------------------------------------
// Draft type — the shape the UI works with during editing
// ---------------------------------------------------------------------------

export type ContactDraft = {
  family: string;
  given: string;
  tel: DraftField[];
  email: DraftField[];
  nickname: string;
  adr: DraftAddress[];
  /** null when the card has no birthday. */
  bday: DraftBirthday | null;
  org: string;
  title: string;
  url: string;
  urlType?: FieldKind;
  note: string;
  photo: PhotoEdit;
};

/**
 * Birthday parts as typed. They stay strings while editing so a partial or
 * invalid entry ("19x") is shown as typed; they are parsed on validation,
 * dirty-diff and apply.
 */
export type DraftBirthday = {
  source: string;
  valueType?: string;
  year: string;
  month: string;
  day: string;
};

/** An address in the draft, with a stable id for React keys. */
export type DraftAddress = VCardAddressField & { id: string };

/** A TEL or EMAIL field in the draft, with a stable id for React keys. */
export type DraftField = {
  id: string;
  value: string;
  /** The kind the row's type menu shows and edits. */
  type: FieldKind;
  /** Original ContactField — preserved for round-trip fidelity.
   *  Only value/type are mutated in place; all params, groups and the value
   *  type are written back unchanged. */
  _orig: ContactField;
  /** Set on a row the form added: left blank, it counts for nothing. */
  added?: true;
};

// ---------------------------------------------------------------------------
// Build draft from contact
// ---------------------------------------------------------------------------

let _counter = 0;
export function nextId(): string {
  return `f_${++_counter}`;
}

function resetCounter(): void {
  _counter = 0;
}

/**
 * The draft to keep editing on `saved`, the card a save just wrote from
 * `sent`: each part the user left alone during the save takes the card's
 * value, so a later save doesn't write back what an overwrite (ADR 013) took
 * from the server; a part changed during the save stays as typed.
 */
export function rebaseDraft(
  sent: ContactDraft,
  current: ContactDraft,
  saved: Contact,
): ContactDraft {
  const rebased = buildDraft(saved);
  if (current === sent) return rebased;
  const savedAdr = rebased.adr;
  for (const key of Object.keys(current) as (keyof ContactDraft)[]) {
    if (current[key] !== sent[key]) Object.assign(rebased, { [key]: current[key] });
  }
  if (current.adr !== sent.adr) rebased.adr = withSavedSources(current.adr, sent.adr, savedAdr);
  // Fields kept from `current` hold ids from before the rebuild: new ones
  // must not reuse them.
  for (const field of [...rebased.tel, ...rebased.email, ...rebased.adr]) {
    const n = Number(field.id.slice(2));
    if (Number.isFinite(n) && n > _counter) _counter = n;
  }
  return rebased;
}

/**
 * Addresses edited during a save, each given the property the save wrote it
 * to: it may have gained a group there, which the next save must keep.
 * That property is found by what the address sent, since a card fetched
 * again (no ETag) can hold another client's changes; an address it no
 * longer holds keeps its source.
 */
function withSavedSources(
  current: DraftAddress[],
  sent: DraftAddress[],
  saved: DraftAddress[],
): DraftAddress[] {
  const unmatched = [...saved];
  const written = new Map<string, DraftAddress>();
  for (const adr of sent.filter(writesAddress)) {
    const i = unmatched.findIndex((savedAdr) => samePlace(adr, savedAdr));
    const match = i >= 0 ? unmatched.splice(i, 1)[0] : undefined;
    if (match !== undefined) written.set(adr.id, match);
  }
  return current.map((adr) => {
    const match = written.get(adr.id);
    return match === undefined ? adr : { ...adr, source: match.source, label: match.label };
  });
}

const PLACE_PARTS = [
  "poBox",
  "extended",
  "street",
  "locality",
  "region",
  "postalCode",
  "country",
] as const;

function samePlace(a: VCardAddressField, b: VCardAddressField | undefined): boolean {
  return b !== undefined && PLACE_PARTS.every((part) => a[part] === b[part]);
}

/** Build a draft from a contact's fields. Each field gets a stable id. */
export function buildDraft(contact: Contact): ContactDraft {
  resetCounter();
  return draftOf(contact);
}

/** The draft a new contact starts from: its phone and e-mail rows are open, and blank. */
export function buildNewDraft(contact: Contact): ContactDraft {
  return { ...buildDraft(contact), tel: [newDraftPhone()], email: [newDraftField()] };
}

// Without resetting the ids, so it can run beside a draft being edited.
function draftOf(contact: Contact): ContactDraft {
  return {
    family: contact.fields.n.family,
    given: contact.fields.n.given,
    tel: contact.fields.tel.map(toDraftField),
    email: contact.fields.email.map(toDraftField),
    nickname: contact.fields.nickname,
    adr: contact.fields.adr.map(toDraftAddress),
    bday: contact.fields.bday ? toDraftBirthday(contact.fields.bday) : null,
    org: contact.fields.org,
    title: contact.fields.title,
    url: contact.fields.url,
    urlType: contact.fields.urlField ? fieldKind(contact.fields.urlField) : "",
    note: contact.fields.note,
    photo: contact.fields.photo,
  };
}

function toDraftAddress(adr: VCardAddressField): DraftAddress {
  return { ...adr, id: nextId() };
}

function fromDraftAddress({ id: _id, ...adr }: DraftAddress): VCardAddressField {
  return adr;
}

/** A blank address, as "Ajouter une adresse" gives. */
export function newDraftAddress(): DraftAddress {
  return {
    id: nextId(),
    poBox: "",
    extended: "",
    street: "",
    locality: "",
    region: "",
    postalCode: "",
    country: "",
    type: [],
    extraParts: [],
  };
}

/** Apple's built-in label name (`_$!<Home>!$_` gives "Home"), undefined for any other. */
export function appleBuiltInOf(label: string): string | undefined {
  return /^_\$!<(.*)>!\$_$/.exec(label)?.[1];
}

/** What an address's type menu shows: its label, a label being typed, or a kind. */
export function addressKindOf(adr: VCardAddressField): AddressKind {
  if (adr.customLabel !== undefined) return "custom";
  if (adr.label !== undefined && !adr.dropLabel) return "label";
  return kindOf(adr.type);
}

function toDraftBirthday(bday: VCardBirthdayField): DraftBirthday {
  const part = (n: number | null) => (n === null ? "" : String(n));
  return {
    source: bday.source,
    valueType: bday.valueType,
    year: part(bday.year),
    month: part(bday.month),
    day: part(bday.day),
  };
}

/** Parse a typed birthday part: null when empty, NaN when not a whole number. */
export function parseBirthdayPart(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  return /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
}

/** A birthday as typed, parsed as the save reads it. */
export function fromDraftBirthday(bday: DraftBirthday): VCardBirthdayField {
  return {
    source: bday.source,
    valueType: bday.valueType,
    year: parseBirthdayPart(bday.year),
    month: parseBirthdayPart(bday.month),
    day: parseBirthdayPart(bday.day),
  };
}

function typesOf(field: ContactField): string[] {
  return typesIn(field.params ?? {});
}

function toDraftField(field: ContactField): DraftField {
  return { id: nextId(), value: field.value, type: fieldKind(field), _orig: field };
}

function fieldKind(field: ContactField): FieldKind {
  return field.label === undefined ? kindOf(typesOf(field)) : "label";
}

// ---------------------------------------------------------------------------
// Dirty-diff
// ---------------------------------------------------------------------------

export type DirtyFields = {
  family: boolean;
  given: boolean;
  tel: boolean;
  email: boolean;
  nickname: boolean;
  adr: boolean;
  bday: boolean;
  org: boolean;
  title: boolean;
  url: boolean;
  urlType: boolean;
  note: boolean;
  photo: boolean;
};

/** Compare a draft against the original contact's fields. */
export function dirtyDiff(contact: Contact, draft: ContactDraft): DirtyFields {
  const f = contact.fields;
  return {
    family: draft.family !== f.n.family,
    given: draft.given !== f.n.given,
    tel: fieldsDiffer(f.tel, draft.tel),
    email: fieldsDiffer(f.email, draft.email),
    nickname: draft.nickname !== f.nickname,
    adr: addressesDiffer(f.adr, draft.adr),
    bday: birthdaysDiffer(f.bday, draft.bday),
    org: draft.org !== f.org,
    title: draft.title !== f.title,
    url: draft.url !== f.url,
    urlType: (draft.urlType ?? "") !== (f.urlField ? fieldKind(f.urlField) : ""),
    note: draft.note !== f.note,
    photo: photosDiffer(f.photo, draft.photo),
  };
}

/** A blank row the form adds, of no kind. */
export function newDraftField(): DraftField {
  return { id: nextId(), value: "", type: "", _orig: { value: "" }, added: true };
}

/** A blank phone row the form adds: a mobile unless told otherwise. */
export function newDraftPhone(): DraftField {
  return { ...newDraftField(), type: "cell" };
}

/** The rows a save writes: a blank one the card holds stays, a blank one just added doesn't. */
function writtenRows(drafts: DraftField[]): DraftField[] {
  return drafts.filter((draft) => !draft.added || draft.value.trim().length > 0);
}

function fieldsDiffer(originals: ContactField[], rows: DraftField[]): boolean {
  const drafts = writtenRows(rows);
  if (originals.length !== drafts.length) return true;
  return originals.some((orig, i) => {
    const draft = drafts[i];
    if (!draft) return true;
    return orig.value !== draft.value || fieldKind(orig) !== draft.type;
  });
}

function photosDiffer(orig: PhotoEdit, draft: PhotoEdit): boolean {
  if (orig.kind !== draft.kind) return true;
  return (
    orig.kind === "replaced" &&
    draft.kind === "replaced" &&
    (orig.mediaType !== draft.mediaType || orig.base64 !== draft.base64)
  );
}

function addressesDiffer(originals: VCardAddressField[], drafts: DraftAddress[]): boolean {
  if (originals.length !== drafts.length) return true;
  return originals.some((orig, i) => {
    const draft = drafts[i];
    return draft === undefined || addressDiffers(orig, draft);
  });
}

function addressDiffers(orig: VCardAddressField, draft: DraftAddress): boolean {
  return (
    !samePlace(orig, draft) ||
    JSON.stringify(orig.type) !== JSON.stringify(draft.type) ||
    savedLabelOf(orig) !== savedLabelOf(draft) ||
    (orig.source !== draft.source && JSON.stringify(orig.source) !== JSON.stringify(draft.source))
  );
}

function birthdaysDiffer(orig: VCardBirthdayField | null, draft: DraftBirthday | null): boolean {
  if (orig === null && draft === null) return false;
  if (orig === null || draft === null) return true;
  const parsed = fromDraftBirthday(draft);
  return orig.year !== parsed.year || orig.month !== parsed.month || orig.day !== parsed.day;
}

/** True when any field is dirty. */
export function isDirty(dirty: DirtyFields): boolean {
  return Object.values(dirty).some((v) => v);
}

// ---------------------------------------------------------------------------
// Conflict summary
// ---------------------------------------------------------------------------

/** The draft fields a conflict compares, in the form's order. */
const CONFLICT_FIELDS = [
  "given",
  "family",
  "org",
  "title",
  "tel",
  "email",
  "adr",
  "bday",
  "url",
  "urlType",
  "nickname",
  "photo",
  "note",
] as const satisfies readonly (keyof DirtyFields)[];
export type ConflictFieldName = (typeof CONFLICT_FIELDS)[number];

/** What a writing outcome knows when it decides to take a property back. */
type TakeBack = {
  /** The outcome keeps the draft's value of the field. */
  keeps: boolean;
  mine: boolean;
  draft: ContactDraft;
  conflict: CardConflict;
};

/** What only the cards as written tell apart, compared in src/queries/. */
type CardsCompared = {
  /** The lists changed elsewhere, compared as ADR 038 does. */
  changedLists: ContactList[];
  samePhotos: boolean;
  sameVersion: boolean;
};

/** How a conflict treats one field, read by the write and the window alike (ADR 065). */
type ConflictFieldRule = {
  /** Another client's change the form's values can't show, told apart on the cards. */
  changedOnCards?: (base: Contact, fetched: Contact, compared: CardsCompared) => boolean;
  /** That change can read the same in the window, though an outcome replaces it. */
  readsSame?: true;
  /**
   * The property an outcome takes back from the version edited, so the draft
   * lands on it as a plain save would, and when.
   */
  takeBack?: { property: string; when: (take: TakeBack) => boolean };
  /** Kept along with the website: without one, neither side is kept. */
  goesWithUrl?: true;
};

const listChanged =
  (list: ContactList) =>
  (_base: Contact, _fetched: Contact, compared: CardsCompared): boolean =>
    compared.changedLists.includes(list);

/** Rows land by position: on another client's phones or e-mails, they'd take its labels. */
const takeListBack = (list: ContactList) => ({
  property: list,
  when: ({ keeps, conflict }: TakeBack) => keeps && conflict.listsElsewhere.includes(list),
});

const CONFLICT_RULES: Record<ConflictFieldName, ConflictFieldRule> = {
  given: {},
  family: {},
  org: {},
  title: {},
  tel: { changedOnCards: listChanged("tel"), readsSame: true, takeBack: takeListBack("tel") },
  email: { changedOnCards: listChanged("email"), readsSame: true, takeBack: takeListBack("email") },
  // Addresses find their own property, as on an overwrite (ADR 036).
  adr: { changedOnCards: listChanged("adr"), readsSame: true },
  bday: {
    // The draft has no parts for a birthday held as text: its text tells them apart.
    changedOnCards: (base, fetched) => birthdayText(base) !== birthdayText(fetched),
    // A birthday emptied, absent or held as text has no parts to tell it from the other one.
    takeBack: {
      property: "bday",
      when: ({ keeps, conflict }) => keeps && conflict.changed.has("bday"),
    },
  },
  url: {},
  urlType: {
    // The form can't show an Apple label's text: the cards tell it apart.
    changedOnCards: (base, fetched) =>
      base.fields.urlField?.label !== fetched.fields.urlField?.label,
    readsSame: true,
    // The form can't pick a label, so the merge always keeps the other version's.
    // With none edited, the draft's empty website removes only the first, as a plain save does.
    takeBack: {
      property: "url",
      when: ({ mine, conflict }) =>
        mine && conflict.changed.has("urlType") && conflict.base.fields.urlField !== undefined,
    },
    goesWithUrl: true,
  },
  nickname: {},
  photo: {
    // A card is always read with its photo unchanged: the cards tell it apart.
    changedOnCards: (_base, _fetched, compared) => !compared.samePhotos,
    readsSame: true,
    takeBack: {
      property: "photo",
      when: ({ keeps, draft, conflict }) =>
        keeps && draft.photo.kind === "unchanged" && conflict.changed.has("photo"),
    },
  },
  note: {},
};

/** The name's parts in the order the form shows them, which follows the list's sort. */
export function nameOrderOf(
  sortBy: SortBy,
): readonly ["given", "family"] | readonly ["family", "given"] {
  return sortBy === "given" ? ["given", "family"] : ["family", "given"];
}

/** A 412's outcomes, once the card is read again (ADR 065). */
export type ConflictOutcome = "merge" | "mine" | "theirs";

/** What a 412 on saving found on the card read again (ADR 065). Nothing is written yet. */
export type CardConflict = {
  /** The version edited. */
  base: Contact;
  /** The card read again: the writing outcomes go onto it, with its ETag. */
  fetched: Contact;
  theirs: ContactDraft;
  /** The lists changed elsewhere, compared as ADR 038 does. */
  listsElsewhere: ContactList[];
  /** The fields changed elsewhere. */
  changed: Set<ConflictFieldName>;
  sameVersion: boolean;
};

/**
 * How `fetched`, the card read again after a 412, differs from `base`, the
 * one the draft was built from. `compared` is what their properties tell apart.
 */
export function conflictBetween(
  base: Contact,
  fetched: Contact,
  compared: CardsCompared,
): CardConflict {
  const theirs = draftOf(fetched);
  const diff = dirtyDiff(base, theirs);
  const onCards = CONFLICT_FIELDS.filter((field) =>
    CONFLICT_RULES[field].changedOnCards?.(base, fetched, compared),
  );
  const changed = new Set<ConflictFieldName>([
    ...CONFLICT_FIELDS.filter((field) => diff[field]),
    ...onCards,
  ]);
  const listsElsewhere = CONTACT_LISTS.filter((list) => onCards.includes(list));
  return {
    base,
    fetched,
    theirs,
    listsElsewhere,
    changed,
    sameVersion: compared.sameVersion,
  };
}

function birthdayText({ fields: { bday } }: Contact): string | undefined {
  return bday?.valueType === "text" ? bday.source : undefined;
}

/** A field changed on one side at least, and whether the draft changed it. */
export type ConflictRow = { field: ConflictFieldName; edited: boolean };

/** What the conflict window shows for the draft's changes. */
export type ConflictChoice = {
  /** The fields changed here or elsewhere, in the form's order. */
  rows: ConflictRow[];
  /** The lists changed on both sides (ADR 038): the merge isn't offered. */
  lists: ContactList[];
  offered: Record<ConflictOutcome, boolean>;
  /** The outcome checked first: the merge, else the user's version. */
  initial: ConflictOutcome;
};

/** The choice `conflict` offers for the draft's changes. The name parts follow `sortBy`. */
export function conflictChoice(
  conflict: CardConflict,
  dirty: DirtyFields,
  sortBy: SortBy,
): ConflictChoice {
  const fields = [
    ...nameOrderOf(sortBy),
    ...CONFLICT_FIELDS.filter((field) => field !== "given" && field !== "family"),
  ];
  const rows = fields
    .filter((field) => dirty[field] || conflict.changed.has(field))
    .map((field) => ({ field, edited: dirty[field] }));
  const lists = conflict.listsElsewhere.filter((list) => dirty[list]);
  const offered = { merge: lists.length === 0, mine: conflict.sameVersion, theirs: true };
  return {
    rows,
    lists,
    offered,
    initial: offered.merge ? "merge" : offered.mine ? "mine" : "theirs",
  };
}

/** Whether `outcome` keeps the draft's value of `row`, or the other version's. */
export function keepsDraft(row: ConflictRow, outcome: ConflictOutcome): boolean {
  return outcome === "mine" || (outcome === "merge" && row.edited);
}

/** Whether an outcome can replace `field` with another client's version that reads the same. */
export function replacedUnseen(field: ConflictFieldName, conflict: CardConflict): boolean {
  return CONFLICT_RULES[field].readsSame === true && conflict.changed.has(field);
}

/** The side of `row` that `outcome` keeps, or none when it keeps nothing there. */
export function keptSide(
  row: ConflictRow,
  outcome: ConflictOutcome,
  choice: ConflictChoice,
  conflict: CardConflict,
  draft: ContactDraft,
): "mine" | "theirs" | null {
  if (CONFLICT_RULES[row.field].goesWithUrl) {
    const urlRow = choice.rows.find(({ field }) => field === "url");
    const url =
      urlRow === undefined || keepsDraft(urlRow, outcome) ? draft.url : conflict.theirs.url;
    if (url.trim().length === 0) return null;
  }
  return keepsDraft(row, outcome) ? "mine" : "theirs";
}

/**
 * What a writing outcome takes. The merge (ADR 013) takes the fields the
 * draft changed, in `only`. Keeping the user's version takes every field
 * the form edits. `takenBack` lists the properties `CONFLICT_RULES` takes
 * back from the version edited first.
 */
export function outcomeTakes(
  conflict: CardConflict,
  outcome: Exclude<ConflictOutcome, "theirs">,
  draft: ContactDraft,
  dirty: DirtyFields,
): { only: DirtyFields; takenBack: string[] } {
  const mine = outcome === "mine";
  const only: DirtyFields = { ...dirty };
  const takenBack: string[] = [];
  for (const field of CONFLICT_FIELDS) {
    const keeps = keepsDraft({ field, edited: dirty[field] }, outcome);
    only[field] = keeps;
    const take = CONFLICT_RULES[field].takeBack;
    if (take?.when({ keeps, mine, draft, conflict })) takenBack.push(take.property);
  }
  return { only, takenBack };
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export type ValidationErrors = Record<string, string | undefined>;

/**
 * Validate a draft. Returns an errors map keyed by field path.
 * Only fields with errors are present. With `dirty`, a day its month doesn't
 * have and a website that isn't a URI count only once edited: what another
 * client stored stays as it is, and doesn't hold back a save of other fields.
 */
export function validateDraft(draft: ContactDraft, dirty?: DirtyFields): ValidationErrors {
  const errors: ValidationErrors = {};

  // A card needs a name: a person's, or an organisation's for a company.
  if (
    draft.family.trim().length === 0 &&
    draft.given.trim().length === 0 &&
    draft.org.trim().length === 0
  ) {
    errors.name = "field_name_required";
  }

  // Email format validation (on blur and save)
  for (let i = 0; i < draft.email.length; i++) {
    const email = draft.email[i];
    if (email && email.value.length > 0 && !isValidEmail(email.value)) {
      errors[`email_${i}`] = "field_email_invalid";
    }
  }

  // A label alone isn't an address: a save would drop it with the label.
  draft.adr.forEach((adr, i) => {
    if ((adr.customLabel?.trim() ?? "").length > 0 && !writesAddress(adr)) {
      errors[`adr_${i}`] = "field_adr_empty";
    }
  });

  if ((dirty?.url ?? true) && draft.url.length > 0 && !isUri(websiteUri(draft.url))) {
    errors.url = "field_url_invalid";
  }

  if (draft.bday) Object.assign(errors, birthdayErrors(draft.bday, dirty?.bday ?? true));

  return errors;
}

/**
 * A birthday's day/month/year range and NaN errors. A day its month doesn't
 * have counts only when `edited`.
 */
export function birthdayErrors(bday: DraftBirthday, edited: boolean): ValidationErrors {
  const errors: ValidationErrors = {};
  const { year, month, day } = fromDraftBirthday(bday);
  if (month !== null) {
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      errors.bday_month = "field_bday_month";
    }
  }
  if (day !== null) {
    if (!Number.isInteger(day) || day < 1 || day > 31) {
      errors.bday_day = "field_bday_day";
    }
  }
  if (year !== null) {
    if (!Number.isInteger(year) || year < 1) {
      errors.bday_year = "field_bday_year";
    }
  }
  // Day requires month
  if (day !== null && month === null) {
    errors.bday_month = "field_bday_month";
  }
  // Month requires year or day — a lone month is not representable in RFC 6350
  if (month !== null && year === null && day === null) {
    errors.bday_month = "field_bday_month";
  }
  if (
    edited &&
    errors.bday_day === undefined &&
    errors.bday_month === undefined &&
    errors.bday_year === undefined &&
    day !== null &&
    month !== null &&
    day > daysInMonth(month, year)
  ) {
    errors.bday_day = "field_bday_day";
  }
  return errors;
}

/**
 * The days of a month in the proleptic Gregorian calendar. Without a year,
 * February has 29: a birthday on the 29th is a real one.
 */
function daysInMonth(month: number, year: number | null): number {
  if (month !== 2) return [4, 6, 9, 11].includes(month) ? 30 : 31;
  if (year === null) return 29;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return leap ? 29 : 28;
}

/** True when the draft has no validation errors. */
export function isValid(errors: ValidationErrors): boolean {
  return Object.keys(errors).length === 0;
}

/** Lenient email check — requires at least one @ and a domain part. */
function isValidEmail(value: string): boolean {
  const at = value.lastIndexOf("@");
  if (at < 1) return false;
  const domain = value.slice(at + 1);
  return domain.includes(".") && domain.length >= 3;
}

// ---------------------------------------------------------------------------
// Apply draft to contact fields
// ---------------------------------------------------------------------------

/**
 * Apply a draft's values onto a Contact's fields, mutating in place.
 * Returns the same contact reference for chaining.
 *
 * With `only`, fields that are not marked dirty keep the contact's values:
 * the overwrite flow applies just what the user changed onto the server's
 * fresh copy, so edits made elsewhere to other fields survive.
 *
 * FN is updated only when the edit changes N's given or family part and the
 * original FN was derived from N parts ("Given Family" or "Family Given"
 * convention), and an empty FN is always filled from N. Custom FN values like
 * "Maman", "Dupont, Jean", or prefix/suffix forms are preserved untouched.
 * A card left without a person's name is named after its organisation, when
 * its FN was empty, the organisation's, or derived from N.
 */
export function applyDraft(contact: Contact, draft: ContactDraft, only?: DirtyFields): Contact {
  const take = (field: keyof DirtyFields) => only === undefined || only[field];
  const f = contact.fields;

  // Capture original N parts BEFORE updating, so FN derivation can compare
  // the original FN against the original N composition
  const origN = { family: f.n.family, given: f.n.given };
  const origOrg = f.org;
  const newN = {
    family: take("family") ? draft.family : origN.family,
    given: take("given") ? draft.given : origN.given,
  };
  f.n.family = newN.family;
  f.n.given = newN.given;

  // Update FN if it was derived from N parts (not custom)
  const derivedFn = deriveFnFromN(f.fn, origN, newN);
  if (derivedFn !== null) {
    f.fn = derivedFn;
  }

  if (take("tel")) f.tel = writtenRows(draft.tel).map(fromDraftField);
  if (take("email")) f.email = writtenRows(draft.email).map(fromDraftField);
  if (take("nickname")) f.nickname = draft.nickname;
  if (take("adr")) f.adr = draft.adr.map(fromDraftAddress);
  if (take("bday")) f.bday = draft.bday !== null ? fromDraftBirthday(draft.bday) : null;
  if (take("org")) f.org = draft.org;
  // An organisation's card is named after it, once this edit changes a name.
  const named = f.org !== origOrg || newN.family !== origN.family || newN.given !== origN.given;
  const nameless = newN.family.trim().length === 0 && newN.given.trim().length === 0;
  if (named && nameless && f.org.trim().length > 0) {
    const fn = f.fn.trim().toLowerCase();
    if (fn.length === 0 || fn === origOrg.trim().toLowerCase() || composesN(fn, origN)) {
      f.fn = f.org.trim();
    }
  }
  if (take("title")) f.title = draft.title;
  if (take("url") || take("urlType")) {
    // A website whose value the edit left alone keeps what another client wrote.
    const url = take("url") && draft.url !== f.url ? websiteUri(draft.url) : f.url;
    f.url = url;
    f.urlField = fromDraftField({
      id: "url",
      value: url,
      // Likewise its type, so another client's TYPE or label stays.
      type: take("urlType") ? (draft.urlType ?? "") : f.urlField ? fieldKind(f.urlField) : "",
      _orig: f.urlField ?? { value: f.url },
    });
  }
  if (take("note")) f.note = draft.note;
  if (take("photo")) f.photo = draft.photo;
  return contact;
}

/**
 * Attempt to derive a new FN from N parts when the original FN was itself
 * a plain composition of the old N parts. Returns the new FN, or null when
 * N's parts are unchanged or the original FN is custom and must be preserved
 * untouched.
 *
 * Two conventions are recognised (compared case-insensitively, trimmed):
 *   "Given Family"  — e.g. N:Doe;John → FN:John Doe
 *   "Family Given"  — e.g. N:Doe;John → FN:Doe John
 *
 * When the original FN matches one of these patterns, it is updated to match
 * the new given/family parts using the same pattern. Otherwise the FN is
 * considered custom ("Maman", "Dupont, Jean", prefix/suffix) and left alone.
 */
function deriveFnFromN(
  currentFn: string,
  oldN: { family: string; given: string },
  newN: { family: string; given: string },
): string | null {
  const trimmed = (s: string) => s.trim();
  const oldGiven = trimmed(oldN.given);
  const oldFamily = trimmed(oldN.family);
  const newGiven = trimmed(newN.given);
  const newFamily = trimmed(newN.family);

  // If both new parts are empty, leave FN alone
  if (newGiven.length === 0 && newFamily.length === 0) return null;
  // If original FN is empty, derive from new N parts
  if (currentFn.trim().length === 0) {
    return newGiven.length > 0 ? `${newGiven} ${newFamily}` : newFamily;
  }

  // The matches below ignore case and spaces, so FN only follows an N that changed.
  if (newGiven === oldGiven && newFamily === oldFamily) return null;

  const fnTrimmed = currentFn.trim();

  // Check "Given Family" convention: "John Doe" ← N:Doe;John
  if (
    oldGiven.length > 0 &&
    oldFamily.length > 0 &&
    fnTrimmed.toLowerCase() === `${oldGiven} ${oldFamily}`.toLowerCase()
  ) {
    return `${newGiven} ${newFamily}`;
  }

  // Check "Family Given" convention: "Doe John" ← N:Doe;John
  if (
    oldGiven.length > 0 &&
    oldFamily.length > 0 &&
    fnTrimmed.toLowerCase() === `${oldFamily} ${oldGiven}`.toLowerCase()
  ) {
    return `${newFamily} ${newGiven}`;
  }

  // Check single-part FN matching either given or family
  if (oldGiven.length > 0 && fnTrimmed.toLowerCase() === oldGiven.toLowerCase()) {
    return newGiven.length > 0 ? newGiven : newFamily;
  }
  if (oldFamily.length > 0 && fnTrimmed.toLowerCase() === oldFamily.toLowerCase()) {
    return newFamily.length > 0 ? newFamily : newGiven;
  }

  // FN is custom — preserve it
  return null;
}

/** Whether a lowercased FN is the N's parts, in either order or alone. */
function composesN(fn: string, n: { family: string; given: string }): boolean {
  const given = n.given.trim().toLowerCase();
  const family = n.family.trim().toLowerCase();
  const forms = [`${given} ${family}`, `${family} ${given}`, given, family];
  return forms.some((form) => form.trim().length > 0 && form.trim() === fn);
}

function fromDraftField(field: DraftField): ContactField {
  // Clone the original contact field and update value/type in place,
  // preserving all unknown params, groups, and the value type.
  const original = field._orig.params ?? {};
  // Only update TYPE if the user explicitly changed it
  const params =
    field.type !== "label" && field.type !== fieldKind(field._orig)
      ? withTypes(original, withKind(typesOf(field._orig), field.type))
      : { ...original };

  return {
    value: field.value,
    type: field._orig.type,
    params: Object.keys(params).length > 0 ? params : undefined,
    ...(field.type === "label" ? { label: field._orig.label } : {}),
    ...(field._orig.label !== undefined && field.type !== "label" ? { dropLabel: true } : {}),
  };
}

/** The kinds a row's type menu offers; any other TYPE value reads as "Autre". */
export const KINDS = ["cell", "work", "home"] as const;
export type Kind = (typeof KINDS)[number] | "";
export type FieldKind = Kind | "label";
/** An address's type menu also offers a label of the user's own (ADR 036). */
export type AddressKind = FieldKind | "custom";

function isKind(type: string): boolean {
  return (KINDS as readonly string[]).includes(type.toLowerCase());
}

/** The kind a list of TYPE values shows: Mobile before Travail before Domicile. */
export function kindOf(types: readonly string[]): Kind {
  const lower = types.map((type) => type.toLowerCase());
  return KINDS.find((kind) => lower.includes(kind)) ?? "";
}

/**
 * TYPE values with a new kind: the old kinds go, the new one leads, and every
 * other value (VOICE, PREF, INTERNET…) stays, all in the list's letter case.
 * An empty `kind` ("Autre") only drops the kinds.
 */
export function withKind(types: string[], kind: Kind): string[] {
  const kept = types.filter((type) => !isKind(type));
  return kind.length > 0 ? [inCaseOf(kind, types[0] ?? ""), ...kept] : kept;
}

function inCaseOf(value: string, reference: string): string {
  return reference.length > 0 && reference === reference.toUpperCase()
    ? value.toUpperCase()
    : value;
}
