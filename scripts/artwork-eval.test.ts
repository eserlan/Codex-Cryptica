import { describe, expect, it } from "bun:test";
import { seedArtwork } from "../packages/adventure-artwork-engine/src/catalogue/seed";
import { evaluateArtworkCorpus, evaluateArtworkFixture } from "./artwork-eval";
import { ARTWORK_EVALUATION_FIXTURES } from "./artwork-evaluation-fixtures";

function fixture(id: string) {
  const value = ARTWORK_EVALUATION_FIXTURES.find((item) => item.id === id);
  if (!value) throw new Error(`Missing fixture: ${id}`);
  return value;
}

function asset(id: string) {
  const value = seedArtwork.find((item) => item.id === id);
  if (!value) throw new Error(`Missing catalogue asset: ${id}`);
  return value;
}

describe("artwork evaluation corpus", () => {
  it("covers all five subjects, supported genres, negative presence and unknown theme without duplicate case IDs", () => {
    const ids = ARTWORK_EVALUATION_FIXTURES.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(
      new Set(ARTWORK_EVALUATION_FIXTURES.map((item) => item.subject)),
    ).toEqual(new Set(["npc", "location", "monster", "scene", "atmosphere"]));
    expect(
      new Set(ARTWORK_EVALUATION_FIXTURES.map((item) => item.expectedGenre)),
    ).toEqual(
      new Set([
        "fantasy",
        "science-fiction",
        "contemporary",
        "horror",
        "neutral",
        "unsupported",
        "unknown",
      ]),
    );
    expect(
      ARTWORK_EVALUATION_FIXTURES.some((item) => item.expected.count === 0),
    ).toBe(true);
    expect(
      ARTWORK_EVALUATION_FIXTURES.some(
        (item) => item.expected.forbidden.length > 0,
      ),
    ).toBe(true);
  });

  it("uses the actual catalogue matcher and observes a present, appropriate match", () => {
    const result = evaluateArtworkFixture(fixture("npc-elf-ranger"));
    expect(result).toMatchObject({
      detectedCount: 1,
      missingRequired: [],
      selected: "npc-fantasy-elf-ranger-01",
      reportedMatches: ["npc-fantasy-elf-ranger-01"],
      outcome: "suitable",
      selectionCorrect: true,
      coverage: "direct-asset-present",
      preClassificationPass: true,
    });
  });

  it("does not turn missed selections into successes on an empty catalogue", () => {
    const report = evaluateArtworkCorpus([fixture("npc-elf-ranger")], []);
    expect(report.results[0]).toMatchObject({
      detectedCount: 1,
      selected: null,
      outcome: "abstained",
      coverage: "no-labelled-direct-asset",
      selectionCorrect: false,
      preClassificationPass: false,
    });
    expect(report.overall.suitableSelectionRate).toEqual({
      numerator: 0,
      denominator: 0,
      rate: null,
    });
    expect(report.overall.selectionDecisionAccuracy).toEqual({
      numerator: 0,
      denominator: 1,
      rate: 0,
    });
  });

  it("never prints private image paths and distinguishes actual selection from diagnostic candidate", () => {
    const result = evaluateArtworkFixture(fixture("npc-vault-image"));
    expect(result.selected).toBe("vault");
    expect(result.coverage).toBe("not-applicable");
    expect(JSON.stringify(result)).not.toContain(
      "images/synthetic-portrait.webp",
    );
    expect(result.reportedMatches).toEqual(["vault"]);
    expect(result.diagnosticDisagreement).toBe(false);
  });

  it("counts repeated canonical facts as one correctly matched subject", () => {
    const result = evaluateArtworkFixture(fixture("npc-repeated-identity"));
    expect(result.detectedCount).toBe(1);
    expect(result.reportedMatches).toEqual([result.selected]);
    expect(result.preClassificationPass).toBe(true);
  });

  it("redacts a vault-backed scene fallback in both the effective and reported result", () => {
    const base = fixture("location-vault-image");
    const result = evaluateArtworkFixture(
      {
        ...base,
        subject: "scene",
        session: {
          ...base.session,
          visibleState: {
            situation: {
              id: "synthetic-situation",
              text: "An announcement begins inside the castle.",
              source: "provisional",
            },
          },
        },
        expected: { ...base.expected, suitable: [], fallbacks: ["vault"] },
      },
      [],
    );
    expect(result).toMatchObject({
      selected: "vault",
      reportedMatches: ["vault"],
      outcome: "fallback",
    });
    expect(JSON.stringify(result)).not.toContain(
      "images/synthetic-castle.webp",
    );
  });

  it.each([
    ["npc-orc-wizard", null],
    ["npc-female-dwarf-smith", null],
    ["location-forest-fog-dawn", "loc-fantasy-forest-02"],
    ["location-town-hall", null],
    ["location-fantasy-market", "loc-fantasy-market-01"],
    ["location-unknown-theme", null],
    ["atmosphere-neutral-fog", "atmo-neutral-fog-01"],
  ])("replays the real seed for %s", (id, selected) => {
    expect(evaluateArtworkFixture(fixture(id))).toMatchObject({
      selected,
      hardConflict: false,
      selectionCorrect: true,
      missingRequired: [],
      genreResolutionCorrect: true,
      diagnosticDisagreement: false,
    });
  });

  it("replays pirate theme against current genre mapping without substituting unreviewed art", () => {
    expect(
      evaluateArtworkFixture(fixture("location-unsupported-pirate")),
    ).toMatchObject({
      selected: null,
      hardConflict: false,
      selectionCorrect: true,
      missingRequired: [],
      resolvedGenre: "pirate",
      observedGap: "catalogue-gap",
      diagnosticDisagreement: false,
    });
  });

  it.each([
    ["npc-other-person-role", "npc-fantasy-worker-01"],
    ["npc-negated-ancestry", "npc-fantasy-guard-01"],
    ["npc-elf-ranger", "npc-fantasy-elf-ranger-01"],
  ])(
    "does not attribute unrelated or negated descriptors: %s",
    (id, selected) => {
      expect(evaluateArtworkFixture(fixture(id))).toMatchObject({
        selected,
        forbiddenDetected: [],
        hardConflict: false,
        preClassificationPass: true,
      });
    },
  );

  it("rejects an elf wizard even when it is the only catalogue candidate for an orc wizard", () => {
    expect(
      evaluateArtworkFixture(fixture("npc-orc-wizard"), [
        asset("npc-fantasy-elf-wizard-01"),
      ]),
    ).toMatchObject({
      selected: null,
      outcome: "abstained",
      hardConflict: false,
      selectionCorrect: true,
    });
  });

  it("cannot count a location fallback as a suitable scene or a rendered image", () => {
    const result = evaluateArtworkFixture(fixture("scene-town-fallback"), [
      asset("loc-fantasy-industrial-01"),
    ]);
    expect(result.selectionLayer).toBe("selector");
    expect(result.outcome).not.toBe("suitable");
    if (result.selected) {
      expect(result.outcome).toBe("fallback");
      expect(result.selectedType).toBe("location");
    }
  });

  it("counts actual absences and category errors instead of crediting abstention as detection", () => {
    const report = evaluateArtworkCorpus(
      [fixture("monster-wolf-prose"), fixture("npc-absent")],
      [],
    );
    const [wolf, absent] = report.results;
    expect(absent).toMatchObject({
      expectedCount: 0,
      detectedCount: 0,
      selected: null,
    });
    expect(report.overall.detectionRecall.numerator).toBe(
      wolf!.detectedCount > 0 ? 1 : 0,
    );
    expect(report.overall.detectionRecall.denominator).toBe(1);
    expect(report.overall.detectionPrecision.denominator).toBe(
      wolf!.detectedCount + wolf!.crossCategory,
    );
    expect(report.overall.subjectOmissions).toBe(
      1 - Math.min(wolf!.detectedCount, 1),
    );
  });

  it("scores explicitly labelled fallback and conflict independently of matcher policy", () => {
    const base = fixture("npc-elf-ranger");
    const chosen = asset("npc-fantasy-elf-ranger-01");
    const fallback = evaluateArtworkFixture(
      {
        ...base,
        expected: { ...base.expected, suitable: [], fallbacks: [chosen.id] },
      },
      [chosen],
    );
    expect(fallback).toMatchObject({
      outcome: "fallback",
      selectionCorrect: true,
      hardConflict: false,
    });
    const conflict = evaluateArtworkFixture(
      {
        ...base,
        expected: {
          ...base.expected,
          suitable: [],
          incompatibleIds: [chosen.id],
        },
      },
      [chosen],
    );
    expect(conflict).toMatchObject({
      outcome: "unsuitable",
      selectionCorrect: false,
      hardConflict: true,
    });
  });

  it("uses the actual gap classification and does not divide by zero for empty groups", () => {
    const report = evaluateArtworkCorpus([fixture("npc-name-only")]);
    expect(report.results[0]).toMatchObject({
      expectedGap: "detection-failure",
      observedGap: "detection-failure",
    });
    expect(report.overall.gapReasonAccuracy).toEqual({
      numerator: 1,
      denominator: 1,
      rate: 1,
    });
    expect(report.bySubject.monster!.detectionRecall.rate).toBeNull();
    const empty = evaluateArtworkCorpus([], []);
    expect(empty.overall.preClassificationPassRate.rate).toBeNull();
    expect(empty.results).toEqual([]);
  });

  it("repeats exactly and accounts for all labelled fixtures and current eligible assets", () => {
    const report = evaluateArtworkCorpus();
    expect(evaluateArtworkCorpus()).toEqual(report);
    expect(report.results).toHaveLength(ARTWORK_EVALUATION_FIXTURES.length);
    expect(report.inventory.total).toBe(
      seedArtwork.filter(
        (item) => !item.withdrawn && item.review.status === "approved",
      ).length,
    );
    expect(
      Object.values(report.inventory.bySubject).reduce(
        (sum, count) => sum + count,
        0,
      ),
    ).toBe(report.inventory.total);
    expect(
      Object.values(report.bySubject).reduce(
        (sum, item) => sum + item.fixtures,
        0,
      ),
    ).toBe(report.results.length);
    expect(
      Object.values(report.byGenre).reduce(
        (sum, item) => sum + item.fixtures,
        0,
      ),
    ).toBe(report.results.length);
  });
});

it.each([
  "monster-wolf-prose",
  "monster-giant-spider",
  "monster-ooze",
  "monster-canonical-dragon",
  "monster-skeleton",
])(
  "detects a present creature without reporting any NPC or inventing a catalogue match: %s",
  (id) => {
    const result = evaluateArtworkFixture(fixture(id));
    expect(result).toMatchObject({
      detectedCount: 1,
      crossCategory: 0,
      missingRequired: [],
      selected: null,
      preClassificationPass: true,
    });
  },
);

it("reports the catalogue gap for an open kebab-case role cue without substituting an ancestry-only portrait", () => {
  const result = evaluateArtworkFixture(fixture("npc-unmapped-smuggler"));
  expect(result).toMatchObject({
    selected: null,
    outcome: "abstained",
    selectionCorrect: true,
    observedGap: "catalogue-gap",
  });
});
