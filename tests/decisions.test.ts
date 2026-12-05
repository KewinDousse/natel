import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { amendmentLimit, decisionProblems, entries, wordLimit } from "../scripts/decisions.mjs";

const rules = "# Decisions\n\nThe rules.\n\n";
const old =
  "## 001 — Contacts only\n\n**Context.** Calendars are a lot of work.\n\n**Decision.** No calendar.\n\n**Consequences.** A smaller audience.\n\n";

function entry(number: string, body: string, title = "A decision") {
  return `## ${number} — ${title}\n\n${body}\n`;
}

const valid =
  "**Context.** A server drops a field.\n\n**Decision.** Natel keeps the field.\n\n**Consequences.** Natel keeps more data.";

function added(body: string, number = "002") {
  return decisionProblems(rules + old, rules + old + entry(number, body));
}

describe("a new entry", () => {
  it("passes with the parts in order and the next number", () => {
    expect(added(valid)).toEqual([]);
    expect(
      added(
        valid.replace(
          "**Consequences.**",
          "**Rejected.** Dropping it: data loss.\n\n**Consequences.**",
        ),
      ),
    ).toEqual([]);
  });

  it("takes the number after the base's highest", () => {
    expect(added(valid, "003")).toEqual(["ADR 003: the next number is 002."]);
    expect(
      decisionProblems(rules + old, rules + old + entry("002", valid) + entry("003", valid)),
    ).toEqual([]);
    expect(
      decisionProblems(rules + old, rules + old + entry("004", valid) + entry("005", valid)),
    ).toEqual(["ADR 004: the next number is 002."]);
  });

  it("needs a three-digit number in its heading", () => {
    expect(added(valid, "2")).toEqual([
      '## 2 — A decision: the heading must read "## NNN — Title", with a three-digit number.',
    ]);
  });

  it("opens with its context and keeps the parts in order, once each", () => {
    const order =
      "ADR 002: its parts are **Context.**, **Decision.**, an optional **Rejected.** and **Consequences.**, once each and in that order.";
    expect(added(valid.replace("\n\n**Consequences.** Natel keeps more data.", ""))).toEqual([
      order,
    ]);
    expect(added(`Some intro.\n\n${valid}`)).toEqual([
      "ADR 002: the entry opens with its **Context.** paragraph.",
    ]);
    expect(added(`${valid}\n\n**Decision.** Again.`)).toEqual([order]);
    expect(added(valid.replace("**Decision.**", "**Rejected.** No.\n\n**Decision.**"))).toEqual([
      order,
    ]);
  });

  it(`stays within ${wordLimit} words`, () => {
    const long = valid.replace("A server drops a field.", "word ".repeat(wordLimit));
    const sized = (count: number) =>
      added(valid.replace("A server drops a field.", "word ".repeat(count - 11)));
    expect(sized(wordLimit)).toEqual([]);
    expect(sized(wordLimit + 1)).toEqual([
      `ADR 002: ${wordLimit + 1} words, over the ${wordLimit}-word limit.`,
    ]);
    expect(added(long)).toHaveLength(1);
  });

  it("names no file or function of the code", () => {
    for (const span of [
      "`readNote`",
      "`toServerPath()`",
      "`ServeHTTP()`",
      "`src/dav/demo.ts`",
      "`public/theme.js`",
    ])
      expect(added(valid.replace("the field", `the field in ${span}`))).toEqual([
        `ADR 002: ${span} looks like a file or a function; the code holds how a decision is built, and a term that is neither goes without backticks.`,
      ]);
  });

  it("may name configuration, protocol and platform terms", () => {
    const terms =
      "`NATEL_AUTH_MODE`, `If-Match`, `POST /session`, `natel-session`, `src/model/`, `ical.js`, `localStorage`, `light-dark()`, `itemN`, `noRestrictedImports`, `noUncheckedIndexedAccess`, `useExhaustiveDependencies`, `crypto.randomUUID()`, `calc()`, `https://demo.natel.app/version.json`";
    expect(added(valid.replace("the field", `the field (${terms})`))).toEqual([]);
  });

  it("tells nothing of how the decision was reached", () => {
    const cases: [string, string][] = [
      ["The maintainer wants it.", "maintainer wants"],
      ["It was suggested by a reviewer.", "suggested by a reviewer"],
      ["It came at the maintainer's request.", "maintainer's request"],
      ["The owner asked for it.", "The owner asked"],
      ["Two review rounds found it.", "review rounds found"],
      ["It changed after the second review round.", "after the second review round"],
    ];
    for (const [text, match] of cases)
      expect(added(valid.replace("A server drops a field.", text))).toEqual([
        `ADR 002: "${match}" tells how the decision was reached; the pull request keeps that.`,
      ]);
    for (const text of [
      "A release waits for the maintainer's approval.",
      "The server keeps the href chosen by the client.",
      "It fails on round 3 of the handshake.",
      "Each pull request gets at most four review rounds.",
    ])
      expect(added(valid.replace("A server drops a field.", text))).toEqual([]);
  });
});

