import { describe, expect, test } from "bun:test";
import {
  capitalisedNameTokens,
  extractCandidateWords,
  isCandidateWordShape,
  isKnownArtworkWord,
  parseCandidateReport,
} from "../src/candidate-words";

describe("isCandidateWordShape", () => {
  test("accepts plain lowercase words, hyphen and apostrophe between letters", () => {
    for (const w of ["abc", "scarred", "one-eyed", "ne'er", "a".repeat(24)])
      expect(isCandidateWordShape(w)).toBe(true);
  });
  test("rejects bad length, symbols, digits, spaces, case and stopwords", () => {
    for (const w of [
      "ab",
      "a".repeat(25),
      "a--b",
      "-abc",
      "abc-",
      "ab1c",
      "two words",
      "Scarred",
      "none",
      "the",
    ])
      expect(isCandidateWordShape(w)).toBe(false);
    expect(isCandidateWordShape(42)).toBe(false);
  });
});

describe("isKnownArtworkWord", () => {
  test("knows cues, synonyms, creature cues and generator aliases", () => {
    expect(isKnownArtworkWord("elderly")).toBe(true);
    expect(isKnownArtworkWord("winged")).toBe(true);
    expect(isKnownArtworkWord("bartender")).toBe(true);
  });
  test("does not know an unreviewed word", () => {
    expect(isKnownArtworkWord("scarred")).toBe(false);
  });
});

describe("capitalisedNameTokens", () => {
  test("keeps mid-sentence capitals, ignores sentence, line and label starts", () => {
    const text =
      "# Mara\n**Appearance:** Scarred and tall. She met Venn near Oakhaven.\n- Hooded figure";
    const out = capitalisedNameTokens(text);
    expect(out).toContain("venn");
    expect(out).toContain("oakhaven");
    expect(out).not.toContain("scarred");
    expect(out).not.toContain("hooded");
    expect(out).not.toContain("mara");
  });
});

describe("extractCandidateWords", () => {
  const base = {
    title: "Mara Venn",
    generatedText: ["Mara Venn is a guard."],
    userText: [] as string[],
  };
  test("keeps unknown single words in order", () => {
    expect(
      extractCandidateWords({
        ...base,
        visualCues: ["female", "scarred", "hooded", "long hair"],
      }),
    ).toEqual(["scarred", "hooded"]);
  });
  test("drops multi-word, known, shape-invalid and title words", () => {
    expect(
      extractCandidateWords({
        ...base,
        visualCues: [
          "long hair",
          "elderly",
          "mara",
          "venn",
          "ab",
          "x1y",
          "scarred",
        ],
      }),
    ).toEqual(["scarred"]);
  });
  test("drops words capitalised mid-sentence in generated text", () => {
    expect(
      extractCandidateWords({
        visualCues: ["oakhaven", "scarred"],
        generatedText: ["She was born in Oakhaven."],
      }),
    ).toEqual(["scarred"]);
  });
  test("echo guard drops words typed by the user", () => {
    expect(
      extractCandidateWords({
        ...base,
        visualCues: ["scarred", "hooded"],
        userText: ["a Scarred veteran"],
      }),
    ).toEqual(["hooded"]);
  });
  test("deduplicates and caps at four", () => {
    expect(
      extractCandidateWords({
        visualCues: ["aaa", "aaa", "bbb", "ccc", "ddd", "eee"],
      }),
    ).toEqual(["aaa", "bbb", "ccc", "ddd"]);
  });
  test("returns nothing without visual cues", () => {
    expect(extractCandidateWords({ visualCues: undefined })).toEqual([]);
  });
});

describe("parseCandidateReport", () => {
  const ok = {
    protocol: 1,
    type: "npc",
    requestedGenre: "fantasy",
    words: ["scarred", "scarred", "hooded"],
  };
  test("parses and deduplicates", () => {
    expect(parseCandidateReport(ok)?.words).toEqual(["scarred", "hooded"]);
  });
  test("rejects extra keys, bad protocol, genre, type, count and element types", () => {
    for (const bad of [
      { ...ok, extra: 1 },
      { ...ok, protocol: 2 },
      { ...ok, requestedGenre: "nope" },
      { ...ok, type: "vault" },
      { ...ok, words: ["aaa", "bbb", "ccc", "ddd", "eee"] },
      { ...ok, words: [] },
      { ...ok, words: [1] },
      { ...ok, words: ["Bad Word"] },
      null,
      [],
    ])
      expect(parseCandidateReport(bad)).toBeNull();
  });
  test("filters known words, which can leave an empty valid report", () => {
    expect(parseCandidateReport({ ...ok, words: ["elderly"] })?.words).toEqual(
      [],
    );
  });
});
