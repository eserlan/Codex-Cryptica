import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { seedArtwork } from "../src/catalogue/seed";
import { parseCatalogue, type ArtworkAsset } from "../src/catalogue";
import { matchArtwork } from "../src/matching";
import { projectPersonVisualCues } from "../src/person-visual-cues";
import { normalizeArtworkCue, isArtworkCue } from "../src/cues";
import { ARTWORK_MATCHER_VERSION } from "../src/demand-telemetry";
import {
  ArtworkVocabularyDocumentSchema,
  BUNDLED_ARTWORK_VOCABULARY,
  BUNDLED_ARTWORK_VOCABULARY_FINGERPRINT,
  RULE_REQUIRED_WORDS,
  compileArtworkVocabulary,
  computeArtworkVocabularyFingerprint,
  getActiveArtworkVocabulary,
  getArtworkVocabularyJsonSchema,
  getBundledArtworkVocabulary,
  parseArtworkVocabulary,
  resetActiveArtworkVocabulary,
  setActiveArtworkVocabulary,
  validateArtworkVocabulary,
  withArtworkVocabulary,
  type ArtworkVocabularyDocument,
} from "../src/vocabulary";

const bundled = BUNDLED_ARTWORK_VOCABULARY;
const clone = (): ArtworkVocabularyDocument => structuredClone(bundled);
/** A document with a recomputed fingerprint, as a publisher would produce. */
async function signed(
  change: (doc: ArtworkVocabularyDocument) => void,
): Promise<ArtworkVocabularyDocument> {
  const doc = clone();
  change(doc);
  doc.fingerprint = await computeArtworkVocabularyFingerprint(doc);
  return doc;
}
const withKobold = () =>
  signed((doc) => {
    doc.label = "remote-kobold";
    doc.entries.push({
      word: "kobold",
      facets: ["ancestry"],
      synonyms: ["kobolds"],
    });
  });

afterEach(() => resetActiveArtworkVocabulary());

