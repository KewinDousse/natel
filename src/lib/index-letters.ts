/**
 * The letters of the contact list's sections and index, and the order of
 * names, both as the browser's language has them: Swedish puts Å after Z,
 * French keeps it with A.
 */

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Group for names that don't start with a letter, and for Chinese characters. */
export const OTHER_GROUP = "#";

type Language = {
  locale: string;
  compare: Intl.Collator["compare"];
  base: Intl.Collator["compare"];
  /** The letters already worked out, by the first character of a name. */
  letters: Map<string, string>;
};

const languages = new Map<string, Language>();

/** A language's collation, the environment's own when its tag isn't valid, as some Linux setups have it. */
function languageOf(tag: string): Language {
  const cached = languages.get(tag);
  if (cached) return cached;
  let collator: Intl.Collator;
  try {
    collator = new Intl.Collator(tag);
  } catch {
    collator = new Intl.Collator();
  }
  const { locale } = collator.resolvedOptions();
  const base = new Intl.Collator(locale, { sensitivity: "base" });
  const language = { locale, compare: collator.compare, base: base.compare, letters: new Map() };
  languages.set(tag, language);
  return language;
}

/** Orders two names, or two letters, as the language does. */
export function nameOrder(lang = navigator.language): (a: string, b: string) => number {
  return languageOf(lang).compare;
}

/** The capitals from Latin to Arabic, and the letters there without case. */
const CAPITALS = Array.from({ length: 0x700 }, (_, code) => String.fromCharCode(code)).filter(
  (char) =>
    /[\p{Lu}\p{Lo}]/u.test(char) && char.toUpperCase() === char && char.normalize("NFKC") === char,
);

/** The letters to file under where the plain one doesn't sort first among those the language holds equal. */
const PLAIN_LETTERS: Record<string, string> = {
  // Before alef, a bare hamza, and before yeh, its Persian form.
  ar: "ابتثجحخدذرزسشصضطظعغفقكلمنهوي",
  // Before the comma below, the cedilla of older texts.
  ro: `${ALPHABET}ȘȚ`,
};

// The consonants a Korean syllable can start with, doubled ones with their
// single one, in the order of U+1100 to U+1112.
const HANGUL_INITIALS = "ㄱㄱㄴㄷㄷㄹㅁㅂㅂㅅㅅㅇㅈㅈㅊㅋㅌㅍㅎ";

/** The letter for a name's first character, in the scripts that have no capitals or don't use them. */
function uncasedLetterOf(first: string): string | undefined {
  const [bare = first] = first.normalize("NFD");
  if (/\p{Script=Hangul}/u.test(first)) return HANGUL_INITIALS[bare.charCodeAt(0) - 0x1100];
  // Katakana as hiragana, 0x60 before it.
  if (/[ァ-ヶ]/.test(bare)) return String.fromCharCode(bare.charCodeAt(0) - 0x60);
  if (/[\p{Script=Hiragana}\p{Script=Georgian}]/u.test(bare)) return bare.toLowerCase();
  return undefined;
}

/** The letter a character is filed under, itself or the one it is a variant of in the language. */
function letterOf(first: string, { locale, compare, base }: Language): string {
  if (!/\p{L}/u.test(first) || /[\p{Lm}\p{Script=Han}]/u.test(first)) return OTHER_GROUP;
  const uncased = uncasedLetterOf(first);
  if (uncased) return uncased;
  // Alef with a hamza or a madda is filed under alef.
  const char = /\p{Script=Arabic}/u.test(first) ? first.normalize("NFD") : first;
  const [capital = first] = char.toLocaleUpperCase(locale);
  if (ALPHABET.includes(capital)) return capital;
  const pair = { Æ: "AE", Œ: "OE" }[capital];
  if (pair && base(capital, pair) === 0) return pair.charAt(0);
  // One letter for all those the language holds equal. The plain one mostly
  // sorts first, but Chinese puts É before E.
  const equals = CAPITALS.filter((letter) => base(letter, capital) === 0).sort(compare);
  const plain = PLAIN_LETTERS[locale.split("-")[0] ?? ""] ?? ALPHABET;
  return equals.find((letter) => plain.includes(letter)) ?? equals[0] ?? capital;
}

/**
 * The letter a name is filed under: its first one, without the accents the
 * language ignores when it sorts, or `OTHER_GROUP`.
 */
export function indexLetterOf(name: string, lang = navigator.language): string {
  const language = languageOf(lang);
  // Danish and Norwegian sort a leading Aa as Å.
  if (/^aa/i.test(name) && language.base("Aa", "Å") === 0) return "Å";
  // Thai and Lao write some vowels before the consonant they sort under.
  const [first = ""] = name.normalize("NFKC").replace(/^\p{Logical_Order_Exception}/u, "");
  const known = language.letters.get(first);
  if (known) return known;
  const letter = letterOf(first, language);
  language.letters.set(first, letter);
  return letter;
}

/**
 * The index's letters, top to bottom, for a book whose names are filed under
 * `present`: those letters, with all of A–Z when one is Latin or while the
 * book loads, then `OTHER_GROUP`.
 */
export function indexLetters(present: Iterable<string>, lang = navigator.language): string[] {
  const letters = new Set(present);
  if (letters.size === 0 || [...letters].some((letter) => /\p{Script=Latin}/u.test(letter))) {
    for (const letter of ALPHABET) letters.add(letter);
  }
  letters.delete(OTHER_GROUP);
  return [...[...letters].sort(nameOrder(lang)), OTHER_GROUP];
}
