/**
 * What a round trip must keep, shared by the fixture round trip and the
 * generated one: the same properties (name, group, parameters, value) in
 * any order, and the same text once folding, line endings and ical.js's
 * known rewrites are normalised.
 */

import ICAL from "ical.js";
import { expect } from "vitest";

// ---------------------------------------------------------------------------
// Normalisation helpers
// ---------------------------------------------------------------------------

/** Normalise CRLF / lone CR to LF. */
function normaliseCRLF(s: string): string {
  return s.replace(/\r\n?/g, "\n");
}

/** Unfold a vCard string per RFC 6350 §3.2 — handles both CRLF and LF. */
function unfold(s: string): string {
  return s.replace(/\r?\n[ \t]/g, "");
}

/** A line's group and name, parameters (a quoted value may hold `;` and `:`), and value. */
const LINE = /^([a-z0-9.-]+)((?:;[A-Za-z0-9-]+=(?:"[^"]*"|[^;:"])*)*)(:.*)$/gm;

/** Properties whose value `;` splits into components. */
const STRUCTURED = new Set(["n", "adr", "org", "gender", "clientpidmap"]);

/**
 * Normalise both CRLF and folding so we can compare for byte-equality.
 * Returns a string that should be byte-identical if the only differences
 * are line-ending and folding style.
 *
 * Also pads N structured values to 5 components so that single-component
 * forms like `N:Doe` compare equal to `N:Doe;;;;`.
 *
 * Also drops VALUE= params and lowercases group and property names, which
 * ical.js writes its own way.
 *
 * With `unescapedSemicolons`, outside 3.0, reads an untouched `\;` of a
 * value that isn't structured as `;`, as a save writes it (ADR 024).
 */
export function normalise(s: string, { unescapedSemicolons = false } = {}): string {
  let result = normaliseCRLF(unfold(s));
  // Lowercase group prefixes (ical.js stringify uppercases them)
  result = result.replace(/^([A-Za-z0-9-]+)\./gm, (_, g) => `${g.toLowerCase()}.`);
  // Lowercase the property name after the optional group prefix
  result = result.replace(
    /^((?:[a-z0-9-]+\.)?)([A-Z][A-Za-z0-9-]*(?=[;:]))/gm,
    (_, group, name) => {
      return `${group}${name.toLowerCase()}`;
    },
  );
  // ical.js escapes the comma of a 4.0 data URI (ADR 023); readers unescape it.
  result = result.replace(/^((?:[a-z0-9-]+\.)?(?:photo|logo)[;:][^\n]*?data:[^,\n]*?)\\,/gm, "$1,");
  result = result.replace(/;VALUE=[A-Z-]+/gi, "");
  // Normalise multi-valued params: expand TYPE=HOME,INTERNET → TYPE=HOME;TYPE=INTERNET
  // and sort params alphabetically, so ical.js serialization differences are absorbed.
  result = result.replace(LINE, (line, propName, paramsBlock, value) => {
    if (!paramsBlock) return line;
    const params: string[] = [];
    // A quoted value may hold `;` and `:`.
    for (const p of paramsBlock.slice(1).match(/(?:"[^"]*"|[^;"])+/g) ?? []) {
      const eqIdx = p.indexOf("=");
      if (eqIdx === -1) {
        params.push(p.toLowerCase());
        continue;
      }
      const key = p.slice(0, eqIdx).toLowerCase();
      // Expand comma-separated values into individual params
      const vals = (p.slice(eqIdx + 1).match(/(?:"[^"]*"|[^,"])+/g) ?? [""]).map((v: string) =>
        v.trim(),
      );
      for (const v of vals.sort()) {
        params.push(`${key}=${v}`);
      }
    }
    params.sort();
    return `${propName};${params.join(";")}${value}`;
  });
  if (unescapedSemicolons && !/^version:3\.0$/m.test(result)) {
    result = result.replace(LINE, (line, propName: string, paramsBlock: string, value: string) =>
      STRUCTURED.has(propName.replace(/^[a-z0-9-]+\./, ""))
        ? line
        : `${propName}${paramsBlock}${value.replace(/\\(.)/g, (escaped, c) => (c === ";" ? ";" : escaped))}`,
    );
  }
  // Pad N values to exactly 5 components
  result = result.replace(/^[nN]:.*$/gm, (line) => {
    const parts = line.slice(2).split(";");
    while (parts.length < 5) parts.push("");
    return `n:${parts.join(";")}`;
  });
  // Normalise date values (ical.js may drop or add dashes in dates)
  result = result.replace(/(?<=:)\d{4}[- ]\d{2}[- ]\d{2}/g, (match) => match.replace(/[- ]/g, ""));
  // ical.js writes a date-time's time in the basic form (`T211712Z` for `T21:17:12Z`)
  result = result.replace(/(?<=:\d{8}T)(\d{2}):(\d{2}):(\d{2})/g, "$1$2$3");
  // A card stored by a server ends with a line break; serialise() leaves the last one out
  return result.replace(/\n+$/, "");
}

