import { describe, expect, test } from "bun:test";
import {
  MIN_CANDIDATE_DAYS,
  MIN_CANDIDATE_RUNS,
  MIN_STRUCTURED_CANDIDATE_DAYS,
  MIN_STRUCTURED_CANDIDATE_RUNS,
  capitalisedNameTokens,
  extractCandidateEntries,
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
    expect(isKnownArtworkWord("space station")).toBe(true);
    expect(isKnownArtworkWord("space-station")).toBe(true);
    expect(isKnownArtworkWord("abandoned-ruins")).toBe(true);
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
  test("keeps unknown single and normalised multi-word concepts in order", () => {
    expect(
      extractCandidateWords({
        ...base,
        visualCues: ["female", "scarred", "hooded", "plague doctor"],
      }),
    ).toEqual(["scarred", "hooded", "plague-doctor"]);
  });
  test("drops known, shape-invalid, title, and sub-token-blocked phrases", () => {
    expect(
      extractCandidateWords({
        ...base,
        visualCues: [
          "space station",
          "half elf",
          "too many words in one cue",
          "elderly",
          "mara",
          "venn",
          "mara venn",
          "scarred venn",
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
        visualCues: ["oakhaven", "oakhaven guard", "scarred"],
        generatedText: ["She was born in Oakhaven."],
      }),
    ).toEqual(["scarred"]);
  });
  test("echo guard drops words typed by the user, including hyphenated sub-tokens", () => {
    expect(
      extractCandidateWords({
        ...base,
        visualCues: ["scarred", "plague doctor", "hooded"],
        userText: ["a Scarred veteran", "seeking a plague clinic"],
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

describe("extractCandidateEntries", () => {
  test("tags roles and ancestries, lowercases structured values, and prioritises ahead of visual cues", () => {
    expect(
      extractCandidateEntries({
        roles: ["Auditor", "Street Fixer"],
        ancestries: ["Aasimar"],
        visualCues: ["scarred", "hooded", "tapping-teeth"],
      }),
    ).toEqual([
      { word: "auditor", source: "role" },
      { word: "street-fixer", source: "role" },
      { word: "aasimar", source: "ancestry" },
      { word: "scarred", source: "visual-cue" },
    ]);
  });

  test("keeps rejecting uppercase tokens in visualCues while allowing mixed-case structured inputs", () => {
    expect(
      extractCandidateEntries({
        roles: ["Netrunner"],
        visualCues: ["Vess", "Scarred", "hooded"],
      }),
    ).toEqual([
      { word: "netrunner", source: "role" },
      { word: "hooded", source: "visual-cue" },
    ]);
  });

  test("blocks generated-name tokens in model structured roles/ancestries while keeping curated selections", () => {
    expect(
      extractCandidateEntries({
        roles: ["Auditor", "Mira", "Vesper", "Executive"],
        ancestries: ["Thorne"],
        curatedRoles: ["Netrunner"],
        curatedAncestries: ["Synthetic Android"],
        blockedNames: ["Mira Vance"],
        title: "Ledger of Thorne",
        generatedText: [
          "They met Vesper at the docks.\n**Vesper** (executive) spoke.\n### Mira — auditor",
          "They met Netrunner and Synthetic Android at dusk.",
        ],
        visualCues: ["scarred"],
      }),
    ).toEqual([
      { word: "netrunner", source: "role" },
      { word: "auditor", source: "role" },
      { word: "executive", source: "role" },
      { word: "synthetic-android", source: "ancestry" },
    ]);
  });

  test("blocks structured roles and ancestries that appear in userText (custom inputs / campaignContext)", () => {
    expect(
      extractCandidateEntries({
        roles: ["Auditor"],
        curatedRoles: ["Netrunner"],
        ancestries: ["Goliath"],
        curatedAncestries: ["Aasimar"],
        userText: ["audit a netrunner guild", "aasimar envoy"],
        visualCues: ["hooded"],
      }),
    ).toEqual([
      { word: "auditor", source: "role" },
      { word: "goliath", source: "ancestry" },
      { word: "hooded", source: "visual-cue" },
    ]);
  });

  test("deduplicates across buckets in priority order and drops known or invalid-shape entries", () => {
    expect(
      extractCandidateEntries({
        roles: ["Merchant", "Comp/Con Handler", "Executive"],
        ancestries: ["Executive", "Human (United Earth)", "Elf", "Goliath"],
        visualCues: ["executive", "goliath", "scarred"],
      }),
    ).toEqual([
      { word: "executive", source: "role" },
      { word: "goliath", source: "ancestry" },
      { word: "scarred", source: "visual-cue" },
    ]);
  });
});

describe("parseCandidateReport", () => {
  const ok = {
    protocol: 1,
    type: "npc",
    requestedGenre: "fantasy",
    words: ["scarred", "scarred", "hooded"],
  };
  test("parses legacy payloads without sources as unknown and deduplicates", () => {
    const parsed = parseCandidateReport(ok);
    expect(parsed?.words).toEqual(["scarred", "hooded"]);
    expect(parsed?.entries).toEqual([
      { word: "scarred", source: "unknown" },
      { word: "hooded", source: "unknown" },
    ]);
  });
  test("parses tagged payloads with sources and resolves duplicates by priority", () => {
    const parsed = parseCandidateReport({
      protocol: 1,
      type: "npc",
      requestedGenre: "science-fiction",
      words: ["auditor", "aasimar", "auditor", "elderly"],
      sources: ["visual-cue", "ancestry", "role", "role"],
    });
    expect(parsed?.words).toEqual(["auditor", "aasimar"]);
    expect(parsed?.entries).toEqual([
      { word: "auditor", source: "role" },
      { word: "aasimar", source: "ancestry" },
    ]);
  });
  test("rejects extra keys, bad protocol, genre, type, count, sources mismatch and element types", () => {
    for (const bad of [
      { ...ok, extra: 1 },
      { ...ok, protocol: 2 },
      { ...ok, requestedGenre: "nope" },
      { ...ok, type: "vault" },
      { ...ok, words: ["aaa", "bbb", "ccc", "ddd", "eee"] },
      { ...ok, words: [] },
      { ...ok, words: [1] },
      { ...ok, words: ["Bad Word"] },
      { ...ok, sources: ["role", "visual-cue"] },
      { ...ok, sources: ["role", "bogus", "visual-cue"] },
      { ...ok, sources: "role" },
      { ...ok, sources: undefined },
      null,
      [],
    ])
      expect(parseCandidateReport(bad)).toBeNull();
  });
  test("filters known words, which can leave an empty valid report", () => {
    const parsed = parseCandidateReport({
      ...ok,
      words: ["elderly"],
      sources: ["visual-cue"],
    });
    expect(parsed?.words).toEqual([]);
    expect(parsed?.entries).toEqual([]);
  });
});

describe("candidate surfacing thresholds", () => {
  test("relaxes structured thresholds to 1 run on 1 day while keeping default at 5 runs on 2 days", () => {
    expect(MIN_STRUCTURED_CANDIDATE_RUNS).toBe(1);
    expect(MIN_STRUCTURED_CANDIDATE_DAYS).toBe(1);
    expect(MIN_CANDIDATE_RUNS).toBe(5);
    expect(MIN_CANDIDATE_DAYS).toBe(2);
  });
});
