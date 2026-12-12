import { describe, expect, it } from "bun:test";
import {
  rankUnmetDemand,
  type PriorityObservation,
} from "../src/demand-priority";

// Reviewed fixture vocabulary: these rows stand for eligible evaluated subjects.
function obs(
  changes: Partial<PriorityObservation> &
    Pick<PriorityObservation, "cues" | "quality" | "observations">,
): PriorityObservation {
  return {
    type: "npc",
    requestedGenre: "fantasy",
    genre: "fantasy",
    matchedGenre: null,
    signalKind: "generated",
    ...changes,
  };
}
const dwarfSmiths = obs({
  cues: ["dwarf", "smith"],
  quality: "missing",
  observations: 40,
});
const cyberBartenders = obs({
  requestedGenre: "cyberpunk",
  genre: "science-fiction",
  matchedGenre: "science-fiction",
  cues: ["innkeeper"],
  quality: "partial",
  observations: 60,
});
const westernSheriffs = obs({
  requestedGenre: "western",
  genre: "contemporary",
  cues: ["sheriff"],
  quality: "missing",
  observations: 25,
});
const taverns = obs({
  type: "location",
  matchedGenre: "fantasy",
  cues: ["tavern"],
  quality: "exact",
  observations: 300,
});
const generatorOnly = [dwarfSmiths, cyberBartenders, westernSheriffs, taverns];

const scores = (ranking: ReturnType<typeof rankUnmetDemand>) =>
  Object.fromEntries(ranking.opportunities.map((o) => [o.key, o.score]));

