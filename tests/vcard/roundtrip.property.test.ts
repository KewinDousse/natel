/**
 * Generated cards through the round trip (invariant 4). Each case writes a
 * vCard 2.1, 3.0 or 4.0 card from random properties, parameters, groups,
 * escapes and folds, then checks that a save keeps it as the fixture round
 * trip does, and that editing one field changes only that field's property.
 *
 * PHOTO and BDAY are left to their own tests (photos, birthdays).
 *
 * A failure prints fast-check's seed, path and shrunk card: turn the card
 * into a plain test in roundtrip.test.ts or edit-roundtrip.test.ts.
 * The seed is fixed, so a pull request never fails on a card no earlier run
 * drew. `FUZZ_RUNS=10000` runs more cases, `FUZZ_SEED=random` draws new
 * ones, and `FUZZ_SEED=<seed>` replays a run.
 */

import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyDraft, buildDraft } from "../../src/lib/contact-edit";
import { type DraftAction, draftReducer } from "../../src/lib/draft-reducer";
import { parse, serialise } from "../../src/vcard";
import { getCanonicalProps, normalise } from "./roundtrip-oracle";

// ADR 024's rewrite of an untouched `\;`, which the fixture round trip never meets.
const ACCEPTED = { unescapedSemicolons: true };

function fuzzSettings(runs = "300", seed = "1"): { numRuns: number; seed?: number } {
  const numRuns = Number(runs);
  if (!Number.isInteger(numRuns) || numRuns < 1) throw new Error(`FUZZ_RUNS=${runs}: not a count`);
  if (seed === "random") return { numRuns };
  if (!Number.isInteger(Number(seed)) || seed.trim() === "") {
    throw new Error(`FUZZ_SEED=${seed}: not a seed`);
  }
  return { numRuns, seed: Number(seed) };
}
const settings = fuzzSettings(process.env.FUZZ_RUNS, process.env.FUZZ_SEED);
const RUNS = settings.numRuns;
// A few milliseconds a case, with room for a long FUZZ_RUNS.
const TIMEOUT = Math.max(15_000, RUNS * 5);

type Version = "2.1" | "3.0" | "4.0";

/** A card line as written: its value already escaped for its property. */
type Line = { group?: string; name: string; params: string[]; value: string };

// ---------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------

// Characters a value escapes, non-ASCII ones, and an emoji whose surrogate
// pair a fold can split.
const FRAGMENTS = ["a", "Z", "0", " ", ",", ";", "\\", "\n", ":", '"', "é", "ß", "日本", "😀"];

const textOf = (min: number, max: number) =>
  fc.array(fc.constantFrom(...FRAGMENTS), { minLength: min, maxLength: max }).map((parts) => {
    const text = parts.join("");
    // A blank value reads as no value, which a save may drop.
    return text.trim().length === 0 ? `x${text}` : text;
  });

const text = fc.oneof(
  { weight: 4, arbitrary: textOf(1, 8) },
  // Long enough to fold on write.
  { weight: 1, arbitrary: textOf(40, 60) },
);

/** RFC 6350 §3.4: a text value escapes backslash, comma, semicolon and newline. */
const escapeText = (value: string) =>
  value.replace(/[\\,;\n]/g, (c) => (c === "\n" ? "\\n" : `\\${c}`));

const component = fc.oneof(
  { weight: 1, arbitrary: fc.constant("") },
  { weight: 3, arbitrary: text },
);
const structured = (count: number) =>
  fc
    .array(component, { minLength: count, maxLength: count })
    .map((parts) => parts.map(escapeText).join(";"));
const list = fc
  .array(text, { minLength: 1, maxLength: 3 })
  .map((parts) => parts.map(escapeText).join(","));

const degrees = (max: number) =>
  fc
    .tuple(fc.integer({ min: -max, max }), fc.integer({ min: 0, max: 9999 }))
    .map(([whole, decimals]) => `${whole}.${decimals}`);
/** A 2.1 or 3.0 GEO is `lat;lon`, a 4.0 one a `geo:` URI. */
const geo = (version: Version) =>
  fc
    .tuple(degrees(90), degrees(180))
    .map(([lat, lon]) => (version === "4.0" ? `geo:${lat},${lon}` : `${lat};${lon}`));

