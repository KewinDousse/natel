/**
 * Apple's year-less birthday (ADRs 028, 039 and 078).
 */

import type { EditableFields } from "../model/contact";
import type { RawComponent } from "./raw";

/** vCard 3.0 has no date without a year: Apple writes this one and names it in the parameter. */
export const APPLE_NO_YEAR = 1604;
export const APPLE_OMIT_YEAR = "x-apple-omit-year";

/** Apple's placeholder reads without a year; a partial date keeps its year. */
export function appleOmittedYear(
  raw: RawComponent,
  params: Record<string, string | string[]>,
  { year, month, day }: { year: number | null; month: number | null; day: number | null },
): number | null {
  if (month === null || day === null) return year;

  const omitted = params[APPLE_OMIT_YEAR];
  if (typeof omitted === "string" && Number(omitted) === year) return null;

  if (
    omitted !== undefined ||
    year !== APPLE_NO_YEAR ||
    raw.getFirstPropertyValue("version") !== "3.0"
  ) {
    return year;
  }

  const property = raw.getFirstProperty("prodid")?.toJSON();
  const prodid: unknown =
    Array.isArray(property) && property[2] === "text" ? property[3] : undefined;
  return typeof prodid === "string" && /^-\/\/Apple Inc\.\/\/iOS \d+(?:\.\d+)*\/\/EN$/.test(prodid)
    ? null
    : year;
}

/**
 * Some cards join the marker to `VALUE` with a comma instead of a semicolon,
 * `BDAY;VALUE=DATE,X-APPLE-OMIT-YEAR=1604:1604-05-03`, which makes one
 * unknown value type of the two (ADR 078).
 */
const COMMA_JOINED_OMIT_YEAR = /^date,x-apple-omit-year=(\d+)$/i;

export function isCommaJoinedOmitYear(valueType: string | undefined): boolean {
  return COMMA_JOINED_OMIT_YEAR.test(valueType ?? "");
}

/**
 * The parts of a full date whose value type joins the marker, read as the
 * semicolon would have them; undefined for any other birthday.
 */
export function commaJoinedOmitYear(
  valueType: string | undefined,
  source: string,
): { year: number | null; month: number; day: number } | undefined {
  const omitted = COMMA_JOINED_OMIT_YEAR.exec(valueType ?? "")?.[1];
  const date = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(source);
  if (omitted === undefined || !date) return undefined;
  const year = Number(date[1]);
  const month = Number(date[2]);
  const day = Number(date[3]);
  // 2000 is a leap year: a year-less 29 February is a date.
  if (month < 1 || month > 12 || day < 1 || day > new Date(2000, month, 0).getDate()) {
    return undefined;
  }
  return { year: Number(omitted) === year ? null : year, month, day };
}

/** A day and month without a year, on a vCard 3.0 card: written as Apple writes it. */
export function writesAppleYearless(
  raw: RawComponent,
  bday: NonNullable<EditableFields["bday"]>,
): boolean {
  return (
    raw.getFirstPropertyValue("version") !== "4.0" &&
    bday.year === null &&
    bday.month !== null &&
    bday.day !== null
  );
}

/** Value type for a date without time: RFC 6350 only allows date-and-or-time on BDAY. */
export function dateValueTypeOf(raw: RawComponent): string {
  return raw.getFirstPropertyValue("version") === "4.0" ? "date-and-or-time" : "date";
}
