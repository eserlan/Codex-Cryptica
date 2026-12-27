import { describe, it, expect } from "vitest";
import {
  areEntityIndexesEqual,
  compileEntityIndex,
  detectEntityMentions,
  detectEntityMentionsWithIndex,
  snapshotEntityIndex,
  sortEntityIndex,
  type DetectedMatch,
  type EntityIndexEntry,
} from "./entity-mention-detector";

// ─── Shared fixtures ────────────────────────────────────────────────────────

const ALDRIC: EntityIndexEntry = { text: "aldric the sage", id: "aldric-1" };
const CRIMSON: EntityIndexEntry = { text: "crimson enclave", id: "crimson-3" };
const SAGE: EntityIndexEntry = { text: "sage", id: "sage-2" };
/** Short-form alias for ALDRIC — resolves to the same entity ID. */
const ALDRIC_ALIAS: EntityIndexEntry = { text: "aldric", id: "aldric-1" };

// ─── sortEntityIndex ─────────────────────────────────────────────────────────

describe("sortEntityIndex", () => {
  it("sorts entries longest-first", () => {
    const sorted = sortEntityIndex([SAGE, ALDRIC, CRIMSON]);
    // "aldric the sage" and "crimson enclave" are both 15 chars; either may be first.
    expect(sorted[0].text.length).toBeGreaterThanOrEqual(sorted[1].text.length);
    expect(sorted[1].text.length).toBeGreaterThanOrEqual(sorted[2].text.length);
    // "sage" (4 chars) must be last.
    expect(sorted[2].text).toBe("sage");
  });

  it("does not mutate the original array", () => {
    const original = [SAGE, ALDRIC];
    sortEntityIndex(original);
    expect(original[0]).toBe(SAGE);
    expect(original[1]).toBe(ALDRIC);
  });

  it("returns empty array unchanged", () => {
    expect(sortEntityIndex([])).toEqual([]);
  });

  it("handles single-entry array", () => {
    expect(sortEntityIndex([ALDRIC])).toEqual([ALDRIC]);
  });
});

// ─── detectEntityMentions ────────────────────────────────────────────────────