const phone = fc
  .array(fc.constantFrom(..."0123456789"), { minLength: 6, maxLength: 12 })
  .map((digits) => `+41 ${digits.join("")}`);
const email = fc
  .array(fc.constantFrom(..."abcxyz09.-"), { minLength: 1, maxLength: 10 })
  .map((local) => `v${local.join("")}@example.org`);
const url = fc
  .array(fc.constantFrom(..."abc09-_/%"), { minLength: 0, maxLength: 20 })
  .map((path) => `https://example.org/${path.join("")}`);

// ---------------------------------------------------------------------------
// Parameters and groups
// ---------------------------------------------------------------------------

function typeParams(version: Version, types: string[]): fc.Arbitrary<string[]> {
  if (types.length === 0) return fc.constant([]);
  const repeated = types.map((t) => `TYPE=${t}`);
  // vCard 2.1 also writes a type bare, `TEL;CELL;TYPE=HOME:` (ADR 068).
  if (version === "2.1")
    return fc.constantFrom(repeated, types, [types[0] ?? "", ...repeated.slice(1)]);
  const list = `TYPE=${types.join(",")}`;
  return fc.constantFrom(repeated, [list], [list.toLowerCase()]);
}

const types = (choices: string[]) =>
  fc.subarray(choices, { minLength: 0, maxLength: Math.min(2, choices.length) });

// Values with the characters that force quotes, a backslash, and non-ASCII.
const PARAM_VALUES = ["1", "fr", "a b", '"a:b"', '"x;y,z"', "a\\b", "é"];

function params(version: Version, choices: string[]): fc.Arbitrary<string[]> {
  const others = ["X-K", "X-SERVICE-TYPE", "LANGUAGE", ...(version === "4.0" ? ["PREF"] : [])];
  return fc
    .tuple(
      types(choices).chain((picked) => typeParams(version, picked)),
      fc.subarray(others, { maxLength: 2 }),
      fc.array(fc.constantFrom(...PARAM_VALUES), { minLength: 2, maxLength: 2 }),
    )
    .map(([typed, keys, values]) => [
      ...typed,
      ...keys.map((key, i) => `${key}=${key === "PREF" ? "1" : values[i]}`),
    ]);
}

const group = fc.option(fc.constantFrom("item1", "item2", "ITEM3", "g-4"), {
  nil: undefined,
  freq: 2,
});

// ---------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------

function property(version: Version): fc.Arbitrary<Line> {
  const line = (name: string, value: fc.Arbitrary<string>, choices: string[] = []) =>
    fc
      .record({ group, params: params(version, choices), value })
      .map((rest) => ({ name, ...rest }));
  return fc.oneof(
    line("TEL", phone, ["CELL", "VOICE", "WORK", "HOME"]),
    line("EMAIL", email, ["INTERNET", "HOME", "WORK"]),
    line("ADR", structured(7), ["HOME", "WORK"]),
    line("URL", url, ["WORK"]),
    line("NOTE", text.map(escapeText)),
    line("ORG", structured(2)),
    line("TITLE", text.map(escapeText)),
    line("NICKNAME", list),
    line("CATEGORIES", list),
    line("X-ABLABEL", text.map(escapeText)),
    line("X-SOCIALPROFILE", url, ["twitter"]),
    line("GEO", geo(version)),
    // A property no RFC defines, kept as written.
    line("X-NATEL-FUZZ", text.map(escapeText)),
  );
}

/**
 * `versionAt` is the index of the VERSION line among the others, null when
 * the card has none (ADR 054, 062).
 */
type Card = {
  version: Version;
  versionAt: number | null;
  lines: Line[];
  /** Where to fold each line, VERSION included, or undefined to leave it whole. */
  folds: (number | undefined)[];
};

/** The ways an FN can spell N's given and family names, which an edit that leaves N alone keeps. */
const FN_FROM_N = [
  (given: string, family: string) => `${given} ${family}`,
  (given: string, family: string) => `${family} ${given}`,
  (given: string) => given,
  (_: string, family: string) => family,
];