describe("vocabulary document", () => {
  it("parses the bundled document against itself", async () => {
    const parsed = await parseArtworkVocabulary(clone(), {
      baseline: bundled,
    });
    expect(parsed.ok).toBe(true);
    expect(validateArtworkVocabulary(bundled)).toEqual([]);
  });

  it("pins the bundled fingerprint to the matcher version", async () => {
    expect(await computeArtworkVocabularyFingerprint(bundled)).toBe(
      BUNDLED_ARTWORK_VOCABULARY_FINGERPRINT,
    );
    expect(bundled.fingerprint).toBe(BUNDLED_ARTWORK_VOCABULARY_FINGERPRINT);
    // Editing the bundled document changes its fingerprint. Record the new
    // fingerprint under a bumped ARTWORK_MATCHER_VERSION; never rewrite a pin.
    const PINNED: Record<number, string> = {
      10: "7978b55d1c32cf5db7fa5834a334d81225d29d2fa25f267d5536436d59bba59a",
      // 11 added the `feature` facet. The bundled document itself is unchanged.
      11: "7978b55d1c32cf5db7fa5834a334d81225d29d2fa25f267d5536436d59bba59a",
      // 12 added identity-aware matching (#5964). The bundled document itself is unchanged.
      12: "7978b55d1c32cf5db7fa5834a334d81225d29d2fa25f267d5536436d59bba59a",
    };
    expect(PINNED[ARTWORK_MATCHER_VERSION]).toBe(
      BUNDLED_ARTWORK_VOCABULARY_FINGERPRINT,
    );
  });

  it("keeps every rule word with its facet in the bundled document", () => {
    for (const [word, facet] of Object.entries(RULE_REQUIRED_WORDS))
      expect(bundled.entries.find((e) => e.word === word)?.facets).toContain(
        facet,
      );
  });

  it("accepts a document that only adds words", async () => {
    const parsed = await parseArtworkVocabulary(await withKobold(), {
      baseline: bundled,
    });
    expect(parsed.ok).toBe(true);
  });

  describe("semantic rules", () => {
    const issuesFor = async (change: (d: ArtworkVocabularyDocument) => void) =>
      validateArtworkVocabulary(await signed(change));
    const entry = (d: ArtworkVocabularyDocument, word: string) =>
      d.entries.find((e) => e.word === word)!;

    it("rejects a duplicate word", async () => {
      expect(
        await issuesFor((d) => d.entries.push({ ...entry(d, "forest") })),
      ).toContain('Duplicate word "forest"');
    });
    it("rejects a synonym that is a word or belongs to two words", async () => {
      expect(
        await issuesFor((d) => entry(d, "forest").synonyms.push("city")),
      ).toContain('Synonym "city" is also a word');
      expect(
        await issuesFor((d) => entry(d, "forest").synonyms.push("woods")),
      ).toContain('Synonym "woods" maps to more than one word');
    });
    it("rejects mixed or repeated creature facets", async () => {
      expect(
        await issuesFor(
          (d) => (entry(d, "wolf").facets = ["creature-species", "setting"]),
        ),
      ).toContain('"wolf" mixes creature and artwork facets');
      expect(
        await issuesFor(
          (d) =>
            (entry(d, "wolf").facets = ["creature-species", "creature-form"]),
        ),
      ).toContain('"wolf" has more than one creature facet');
    });
    it("rejects two person identity facets on one word", async () => {
      expect(
        await issuesFor(
          (d) => (entry(d, "elf").facets = ["ancestry", "gender"]),
        ),
      ).toContain('"elf" has more than one person identity facet');
    });
    it("rejects a missing or re-faceted rule word", async () => {
      expect(
        await issuesFor((d) => {
          d.entries = d.entries.filter((e) => e.word !== "human");
        }),
      ).toContain('Rules need "human" as ancestry');
      expect(
        await issuesFor((d) => (entry(d, "moonlit").facets = ["mood"])),
      ).toContain('Rules need "moonlit" as lighting');
    });
    it("rejects a document that is not a superset of the baseline", async () => {
      const issues = async (change: (d: ArtworkVocabularyDocument) => void) =>
        validateArtworkVocabulary(await signed(change), { baseline: bundled });
      expect(
        await issues((d) => {
          d.entries = d.entries.filter((e) => e.word !== "goblin");
        }),
      ).toContain('Missing bundled word "goblin"');
      expect(
        await issues((d) => (entry(d, "forest").facets = ["setting", "mood"])),
      ).toContain('Bundled word "forest" changed facets');
      expect(
        await issues((d) => {
          entry(d, "forest").synonyms = [];
        }),
      ).toContain('Bundled synonym "forests" is missing');
    });
  });

  describe("fingerprint", () => {
    it("is stable across key order and ignores label and fingerprint", async () => {
      const doc = clone();
      const reordered = {
        entries: doc.entries.map((e) => ({
          synonyms: e.synonyms,
          facets: e.facets,
          word: e.word,
        })),
        schemaVersion: 1,
        kind: doc.kind,
      } as ArtworkVocabularyDocument;
      expect(await computeArtworkVocabularyFingerprint(reordered)).toBe(
        doc.fingerprint,
      );
      expect(
        await computeArtworkVocabularyFingerprint({
          ...doc,
          label: "something else",
        }),
      ).toBe(doc.fingerprint);
    });
    it("follows entry order and content", async () => {
      const swapped = clone();
      swapped.entries.reverse();
      expect(await computeArtworkVocabularyFingerprint(swapped)).not.toBe(
        bundled.fingerprint,
      );
    });
    it("rejects a document whose fingerprint does not match", async () => {
      const doc = await withKobold();
      doc.entries[0]!.synonyms = [...doc.entries[0]!.synonyms, "woodsy"];
      const parsed = await parseArtworkVocabulary(doc);
      expect(parsed).toEqual({
        ok: false,
        issues: ["Fingerprint does not match the content"],
      });
    });
  });

  it("never throws on unreadable input", async () => {
    for (const raw of [null, 3, "x", [], {}, { kind: "nope" }]) {
      const parsed = await parseArtworkVocabulary(raw);
      expect(parsed.ok).toBe(false);
    }
    const unknownFacet = clone() as unknown as {
      entries: { facets: string[] }[];
    };
    unknownFacet.entries[0]!.facets = ["shiny"];
    expect((await parseArtworkVocabulary(unknownFacet)).ok).toBe(false);
  });

  it("keeps the checked-in JSON Schema in step with the zod schema", () => {
    const file = fileURLToPath(
      new URL("../schemas/artwork-vocabulary-v1.schema.json", import.meta.url),
    );
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(
      JSON.parse(JSON.stringify(getArtworkVocabularyJsonSchema())),
    );
    expect(ArtworkVocabularyDocumentSchema.safeParse(bundled).success).toBe(
      true,
    );
  });
});