describe("a merged entry", () => {
  const changed =
    "ADR 001: a merged entry keeps its text; a changed decision gets a new entry, and the old one only gains a sentence naming it.";
  const merged = (head: string) => decisionProblems(rules + old, rules + head);

  it("may be rewrapped and the rules above the entries may change", () => {
    expect(
      decisionProblems(
        rules + old,
        `# Decisions\n\nNew rules.\n\n${old.replace(" a lot", "\na lot")}`,
      ),
    ).toEqual([]);
  });

  it("keeps its text and title", () => {
    expect(merged(old.replace("No calendar.", "Calendars too."))).toEqual([changed]);
    expect(merged(old.replace("audience.", "audience. Also mobile apps."))).toEqual([changed]);
    expect(merged(old.replace("Contacts only", "Contacts first"))).toEqual([
      "ADR 001: a merged entry keeps its title.",
    ]);
  });

  it("is never removed", () => {
    expect(merged("")).toEqual(["ADR 001: a merged entry is never removed or renumbered."]);
  });

  it("only gains a short sentence naming a later entry", () => {
    const pointer = old.replace(
      "audience.\n\n",
      `audience.\n\nADR 002 amends this entry.\n\n${entry("002", valid)}`,
    );
    expect(merged(pointer)).toEqual([]);
    const first = old.replace("**Context.**", `ADR 002 amends this entry.\n\n**Context.**`);
    expect(merged(first + entry("002", valid))).toEqual([]);
    const inside = old.replace("No calendar.", "No calendar. ADR 002 narrows it.");
    expect(merged(inside + entry("002", valid))).toEqual([]);
    const shifted = old.replace("No calendar.", "ADR 002 narrows it. No calendar.");
    expect(merged(shifted + entry("002", valid))).toEqual([]);
    const echo = old.replace("**Consequences.**", "**Consequences.** Amended by ADR 002.");
    expect(merged(echo + entry("002", valid))).toEqual([]);
    const replaced = old.replace("No calendar.", "ADR 002 amends it.");
    expect(merged(replaced + entry("002", valid))).toEqual([changed]);
    const refusal = `ADR 001: a merged entry only gains a sentence of ${amendmentLimit} words at most that names a later ADR amending or replacing it.`;
    expect(merged(old.replace("audience.", "audience. See ADR 001."))).toEqual([refusal]);
    expect(merged(old.replace("audience.", "audience. ADR 002 amends it."))).toEqual([refusal]);
    const exact = `audience. ADR 002 amends it.${" word".repeat(amendmentLimit - 4)}.`;
    expect(merged(old.replace("audience.", exact) + entry("002", valid))).toEqual([]);
    const unended = old.replace("audience.", "audience. ADR 002 amends it");
    expect(merged(unended + entry("002", valid))).toEqual([refusal]);
    const long = old.replace(
      "audience.",
      `audience. ADR 002 amends it.${" word".repeat(amendmentLimit - 3)}.`,
    );
    expect(merged(long + entry("002", valid))).toEqual([refusal]);
    const glued = old.replace("audience.", "audience.ADR 002 amends it.");
    expect(merged(glued + entry("002", valid))).toEqual([refusal]);
    const joined = old.replace("**Consequences.**", "ADR 002 amends it.**Consequences.**");
    expect(merged(joined + entry("002", valid))).toEqual([refusal]);
    const clause = old.replace("No calendar.", "No calendar (ADR 002).");
    expect(merged(clause + entry("002", valid))).toEqual([refusal]);
  });
});

it("parses every heading of the decisions file", () => {
  const source = readFileSync(new URL("../docs/DECISIONS.md", import.meta.url), "utf8");
  expect(entries(source).length).toBeGreaterThan(60);
  expect(entries(source).every((entry) => entry.number !== undefined)).toBe(true);
});

// The CLI compares the working tree with the base's fork point, so a branch
// behind main is not blamed for main's newer entries.
it("checks a branch against its fork point from the command line", () => {
  const cwd = mkdtempSync(join(tmpdir(), "natel-decisions-"));
  try {
    const env = {
      ...Object.fromEntries(
        Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
      ),
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
    };
    const git = (...args: string[]) =>
      execFileSync(
        "git",
        [
          "-c",
          "user.name=CI",
          "-c",
          "user.email=ci@example.invalid",
          "-c",
          "commit.gpgsign=false",
          ...args,
        ],
        { cwd, env, stdio: ["ignore", "pipe", "pipe"] },
      );
    const write = (text: string) => {
      mkdirSync(join(cwd, "docs"), { recursive: true });
      writeFileSync(join(cwd, "docs/DECISIONS.md"), text);
    };
    const check = () => {
      try {
        execFileSync(
          "node",
          [new URL("../scripts/decisions.mjs", import.meta.url).pathname, "check", "main"],
          {
            cwd,
            env,
            encoding: "utf8",
            stdio: ["ignore", "pipe", "pipe"],
          },
        );
        return "";
      } catch (error) {
        return String((error as { stderr?: string }).stderr);
      }
    };
    git("init", "-q", "-b", "main");
    write(rules + old);
    git("add", ".");
    git("commit", "-qm", "Base");
    git("switch", "-qc", "topic");
    write(rules + old + entry("002", valid, "Topic"));
    git("commit", "-qam", "Topic");
    git("switch", "-q", "main");
    write(rules + old + entry("002", valid, "Main"));
    git("commit", "-qam", "Main");
    git("switch", "-q", "topic");
    expect(check()).toBe("");
    write(rules + old.replace("No calendar.", "Calendars.") + entry("002", valid, "Topic"));
    expect(check()).toContain("ADR 001: a merged entry keeps its text");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
