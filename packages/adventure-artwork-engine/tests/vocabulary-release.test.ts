import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  ArtworkVocabularyDocumentSchema,
  BUNDLED_ARTWORK_VOCABULARY,
  MAX_VOCABULARY_DOCUMENT_BYTES,
  computeArtworkVocabularyFingerprint,
  getArtworkVocabularyV2JsonSchema,
  parseArtworkVocabulary,
  validateArtworkVocabulary,
} from "../src/vocabulary";
import { release, scarredRelease, tagsOf } from "./release-fixtures";

const bundled = BUNDLED_ARTWORK_VOCABULARY;
const issues = async (change: Parameters<typeof release>[0]) =>
  validateArtworkVocabulary(await release(change), { baseline: bundled });
const entry = (doc: { entries: { word: string }[] }, word: string) =>
  doc.entries.find((e) => e.word === word)! as {
    word: string;
    facets: string[];
    synonyms: string[];
  };

describe("release document (schema version 2)", () => {
  it("parses a v2 release and still parses v1", async () => {
    const v2 = await parseArtworkVocabulary(await scarredRelease(), {
      baseline: bundled,
    });
    expect(v2.ok).toBe(true);
    expect(
      (await parseArtworkVocabulary(bundled, { baseline: bundled })).ok,
    ).toBe(true);
    expect(ArtworkVocabularyDocumentSchema.safeParse(bundled).success).toBe(
      true,
    );
  });

  it("rejects unknown versions and stray fields", async () => {
    const doc = { ...(await release()), schemaVersion: 3 };
    expect((await parseArtworkVocabulary(doc)).ok).toBe(false);
    const extra = { ...(await release()), reviewer: "Ada" };
    expect((await parseArtworkVocabulary(extra)).ok).toBe(false);
  });

  it("fingerprints words and tags, whatever the override order", async () => {
    const a = tagsOf("npc-fantasy-guard-01");
    const b = tagsOf("npc-fantasy-guard-03");
    const one = await release((d) => (d.assetTags = [a, b]));
    const two = await release((d) => (d.assetTags = [b, a]));
    expect(one.fingerprint).toBe(two.fingerprint);
    const changed = await release((d) => {
      d.assetTags = [a, { ...b, moodCues: ["ominous"] }];
    });
    expect(changed.fingerprint).not.toBe(one.fingerprint);
    // Tags are part of the version: retiring a word changes it too.
    const retired = await release((d) => {
      d.entries = d.entries.filter((e) => e.word !== "forests");
      d.retired = ["forests"];
    });
    expect(retired.fingerprint).not.toBe((await release()).fingerprint);
  });

  it("rejects a fingerprint that does not match", async () => {
    const doc = await scarredRelease();
    doc.assetTags[0]!.excludes = ["ominous"];
    expect(await parseArtworkVocabulary(doc)).toEqual({
      ok: false,
      issues: ["Fingerprint does not match the content"],
    });
  });

  it("refuses a document over 128 KiB before the schema", async () => {
    const huge = {
      ...(await release()),
      padding: "x".repeat(MAX_VOCABULARY_DOCUMENT_BYTES),
    };
    expect(await parseArtworkVocabulary(huge)).toEqual({
      ok: false,
      issues: ["Vocabulary document is too large"],
    });
  });

  it("keeps the v2 JSON Schema in step with the zod schema", () => {
    const file = fileURLToPath(
      new URL("../schemas/artwork-vocabulary-v2.schema.json", import.meta.url),
    );
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(
      JSON.parse(JSON.stringify(getArtworkVocabularyV2JsonSchema())),
    );
  });

  it("never lets the fingerprint helper disagree with itself", async () => {
    const doc = await release();
    expect(await computeArtworkVocabularyFingerprint(doc)).toBe(
      doc.fingerprint,
    );
  });
});

describe("release rule", () => {
  it("accepts a retired word, a rename and added words", async () => {
    expect(
      await issues((d) => {
        d.entries = d.entries.filter((e) => e.word !== "goblin");
        d.retired = ["goblin"];
      }),
    ).toEqual([]);
    expect(
      await issues((d) => {
        const old = entry(d, "woodland");
        old.synonyms.push("woodland");
        old.word = "woods-edge";
        // `woodland` is now a synonym of the new word.
      }),
    ).toEqual([]);
    expect(
      await issues((d) =>
        d.entries.push({ word: "kobold", facets: ["ancestry"], synonyms: [] }),
      ),
    ).toEqual([]);
  });

  it("refuses a bundled word that is missing without being retired or renamed", async () => {
    expect(
      await issues((d) => {
        d.entries = d.entries.filter((e) => e.word !== "goblin");
      }),
    ).toContain('Missing bundled word "goblin"');
  });

  it("refuses changed facets, including through a rename", async () => {
    expect(
      await issues((d) => (entry(d, "forest").facets = ["setting", "mood"])),
    ).toContain('Bundled word "forest" changed facets');
    expect(
      await issues((d) => {
        const old = entry(d, "woodland");
        old.word = "woods-edge";
        old.facets = ["mood"];
        old.synonyms.push("woodland");
      }),
    ).toContain('Bundled word "woodland" changed facets');
  });

  it("refuses retiring a rule word", async () => {
    const found = await issues((d) => {
      d.entries = d.entries.filter((e) => e.word !== "human");
      d.retired = ["human"];
    });
    expect(found).toContain(
      'Bundled word "human" is required by the matcher rules and cannot be retired',
    );
    expect(found).toContain('Rules need "human" as ancestry');
  });

  it("refuses a retired word used as a word, synonym or tag", async () => {
    expect(await issues((d) => (d.retired = ["goblin"]))).toContain(
      'Retired word "goblin" is used as a word',
    );
    expect(
      await issues((d) => {
        d.entries = d.entries.filter((e) => e.word !== "goblin");
        d.retired = ["goblin"];
        entry(d, "orc").synonyms.push("goblin");
      }),
    ).toContain('Retired word "goblin" is used as a synonym');
    expect(
      await issues((d) => {
        d.entries = d.entries.filter((e) => e.word !== "goblin");
        d.retired = ["goblin"];
        d.assetTags = [
          tagsOf("npc-fantasy-guard-01", (t) => t.moodCues.push("goblin")),
        ];
      }),
    ).toContain(
      'Retired word "goblin" is used as a tag on "npc-fantasy-guard-01"',
    );
  });

  it("refuses a tag that is not a word and a feature mixed with another facet", async () => {
    expect(
      await issues((d) => {
        d.assetTags = [
          tagsOf("npc-fantasy-guard-01", (t) => t.moodCues.push("zzzz")),
        ];
      }),
    ).toContain(
      'Tag "zzzz" on "npc-fantasy-guard-01" is not a vocabulary word',
    );
    expect(
      await issues((d) =>
        d.entries.push({
          word: "scarred",
          facets: ["feature", "mood"],
          synonyms: [],
        }),
      ),
    ).toContain('"scarred" combines the feature facet with another facet');
  });
});