describe("detectEntityMentions", () => {
  const sorted = sortEntityIndex([ALDRIC, CRIMSON]);

  // Basic match

  it("detects a basic match in a sentence", () => {
    const matches = detectEntityMentions(
      "She trained under Aldric the Sage.",
      sorted,
      "",
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].entityId).toBe("aldric-1");
    expect(matches[0].matchedText).toBe("Aldric the Sage");
    expect(matches[0].start).toBe(18);
    expect(matches[0].end).toBe(33);
  });

  it("detects multiple matches in one string", () => {
    const matches = detectEntityMentions(
      "Aldric the Sage founded the Crimson Enclave.",
      sorted,
      "",
    );
    expect(matches).toHaveLength(2);
    expect(matches[0].entityId).toBe("aldric-1");
    expect(matches[1].entityId).toBe("crimson-3");
  });

  it("detects all occurrences (not just the first)", () => {
    const matches = detectEntityMentions(
      "Aldric the Sage and again Aldric the Sage",
      sorted,
      "",
    );
    expect(matches).toHaveLength(2);
  });

  // Case handling

  it("is case-insensitive (uppercase input)", () => {
    const matches = detectEntityMentions(
      "ALDRIC THE SAGE was wise.",
      sorted,
      "",
    );
    expect(matches).toHaveLength(1);
  });

  it("is case-insensitive (lowercase input)", () => {
    const matches = detectEntityMentions(
      "aldric the sage led the crimson enclave",
      sorted,
      "",
    );
    expect(matches).toHaveLength(2);
  });

  it("preserves original casing in matchedText", () => {
    const matches = detectEntityMentions(
      "ALDRIC THE SAGE was wise.",
      sorted,
      "",
    );
    expect(matches[0].matchedText).toBe("ALDRIC THE SAGE");
  });

  // Word boundaries

  it("does not match inside a possessive (apostrophe boundary)", () => {
    const sortedAlias = sortEntityIndex([ALDRIC_ALIAS]);
    const matches = detectEntityMentions("Aldric's staff.", sortedAlias, "");
    expect(matches).toHaveLength(0);
  });

  it("does not match when embedded in a longer word (left boundary)", () => {
    const sortedAlias = sortEntityIndex([ALDRIC_ALIAS]);
    const matches = detectEntityMentions("NotAldric spoke.", sortedAlias, "");
    expect(matches).toHaveLength(0);
  });

  it("does not match when embedded in a longer word (right boundary)", () => {
    const sortedAlias = sortEntityIndex([ALDRIC_ALIAS]);
    const matches = detectEntityMentions(
      "Aldricson was here.",
      sortedAlias,
      "",
    );
    expect(matches).toHaveLength(0);
  });

  it("matches name at the very start of the string", () => {
    const matches = detectEntityMentions("Aldric the Sage founded", sorted, "");
    expect(matches).toHaveLength(1);
    expect(matches[0].start).toBe(0);
  });

  it("matches name at the very end of the string", () => {
    const matches = detectEntityMentions(
      "Known as Aldric the Sage",
      sorted,
      "",
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].end).toBe(24);
  });

  it("matches alias at the start of a sentence followed by punctuation", () => {
    const sortedAlias = sortEntityIndex([ALDRIC_ALIAS]);
    const matches = detectEntityMentions("Aldric was wise.", sortedAlias, "");
    expect(matches).toHaveLength(1);
    expect(matches[0].entityId).toBe("aldric-1");
  });

  // Longest-match-wins

  it("longest match wins over shorter alias at the same position", () => {
    const sortedBoth = sortEntityIndex([ALDRIC, ALDRIC_ALIAS]);
    const matches = detectEntityMentions(
      "Aldric the Sage appeared.",
      sortedBoth,
      "",
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].matchedText).toBe("Aldric the Sage");
    expect(matches[0].entityId).toBe("aldric-1");
  });

  it('does not match standalone "sage" when "sage" entity is absent', () => {
    // The sorted index has only ALDRIC + CRIMSON, not SAGE
    const matches = detectEntityMentions("The sage spoke.", sorted, "");
    expect(matches).toHaveLength(0);
  });

  it('matches standalone "sage" when it exists as its own entity', () => {
    const sortedWithSage = sortEntityIndex([ALDRIC, SAGE]);
    const matches = detectEntityMentions("The sage spoke.", sortedWithSage, "");
    expect(matches).toHaveLength(1);
    expect(matches[0].entityId).toBe("sage-2");
  });

  // Self-link suppression

  it("suppresses matches when entityId equals currentEntityId", () => {
    const matches = detectEntityMentions(
      "Aldric the Sage trained here.",
      sorted,
      "aldric-1",
    );
    expect(matches).toHaveLength(0);
  });

  it("suppresses only the matching entity, not others", () => {
    const matches = detectEntityMentions(
      "Aldric the Sage and the Crimson Enclave",
      sorted,
      "aldric-1",
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].entityId).toBe("crimson-3");
  });

  // Alias resolution (US4)

  it("alias resolves to the correct entity ID", () => {
    const sortedAlias = sortEntityIndex([ALDRIC_ALIAS]);
    const matches = detectEntityMentions(
      "Aldric trained her.",
      sortedAlias,
      "",
    );
    expect(matches[0].entityId).toBe("aldric-1");
  });

  it("multiple entities each with their own alias — correct per-span resolution", () => {
    const entities: EntityIndexEntry[] = [
      { text: "crimson enclave", id: "e1" },
      { text: "enclave", id: "e1" }, // alias for e1
      { text: "silver ward", id: "e2" },
      { text: "ward", id: "e2" }, // alias for e2
    ];
    const s = sortEntityIndex(entities);
    const matches = detectEntityMentions(
      "The Enclave and the Ward met.",
      s,
      "",
    );
    expect(matches).toHaveLength(2);
    expect(matches.find((m) => m.matchedText === "Enclave")?.entityId).toBe(
      "e1",
    );
    expect(matches.find((m) => m.matchedText === "Ward")?.entityId).toBe("e2");
  });

  // Edge cases / empty inputs

  it("returns empty array for empty entity index", () => {
    const matches = detectEntityMentions("Aldric the Sage", [], "");
    expect(matches).toHaveLength(0);
  });

  it("returns empty array for empty text", () => {
    const matches = detectEntityMentions("", sorted, "");
    expect(matches).toHaveLength(0);
  });

  it("handles text with no entity names", () => {
    const matches = detectEntityMentions("Nothing to see here.", sorted, "");
    expect(matches).toHaveLength(0);
  });

  // Shared-prefix disambiguation (e.g. "Red Lanterns Gang" vs "Red Lanterns District")

  it("shared-prefix entities: longer title wins when the full longer name appears in text", () => {
    const entities: EntityIndexEntry[] = [
      { text: "red lanterns district", id: "district-1" },
      { text: "red lanterns gang", id: "gang-1" },
    ];
    const s = sortEntityIndex(entities);

    // Text contains the full "Red Lanterns district" — should match entity district-1
    const matches = detectEntityMentions(
      "escorted her to the Red Lanterns district.",
      s,
      "",
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].entityId).toBe("district-1");
    expect(matches[0].matchedText).toBe("Red Lanterns district");
  });

  it("shared-prefix entities: shorter title matches when text contains only the shorter name", () => {
    const entities: EntityIndexEntry[] = [
      { text: "red lanterns district", id: "district-1" },
      { text: "red lanterns gang", id: "gang-1" },
    ];
    const s = sortEntityIndex(entities);

    // Text contains "Red Lanterns gang" — should match gang-1, not district-1
    const matches = detectEntityMentions(
      "the Red Lanterns gang ambushed them.",
      s,
      "",
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].entityId).toBe("gang-1");
    expect(matches[0].matchedText).toBe("Red Lanterns gang");
  });

  it("shared-prefix entities: bare shared prefix matches neither specific entity (no partial match)", () => {
    const entities: EntityIndexEntry[] = [
      { text: "red lanterns district", id: "district-1" },
      { text: "red lanterns gang", id: "gang-1" },
    ];
    const s = sortEntityIndex(entities);

    // "Red Lanterns" alone — neither entity title matches exactly
    const matches = detectEntityMentions(
      "the Red Lanterns were present.",
      s,
      "",
    );
    expect(matches).toHaveLength(0);
  });
});

