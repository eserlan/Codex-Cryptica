import { afterEach, describe, expect, it } from "vitest";
import { seedArtwork } from "../src/catalogue/seed";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  RULE_REQUIRED_WORDS,
  artworkWordUsage,
  buildArtworkRelease,
  compareArtworkReleaseImpact,
  compareTestSubject,
  getBundledArtworkVocabulary,
  parseArtworkVocabulary,
  resetActiveArtworkVocabulary,
  type ArtworkTagRow,
  type ArtworkWordRow,
} from "../src/vocabulary";
import { readyArtworkCatalogue } from "../src/demand-catalogue";
import { ARTWORK_MATCHER_VERSION } from "../src/demand-telemetry";
import { compiled, scarredRelease } from "./release-fixtures";

afterEach(() => resetActiveArtworkVocabulary());

const bundled = BUNDLED_ARTWORK_VOCABULARY;
const scarredRow: ArtworkWordRow = {
  word: "scarred",
  facets: ["feature"],
  synonyms: ["scar-faced"],
  status: "active",
  origin: "admin",
  seq: 1,
};
const tagRow = (
  assetId: string,
  tags: ArtworkTagRow["tags"],
): ArtworkTagRow => ({
  assetId,
  version: seedArtwork.find((a) => a.id === assetId)!.version,
  tags,
});
const guard = seedArtwork.find((a) => a.id === "npc-fantasy-guard-03")!;
const guardTags = (extra: Partial<ArtworkTagRow["tags"]> = {}) =>
  tagRow(guard.id, {
    primaryCues: guard.primaryCues,
    settingCues: guard.settingCues,
    moodCues: guard.moodCues,
    timeCues: guard.timeCues,
    demographicCues: guard.demographicCues,
    excludes: guard.excludes,
    ...extra,
  });
/** A word guard-03 is tagged with that can be retired or renamed freely. */
const freeWord = [
  ...guard.settingCues,
  ...guard.moodCues,
  ...guard.timeCues,
].find((w) => !(w in RULE_REQUIRED_WORDS))!;
/** An ancestry word no seed asset carries. */
const unusedAncestry = bundled.entries.find(
  (e) =>
    e.facets.includes("ancestry") &&
    !(e.word in RULE_REQUIRED_WORDS) &&
    !seedArtwork.some((a) => a.primaryCues.includes(e.word)),
)!.word;
const build = (
  words: ArtworkWordRow[] = [],
  tags: ArtworkTagRow[] = [],
  release = 1,
) => buildArtworkRelease({ bundled, words, tags, seed: seedArtwork, release });
const codes = (r: Awaited<ReturnType<typeof build>>) =>
  r.issues.filter((i) => i.severity === "error").map((i) => i.code);

