/**
 * Where ical.js reads a card differently from the clients that wrote it,
 * corrected when a card is parsed.
 */

import ICAL from "ical.js";
import { dayExists } from "./apple-birthday";
import { versionOf } from "./fields";
import { joinedDesign, type ParameterDesignSet } from "./joined-types";
import type { RawComponent, RawProperty } from "./raw";

type FromICAL = ((value: string, structuredEscape?: string | false) => unknown) & {
  [DECODES_SEMICOLONS]?: true;
};
type ValueCodec = { fromICAL: FromICAL; toICAL: (value: string) => string };

const DECODES_SEMICOLONS = Symbol.for("natel.vcard.decodesSemicolons");

/**
 * ical.js decodes `\\`, `\,` and `\n` in a vCard text value, but `\;` only
 * inside a structured one such as N. RFC 2426 requires escaping every
 * semicolon in 3.0 text, RFC 6350 §3.4 allows it in 4.0, and Radicale does
 * it: `NOTE:a\;b` read as `a\;b` would show the backslash and be written
 * back as `a\\;b`, growing on each save. Decode it as the structured values
 * do. See DECISIONS.md 024.
 */
export function decodeEscapedSemicolons(): void {
  const codec = (ICAL.design.vcard.value as Record<string, ValueCodec | undefined>).text;
  if (!codec) throw new Error("ical.js has no vCard text value");
  // Called again when index.ts is re-evaluated (hot reload, tests), it finds
  // the decoder already patched.
  if (codec.fromICAL[DECODES_SEMICOLONS]) return;
  const fromICAL = codec.fromICAL.bind(codec);
  // ical.js passes `false` for a property value that isn't structured and
  // `";"` for a structured one: only the first changes.
  const decoding: FromICAL = (value, structuredEscape) =>
    fromICAL(value, structuredEscape === false ? ";" : structuredEscape);
  decoding[DECODES_SEMICOLONS] = true;
  codec.fromICAL = decoding;
}

/**
 * ical.js reads and writes a 4.0 uri as text, which would escape the comma
 * of an untouched `GEO:geo:46.5,6.6` or data URI. Hold a 4.0 uri as written,
 * as ical.js does a 3.0 one; `valueText` and `writtenValue` decode and
 * encode it where Natel shows or edits one. See DECISIONS.md 053.
 */
export function keepUrisAsWritten(): void {
  const codec = (ICAL.design.vcard.value as Record<string, ValueCodec | undefined>).uri;
  if (!codec) throw new Error("ical.js has no vCard uri value");
  codec.fromICAL = (value) => value;
  codec.toICAL = (value) => value;
}

type ParseValue = (
  value: string,
  type: string,
  designSet: unknown,
  structuredValue?: string | false,
) => unknown;
type ParseMultiValue = (
  buffer: string,
  delim: string,
  type: string,
  result: unknown[],
  innerMulti: string | null,
  designSet: unknown,
  structuredValue?: string | false,
) => unknown;
/** A line's `VALUE`, and the property value written after it. */
type WrittenValue = { type: string; value: string };
type ReadParameters = Record<string, unknown> & { [WRITTEN_VALUE]?: WrittenValue };
type ParseParameters = ((
  line: string,
  start: number,
  designSet: ParameterDesignSet,
) => [params: ReadParameters, value: unknown, valuePos: number]) & {
  [READS_CONTENT_LINES]?: true;
};
/** Whether a parse reads bare parameters as types, and whether it met one. */
type BareParameters = { asTypes: boolean; met: boolean };
type ContentLineParser = {
  _parseValue: ParseValue;
  _parseMultiValue: ParseMultiValue;
  _parseParameters: ParseParameters;
  _rfc6868Escape: (value: string) => string;
  [BARE_PARAMETERS]?: BareParameters;
};
type ScannedParameter = { name: string; values: string[]; quoted: boolean; start: number };
/** The bare names that end a parameter list, from the `;` before them. */
type TrailingBare = { names: string; start: number };
/** A parameter list as scanParameters reads it, to the `:` at `end`. */
type ScannedList = { parameters: ScannedParameter[]; trailing?: TrailingBare; end: number };

const READS_CONTENT_LINES = Symbol.for("natel.vcard.readsContentLines");
// On the parameters the reader returns, which ical.js puts in the property
// it builds: holdBirthdaysAsStated takes it from there.
const WRITTEN_VALUE = Symbol.for("natel.vcard.writtenValue");
// On the parser rather than in this module, so a reader patched by an earlier
// evaluation of index.ts (hot reload, tests) sees what parseWithWrittenTypes sets.
const BARE_PARAMETERS = Symbol.for("natel.vcard.bareParameters");
// vCard 2.1's bare values of ENCODING and VALUE: read as a type, a 2.1 reader
// would no longer decode the saved value.
const BARE_ENCODINGS = new Set(["7BIT", "8BIT", "QUOTED-PRINTABLE", "BASE64"]);
const BARE_VALUE_KINDS = new Set(["INLINE", "URL", "CONTENT-ID", "CID"]);

const bareParameterName = (value: string): string => {
  const upper = value.toUpperCase();
  if (BARE_ENCODINGS.has(upper)) return "ENCODING";
  return BARE_VALUE_KINDS.has(upper) ? "VALUE" : "TYPE";
};

/**
 * The line with each bare parameter from `start` on written with its vCard
 * 2.1 name, `TEL;CELL;X-A=1;HOME:` as `TEL;TYPE=CELL;X-A=1;TYPE=HOME:` and
 * `NOTE;QUOTED-PRINTABLE:` as `NOTE;ENCODING=QUOTED-PRINTABLE:`, and the
 * position of the `:` that ends the parameters. Undefined when the list has
 * no bare parameter or is malformed.
 */