// ─── Compiled index & snapshot helpers ───────────────────────────────────────

describe("compileEntityIndex / detectEntityMentionsWithIndex / snapshot", () => {
  it("returns an empty singleton metadata for empty or all-empty-text indexes", () => {
    const empty1 = compileEntityIndex([]);
    expect(empty1.isEmpty).toBe(true);
    expect(empty1.termCount).toBe(0);
    expect(detectEntityMentionsWithIndex("Aldric", empty1, "")).toEqual([]);

    const empty2 = compileEntityIndex([
      { text: "", id: "e1" },
      { text: "", id: "e2" },
    ]);
    expect(empty2.isEmpty).toBe(true);
    expect(empty2.termCount).toBe(0);
    expect(detectEntityMentionsWithIndex("Aldric", empty2, "")).toEqual([]);
  });

  it("counts unique non-empty lowercase terms and normalises mixed-case entries", () => {
    const compiled = compileEntityIndex([
      { text: "Aldric the Sage", id: "aldric-1" },
      { text: "ALDRIC THE SAGE", id: "aldric-2" },
      { text: "", id: "empty" },
      { text: "Crimson Enclave", id: "crimson-3" },
    ]);
    expect(compiled.isEmpty).toBe(false);
    expect(compiled.termCount).toBe(2);

    const matches = detectEntityMentionsWithIndex(
      "aldric the sage met crimson enclave",
      compiled,
      "",
    );
    expect(matches.map((m) => m.entityId)).toEqual(["aldric-1", "crimson-3"]);
  });

  it("resolves duplicate-text collisions with self-exclusion fallback", () => {
    const entries: EntityIndexEntry[] = [
      { text: "ward", id: "e1" },
      { text: "ward", id: "e1" }, // duplicate identical entry must not hide e2
      { text: "ward", id: "e2" },
    ];
    const compiled = compileEntityIndex(entries);

    expect(
      detectEntityMentionsWithIndex("The Ward", compiled, "")[0]?.entityId,
    ).toBe("e1");
    expect(
      detectEntityMentionsWithIndex("The Ward", compiled, "e1")[0]?.entityId,
    ).toBe("e2");
    expect(
      detectEntityMentionsWithIndex("The Ward", compiled, "e2")[0]?.entityId,
    ).toBe("e1");

    // When only one entity exists for the term and it is self-excluded, no match is emitted
    const single = compileEntityIndex([{ text: "ward", id: "e1" }]);
    expect(detectEntityMentionsWithIndex("The Ward", single, "e1")).toEqual([]);
  });

  it("preserves leftmost-longest sweep on overlapping back-to-back candidates", () => {
    // Counterexample: ["x alpha", "alpha beta", "beta"] on "x alpha beta".
    // "x alpha" [0,7) blocks "alpha beta" [2,12), allowing "beta" [8,12).
    const sorted = sortEntityIndex([
      { text: "x alpha", id: "e1" },
      { text: "alpha beta", id: "e2" },
      { text: "beta", id: "e3" },
    ]);
    const matches = detectEntityMentions("x alpha beta", sorted, "");
    expect(matches).toEqual([
      { start: 0, end: 7, entityId: "e1", matchedText: "x alpha" },
      { start: 8, end: 12, entityId: "e3", matchedText: "beta" },
    ]);
  });

  it("snapshotEntityIndex and areEntityIndexesEqual detect length, text, and id changes", () => {
    const base: EntityIndexEntry[] = [
      { text: "aldric", id: "e1" },
      { text: "sage", id: "e2" },
    ];
    const snap = snapshotEntityIndex(base);

    expect(
      areEntityIndexesEqual(snap, [
        { text: "aldric", id: "e1" },
        { text: "sage", id: "e2" },
      ]),
    ).toBe(true);
    expect(areEntityIndexesEqual(snap, [{ text: "aldric", id: "e1" }])).toBe(
      false,
    );
    expect(
      areEntityIndexesEqual(snap, [
        { text: "borin", id: "e1" },
        { text: "sage", id: "e2" },
      ]),
    ).toBe(false);
    expect(
      areEntityIndexesEqual(snap, [
        { text: "aldric", id: "e99" },
        { text: "sage", id: "e2" },
      ]),
    ).toBe(false);
  });

  it("WeakMap cache invalidates when caller mutates the index array or entries in place", () => {
    const mutable: EntityIndexEntry[] = [{ text: "aldric", id: "e1" }];
    const first = detectEntityMentions("Aldric met Borin.", mutable, "");
    expect(first.map((m) => m.entityId)).toEqual(["e1"]);

    mutable.push({ text: "borin", id: "e2" });
    const second = detectEntityMentions("Aldric met Borin.", mutable, "");
    expect(second.map((m) => m.entityId)).toEqual(["e1", "e2"]);

    mutable[0].id = "e1-renamed";
    const third = detectEntityMentions("Aldric met Borin.", mutable, "");
    expect(third.map((m) => m.entityId)).toEqual(["e1-renamed", "e2"]);
  });
});