describe("compiled vocabulary", () => {
  it("derives the sets the matcher reads", () => {
    const v = getBundledArtworkVocabulary();
    expect(v.bundled).toBe(true);
    expect(v.words).toHaveLength(110);
    expect(v.sets.time.has("moonlit")).toBe(true);
    expect(v.sets.person.has("goblin")).toBe(true);
    expect(v.sets.creatureAnchor.has("creature")).toBe(true);
    expect(v.sets.artwork.has("wolf")).toBe(false);
    expect(v.facets.setting.has("snow") && v.facets.weather.has("snow")).toBe(
      true,
    );
  });
});

describe("active vocabulary", () => {
  it("is bundled until another is set, and resets", async () => {
    const remote = compileArtworkVocabulary(await withKobold());
    expect(getActiveArtworkVocabulary().bundled).toBe(true);
    setActiveArtworkVocabulary(remote);
    expect(getActiveArtworkVocabulary()).toBe(remote);
    resetActiveArtworkVocabulary();
    expect(getActiveArtworkVocabulary().bundled).toBe(true);
  });

  it("scopes a synchronous callback and restores the previous vocabulary on throw", async () => {
    const remote = compileArtworkVocabulary(await withKobold());
    expect(withArtworkVocabulary(remote, () => isArtworkCue("kobold"))).toBe(
      true,
    );
    expect(isArtworkCue("kobold")).toBe(false);
    expect(() =>
      withArtworkVocabulary(remote, () => {
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect(getActiveArtworkVocabulary().bundled).toBe(true);
  });

  it("refuses an async callback and still restores", async () => {
    const remote = compileArtworkVocabulary(await withKobold());
    expect(() =>
      withArtworkVocabulary(remote, (async () => 1) as () => unknown),
    ).toThrow("synchronous");
    expect(getActiveArtworkVocabulary().bundled).toBe(true);
  });

  describe("a remote word", () => {
    const npc = (): ArtworkAsset =>
      ({
        ...seedArtwork.find((a) => a.type === "npc")!,
        id: "test-kobold",
        primaryCues: ["kobold"],
        demographicCues: [],
        excludes: [],
      }) as ArtworkAsset;
    const query = {
      type: "npc" as const,
      genre: "fantasy" as const,
      primaryCues: ["kobold"],
    };

    it("matches injected assets without a code change", async () => {
      const remote = compileArtworkVocabulary(await withKobold());
      setActiveArtworkVocabulary(remote);
      const assets = parseCatalogue([npc()]);
      expect(matchArtwork(assets, query)?.id).toBe("test-kobold");
      expect(normalizeArtworkCue("Kobolds")).toBe("kobold");
      expect(
        projectPersonVisualCues({ facts: ["A kobold."] }).primaryCues,
      ).toEqual(["kobold"]);
    });

    it("does not match under the bundled vocabulary", () => {
      expect(() => parseCatalogue([npc()])).toThrow();
      expect(normalizeArtworkCue("kobolds")).toBeUndefined();
      expect(
        projectPersonVisualCues({ facts: ["A kobold."] }).primaryCues,
      ).toEqual([]);
      expect(matchArtwork([npc()], query)).toBeNull();
    });
  });
});