describe("buildArtworkRelease", () => {
  it("builds a valid release that parses, with no draft changes it equals bundled content", async () => {
    const { document, issues } = await build();
    expect(issues).toEqual([]);
    expect(document.label).toBe("admin-r1");
    expect(document.entries).toEqual(bundled.entries);
    expect(
      (await parseArtworkVocabulary(document, { baseline: bundled })).ok,
    ).toBe(true);
  });

  it("adds a word and tags, and the same draft gives the same fingerprint", async () => {
    const words = [scarredRow];
    const tags = [guardTags({ featureCues: ["scarred"] })];
    const first = await build(words, tags, 2);
    expect(first.issues).toEqual([]);
    expect(first.document.entries.at(-1)?.word).toBe("scarred");
    expect(first.document.assetTags[0]?.featureCues).toEqual(["scarred"]);
    const again = await build([...words].reverse(), tags, 7);
    expect(again.document.fingerprint).toBe(first.document.fingerprint);
  });

  it("refuses each invalid edit with a code", async () => {
    expect(
      codes(await build([{ ...scarredRow, facets: ["feature", "mood"] }])),
    ).toContain("facet-count");
    expect(
      codes(await build([{ ...scarredRow, facets: ["mood", "scene"] }])),
    ).toContain("facet-count");
    expect(
      codes(await build([{ ...scarredRow, synonyms: ["forest"] }])),
    ).toContain("synonym-is-word");
    expect(
      codes(
        await build([
          scarredRow,
          { ...scarredRow, word: "marked", seq: 2, synonyms: ["scar-faced"] },
        ]),
      ),
    ).toContain("synonym-collision");
    expect(
      codes(
        await build([
          {
            word: "forest",
            facets: ["setting", "mood"],
            synonyms: ["forests"],
            status: "active",
            origin: "bundled",
            seq: 0,
          },
        ]),
      ),
    ).toContain("facet-locked");
    expect(
      codes(
        await build([
          {
            word: "human",
            facets: ["ancestry"],
            synonyms: [],
            status: "retired",
            origin: "bundled",
            seq: 0,
          },
        ]),
      ),
    ).toContain("rule-word-locked");
    expect(
      codes(
        await build([scarredRow], [guardTags({ featureCues: ["nonsense"] })]),
      ),
    ).toContain("tag-unknown");
    expect(
      codes(await build([scarredRow], [guardTags({ moodCues: ["scarred"] })])),
    ).toContain("tag-field");
    const loc = seedArtwork.find((a) => a.type === "location")!;
    expect(
      codes(
        await build(
          [scarredRow],
          [tagRow(loc.id, { ...loc, featureCues: ["scarred"] })],
        ),
      ),
    ).toContain("tag-field");
  });

  it("refuses retiring an ancestry word that is still tagged", async () => {
    const elf = bundled.entries.find((e) => e.word === "elf")!;
    expect(seedArtwork.some((a) => a.primaryCues.includes("elf"))).toBe(true);
    const result = await build([
      {
        word: "elf",
        facets: elf.facets,
        synonyms: elf.synonyms,
        status: "retired",
        origin: "bundled",
        seq: 0,
      },
    ]);
    expect(codes(result)).toContain("ancestry-in-use");
  });

  it("retires a non-ancestry word and drops it from tag overrides", async () => {
    const word = freeWord;
    const entry = bundled.entries.find((e) => e.word === word)!;
    const result = await build(
      [
        {
          word,
          facets: entry.facets,
          synonyms: entry.synonyms,
          status: "retired",
          origin: "bundled",
          seq: 0,
        },
      ],
      [guardTags()],
    );
    expect(codes(result)).toEqual([]);
    expect(result.document.retired).toContain(word);
    expect(JSON.stringify(result.document.assetTags[0])).not.toContain(
      `"${word}"`,
    );
  });

  it("renames: the old word becomes a synonym and old tags follow", async () => {
    const word = freeWord;
    const entry = bundled.entries.find((e) => e.word === word)!;
    const result = await build(
      [
        {
          word,
          facets: entry.facets,
          synonyms: entry.synonyms,
          status: "renamed",
          renamedTo: "new-name",
          origin: "bundled",
          seq: 0,
        },
      ],
      [guardTags()],
    );
    expect(codes(result)).toEqual([]);
    const renamed = result.document.entries.find((e) => e.word === "new-name")!;
    expect(renamed.synonyms).toContain(word);
    expect(
      result.document.assetTags[0] &&
        JSON.stringify(result.document.assetTags[0]),
    ).toContain("new-name");
    // Position is kept.
    expect(
      result.document.entries.findIndex((e) => e.word === "new-name"),
    ).toBe(bundled.entries.findIndex((e) => e.word === word));
  });

  it("unticking keep-as-synonym retires the old word", async () => {
    const word = freeWord;
    const entry = bundled.entries.find((e) => e.word === word)!;
    const result = await build([
      {
        word,
        facets: entry.facets,
        synonyms: entry.synonyms,
        status: "renamed",
        renamedTo: "new-name",
        keepOldAsSynonym: false,
        origin: "bundled",
        seq: 0,
      },
    ]);
    expect(result.document.retired).toContain(word);
    expect(
      result.document.entries.find((e) => e.word === "new-name")!.synonyms,
    ).not.toContain(word);
  });

  it("reports a stale override as a warning, not an error", async () => {
    const stale = { ...guardTags(), version: 99 };
    const result = await build([], [stale]);
    expect(result.issues.map((i) => i.code)).toEqual(["stale-override"]);
    expect(result.issues[0]!.severity).toBe("warning");
    expect(result.document.assetTags).toEqual([]);
  });

  it("reports an admin word that code later added as a conflict", async () => {
    const clash: ArtworkWordRow = {
      ...scarredRow,
      word: "forest",
      facets: ["mood"],
    };
    expect(codes(await build([clash]))).toContain("bundled-conflict");
  });

  it("is too large when the draft exceeds the limits", async () => {
    const many = Array.from({ length: 1001 }, (_, i): ArtworkWordRow => ({
      ...scarredRow,
      word: `w${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + (Math.floor(i / 26) % 26))}${String.fromCharCode(97 + Math.floor(i / 676))}`,
      synonyms: [],
      seq: i,
    }));
    expect(codes(await build(many))).toContain("too-large");
  });

  it("never carries reviewer names or times into the document", async () => {
    const audited = {
      ...scarredRow,
      updatedBy: "Ada Lovelace",
      updatedAt: "2026-01-01T00:00:00Z",
    };
    const { document } = await build(
      [audited as ArtworkWordRow],
      [
        {
          ...guardTags({ featureCues: ["scarred"] }),
          updatedBy: "Ada Lovelace",
        } as ArtworkTagRow,
      ],
    );
    expect(JSON.stringify(document)).not.toContain("Ada");
    expect(JSON.stringify(document)).not.toContain("2026");
  });

  it("counts how many assets use each word", () => {
    const usage = artworkWordUsage(seedArtwork, []);
    expect(usage.get("guard")).toBeGreaterThan(1);
    const moved = artworkWordUsage(seedArtwork, [
      guardTags({ primaryCues: ["merchant"] }),
    ]);
    expect(moved.get("guard")).toBe(usage.get("guard")! - 1);
  });
});