// ---------------------------------------------------------------------------
// Semantic equality
// ---------------------------------------------------------------------------

/** jCal representation of a single vCard property: [name, params, type, value]. */
type JCalProperty = [string, Record<string, string | string[]>, string, unknown];

/** One value as text: a date or time by its string, a structured value as JSON. */
function canonicalValue(value: unknown): string {
  if (value !== null && typeof value === "object" && "value" in value) {
    return String((value as { value: unknown }).value);
  }
  if (Array.isArray(value)) return JSON.stringify(value);
  return String(value ?? "");
}

/**
 * Extract properties from vCard text as a canonical sorted set of tuples.
 * Each tuple is (name, group, type, params-sorted, value-stringified) so
 * that deep-equality comparison is straightforward.
 */
export function getCanonicalProps(text: string): string[] {
  const jCal = ICAL.parse(text);
  const comp = new ICAL.Component(jCal);
  const props = comp.getAllProperties();

  const items: string[] = props.map((p) => {
    const j = p.toJSON() as JCalProperty;
    const name = j[0].toLowerCase();
    const params = j[1] ?? {};
    const type = j[2] ?? "";
    const rawValue = p.getFirstValue();

    // Extract group from params
    const group = (params.group as string | undefined) ?? "";

    // Sort params keys (excluding 'group' which we already extracted)
    const sortedParams: Record<string, string | string[]> = {};
    for (const key of Object.keys(params).sort()) {
      if (key !== "group") {
        sortedParams[key] = params[key] as string | string[];
      }
    }

    // Canonical value string — for structured properties (e.g. N), pad
    // to design length so that single-component forms like N:Doe compare
    // equal to their 5-component serialised form N:Doe;;;;.
    let valueStr: string;
    if (name === "n") {
      const parts = Array.isArray(rawValue) ? rawValue.map(String) : [String(rawValue ?? "")];
      while (parts.length < 5) parts.push("");
      valueStr = JSON.stringify(parts);
    } else {
      // Every value of a list such as CATEGORIES, so a lost item shows.
      const values = p.getValues().map(canonicalValue);
      valueStr = values.length === 1 ? (values[0] ?? "") : JSON.stringify(values);
    }

    return JSON.stringify({ name, group, type, params: sortedParams, value: valueStr });
  });

  return items.sort();
}

/**
 * Assert that two vCard texts are semantically equal — same properties,
 * same parameters, same values — ignoring property order and format
 * differences (folding, line endings).
 */
export function assertSemanticallyEqual(original: string, serialised: string) {
  const origProps = getCanonicalProps(original);
  const serProps = getCanonicalProps(serialised);

  if (origProps.length !== serProps.length) {
    // Detailed comparison for error reporting
    const origSet = new Set(origProps);
    const serSet = new Set(serProps);
    const missing = origProps.filter((p) => !serSet.has(p));
    const extra = serProps.filter((p) => !origSet.has(p));
    console.error("Missing from serialised:", missing);
    console.error("Extra in serialised:", extra);
  }

  expect(serProps).toEqual(origProps);
}