/** FN and N. FN is its own text, or one of N's forms in upper or lower case. */
const names: fc.Arbitrary<Line[]> = fc
  .tuple(
    fc.array(component, { minLength: 5, maxLength: 5 }),
    text,
    fc.option(fc.constantFrom(...FN_FROM_N), { nil: undefined }),
    fc.boolean(),
  )
  .map(([parts, own, fromN, upper]) => {
    const [family = "", given = ""] = parts;
    const derived = fromN?.(given.trim(), family.trim()).trim() ?? "";
    const cased = upper ? derived.toUpperCase() : derived.toLowerCase();
    const fn = cased === "" ? own : cased;
    return [
      { name: "FN", params: [], value: escapeText(fn) },
      { name: "N", params: [], value: parts.map(escapeText).join(";") },
    ];
  });

const MAX_OTHER_LINES = 8;

const card: fc.Arbitrary<Card> = fc.constantFrom<Version>("2.1", "3.0", "4.0").chain((version) =>
  fc.record({
    version: fc.constant(version),
    versionAt: fc.oneof(
      { weight: 6, arbitrary: fc.constant(0) },
      { weight: 2, arbitrary: fc.nat(10) },
      { weight: 1, arbitrary: fc.constant(null) },
    ),
    lines: fc
      .tuple(names, fc.array(property(version), { minLength: 0, maxLength: MAX_OTHER_LINES }))
      .map(([named, rest]) => [...named, ...rest]),
    folds: fc.array(fc.option(fc.nat(), { nil: undefined }), {
      // FN, N, the other lines and VERSION.
      minLength: MAX_OTHER_LINES + 3,
      maxLength: MAX_OTHER_LINES + 3,
    }),
  }),
);

/**
 * The card's text, each line folded at the positions drawn (RFC 6350 §3.2
 * allows a fold anywhere), so a fold can fall inside an escape or between
 * the two halves of an emoji.
 */
function render({ version, versionAt, lines, folds }: Card): string {
  const written = lines.map((l) => {
    const prefix = l.group ? `${l.group}.` : "";
    return `${prefix}${l.name}${l.params.map((p) => `;${p}`).join("")}:${l.value}`;
  });
  if (versionAt !== null) written.splice(versionAt, 0, `VERSION:${version}`);
  const folded = written.map((line, i) => {
    const at = folds[i];
    if (at === undefined) return line;
    const cut = 1 + (at % (line.length - 1));
    return `${line.slice(0, cut)}\r\n${at % 2 === 0 ? " " : "\t"}${line.slice(cut)}`;
  });
  return ["BEGIN:VCARD", ...folded, "END:VCARD", ""].join("\r\n");
}

// ---------------------------------------------------------------------------
// Edits
// ---------------------------------------------------------------------------

/** An edit the contact page makes, and the property it writes. */
type Edit = { action: DraftAction & { value: string }; property: string };

const edits = (value: string): Edit[] => [
  { action: { type: "SET_NOTE", value }, property: "NOTE" },
  { action: { type: "SET_TITLE", value }, property: "TITLE" },
  { action: { type: "SET_ORG", value }, property: "ORG" },
  { action: { type: "SET_NICKNAME", value }, property: "NICKNAME" },
  { action: { type: "SET_URL", value: "https://edited.example/" }, property: "URL" },
];

/** An edit of `lines`, a phone or email among those the card has: the page edits only what it shows. */
function editOf(lines: Line[]): fc.Arbitrary<Edit> {
  const count = (name: string) => lines.filter((l) => l.name === name).length;
  const indexed: fc.Arbitrary<Edit>[] = [];
  if (count("TEL") > 0) {
    indexed.push(
      fc.nat(count("TEL") - 1).map((index) => ({
        action: { type: "SET_TEL", index, value: "+41 99 999 99 99" },
        property: "TEL",
      })),
    );
  }
  if (count("EMAIL") > 0) {
    indexed.push(
      fc.nat(count("EMAIL") - 1).map((index) => ({
        action: { type: "SET_EMAIL", index, value: "edited@example.org" },
        property: "EMAIL",
      })),
    );
  }
  return fc.oneof(
    textOf(1, 8).chain((value) => fc.constantFrom(...edits(value))),
    ...indexed,
  );
}

const edited = card.chain((generated) => fc.tuple(fc.constant(generated), editOf(generated.lines)));

