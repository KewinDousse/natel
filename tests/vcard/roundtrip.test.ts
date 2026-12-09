/**
 * Round-trip tests for vCard parse/serialise.
 *
 * For every .vcf file under tests/fixtures/public/ and tests/fixtures/private/
 * (if it exists), asserts that serialise(parse(x)) is semantically equal to x.
 *
 * Semantic equality = same multiset of properties (name, group, parameters,
 * value), order ignored.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import ICAL from "ical.js";
import { describe, expect, it } from "vitest";
import { parse, serialise } from "../../src/vcard";
import { componentOf } from "../../src/vcard/raw";
import { assertSemanticallyEqual, normalise } from "./roundtrip-oracle";

// ---------------------------------------------------------------------------
// Fixture collection
// ---------------------------------------------------------------------------

const fixtureDirs = [resolve(import.meta.dirname, "../fixtures/public")];

// Include private dir only if it exists
const privateDir = resolve(import.meta.dirname, "../fixtures/private");
if (existsSync(privateDir)) {
  fixtureDirs.push(privateDir);
}

function collectVcfFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".vcf"))
    .map((f) => resolve(dir, f));
}

const fixtures = fixtureDirs.flatMap((dir) => collectVcfFiles(dir));

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("vCard round-trip", () => {
  it.each(fixtures)("semantic equality for %s", (filePath) => {
    const original = readFileSync(filePath, "utf-8");

    // Parse + serialise
    const contact = parse(original);
    const serialised = serialise(contact);

    // 1) Must be parseable
    expect(() => ICAL.parse(serialised)).not.toThrow();

    // 2) Semantic equality — must ALWAYS hold
    assertSemanticallyEqual(original, serialised);

    // 3) Byte-equality — property order is preserved by in-place property
    //    updates (serialise no longer uses removeAllProperties + re-add for
    //    TEL/EMAIL). Any byte difference signals a regression.
    const origNorm = normalise(original);
    const serNorm = normalise(serialised);
    expect(origNorm).toBe(serNorm);
  });

  // Additional sanity: parse preserves the raw component
  it("parse sets raw that serialises without loss", () => {
    const vcard = fixtures[0];
    if (!vcard) {
      // No fixtures — skip
      return;
    }
    const original = readFileSync(vcard, "utf-8");
    const contact = parse(original);
    // The raw component should serialise to a valid vCard
    const rawStr = componentOf(contact.raw).toString();
    expect(() => ICAL.parse(rawStr)).not.toThrow();
  });
});

// Ensure there is at least one test even when no fixtures exist
if (fixtures.length === 0) {
  describe("vCard round-trip", () => {
    it("no fixtures found — skipping", () => {
      expect(true).toBe(true);
    });
  });
}
