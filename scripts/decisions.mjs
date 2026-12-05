import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const path = "docs/DECISIONS.md";
export const wordLimit = 350;
// Enough for a sentence naming the entries that amend or replace an older one.
export const amendmentLimit = 50;
const rules = "see the rules at the top of docs/DECISIONS.md";
const parts = ["Context", "Decision", "Rejected", "Consequences"];

/** The problems of one diagnosis, each a whole sentence. */
class DecisionError extends Error {}

const words = (text) => text.split(/\s+/).filter(Boolean).length;
const normalize = (text) => text.replace(/\s+/g, " ").trim();

/** Each `## NNN — Title` heading starts an entry, which runs to the next one. */
export function entries(source) {
  return source
    .split(/^(?=## )/m)
    .filter((block) => block.startsWith("## "))
    .map((block) => {
      const [heading = "", ...rest] = block.split("\n");
      const number = /^## (\d{3}) — \S/.exec(heading)?.[1];
      return { heading, number: number ? Number(number) : undefined, body: rest.join("\n") };
    });
}

// Browser storage that invariant 3 names, not a function of Natel's.
const platformNames = new Set(["localStorage", "sessionStorage", "indexedDB"]);

/**
 * How an entry is built belongs in the code: its files and functions stay
 * out. The patterns only approximate a name: Biome rules (`useAwait`,
 * `noExplicitAny`) and library names (`ical.js`) pass, and so do React
 * hooks and components, while a platform
 * call such as `structuredClone()` or a word such as `vCard` is flagged,
 * and is then written without backticks or in words. The review catches
 * what the patterns miss.
 */
function constructionDetails(body) {
  const spans = [...body.matchAll(/`([^`\n]+)`/g)].map((match) => match[1] ?? "");
  return spans.filter(
    (span) =>
      !platformNames.has(span) &&
      !span.includes("://") &&
      !/^(no|use)[A-Z]/.test(span) &&
      (/^[A-Za-z_$][\w$]*[A-Z_][\w$]*\(.*\)$/.test(span) ||
        /^[a-z][a-z0-9]*[A-Z][a-z]\w*$/.test(span) ||
        /\.(ts|tsx|mts|mjs|go|css|sh|py|json|ya?ml)$/.test(span) ||
        /\/.*\.js$/.test(span)),
  );
}

/** Who asked and which review round: the history lives in the pull request. */
const story = [
  /\bmaintainer('s)? (asked|wanted|wants|accepted|agreed|declined|found|chose|preferred|request)\b/i,
  /\b(asked|requested|suggested|proposed|chosen) by (the |a )?(maintainer|owner|reviewer)s?\b/i,
  /\b(the owner|reviewers?) (asked|requested|wanted)\b/i,
  /\b(in|after|during|over|from) (\w+ ){0,2}review rounds?\b/i,
  /\breview rounds? (found|asked|showed|flagged|caught)\b/i,
];

function newEntryProblems(entry, expected) {
  if (entry.number === undefined)
    return [`${entry.heading}: the heading must read "## NNN — Title", with a three-digit number.`];
  const name = `ADR ${entry.heading.slice(3, 6)}`;
  const problems = [];
  if (entry.number !== expected)
    problems.push(`${name}: the next number is ${String(expected).padStart(3, "0")}.`);
  const found = [...entry.body.matchAll(/^\*\*(\w+)\.\*\*/gm)].map((match) => match[1]);
  const first = entry.body.trim().split("\n")[0] ?? "";
  if (!first.startsWith("**Context.**"))
    problems.push(`${name}: the entry opens with its **Context.** paragraph.`);
  const order = found.filter((part) => parts.includes(part));
  const expectedOrder = parts.filter((part) => part !== "Rejected" || order.includes("Rejected"));
  if (order.join() !== expectedOrder.join())
    problems.push(
      `${name}: its parts are **Context.**, **Decision.**, an optional **Rejected.** and **Consequences.**, once each and in that order.`,
    );
  const count = words(entry.body);
  if (count > wordLimit)
    problems.push(`${name}: ${count} words, over the ${wordLimit}-word limit.`);
  for (const span of constructionDetails(entry.body))
    problems.push(
      `${name}: \`${span}\` looks like a file or a function; the code holds how a decision is built, and a term that is neither goes without backticks.`,
    );
  for (const pattern of story) {
    const match = pattern.exec(entry.body);
    if (match)
      problems.push(
        `${name}: "${match[0]}" tells how the decision was reached; the pull request keeps that.`,
      );
  }
  return problems;
}

/**
 * A merged entry keeps its text. It may only gain, in one place, whole
 * sentences of 50 words at most naming a later entry that amends or
 * replaces it. What they say is left to the review.
 */
function mergedEntryProblems(before, after, numbers = new Set()) {
  const name = `ADR ${before.heading.slice(3, 6)}`;
  if (!after) return [`${name}: a merged entry is never removed or renumbered.`];
  if (normalize(after.heading) !== normalize(before.heading))
    return [`${name}: a merged entry keeps its title.`];
  const old = normalize(before.body);
  const now = normalize(after.body);
  if (now === old) return [];
  let start = 0;
  while (start < old.length && old[start] === now[start]) start++;
  let end = 0;
  while (end < old.length - start && old[old.length - 1 - end] === now[now.length - 1 - end]) end++;
  const added = now.slice(start, now.length - end);
  const pointers = [...added.matchAll(/\bADR (\d{3})\b/g)];
  if (start + end < old.length || !pointers.length)
    return [
      `${name}: a merged entry keeps its text; a changed decision gets a new entry, and the old one only gains a sentence naming it.`,
    ];
  const later = pointers.some(
    (match) =>
      Number(match[1]) > (before.number ?? Number.POSITIVE_INFINITY) &&
      numbers.has(Number(match[1])),
  );
  if (!later || words(added) > amendmentLimit || !ownSentence(now, start, added.length))
    return [
      `${name}: a merged entry only gains a sentence of ${amendmentLimit} words at most that names a later ADR amending or replacing it.`,
    ];
  return [];
}

/**
 * Whether the text inserted at `start` can be read as whole sentences. The
 * common prefix may have taken the first letters of the insertion, so each
 * position the insertion could shift to is tried.
 */
function ownSentence(text, start, length) {
  for (let at = start; at >= 0; at--) {
    const before = text.slice(0, at);
    const inserted = text.slice(at, at + length);
    const after = text.slice(at + length);
    if (
      (before === "" ||
        (/[.:](\*\*)?\s?$/.test(before) && (/\s$/.test(before) || /^\s/.test(inserted)))) &&
      /\.\s?$/.test(inserted) &&
      (after === "" || /\s$/.test(inserted) || /^\s/.test(after))
    )
      return true;
    if (at === 0 || text[at - 1] !== text[at - 1 + length]) return false;
  }
  return false;
}

/** Compares the entries of the base's file with the ones of the changed file. */
export function decisionProblems(base, head) {
  const old = entries(base);
  const now = entries(head);
  const numbers = new Set(now.map((entry) => entry.number));
  const problems = old.flatMap((entry, index) => mergedEntryProblems(entry, now[index], numbers));
  let next = Math.max(0, ...old.map((entry) => entry.number ?? 0)) + 1;
  for (const entry of now.slice(old.length)) {
    problems.push(...newEntryProblems(entry, next));
    next = (entry.number ?? next) + 1;
  }
  return problems;
}

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function checkDecisions(base) {
  const fork = git("merge-base", base, "HEAD").trim();
  const problems = decisionProblems(git("show", `${fork}:${path}`), readFileSync(path, "utf8"));
  if (problems.length) throw new DecisionError([...problems, `In ${path}, ${rules}.`].join("\n"));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [command, base = "origin/main"] = process.argv.slice(2);
  try {
    if (command === "check") checkDecisions(base);
    else throw new Error("Usage: node scripts/decisions.mjs check [BASE]");
  } catch (error) {
    // A stack trace would bury the diagnosis in the check's log.
    if (!(error instanceof DecisionError)) throw error;
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
