import { describe, expect, it } from "vitest";
import { indexLetterOf, indexLetters, nameOrder } from "@/lib/index-letters";

const AZ = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

describe("indexLetterOf", () => {
  it.each([
    ["Medarda", "M"],
    ["éclat", "E"],
    ["E\u0301clat", "E"],
    ["Łukasz", "L"],
    ["Øyvind", "O"],
    ["Đorđe", "D"],
    ["Œuvre", "O"],
    ["Ægir", "A"],
    ["Ħal", "H"],
    ["ßeta", "S"],
    ["Ａｎｎａ", "A"],
    ["жан", "Ж"],
    ["Йосиф", "Й"],
    ["Ёлка", "Е"],
    ["Άννα", "Α"],
    ["أحمد", "ا"],
    ["דוד", "ד"],
    ["გიორგი", "გ"],
    ["ᲒᲘᲝᲠᲒᲘ", "გ"],
    ["เอก", "อ"],
    ["김민준", "ㄱ"],
    ["까치", "ㄱ"],
    ["さくら", "さ"],
    ["ガブリエル", "か"],
  ])("files %j under %s in French", (name, letter) => {
    expect(indexLetterOf(name, "fr")).toBe(letter);
  });

  it.each([
    ["sv", "Åsa", "Å"],
    ["da", "Øyvind", "Ø"],
    ["da", "Ægir", "Æ"],
    ["pl", "Łukasz", "Ł"],
    ["es", "Ñato", "Ñ"],
    ["tr", "ipek", "İ"],
    ["sv", "Élise", "E"],
    ["sv", "Ümit", "Y"],
    ["da", "Aagaard", "Å"],
    ["da", "Å", "Å"],
    ["fr", "Aaron", "A"],
    ["fr", "Å", "A"],
    ["vi", "Ấn", "Â"],
    ["vi", "Ậu", "Â"],
    ["vi", "Ứng", "Ư"],
    ["vi", "Ánh", "A"],
    ["ro", "Şerban", "Ș"],
    ["ro", "Șerban", "Ș"],
    ["ro", "Ţepeş", "Ț"],
    ["ro", "Ștefan", "Ș"],
    ["hu", "Őze", "Ö"],
    ["da", "Östen", "Ø"],
    ["da", "Ärlig", "Æ"],
    ["lt", "Yla", "Y"],
    ["fa", "كريم", "ک"],
    ["fa", "کریم", "ک"],
    ["ar", "احمد", "ا"],
    ["ar-EG", "أحمد", "ا"],
    ["ar", "آمنة", "ا"],
    ["ar", "يوسف", "ي"],
    ["ar", "یوسف", "ي"],
    ["ar", "كريم", "ك"],
    ["ar", "Élodie", "E"],
    ["zh-CN", "Émile", "E"],
    ["zh-TW", "Åse", "A"],
    ["zh-CN", "Øyvind", "O"],
  ])("counts a language's own letters: %s files %j under %s", (lang, name, letter) => {
    expect(indexLetterOf(name, lang)).toBe(letter);
  });

  it.each("ar cs da de es et fa fi fr hr hu is ja ko nb pl pt ro ru sk sv tr uk vi zh".split(" "))(
    "keeps an accented letter with its plain one when %s holds them equal",
    (lang) => {
      const { compare } = new Intl.Collator(lang, { sensitivity: "base" });
      const equal = [..."ÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÑÒÓÔÕÖÙÚÛÜÝĀĂĄĆČĎĒĘĚĞĪŃŇŌŐŘŚŞŠŢŤŪŮŰŹŻŽ"].filter(
        (letter) => compare(letter, letter.normalize("NFD").charAt(0)) === 0,
      );
      expect(equal.map((letter) => indexLetterOf(letter, lang))).toEqual(
        equal.map((letter) => letter.normalize("NFD").charAt(0)),
      );
    },
  );

  it.each([
    "6minutes",
    "",
    "-prefix",
    "@office",
    "#club",
    "+service",
    "😀 Smile",
    "東京",
    "ʻIolani",
  ])("sends %j to the # group", (name) => {
    expect(indexLetterOf(name)).toBe("#");
  });
});

describe("indexLetters", () => {
  it("is A–Z and # while the book loads, or for one without a letter outside A–Z", () => {
    expect(indexLetters([], "fr")).toEqual([...AZ, "#"]);
    expect(indexLetters(["M", "#", "M"], "fr")).toEqual([...AZ, "#"]);
  });

  it("holds only the letters present when none is Latin", () => {
    expect(indexLetters(["Я", "#", "А", "Б", "А"], "fr")).toEqual(["А", "Б", "Я", "#"]);
    expect(indexLetters(["#"], "zh")).toEqual(["#"]);
  });

  it("adds the other letters present to A–Z, where the language has them", () => {
    expect(indexLetters(["M", "Б", "Ω"], "fr")).toEqual([...AZ, "Ω", "Б", "#"]);
    expect(indexLetters(["Ö", "Å"], "sv")).toEqual([...AZ, "Å", "Ö", "#"]);
    expect(indexLetters(["Ñ"], "es").slice(13, 16)).toEqual(["N", "Ñ", "O"]);
  });
});

describe("nameOrder", () => {
  it("falls back on the environment's language for a tag that isn't valid", () => {
    expect(["b", "a"].sort(nameOrder("en-US@posix"))).toEqual(["a", "b"]);
  });
});