describe("unmet demand ranking", () => {
  it("ranks generator-only fixtures by observations × weight × deficiency", () => {
    const ranking = rankUnmetDemand(generatorOnly);
    expect(ranking.top.map((o) => [o.key, o.score])).toEqual([
      ["npc:fantasy:dwarf+smith", 40],
      ["npc:cyberpunk:innkeeper", 30],
      ["npc:western:sheriff", 25],
    ]);
    // Exact matches score zero and leave the queue, but keep their counts.
    expect(ranking.covered).toMatchObject([
      {
        key: "location:fantasy:tavern",
        score: 0,
        observations: { total: 300 },
      },
    ]);
    expect(ranking.totals.observations.total).toBe(425);
    expect(ranking.totals.unmetObservations).toBe(125);
    // Raw view puts the 60 partial bartenders first.
    expect(ranking.rawTop[0]!.key).toBe("npc:cyberpunk:innkeeper");
  });

  it("scores fallbacks and Adventure encounters and adds origins without double counting", () => {
    const fallbacks = obs({
      cues: ["guard"],
      quality: "fallback",
      observations: 4,
    });
    const encounters = obs({
      cues: ["guard"],
      quality: "partial",
      observations: 2,
      signalKind: "encountered",
    });
    expect(scores(rankUnmetDemand([fallbacks]))["npc:fantasy:guard"]).toBe(3);
    expect(scores(rankUnmetDemand([encounters]))["npc:fantasy:guard"]).toBe(3);
    const combined = rankUnmetDemand([fallbacks, encounters]);
    expect(combined.top[0]).toMatchObject({
      key: "npc:fantasy:guard",
      score: 6,
      observations: { generated: 4, encountered: 2, total: 6 },
      weighted: { generated: 3, encountered: 3, total: 6 },
    });
    expect(combined.views.generated[0]!.score).toBe(3);
    expect(combined.views.encountered[0]!.score).toBe(3);
  });

  it("changes scores but never raw totals when weights change", () => {
    const rows = [
      ...generatorOnly,
      obs({
        cues: ["guard"],
        quality: "missing",
        observations: 2,
        signalKind: "encountered",
      }),
    ];
    const base = rankUnmetDemand(rows);
    const heavier = rankUnmetDemand(rows, {
      weights: { encountered: 10 },
      deficiency: { partial: 0.25 },
    });
    expect(heavier.totals.observations).toEqual(base.totals.observations);
    expect(heavier.totals.unmetObservations).toBe(
      base.totals.unmetObservations,
    );
    expect(scores(heavier)["npc:fantasy:guard"]).toBe(20);
    expect(scores(heavier)["npc:cyberpunk:innkeeper"]).toBe(15);
    expect(heavier.deficiency.exact).toBe(0);
  });

  it("removes an opportunity once the current catalogue matches it exactly", () => {
    const covered = rankUnmetDemand([{ ...dwarfSmiths, quality: "exact" }]);
    expect(covered.opportunities).toEqual([]);
    expect(covered.covered[0]).toMatchObject({
      key: "npc:fantasy:dwarf+smith",
      observations: { total: 40 },
      requestedGenre: "fantasy",
    });
  });

  it("makes the influence of bulk generator volume and weights visible", () => {
    const bulk = obs({ cues: ["guard"], quality: "missing", observations: 90 });
    const play = obs({
      cues: ["priest"],
      quality: "missing",
      observations: 10,
      signalKind: "encountered",
    });
    const ranking = rankUnmetDemand([bulk, play]);
    expect(ranking.influence).toMatchObject({
      generatedShare: 0.75,
      encounteredShare: 0.25,
      largestOpportunityKey: "npc:fantasy:guard",
      largestOpportunityShare: 0.75,
    });
    const equal = ranking.sensitivity.find((s) => s.label.startsWith("Equal"))!;
    expect(equal.top).toEqual(["npc:fantasy:guard", "npc:fantasy:priest"]);
    const heavy = rankUnmetDemand([bulk, play], { limit: 1 }).sensitivity.find(
      (s) => s.label === "Encounters 5×",
    )!;
    expect(heavy.top).toEqual(["npc:fantasy:guard"]);
    expect(
      rankUnmetDemand([bulk, { ...play, observations: 30 }], {
        limit: 1,
      }).sensitivity.find((s) => s.label === "Encounters 5×")!.entered,
    ).toEqual(["npc:fantasy:priest"]);
  });

  it("rejects invalid weights, factors, limits and counts", () => {
    expect(() => rankUnmetDemand([], { weights: { generated: -1 } })).toThrow();
    expect(() =>
      rankUnmetDemand([], { weights: { encountered: Number.NaN } }),
    ).toThrow();
    expect(() =>
      rankUnmetDemand([], { deficiency: { missing: 1.5 } }),
    ).toThrow();
    expect(() => rankUnmetDemand([], { limit: 0 })).toThrow();
    expect(() =>
      rankUnmetDemand([{ ...dwarfSmiths, observations: 0 }]),
    ).toThrow();
    expect(rankUnmetDemand([]).influence.generatedShare).toBeNull();
  });

  it("keeps unmet subjects out of covered when a weight or factor is zero", () => {
    const encounters = obs({
      cues: ["guard"],
      quality: "missing",
      observations: 2,
      signalKind: "encountered",
    });
    const noEncounters = rankUnmetDemand([dwarfSmiths, encounters], {
      weights: { encountered: 0 },
    });
    expect(noEncounters.top.map((o) => o.key)).toEqual([
      "npc:fantasy:dwarf+smith",
    ]);
    expect(noEncounters.rawTop.map((o) => o.key)).toEqual([
      "npc:fantasy:dwarf+smith",
      "npc:fantasy:guard",
    ]);
    expect(noEncounters.covered).toEqual([]);
    expect(noEncounters.totals.unmetObservations).toBe(42);

    const noPartial = rankUnmetDemand(generatorOnly, {
      deficiency: { partial: 0 },
    });
    expect(noPartial.opportunities.map((o) => o.key)).not.toContain(
      "npc:cyberpunk:innkeeper",
    );
    expect(noPartial.rawTop[0]!.key).toBe("npc:cyberpunk:innkeeper");
    expect(noPartial.covered.map((o) => o.key)).toEqual([
      "location:fantasy:tavern",
    ]);
  });
});