/** The line `action` rewrites: the nth of its property for a phone or email, else the first. */
function editedLine(lines: Line[], { action, property }: Edit): number | undefined {
  const indexes = lines.flatMap((l, i) => (l.name === property ? [i] : []));
  return indexes["index" in action ? action.index : 0];
}

/**
 * What `after` holds beyond `before`, counting repeats; throws when `after`
 * lost one of `before`'s.
 */
function without(after: string[], before: string[]): string[] {
  const left = [...after];
  for (const prop of before) {
    const i = left.indexOf(prop);
    if (i === -1) throw new Error(`Lost on save: ${prop}`);
    left.splice(i, 1);
  }
  return left;
}

/**
 * The card as a save writes it: VERSION first (ADR 054), and a bare 2.1 type
 * named (ADR 068). ical.js, which the oracle reads with, types a property
 * before a late VERSION by 3.0's rules and refuses a bare parameter.
 */
const asSaved = (c: Card): Card => ({
  ...c,
  versionAt: c.versionAt === null ? null : 0,
  lines: c.lines.map((l) => ({
    ...l,
    params: l.params.map((p) => (p.includes("=") ? p : `TYPE=${p}`)),
  })),
});

/** The canonical property `name` of `text`. */
function canonicalOf(text: string, name: string): { group: string; params: object; value: string } {
  const found = getCanonicalProps(text)
    .map((p) => JSON.parse(p))
    .find((p) => p.name === name.toLowerCase());
  if (found === undefined) throw new Error(`No ${name} in ${text}`);
  return found;
}

/** A canonical value's parts: a list or structured value's items, else the value alone. */
const valuesOf = (value: string): string[] =>
  value.startsWith("[") ? (JSON.parse(value) as unknown[]).map(String) : [value];

/** Half of an emoji left alone, as a fold or save cutting it would leave. */
const LONE_SURROGATE = /\p{Cs}/u;

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("generated cards through the round trip", () => {
  it(
    `keep every property, parameter and group over ${RUNS} cards`,
    async () => {
      await fc.assert(
        fc.property(card, (generated) => {
          const text = render(generated);
          const saved = serialise(parse(text));
          expect(saved).not.toMatch(LONE_SURROGATE);
          const expected = render(asSaved(generated));
          expect(getCanonicalProps(saved)).toEqual(getCanonicalProps(expected));
          expect(normalise(saved, ACCEPTED)).toBe(normalise(expected, ACCEPTED));
        }),
        settings,
      );
    },
    TIMEOUT,
  );

  it(
    `change only the edited property over ${RUNS} cards`,
    async () => {
      await fc.assert(
        fc.property(edited, ([generated, edit]) => {
          const { action, property } = edit;
          const at = editedLine(generated.lines, edit);
          const contact = parse(render(generated));
          applyDraft(contact, draftReducer(buildDraft(contact), action));
          const saved = serialise(contact);
          expect(saved).not.toMatch(LONE_SURROGATE);

          // The edit rewrites the property it names, or adds one when the card has none.
          const saving = asSaved(generated);
          const others = render({ ...saving, lines: saving.lines.filter((_, i) => i !== at) });
          const added = without(getCanonicalProps(saved), getCanonicalProps(others));
          expect(added).toHaveLength(1);
          // The other lines keep their text, escapes included.
          const savedLines = normalise(saved, ACCEPTED).split("\n");
          const otherLines = normalise(others, ACCEPTED).split("\n");
          const moved = savedLines.findIndex((line, i) => line !== otherLines[i]);
          expect(savedLines.filter((_, i) => i !== moved)).toEqual(otherLines);

          // The edited line keeps its group, parameters and the values the edit leaves
          // alone: an ORG's units, a NICKNAME's later names.
          const original = at === undefined ? undefined : saving.lines[at];
          const before =
            original === undefined
              ? { group: "", params: {}, value: "" }
              : canonicalOf(render({ ...saving, lines: [original] }), property);
          const values = valuesOf(before.value);
          values[0] = action.value;
          const after = JSON.parse(added[0]!);
          expect([after.name, after.group, after.params, valuesOf(after.value)]).toEqual([
            property.toLowerCase(),
            before.group,
            before.params,
            values,
          ]);
        }),
        settings,
      );
    },
    TIMEOUT,
  );
});