// ─── Unicode, surrogate pairs & length-changing case folding ─────────────────

describe("Unicode boundaries and case-folding offset fidelity", () => {
  it("handles Unicode letters and digits as word characters, and punctuation/emoji as boundaries", () => {
    const sorted = sortEntityIndex([
      { text: "åsgard", id: "u1" },
      { text: "élodie", id: "u2" },
      { text: "aldric", id: "a1" },
    ]);

    expect(
      detectEntityMentions("Åsgard, Élodie—and (Aldric)!", sorted, "").map(
        (m) => m.matchedText,
      ),
    ).toEqual(["Åsgard", "Élodie", "Aldric"]);

    // Embedded inside Unicode letters or digits must NOT match
    expect(
      detectEntityMentions("øåsgard åsgardø 3aldric aldric3", sorted, ""),
    ).toEqual([]);

    // Non-letter symbols/emoji act as word boundaries
    expect(
      detectEntityMentions("😀Aldric😀 ‘Aldric’", sorted, "").map(
        (m) => m.matchedText,
      ),
    ).toEqual(["Aldric", "Aldric"]);
  });

  it("handles astral surrogate-pair letters at boundaries and inside entity names", () => {
    const sorted = sortEntityIndex([
      { text: "aldric", id: "a1" },
      { text: "𐐀aldric", id: "astral-1" },
    ]);

    // Surrogate-pair letter "𐐀" adjacent to "aldric" blocks standalone "aldric"
    const m1 = detectEntityMentions("𐐀aldric", sorted, "");
    expect(m1).toEqual([
      { start: 0, end: 8, entityId: "astral-1", matchedText: "𐐀aldric" },
    ]);

    // Trailing surrogate-pair letter also blocks standalone "aldric"
    expect(detectEntityMentions("aldric𐐀", sorted, "")).toEqual([]);
  });

  it("preserves exact UTF-16 offsets when length-changing Unicode case folding ('İ' -> 'i\\u0307') occurs", () => {
    const sorted = sortEntityIndex([
      { text: "i", id: "letter-i" },
      { text: "İstanbul", id: "ist-1" },
      { text: "aldric", id: "ald-1" },
    ]);

    // "i" must NOT match the first half of "İ"
    expect(detectEntityMentions("İ", sorted, "")).toEqual([]);

    // "İ" expands 1->2 in .toLowerCase(); "Aldric" after it must still report original UTF-16 offsets
    const text = "İ visited İstanbul with Aldric.";
    const matches = detectEntityMentions(text, sorted, "");
    expect(matches).toEqual([
      {
        start: 10,
        end: 18,
        entityId: "ist-1",
        matchedText: "İstanbul",
      },
      {
        start: 24,
        end: 30,
        entityId: "ald-1",
        matchedText: "Aldric",
      },
    ]);
    for (const m of matches) {
      expect(text.slice(m.start, m.end)).toBe(m.matchedText);
    }

    // Direct match on single-char 'İ'
    const singleDotI = sortEntityIndex([{ text: "İ", id: "dot-i" }]);
    expect(detectEntityMentions("İ and İ.", singleDotI, "")).toEqual([
      { start: 0, end: 1, entityId: "dot-i", matchedText: "İ" },
      { start: 6, end: 7, entityId: "dot-i", matchedText: "İ" },
    ]);
  });
});