describe("release impact", () => {
  const demandRow = (
    knownCues: string[],
    vocabularyVersion: string | null,
    extra: Record<string, unknown> = {},
  ) => ({
    signature: "a".repeat(64),
    type: "npc",
    genre: "fantasy",
    knownCues,
    demographicCues: [],
    matchedAssetId: null,
    catalogueVersion: "b".repeat(64),
    matcherVersion: ARTWORK_MATCHER_VERSION,
    resolutionStatus: "no-match",
    outcome: "catalogue-gap",
    gap: "catalogue-gap",
    candidateQuality: "none",
    selectionSource: "none",
    selectedAssetType: null,
    displayStatus: "not-observed",
    observationCount: 5,
    lastSeenAt: "2026-01-01T00:00:00.000Z",
    ...(vocabularyVersion ? { vocabularyVersion } : {}),
    ...extra,
  });

  it("lists a demand subject whose candidate changes, most observed first", async () => {
    const to = compiled(await scarredRelease(["npc-fantasy-guard-03"]));
    const from = getBundledArtworkVocabulary();
    const rows = [
      demandRow(["guard", "scarred"], to.fingerprint),
      demandRow(["merchant"], null, {
        signature: "c".repeat(64),
        observationCount: 2,
      }),
    ];
    const impact = await compareArtworkReleaseImpact(
      rows,
      seedArtwork,
      from,
      to,
      new Map([[to.fingerprint, to]]),
    );
    expect(impact.changed).toHaveLength(1);
    expect(impact.changed[0]).toMatchObject({
      hits: 5,
      before: { candidateId: "npc-fantasy-guard-01" },
      after: { candidateId: "npc-fantasy-guard-03" },
    });
    expect(impact.unchanged).toBe(1);
  });

  it("gives an empty diff for an unchanged release", async () => {
    const same = getBundledArtworkVocabulary();
    const impact = await compareArtworkReleaseImpact(
      [demandRow(["guard"], null)],
      seedArtwork,
      same,
      same,
    );
    expect(impact).toEqual({ changed: [], retiredCues: [], unchanged: 1 });
  });

  it("lists a row that names a cue the new release retired, and does not score it", async () => {
    const { document } = await build([
      {
        word: unusedAncestry,
        facets: ["ancestry"],
        synonyms: [],
        status: "retired",
        origin: "bundled",
        seq: 0,
      },
    ]);
    const to = compiled(document);
    const impact = await compareArtworkReleaseImpact(
      [demandRow([unusedAncestry], null)],
      seedArtwork,
      getBundledArtworkVocabulary(),
      to,
    );
    expect(impact.retiredCues).toEqual([
      { signature: "a".repeat(64), cues: [unusedAncestry], hits: 5 },
    ]);
  });

  it("compares a hand-made test subject under two releases", async () => {
    const to = compiled(await scarredRelease(["npc-fantasy-guard-03"]));
    const subject = {
      type: "npc" as const,
      genre: "fantasy" as const,
      primaryCues: ["guard"],
      featureCues: ["scarred"],
    };
    const result = compareTestSubject(
      subject,
      seedArtwork,
      getBundledArtworkVocabulary(),
      to,
    );
    expect(result.before.candidateId).toBe("npc-fantasy-guard-01");
    expect(result.after.candidateId).toBe("npc-fantasy-guard-03");
  });

  it("keeps the catalogue version of the seed across both sides", async () => {
    const to = compiled(await scarredRelease());
    const plain = await readyArtworkCatalogue(seedArtwork);
    expect(plain.status).toBe("ready");
    expect(to.bundled).toBe(false);
  });
});
