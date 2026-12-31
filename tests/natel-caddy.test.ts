/**
 * natel.caddy, read as text: the image's root holds only the build, so the
 * e2e suite never meets a hidden file to check its file servers on.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const natelCaddy = readFileSync(resolve(import.meta.dirname, "../natel.caddy"), "utf8");

const blocks = natelCaddy.split(/^\s*(?:handle(?:_path|_errors)?|route)\b/m).slice(1);

// A .env or a .git/ left in NATEL_ROOT outside the image is never served:
// every block that serves files answers a 404 or the app instead.
it("serves no dot path from any block that serves files", () => {
  const serving = blocks.filter((block) => /^\s*file_server\b/m.test(block));
  expect(serving.length).toBeGreaterThan(0);
  for (const block of serving) {
    expect(block).toMatch(/^\s*@hidden path \*\/\.\*$/m);
    expect(block).toMatch(/^\s*(error @hidden 404|rewrite @hidden \/index\.html)$/m);
  }
});

// Its 404 then looks like a missing file's, without the year-long cache.
it("keeps dot paths out of the immutable cache header", () => {
  const cached = blocks.filter((block) => /^\s*header @exists Cache-Control/m.test(block));
  expect(cached.length).toBeGreaterThan(0);
  for (const block of cached) {
    expect(block).toMatch(/@exists \{[^}]*^\s*not path \*\/\.\*$[^}]*\}/m);
  }
});

// The two filters can't share a snippet: global options come before any.
it("filters the same fields from access logs as Natel's Caddyfile from the rest", () => {
  const filter = /^\s*format filter \{[^}]*\}/m;
  const fields = (text: string) => filter.exec(text)?.[0].match(/\S+ delete/g);
  const caddyfile = readFileSync(resolve(import.meta.dirname, "../Caddyfile"), "utf8");
  expect(fields(natelCaddy)?.length).toBeGreaterThan(0);
  expect(fields(natelCaddy)).toEqual(fields(caddyfile));
});

// Another Caddyfile imports the file alone, beside snippets of its own.
it("needs no snippet or global option from the Caddyfile that imports it", () => {
  const defined = [...natelCaddy.matchAll(/^\(([^)]+)\)/gm)].map(([, name]) => name);
  const imported = [...natelCaddy.matchAll(/^\s*import (\S+)/gm)].map(([, name]) => name);
  expect(imported.length).toBeGreaterThan(0);
  expect(defined).toEqual(expect.arrayContaining(imported));
  for (const name of defined) expect(name).toMatch(/^natel_/);
  expect(natelCaddy).not.toMatch(/^\{\s*$/m);
});