// ─── Reference brute-force parity (deterministic fuzzing) ─────────────────────

function referenceDetectEntityMentions(
  text: string,
  sortedIndex: EntityIndexEntry[],
  currentEntityId: string,
): DetectedMatch[] {
  if (sortedIndex.length === 0 || text.length === 0) return [];
  const lower = text.toLowerCase();
  const wordChar = /[a-zA-Z0-9']/;
  const results: DetectedMatch[] = [];
  let pos = 0;

  while (pos < lower.length) {
    let matched = false;
    for (const entry of sortedIndex) {
      if (entry.id === currentEntityId || entry.text.length === 0) continue;
      if (!lower.startsWith(entry.text, pos)) continue;
      const matchEnd = pos + entry.text.length;
      const before = pos > 0 ? text[pos - 1] : null;
      const after = matchEnd < text.length ? text[matchEnd] : null;
      if (
        (before === null || !wordChar.test(before)) &&
        (after === null || !wordChar.test(after))
      ) {
        results.push({
          start: pos,
          end: matchEnd,
          entityId: entry.id,
          matchedText: text.slice(pos, matchEnd),
        });
        pos = matchEnd;
        matched = true;
        break;
      }
    }
    if (!matched) pos++;
  }
  return results;
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

describe("parity vs brute-force reference detector", () => {
  it("matches legacy brute-force output across 100 deterministic ASCII fuzz cases", () => {
    const rng = createRng(6497);
    const tokens = [
      "a",
      "al",
      "alpha",
      "beta",
      "gamma",
      "x",
      "red",
      "lanterns",
      "gang",
      "district",
      "ward",
      "sage",
      "aldric",
      "the",
    ];
    const separators = [" ", ", ", "-", "_", "'s ", ". ", " (", ") "];

    for (let trial = 0; trial < 100; trial++) {
      const entries: EntityIndexEntry[] = [];
      const count = 4 + Math.floor(rng() * 14);
      for (let i = 0; i < count; i++) {
        const words = 1 + Math.floor(rng() * 3);
        const parts: string[] = [];
        for (let w = 0; w < words; w++) {
          parts.push(tokens[Math.floor(rng() * tokens.length)]);
        }
        const sep = rng() < 0.15 ? "-" : " ";
        entries.push({
          text: parts.join(sep),
          id: `e-${Math.floor(rng() * 6)}`,
        });
      }
      const sorted = sortEntityIndex(entries);
      const compiled = compileEntityIndex(sorted);

      const textParts: string[] = [];
      const segs = 12 + Math.floor(rng() * 25);
      for (let k = 0; k < segs; k++) {
        const tok = tokens[Math.floor(rng() * tokens.length)];
        const cased =
          rng() < 0.3
            ? tok.toUpperCase()
            : rng() < 0.6
              ? tok[0].toUpperCase() + tok.slice(1)
              : tok;
        textParts.push(cased);
        textParts.push(separators[Math.floor(rng() * separators.length)]);
      }
      const text = textParts.join("");
      const selfId = rng() < 0.4 ? `e-${Math.floor(rng() * 6)}` : "";

      const expected = referenceDetectEntityMentions(text, sorted, selfId);
      expect(detectEntityMentions(text, sorted, selfId)).toEqual(expected);
      expect(detectEntityMentionsWithIndex(text, compiled, selfId)).toEqual(
        expected,
      );
    }
  });
});

// ─── Performance benchmarks (#6497) ──────────────────────────────────────────

describe("performance benchmarks", () => {
  it("scans 60,000 chars against 3,000 titles with median time < 30 ms", () => {
    const rng = createRng(649701);
    const syllables = [
      "al",
      "bor",
      "cor",
      "dal",
      "el",
      "fen",
      "gal",
      "hal",
      "ior",
      "jor",
      "kal",
      "lor",
      "mal",
      "nor",
      "or",
      "pel",
      "quel",
      "ral",
      "sar",
      "tal",
      "ul",
      "val",
      "wen",
      "xan",
      "yor",
      "zar",
    ];
    const index: EntityIndexEntry[] = [];
    for (let i = 0; i < 3000; i++) {
      const w1 =
        syllables[Math.floor(rng() * syllables.length)] +
        syllables[Math.floor(rng() * syllables.length)];
      const w2 =
        syllables[Math.floor(rng() * syllables.length)] +
        syllables[Math.floor(rng() * syllables.length)];
      index.push({
        text: i % 3 === 0 ? w1 : `${w1} ${w2}`,
        id: `ent-${i}`,
      });
    }

    const filler =
      "The travellers walked along the ancient cobbled highway beneath overcast autumn skies, ";
    const chunks: string[] = [];
    let totalLen = 0;
    let idx = 0;
    while (totalLen < 60000) {
      const piece =
        idx % 10 === 0
          ? `${filler}${index[(idx * 17) % index.length].text} waited ahead. `
          : filler;
      chunks.push(piece);
      totalLen += piece.length;
      idx++;
    }
    const text = chunks.join("").slice(0, 60000);

    const compiled = compileEntityIndex(index);
    // Warm-up run
    const warm = detectEntityMentionsWithIndex(text, compiled, "ent-0");
    expect(warm.length).toBeGreaterThan(0);

    const samples: number[] = [];
    for (let r = 0; r < 7; r++) {
      const t0 = performance.now();
      detectEntityMentionsWithIndex(text, compiled, "ent-0");
      samples.push(performance.now() - t0);
    }
    samples.sort((a, b) => a - b);
    const medianMs = samples[Math.floor(samples.length / 2)];
    expect(medianMs).toBeLessThan(30);
  });

  it("handles adversarial repeated-prefix input in < 30 ms with zero matches", () => {
    const adversarialEntry = `${"a ".repeat(200)}b`;
    const compiled = compileEntityIndex([
      { text: adversarialEntry, id: "adv" },
    ]);
    const adversarialText = "a ".repeat(15000);

    // Warm-up
    expect(
      detectEntityMentionsWithIndex(adversarialText, compiled, ""),
    ).toEqual([]);

    const t0 = performance.now();
    const matches = detectEntityMentionsWithIndex(
      adversarialText,
      compiled,
      "",
    );
    const elapsed = performance.now() - t0;

    expect(matches).toEqual([]);
    expect(elapsed).toBeLessThan(30);
  });
});