const bareParametersAsTypes = (
  line: string,
  start: number,
): { line: string; end: number } | undefined => {
  let rewritten = line.slice(0, start);
  let met = false;
  let pos = start;
  while (line[pos] === ";") {
    let end = pos + 1;
    let quoted = false;
    while (end < line.length && (quoted || (line[end] !== ";" && line[end] !== ":"))) {
      if (line[end] === '"') quoted = !quoted;
      end++;
    }
    if (end === line.length) return undefined;
    const parameter = line.slice(pos + 1, end);
    // 2.1 allows white space around the `;`.
    const value = parameter.trim();
    const bare = /^[^=";]+$/.test(value);
    met ||= bare;
    rewritten += bare ? `;${bareParameterName(value)}=${value}` : `;${parameter}`;
    pos = end;
  }
  return met && line[pos] === ":" ? { line: rewritten + line.slice(pos), end: pos } : undefined;
};

/** Where ical.js starts the property value, after the parameters it read. */
const valueColon = (line: string, [, value, valuePos]: ReturnType<ParseParameters>): number =>
  valuePos === -1 ? -1 : line.indexOf(":", valuePos + [value].flat().map(String).join("").length);

/**
 * Records, on the parameters read from `line`, its `VALUE` with the property
 * value as written.
 */
const recordWrittenValue = (line: string, read: ReturnType<ParseParameters>): void => {
  const [params] = read;
  const type = params.value;
  if (typeof type !== "string") return;
  const colon = valueColon(line, read);
  if (colon !== -1) params[WRITTEN_VALUE] = { type, value: line.slice(colon + 1) };
};

/** Whether a card with this VERSION value is read as vCard 2.1. */
const isVcard21 = (version: unknown): boolean =>
  version === undefined || version === null || version === "2.1";

/** The first `delim` from `from` on that an even run of backslashes precedes. */
function unescapedIndexOf(buffer: string, delim: string, from: number): number {
  for (let pos = buffer.indexOf(delim, from); pos !== -1; pos = buffer.indexOf(delim, pos + 1)) {
    let backslashes = 0;
    while (buffer[pos - backslashes - 1] === "\\") backslashes++;
    if (backslashes % 2 === 0) return pos;
  }
  return -1;
}

/**
 * The parameters from `start` to the `:` that ends them, each value of a
 * list as written between its commas, quoted or not. A bare
 * parameter joins the next name, as ical.js reads `TEL;HOME;TYPE=a` as
 * `home;type`; bare names that end the list, as in `TEL;TYPE=a;HOME:`, come
 * back on their own. Undefined for a malformed list. `lenient` lets a value
 * hold a quote past its start and text after its closing quote: enough to
 * find where each parameter starts in a malformed list, not to read it.
 */
const scanParameters = (line: string, start: number, lenient = false): ScannedList | undefined => {
  const name = /;([^=:"]+)=/y;
  const bare = /;([^=:";]+(?:;[^=:";]+)*)(?=:)/y;
  const value = lenient ? /"[^"]*"[^,;:]*|[^,;:]*/y : /"([^"]*)"|[^,;:"]*/y;
  // ical.js takes a quote for the start of a quoted value only where the
  // parameter's value starts: past a comma, the lenient scan reads it as text.
  const later = lenient ? /[^,;:]*/y : value;
  const parameters: ScannedParameter[] = [];
  let pos = start;
  while (line[pos] === ";") {
    name.lastIndex = pos;
    const named = name.exec(line);
    if (!named?.[1]) {
      bare.lastIndex = pos;
      const names = bare.exec(line)?.[1];
      return names
        ? { parameters, trailing: { names, start: pos }, end: bare.lastIndex }
        : undefined;
    }
    const parameter: ScannedParameter = { name: named[1], values: [], quoted: false, start: pos };
    pos = name.lastIndex;
    for (let pattern = value; ; pattern = later) {
      pattern.lastIndex = pos;
      const read = pattern.exec(line);
      if (!read) return undefined;
      parameter.values.push(read[1] ?? read[0]);
      parameter.quoted ||= read[1] !== undefined;
      pos = pattern.lastIndex;
      if (line[pos] !== ",") break;
      pos += 1;
    }
    parameters.push(parameter);
  }
  return line[pos] === ":" ? { parameters, end: pos } : undefined;
};

/**
 * The line with its trailing bare names moved before the last parameter, not
 * ENCODING or VALUE, whose joined name would hide them: ical.js joins them to
 * that name, as it reads a bare parameter written earlier. With no such
 * parameter, they go first, joined to a TYPE the line doesn't hold. Returns
 * `key`, the joined name ical.js then reads, and `from`, the parameter
 * joined, undefined for that TYPE. Undefined when no bare name ends the list.
 */
const trailingMovedFirst = (
  line: string,
  scanned: ScannedList,
): { line: string; key: string; from?: string } | undefined => {
  const { parameters, trailing, end } = scanned;
  if (!trailing) return undefined;
  const target = [...parameters].reverse().find(({ name }) => !/^(encoding|value)$/i.test(name));
  const at = target?.start ?? parameters[0]?.start ?? trailing.start;
  const moved = [
    line.slice(0, at),
    target ? `;${trailing.names}` : `;${trailing.names};TYPE=`,
    line.slice(at, trailing.start),
    line.slice(end),
  ].join("");
  return {
    line: moved,
    key: `${trailing.names};${target?.name ?? "type"}`.toLowerCase(),
    from: target?.name.toLowerCase(),
  };
};

/**
 * Whether a parameter list without quotes holds a parameter without a value,
 * so the lines ical.js reads alone skip the scan.
 */
const holdsBare = (line: string, start: number): boolean => {
  const end = line.indexOf(":", start);
  return (
    end !== -1 &&
    line
      .slice(start, end)
      .split(";")
      .slice(1)
      .some((parameter) => !parameter.includes("="))
  );
};

/**
 * Whether two readings hold the same parameters, whatever their order. A
 * list counts as its values joined: ical.js reads `a,b` as one or the other,
 * by the design its name has when the line is read.
 */
const sameParameters = (a: Record<string, unknown>, b: Record<string, unknown>): boolean => {
  const sorted = (params: Record<string, unknown>) =>
    JSON.stringify(
      Object.entries(params)
        .map(([name, value]) => [
          name,
          Array.isArray(value) ? value.flat(Number.POSITIVE_INFINITY).join(",") : value,
        ])
        .sort(([x], [y]) => (String(x) < String(y) ? -1 : 1)),
    );
  return sorted(a) === sorted(b);
};

/**
 * A line with the bare names that end its list written where ical.js reads
 * them, and `expected`: what that line holds when ical.js reads its other
 * parameters as in the line as written. On a 3.0 or 4.0 card, `key` is the
 * joined name it reads them under, and `addsType` tells that they join a
 * `TYPE` the line doesn't hold.
 */
type TrailingKept = { line: string; expected: ReadParameters; key?: string; addsType?: boolean };

/**
 * The line with each of its `trailing` names, which end at `end`, as a 2.1
 * `TYPE`, beside the parameters `written` read from it. Undefined when one
 * of them names an encoding or a value kind, or is blank.
 */
const trailingAsTypes = (
  line: string,
  trailing: TrailingBare,
  end: number,
  written: ReadParameters,
): TrailingKept | undefined => {
  const types = trailing.names.split(";").map((type) => type.trim());
  if (types.some((type) => !type || bareParameterName(type) !== "TYPE")) return undefined;
  const typed = types.map((type) => `;TYPE=${type}`).join("");
  return {
    line: line.slice(0, trailing.start) + typed + line.slice(end),
    expected: { ...written, type: [written.type ?? [], types] },
  };
};

/**
 * The line with its trailing names moved as trailingMovedFirst says, beside
 * the parameters `written` read from it. Undefined when they would join a
 * name the line already holds, and hide that parameter.
 */
const trailingJoined = (
  line: string,
  scanned: ScannedList,
  written: ReadParameters,
): TrailingKept | undefined => {
  const moved = trailingMovedFirst(line, scanned);
  if (!moved || moved.key in written) return undefined;
  const { key, from } = moved;
  if (from === undefined) {
    return { line: moved.line, key, addsType: true, expected: { ...written, [key]: "" } };
  }
  const { [from]: joined, ...others } = written;
  return { line: moved.line, key, expected: { ...others, [key]: joined } };
};

/**
 * Whether the reader gives a `TYPE` the line doesn't hold an empty list,
 * where a `TYPE=` it holds is an empty string: when the writer can leave
 * that `TYPE` out again, so not beside a `VALUE` that needs quotes.
 */
const leavesTypeOut = (params: ReadParameters): boolean =>
  params.value === undefined || WRITABLE_TYPE.test(String(params.value));

/** Whether a parameter list needs Natel's own scan. */
const needsScan = (line: string, start: number): boolean =>
  line.includes('"', start) || holdsBare(line, start);

/** A `VALUE` without a quote, a `:`, a `;` or a line break. */
const WRITABLE_TYPE = /^[^":;\r\n]+$/;

const WRAPPED_BY = Symbol.for("natel.vcard.writerWrappedBy");
type WriteProperty = ((property: unknown[], designSet?: unknown, noFold?: boolean) => string) & {
  [WRAPPED_BY]?: readonly string[];
};

/**
 * Wraps ical.js's property writer with the workaround `name`, once: called
 * again when index.ts is re-evaluated (hot reload, tests), it finds the
 * writer already wrapped.
 */
const wrapPropertyWriter = (name: string, wrap: (write: WriteProperty) => WriteProperty): void => {
  const stringify = ICAL.stringify as unknown as { property: WriteProperty };
  if (typeof stringify.property !== "function") throw new Error("ical.js has no property writer");
  const write = stringify.property;
  const wrappedBy = write[WRAPPED_BY] ?? [];
  if (wrappedBy.includes(name)) return;
  const wrapped = wrap(write);
  wrapped[WRAPPED_BY] = [...wrappedBy, name];
  stringify.property = wrapped;
};

/**
 * A `VALUE` as a parameter value that reads back the same: escaped as
 * RFC 6868 says, and quoted around a `:` or a `;`. A comma stays bare, as
 * ical.js reads it back and as the lines of DECISIONS.md 078 hold it.
 */
const valueAsParameter = (type: string): string => {
  const escaped = type.replace(/[\n^"]/g, (char) =>
    char === "\n" ? "^n" : char === '"' ? "^'" : "^^",
  );
  return /[:;]/.test(escaped) ? `"${escaped}"` : escaped;
};

/**
 * ical.js writes the `VALUE` of a type that isn't the property's default as
 * it holds it, where it escapes and quotes any other parameter. A `VALUE`
 * read from `a^nb` is then saved with a raw line break, after which the card
 * no longer opens, and one read from `"a:b"` without its quotes, after which
 * the value starts at the wrong `:`. Write it as a parameter value. See
 * DECISIONS.md 087.
 */
export function writeValueAsParameter(): void {
  wrapPropertyWriter("value", (write) => (property, designSet, noFold) => {
    const type = String(property[2]).toUpperCase();
    const asParameter = valueAsParameter(type);
    if (property.length === 3 || asParameter === type) return write(property, designSet, noFold);
    const line = write(property, designSet, true);
    // Where ical.js writes the `VALUE`: after the name and the parameters.
    const at = write(property.slice(0, 3), designSet, true).length - 1;
    const held = `;VALUE=${type}:`;
    const written = line.startsWith(held, at)
      ? `${line.slice(0, at)};VALUE=${asParameter}:${line.slice(at + held.length)}`
      : line;
    return noFold ? written : ICAL.helpers.foldline(written);
  });
}

/**
 * The line ical.js wrote with the `;NAMES;TYPE=` of the joined name `key`,
 * which it holds at `start`, written as `;NAMES` where the parameters end:
 * at `end`, or past the `VALUE` ical.js writes there for a `type` that isn't
 * the default. Undefined when the line holds something else at those places,
 * or a `VALUE` that needs quotes, after which the reader would not find the
 * bare names again.
 */
const bareNamesLast = (
  line: string,
  key: string,
  { start, end, type }: { start: number; end: number; type: string },
): string | undefined => {
  const bare = `;${key.slice(0, -";type".length).toUpperCase()}`;
  const joined = `${bare};TYPE=`;
  const value = line[end] === ":" ? "" : `;VALUE=${valueAsParameter(type)}`;
  if (!line.startsWith(joined, start) || !line.startsWith(`${value}:`, end)) return undefined;
  if (value && !WRITABLE_TYPE.test(type)) return undefined;
  const last = end + value.length;
  return line.slice(0, start) + line.slice(start + joined.length, last) + bare + line.slice(last);
};

/**
 * ical.js writes every parameter as `name=value`, so a 3.0 or 4.0 line whose
 * bare parameters join no other, `TEL;CELL:1` or `PHOTO;ENCODING=b;PNG:`,
 * read with a `TYPE` it doesn't hold under the joined name `cell;type`, would
 * be saved as `TEL;CELL;TYPE=:1`. Where that `TYPE` is the empty list the
 * reader gives it, write the bare names alone and last, as long as the
 * reader finds them there again: beside `ENCODING` and a `VALUE` without a
 * quote, a `:`, a `;` or a line break only. See DECISIONS.md 086.
 */
export function writeBareParametersAlone(): void {
  wrapPropertyWriter("bare", bareParametersAlone);
}

const bareParametersAlone = (write: WriteProperty): WriteProperty => {
  // The length of what ical.js writes of the name and of these parameters,
  // without `VALUE`: where it writes what follows them.
  const lengthOf = (property: unknown[], params: Record<string, unknown>, designSet: unknown) =>
    write([property[0], params, property[2]], designSet, true).length - 1;
  return (property, designSet, noFold) => {
    const params = property[1] as Record<string, unknown>;
    const entries = Object.entries(params);
    const at = entries.findIndex(
      ([key, value]) => /.;type$/.test(key) && Array.isArray(value) && value.length === 0,
    );
    const key = entries[at]?.[0];
    if (key === undefined) return write(property, designSet, noFold);
    // ical.js writes a list only under a name whose design it knows, and the
    // property may come from a card of the other version.
    for (const design of [ICAL.design.vcard, ICAL.design.vcard3]) {
      joinedDesign(design as unknown as ParameterDesignSet, key);
    }
    const line = write(property, designSet, true);
    // Written last, the bare names would join any other named parameter.
    const alone = entries.every(([name], index) => index === at || /^(group|encoding)$/.test(name));
    const before = {
      ...(params.group === undefined ? {} : { group: params.group }),
      ...Object.fromEntries(entries.slice(0, at)),
    };
    const written = alone
      ? bareNamesLast(line, key, {
          start: lengthOf(property, before, designSet),
          end: lengthOf(property, params, designSet),
          type: String(property[2]).toUpperCase(),
        })
      : undefined;
    return noFold ? (written ?? line) : ICAL.helpers.foldline(written ?? line);
  };
};

/**
 * ical.js reads four parts of a content line otherwise than RFC 6350, so
 * Natel's save of another field would rewrite an untouched property:
 *
 * - it splits a structured or multi-valued value such as `ADR` at each `;`
 *   or `,` no backslash directly precedes, so `ADR:;;a\\;b` (street `a\`,
 *   locality `b`) reads as one street `a\;b`. Split after an even run of
 *   backslashes instead, as §3.4 reads it.
 * - it decodes a parameter value as vCard text, so `X-P="a\\;b"` loses a
 *   backslash on each save. A parameter has no backslash escaping (RFC 6868
 *   escapes with `^`): hold it as written, and split `TYPE` at every comma.
 * - it drops what follows a quoted value up to the next `;`, so
 *   `TYPE="home",work` loses `work`. §5 lets each value of a list be quoted
 *   on its own: read such a list one value at a time.
 * - it drops a bare parameter that ends the list, so `TEL;TYPE=a;HOME` loses
 *   `HOME`. With VERSION 2.1 or none, read a bare parameter by its 2.1 name,
 *   `TEL;TYPE=a;TYPE=HOME`; with 3.0 or 4.0, where it is malformed, as the
 *   same parameter written first, `TEL;HOME;TYPE=a`. In a list ical.js reads
 *   alone, because a value holds a quote past its start or text after its
 *   closing quote, keep such a parameter the same way, but only where ical.js
 *   then reads the other parameters as before.
 *
 * One function replaces the three readers, so none wraps another. Every
 * other line reads as before. See DECISIONS.md 068.
 */
export function readContentLinesAsRfc6350(): void {
  const parser = ICAL.parse as unknown as ContentLineParser;
  if (
    typeof parser._parseValue !== "function" ||
    typeof parser._parseMultiValue !== "function" ||
    typeof parser._parseParameters !== "function" ||
    typeof parser._rfc6868Escape !== "function"
  ) {
    throw new Error("ical.js has no content line readers");
  }
  // Called again when index.ts is re-evaluated (hot reload, tests), it finds
  // the parser already patched.
  if (parser._parseParameters[READS_CONTENT_LINES]) return;
  const parseValue = parser._parseValue;
  const parseParameters = parser._parseParameters;
  const listOrOne = (result: unknown[]) => (result.length === 1 ? result[0] : result);

  // ical.js passes no structuredValue for a parameter value only.
  const readValue: ParseValue = (value, type, designSet, structuredValue) =>
    structuredValue === undefined ? value : parseValue(value, type, designSet, structuredValue);

  const splitValue: ParseMultiValue = (
    buffer,
    delim,
    type,
    result,
    innerMulti,
    designSet,
    structuredValue,
  ) => {
    if (delim.length === 0) return buffer;
    if (structuredValue === undefined) {
      result.push(...buffer.split(delim));
      return listOrOne(result);
    }
    const piece = (value: string) =>
      innerMulti
        ? splitValue(value, innerMulti, type, [], null, designSet, structuredValue)
        : readValue(value, type, designSet, structuredValue);
    let last = 0;
    for (let pos = unescapedIndexOf(buffer, delim, 0); pos !== -1; ) {
      result.push(piece(buffer.slice(last, pos)));
      last = pos + delim.length;
      pos = unescapedIndexOf(buffer, delim, last);
    }
    result.push(piece(buffer.slice(last)));
    return listOrOne(result);
  };

  // vCard 2.1: each bare parameter read by its 2.1 name.
  const readAs21 = (
    line: string,
    start: number,
    designSet: ParameterDesignSet,
    bare: BareParameters,
  ): ReturnType<ParseParameters> => {
    const typed = needsScan(line, start) ? bareParametersAsTypes(line, start) : undefined;
    bare.met ||= typed !== undefined;
    return typed
      ? [readWritten(typed.line, start, designSet)[0], "", typed.end]
      : readWritten(line, start, designSet);
  };

  const readParameters: ParseParameters = (line, start, designSet) => {
    const bare = parser[BARE_PARAMETERS];
    const reader: ParseParameters = bare?.asTypes
      ? (text, from, designs) => readAs21(text, from, designs, bare)
      : readWritten;
    const written = reader(line, start, designSet);
    // Without a quote, the reader has the trailing names: this only skips
    // the work.
    const kept = line.includes('"', start)
      ? keepingTrailing(line, start, designSet, reader, written)
      : undefined;
    // The property value stays where ical.js finds it in the line as written.
    const read: ReturnType<ParseParameters> = kept ? [kept, written[1], written[2]] : written;
    recordWrittenValue(line, read);
    return read;
  };

  /**
   * The parameters of a list with the bare names ical.js drops at its end.
   * Undefined when the list ends with none, or when ical.js then reads
   * another parameter otherwise than in `written`, the line as written.
   */
  const keepingTrailing = (
    line: string,
    start: number,
    designSet: ParameterDesignSet,
    reader: ParseParameters,
    written: ReturnType<ParseParameters>,
  ): ReadParameters | undefined => {
    const scanned = scanParameters(line, start, true);
    // Where ical.js starts the property value at another `:` than the one
    // that ends the scanned list, the names are part of the value it reads.
    if (!scanned?.trailing || scanned.end !== valueColon(line, written)) return undefined;
    const bare = parser[BARE_PARAMETERS];
    // The 3.0 or 4.0 reading may keep names the 2.1 one drops, or keep them
    // otherwise: the card is read again once its version is known.
    if (bare?.asTypes) bare.met = true;
    const rewritten = bare?.asTypes
      ? trailingAsTypes(line, scanned.trailing, scanned.end, written[0])
      : trailingJoined(line, scanned, written[0]);
    if (!rewritten) return undefined;
    const { key, addsType, expected } = rewritten;
    // Read on a copy of the designs, so a joined name that is not kept stays
    // out of them.
    const designs = { ...designSet, param: { ...designSet.param } };
    if (key) joinedDesign(designs, key);
    const [kept] = reader(rewritten.line, start, designs);
    if (!sameParameters(expected, kept)) return undefined;
    if (key) joinedDesign(designSet, key);
    if (key && addsType && leavesTypeOut(kept)) kept[key] = [];
    return kept;
  };

  const readWritten: ParseParameters = (line, start, designSet) => {
    const scanned = needsScan(line, start) ? scanParameters(line, start) : undefined;
    for (const { name } of scanned?.parameters ?? []) joinedDesign(designSet, name);
    const moved = scanned && trailingMovedFirst(line, scanned);
    if (scanned && moved) {
      const [params] = readWritten(moved.line, start, designSet);
      if (moved.from === undefined && leavesTypeOut(params)) params[moved.key] = [];
      return [params, "", scanned.end];
    }
    const designs =
      scanned?.parameters.map(({ name }) => designSet.param[name.toLowerCase()]) ?? [];
    if (
      !scanned?.parameters.some(({ values, quoted }) => quoted && values.length > 1) ||
      designs.some((design) => design?.multiValueSeparateDQuote)
    ) {
      const read = parseParameters(line, start, designSet);
      const [params, value, valuePos] = read;
      const values = [value].flat().map(String);
      if (valuePos === -1 || line.includes(":", valuePos + values.join("").length)) return read;
      // On a malformed line whose only `:` is quoted, a value held as written
      // reaches past it, and ical.js would throw: measure it decoded instead.
      return [params, values.map((v) => String(parseValue(v, "text", designSet))), valuePos];
    }
    const params: Record<string, unknown> = {};
    scanned.parameters.forEach(({ name, values }, index) => {
      const key = name.toLowerCase();
      const multiValue = designs[index]?.multiValue;
      const written = parser._rfc6868Escape(values.join(multiValue ?? ","));
      const value = multiValue ? listOrOne(written.split(multiValue)) : written;
      // ical.js gathers a repeated multi-valued parameter, and keeps the last
      // of any other. Flat, since Natel reads a parameter's values as strings.
      const earlier = params[key];
      if (!multiValue || !(key in params)) params[key] = value;
      else if (Array.isArray(earlier)) earlier.push(...[value].flat());
      else params[key] = [earlier, value].flat();
    });
    // ical.js finds the property value at the first `:` after the returned
    // value's length plus position.
    return [params, "", scanned.end];
  };
  readParameters[READS_CONTENT_LINES] = true;

  parser._parseValue = readValue;
  parser._parseMultiValue = splitValue;
  parser._parseParameters = readParameters;
}

const READS_AS_DATE = Symbol.for("natel.vcard.readsAsDate");

type DateCodec = ValueCodec & {
  decorate?: (value: string) => unknown;
  [READS_AS_DATE]?: (value: string) => boolean;
};

/** The characters of a date or a time, in the basic or the extended form. */
const DATE_CHARACTERS = /^[\d\-:.+TZz]*$/;

const digitsOfDay = (value: string) => (value.split("T")[0] ?? "").replace(/\D/g, "");

/** Whether `short` is `long` with some of its `-` and `:` left out. */
const separatorsLeftOut = (short: string, long: string): boolean => {
  let matched = 0;
  for (const char of long) {
    if (char === short[matched]) matched++;
    else if (char !== "-" && char !== ":") return false;
  }
  return matched === short.length;
};

/**
 * ical.js reads and writes a date or a time by moving characters at fixed
 * places, whatever the value holds: `ANNIVERSARY:circa 1987` is written back
 * as `circ 187`, and `BDAY:Mai 1987` read as `Mai -19-87`. Take ical.js's
 * reading or writing only of a value made of a date's characters, whose
 * reading only adds `-` and `:`, reads back unchanged from its write and
 * makes a date object of the same day. Hold and write any other value as
 * written. See DECISIONS.md 064 and 088.
 */
export function keepNonDatesAsWritten(): void {
  // The 3.0 time codec, iCalendar's, makes no date object; the 4.0 one reads
  // the same times.
  const timeObject = (ICAL.design.vcard.value as Record<string, DateCodec | undefined>).time
    ?.decorate;
  if (!timeObject) throw new Error("ical.js has no vCard time object");
  // ical.js's date-time codecs of both versions call the 4.0 date and time
  // codecs, wrapped too: the outer call checks the whole value, so a nested
  // call runs ical.js's codec unchecked.
  let insideCodec = false;
  const outermost = <T>(run: () => T): T => {
    insideCodec = true;
    try {
      return run();
    } finally {
      insideCodec = false;
    }
  };
  for (const values of [ICAL.design.vcard.value, ICAL.design.vcard3.value]) {
    const codecs = values as Record<string, DateCodec | undefined>;
    // 3.0 has neither date-and-or-time nor timestamp. A 4.0 timestamp is
    // already held as written (keepTimestampsAsWritten): wrapped, it only
    // tells holdsNoDate that it is no date.
    for (const type of ["date", "time", "date-time", "date-and-or-time", "timestamp"]) {
      const codec = codecs[type];
      // Called again when index.ts is re-evaluated (hot reload, tests), it
      // finds the codec already wrapped.
      if (!codec || codec[READS_AS_DATE]) continue;
      const fromICAL = codec.fromICAL.bind(codec);
      const toICAL = codec.toICAL.bind(codec);
      // ical.js's date object throws on some readings and takes others by
      // fixed places too: `1987-4-12` as 1987, `--0--00` as `--00-00`.
      const decorate = codec.decorate ?? timeObject;
      const sameDayAsDate = (read: string): boolean => {
        // A time may open with one `-` for the hour it leaves out. A date
        // opens with two, and ical.js takes `-19` as the year -19.
        if (type !== "time" && /^-(?!-)/.test(read)) return false;
        try {
          return digitsOfDay(String(decorate(read))) === digitsOfDay(read);
        } catch {
          return false;
        }
      };
      // What ical.js writes of its reading of `value`, when that is the same
      // date.
      const writtenBack = (read: unknown, value: string): string | undefined => {
        if (typeof read !== "string") return undefined;
        const written = toICAL(read);
        return separatorsLeftOut(value, read) && fromICAL(written) === read && sameDayAsDate(read)
          ? written
          : undefined;
      };
      // iCalendar shares some of these codecs: give vCard its own.
      codecs[type] = {
        ...codec,
        [READS_AS_DATE]: (held) => DATE_CHARACTERS.test(held) && sameDayAsDate(held),
        fromICAL: (value, structuredEscape) => {
          if (insideCodec) return fromICAL(value, structuredEscape);
          if (!DATE_CHARACTERS.test(value)) return value;
          return outermost(() => {
            const read = fromICAL(value, structuredEscape);
            return writtenBack(read, value) === undefined ? value : read;
          });
        },
        toICAL: (value) => {
          if (insideCodec) return toICAL(value);
          if (!DATE_CHARACTERS.test(value)) return value;
          return outermost(() => writtenBack(value, value) ?? value);
        },
      };
    }
  }
}

/**
 * The date ical.js reads in `text`, of a property it holds as text or by the
 * card's version, such as `X-ABDATE`. Undefined when it isn't a date
 * (ADR 064) or its day doesn't exist.
 */
export function dateIn(
  text: string,
): { source: string; year: number | null; month: number | null; day: number | null } | undefined {
  const codec = (ICAL.design.vcard.value as Record<string, DateCodec | undefined>)[
    "date-and-or-time"
  ];
  if (!codec?.decorate) throw new Error("ical.js has no vCard date-and-or-time value");
  const source = String(codec.fromICAL(text));
  // ical.js reads the hour of a time alone, `10:22`, as a year.
  if (!/^(\d{4}|--)/.test(source) || !codec[READS_AS_DATE]?.(source)) return undefined;
  const read = codec.decorate(source) as { year?: unknown; month?: unknown; day?: unknown };
  const part = (value: unknown) => (typeof value === "number" ? value : null);
  const [year, month, day] = [part(read.year), part(read.month), part(read.day)];
  if (month !== null && !dayExists(year, month, day ?? 1)) return undefined;
  return { source, year, month, day };
}

/**
 * ical.js reads and writes a UTC offset by moving characters at fixed places:
 * it would cut `TZ:Europe/Zurich`, the 4.0 form some clients write in a 3.0
 * card, and add a `:` to an empty 4.0 offset on each save. Hold each as
 * written, in both versions. See DECISIONS.md 061 and 089.
 */
export function keepUtcOffsetsAsWritten(): void {
  const asWritten = (value: string) => value;
  for (const values of [ICAL.design.vcard.value, ICAL.design.vcard3.value]) {
    if (!values["utc-offset"]) throw new Error("ical.js has no vCard utc-offset value");
    values["utc-offset"] = { fromICAL: asWritten, toICAL: asWritten };
  }
}

/**
 * ical.js writes back an `integer`, `float` or `boolean` as the number or
 * boolean it read, rewriting an untouched `007` as `7`. Hold each as written,
 * in both versions. See DECISIONS.md 060.
 */
export function keepNumbersAndBooleansAsWritten(): void {
  const asWritten = (value: string) => value;
  for (const values of [ICAL.design.vcard.value, ICAL.design.vcard3.value]) {
    for (const type of ["integer", "float", "boolean"] as const) {
      const codec = values[type];
      if (!codec) throw new Error(`ical.js has no vCard ${type} value`);
      // iCalendar shares these codecs: give vCard its own.
      values[type] = { ...codec, fromICAL: asWritten, toICAL: asWritten };
    }
  }
}

/**
 * Held as written, an `integer`, `float`, `boolean` or `utc-offset` value is
 * also written unescaped, so an edited line break would cut the card. Give
 * each property Natel edits its version's default type, with its value decoded
 * as that type reads it. See DECISIONS.md 060 and 089.
 */
export function retypeEditedValuesHeldAsWritten(edited: RawProperty[]): void {
  for (const prop of edited) {
    const type = (prop.toJSON() as [string, unknown, string])[2];
    if (!["integer", "float", "boolean", "utc-offset"].includes(type)) continue;
    const defaultType = prop.getDefaultType();
    // A uri is held as written too (ADR 053). 3.0 and 4.0 decode the other
    // default types alike.
    const codec =
      defaultType === "uri"
        ? undefined
        : (ICAL.design.vcard.value as Record<string, ValueCodec | undefined>)[defaultType];
    const decode = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(decode);
      return codec && typeof value === "string" ? codec.fromICAL(value, ";") : value;
    };
    const values = prop.getValues().map(decode);
    prop.resetType(defaultType);
    if (values.length <= 1) prop.setValue(values[0] ?? "");
    else prop.setValues(values);
  }
}

/**
 * ical.js's vCard 4.0 timestamp codec, used only by REV, drops a UTC offset
 * and garbles the extended and date-only forms clients write. Hold a 4.0
 * timestamp as written; `readRevision` reads each of those forms. See
 * DECISIONS.md 057.
 */
export function keepTimestampsAsWritten(): void {
  const values = ICAL.design.vcard.value as Record<string, ValueCodec | undefined>;
  if (!values.timestamp) throw new Error("ical.js has no vCard timestamp value");
  const asWritten = (value: string) => value;
  // The codec is iCalendar's date-time; give 4.0 its own.
  values.timestamp = { fromICAL: asWritten, toICAL: asWritten };
}

/** RFC 2426 §2.3 requires semicolons escaped in every 3.0 text value. */
export function encodeVcard3Semicolons(): void {
  const values = ICAL.design.vcard3.value;
  const text = values.text;
  if (!text) throw new Error("ical.js has no vCard 3.0 text value");
  // The two versions share a codec; give 3.0 its own encoder.
  values.text = {
    ...text,
    toICAL: (value: string, structuredEscape?: string | false) =>
      text.toICAL(value, structuredEscape === false ? ";" : structuredEscape),
  };
}

/**
 * Whether a `BDAY` holds, under a date type, a value that is no date ical.js
 * reads, kept as the string written (ADR 064), such as `BDAY:Mai 1987`.
 */
export function holdsNoDate(raw: RawComponent, prop: RawProperty): boolean {
  const [, , type, value] = prop.toJSON() as [string, unknown, string, unknown];
  const readsAsDate = codecsOf(raw)[type]?.[READS_AS_DATE];
  return readsAsDate !== undefined && !readsAsDate(String(value ?? ""));
}

/** The value types ical.js knows in a card of this version. */
const codecsOf = (raw: RawComponent) =>
  (versionOf(raw) === "3.0" ? ICAL.design.vcard3.value : ICAL.design.vcard.value) as Record<
    string,
    DateCodec | undefined
  >;

/** Whether ical.js knows the value type `type` in a card of this version. */
export function knowsType(raw: RawComponent, type: string): boolean {
  return Object.hasOwn(codecsOf(raw), type);
}

/**
 * Radicale escapes the semicolon of a 4.0 data URI it stores (`\;`), and
 * stores a `\\;` it receives as `\\\;`, a media type other clients no longer
 * read. Keep a single `\;` as read, and turn a longer run of backslashes
 * before a semicolon in `PHOTO` and `LOGO` back into `;`, which repairs such
 * a card. See DECISIONS.md 023 and 053.
 */
export function unescapeDataUriSemicolons(raw: RawComponent): void {
  // A 3.0 uri carries no escape, so a backslash there is data.
  if (versionOf(raw) === "3.0") return;
  for (const prop of [...raw.getAllProperties("photo"), ...raw.getAllProperties("logo")]) {
    if ((prop.toJSON() as [string, unknown, string])[2] !== "uri") continue;
    const value = prop.getFirstValue();
    // URI schemes are case-insensitive (RFC 3986 §3.1).
    if (typeof value !== "string" || !/^data:/i.test(value)) continue;
    const repaired = value.replace(/\\{2,};/g, ";");
    if (repaired !== value) prop.setValue(repaired);
  }
}

/**
 * A content line with its line ending and folded continuations, split as
 * ical.js splits them: a line ends at `\n`, a bare `\r` is part of the line.
 */
const CONTENT_LINE = /[^\n]*(?:\n|$)(?:[ \t][^\n]*(?:\n|$))*/g;

const unfoldLine = (line: string) => line.replace(/\r?\n[ \t]/g, "");

/** A text's content lines, and the index of its first `BEGIN:VCARD`, or -1. */
function splitAtBegin(text: string): { lines: string[]; begin: number } {
  const lines = text.match(CONTENT_LINE) ?? [];
  const begin = lines.findIndex((line) =>
    /^[ \t]*BEGIN:VCARD[ \t]*\r?\n?$/i.test(unfoldLine(line)),
  );
  return { lines, begin };
}

/**
 * ical.js reads and writes a card with the types of its version only when
 * `VERSION` is its first property, where RFC 6350 §6.7.9 puts it. Move a
 * later `VERSION` line there, unchanged, before ical.js reads the card. See
 * DECISIONS.md 054.
 */
function versionFirst(text: string): string {
  // The usual card, without splitting a text that may hold a photo.
  if (/^[ \t]*BEGIN:VCARD[ \t]*\r?\nVERSION[;:]/i.test(text)) return text;
  const { lines, begin } = splitAtBegin(text);
  if (begin === -1) return text;
  // The card's own VERSION, not that of a component nested in it, such as a
  // vCard 2.1 AGENT card. ical.js nests on any BEGIN and closes on any END.
  let nested = 0;
  let version = -1;
  for (let i = begin + 1; i < lines.length; i++) {
    const line = lines[i] ?? "";
    // Unfold only a line that may matter, not a long PHOTO. ical.js drops an
    // empty line, so a fold right after one starts the line.
    if (!/^(?:\r?\n[ \t])*[BEV]/i.test(line)) continue;
    const unfolded = unfoldLine(line);
    if (/^BEGIN:/i.test(unfolded)) nested++;
    else if (/^END:/i.test(unfolded)) {
      if (nested === 0) {
        if (version === -1 || version === begin + 1) return text;
        lines.splice(begin + 1, 0, ...lines.splice(version, 1));
        return lines.join("");
      }
      nested--;
    } else if (nested === 0 && version === -1 && /^VERSION[;:]/i.test(unfolded)) {
      version = i;
    }
  }
  // Without its END, ical.js rejects the card anyway.
  return text;
}

/**
 * vCard 2.1 lets a type be written without `TYPE=`, as in `TEL;CELL;HOME:`,
 * and in any place of the list. 3.0 and 4.0 require a name and a value, so a
 * bare parameter there is malformed and read as ical.js and
 * readContentLinesAsRfc6350 read it, to keep it on a save. `asTypes` reads it
 * as a type, for a card with VERSION 2.1 or none. See DECISIONS.md 068.
 */
function parseReadingBareAs(text: string, asTypes: boolean): { jCal: unknown; metBare: boolean } {
  const parser = ICAL.parse as unknown as ContentLineParser;
  const bare: BareParameters = { asTypes, met: false };
  parser[BARE_PARAMETERS] = bare;
  try {
    return { jCal: ICAL.parse(text), metBare: bare.met };
  } finally {
    delete parser[BARE_PARAMETERS];
  }
}

/** The line Natel adds after a `BEGIN:VCARD` so ical.js keeps the 4.0 types. */
const VERSION_4 = "VERSION:4.0\r\n";

/**
 * The card's lines with `VERSION:4.0` added after the `BEGIN:VCARD` of each
 * card nested in it, and after its own when `outer` is set. A line opens a
 * card as ical.js reads it: unfolded, in any case, with nothing after `VCARD`.
 */
function withVersion4(text: string, outer: boolean): { text: string; nested: number } {
  const { lines, begin } = splitAtBegin(text);
  if (begin === -1) throw new Error("not a vCard");
  const added: string[] = [];
  let nested = 0;
  lines.forEach((line, index) => {
    added.push(line);
    if (index === begin) {
      if (outer) added.push(VERSION_4);
    } else if (
      index > begin &&
      // Unfold only a line that may matter, not a long PHOTO. ical.js drops an
      // empty line, so a fold right after one starts the line.
      /^(?:\r?\n[ \t])*B/i.test(line) &&
      /^BEGIN:VCARD\r?\n?$/i.test(unfoldLine(line))
    ) {
      added.push(VERSION_4);
      nested++;
    }
  });
  return { text: added.join(""), nested };
}

/**
 * Drops the `VERSION:4.0` that `withVersion4` added to each card nested in
 * `jCal`. Throws unless ical.js read exactly `nested` nested cards that each
 * open with that line, rather than leave one in the card or drop another.
 */
function dropNestedVersion4(jCal: CardJCal, nested: number): void {
  const opening: unknown[][] = [];
  const collect = (components: unknown[]): boolean =>
    components.every((component) => {
      if (!Array.isArray(component) || !Array.isArray(component[2])) return false;
      if (component[0] === "vcard") {
        const properties: unknown = component[1];
        const first: unknown = Array.isArray(properties) ? properties[0] : undefined;
        if (!Array.isArray(properties) || !isVersion4(first)) return false;
        opening.push(properties);
      }
      return collect(component[2]);
    });
  if (!collect(jCal[2]) || opening.length !== nested) throw new Error("not a vCard");
  for (const properties of opening) properties.shift();
}

const isVersion4 = (property: unknown): boolean =>
  Array.isArray(property) &&
  property[0] === "version" &&
  property[3] === "4.0" &&
  typeof property[1] === "object" &&
  property[1] !== null &&
  Object.keys(property[1]).length === 0;

/**
 * ical.js reads a card with the 3.0 types unless its first property is an
 * ungrouped `VERSION:4.0`, but edits and writes it with the 4.0 types unless
 * that property is `VERSION:3.0`. After `versionFirst`, read a card whose
 * first property is neither, such as a card without `VERSION`, as opening with
 * `VERSION:4.0`, then drop that line, so it is read with the types it is
 * written with. A nested card, such as a vCard 2.1 `AGENT`, switches ical.js
 * to the 3.0 types from its first property on, yet is written with the types
 * of the card that holds it: in a card not opening with `VERSION:3.0`, read
 * each nested card as opening with `VERSION:4.0` too. Throws on a text that
 * is not one vCard. See DECISIONS.md 062 and 079.
 */
export function parseWithWrittenTypes(text: string): CardJCal {
  const card = versionFirst(text);
  // Parsed as it is first: the usual card opens with VERSION 3.0 or 4.0, and
  // only ical.js knows which line it takes as the first property. Bare
  // parameters read as types, as in vCard 2.1, since a bare-only list such as
  // `TEL;CELL:` would otherwise fail the whole card before its version is known.
  const { jCal, metBare } = parseReadingBareAs(card, true);
  if (!isCard(jCal)) throw new Error("not a vCard");
  const first: readonly unknown[] = Array.isArray(jCal[1][0]) ? jCal[1][0] : [];
  const [name, params, , value] = first;
  const grouped = typeof params === "object" && params !== null && "group" in params;
  const strict = name === "version" && (value === "3.0" || value === "4.0");
  const as21 = isVcard21(name === "version" ? value : undefined);
  const opens4 = strict && value === "4.0" && !grouped;
  if ((strict && value === "3.0") || (opens4 && jCal[2].length === 0)) {
    const kept = metBare ? parseReadingBareAs(card, false).jCal : jCal;
    if (!isCard(kept)) throw new Error("not a vCard");
    return flattenRepeatedParameters(holdBirthdaysAsStated(kept, strict && value === "3.0"));
  }
  const added = withVersion4(card, !opens4);
  const read = parseReadingBareAs(added.text, opens4 ? false : as21).jCal;
  if (!isCard(read)) throw new Error("not a vCard");
  dropNestedVersion4(read, added.nested);
  if (!opens4) read[1].shift();
  return flattenRepeatedParameters(holdBirthdaysAsStated(read, false));
}

/**
 * ical.js reads a parameter given more than once, such as
 * `TYPE=pref;TYPE=work,cell`, as a list that nests the later list in it,
 * which throws when the card is written or its types are read. Hold it as
 * one flat list of the values in their order, which ical.js writes as
 * `TYPE=pref,work,cell`, the same types (RFC 2426 §3.3.1). See DECISIONS.md 070.
 */
function flattenRepeatedParameters<T extends readonly unknown[]>(jCal: T): T {
  const [, properties, components] = jCal;
  for (const property of Array.isArray(properties) ? properties : []) {
    const params: unknown = Array.isArray(property) ? property[1] : undefined;
    if (typeof params !== "object" || params === null) continue;
    const named = params as Record<string, unknown>;
    for (const [key, value] of Object.entries(named)) {
      if (Array.isArray(value) && value.some(Array.isArray)) named[key] = value.flat();
    }
  }
  for (const component of Array.isArray(components) ? components : []) {
    if (Array.isArray(component)) flattenRepeatedParameters(component);
  }
  return jCal;
}

/**
 * In a card read with the 3.0 types (`vcard3`), nested cards included,
 * ical.js types a `BDAY` by its value alone, as a date without `T` and a
 * date-time with one, and drops its `VALUE`. A save of another field would
 * then cut `VALUE=DATE,X-APPLE-OMIT-YEAR=1604`, a marker some cards join with
 * a comma, down to `VALUE=DATE`, and add `VALUE=DATE` to `BDAY:Mai 1987`.
 * Hold each such `BDAY` as its line states. See DECISIONS.md 078 and 086.
 */
function holdBirthdaysAsStated<T extends readonly unknown[]>(jCal: T, vcard3: boolean): T {
  const [, properties, components] = jCal;
  for (const property of Array.isArray(properties) ? properties : []) {
    const params: unknown = Array.isArray(property) ? property[1] : undefined;
    if (typeof params !== "object" || params === null) continue;
    const read = params as ReadParameters;
    const written = read[WRITTEN_VALUE];
    delete read[WRITTEN_VALUE];
    if (vcard3 && property[0] === "bday") holdBirthdayAsStated(property, written);
  }
  for (const component of Array.isArray(components) ? components : []) {
    if (Array.isArray(component)) holdBirthdaysAsStated(component, vcard3);
  }
  return jCal;
}

/**
 * Retypes a `BDAY` that ical.js read with the 3.0 types, in its jCal, by the
 * `VALUE` its line wrote, as ical.js holds it in a 4.0 card:
 *
 * - a `VALUE` that names no type ical.js knows: typed by it, with the value
 *   as written;
 * - `time`: typed by it, so the save writes the time in ical.js's form;
 * - a value that is no date (ADR 064): typed as the line states, by the
 *   default type when it states none, so the save writes no `VALUE`, and as
 *   text under any other type ical.js knows.
 *
 * A date under `date`, `date-time`, another known type or no `VALUE` stays
 * typed by its value (ADR 012).
 */
function holdBirthdayAsStated(property: unknown[], written: WrittenValue | undefined): void {
  const codecs = ICAL.design.vcard3.value as Record<string, DateCodec | undefined>;
  const noDate = (type: string, value: string) => codecs[type]?.[READS_AS_DATE]?.(value) === false;
  // A `VALUE` that needs quotes is one ical.js would write without them.
  const stated =
    written && WRITABLE_TYPE.test(written.type) ? written.type.toLowerCase() : undefined;
  if (written && stated !== undefined && !Object.hasOwn(codecs, stated)) {
    property.splice(2, Infinity, stated, written.value);
    return;
  }
  if (written && stated === "time") {
    property.splice(2, Infinity, stated, codecs.time?.fromICAL(written.value) ?? written.value);
    return;
  }
  const [, , type, value] = property as [string, unknown, string, unknown];
  if (typeof value !== "string" || !noDate(type, value)) return;
  const meant = stated ?? "date-time";
  if (meant === "date" || meant === "date-time") {
    if (noDate(meant, value)) property[2] = meant;
  } else {
    property.splice(2, Infinity, "text", ICAL.design.vcard.value.text.fromICAL(value, ";"));
  }
}

type CardJCal = [name: "vcard", properties: unknown[], components: unknown[]];

const isCard = (jCal: unknown): jCal is CardJCal =>
  Array.isArray(jCal) && jCal[0] === "vcard" && Array.isArray(jCal[1]) && Array.isArray(jCal[2]);
