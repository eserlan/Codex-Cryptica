import { describe, expect, it } from "vitest";
import {
  classifyArtworkOutcome,
  type ArtworkOutcomeInput,
} from "../src/artwork-outcomes";
import { matchArtworkWithEvidence } from "../src/matching";
import { seedArtwork } from "../src/catalogue/seed";

const base: ArtworkOutcomeInput = {
  type: "npc",
  genre: "fantasy",
  primaryCues: ["orc", "wizard"],
  unmapped: false,
  reason: "no-match",
  candidateEvidence: null,
  selection: { source: "none" },
};

describe("artwork outcome classification", () => {
  it("does not count an incompatible orc wizard portrait as success", () => {
    const elf = matchArtworkWithEvidence(seedArtwork, {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["elf", "wizard"],
    });
    expect(elf).not.toBeNull();
    expect(
      matchArtworkWithEvidence([elf!.asset], {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["orc", "wizard"],
      }),
    ).toBeNull();
    expect(classifyArtworkOutcome(base).outcome).toBe("catalogue-gap");
    expect(
      classifyArtworkOutcome({
        ...base,
        selection: { source: "catalogue", assetType: "npc", evidence: null },
      }).outcome,
    ).toBe("fallback");
  });

  it("classifies a missing scene with location fallback and a suitable scene separately", () => {
    const scene = { ...base, type: "scene" as const, primaryCues: ["camp"] };
    expect(
      classifyArtworkOutcome({
        ...scene,
        selection: {
          source: "catalogue",
          assetType: "location",
          evidence: null,
        },
      }).outcome,
    ).toBe("fallback");
    const candidate = matchArtworkWithEvidence(seedArtwork, {
      type: "scene",
      genre: "fantasy",
      primaryCues: ["camp"],
      settingCues: ["forest", "wilderness", "exterior"],
      moodCues: ["hopeful"],
      timeCues: ["night", "firelit"],
    })!;
    const exact = classifyArtworkOutcome({
      ...scene,
      candidateEvidence: candidate.evidence,
      reason: "catalogue",
      selection: {
        source: "catalogue",
        assetType: "scene",
        evidence: candidate.evidence,
      },
    });
    expect(exact).toMatchObject({
      outcome: "exact",
      candidateQuality: "exact",
      displayStatus: "not-observed",
    });
    const partial = {
      ...candidate.evidence,
      coverage: "partial" as const,
      missingMood: ["ominous"],
    };
    expect(
      classifyArtworkOutcome({
        ...scene,
        candidateEvidence: partial,
        selection: {
          source: "catalogue",
          assetType: "scene",
          evidence: partial,
        },
      }),
    ).toMatchObject({
      outcome: "partial",
      coverage: { optionalMissing: ["ominous"] },
    });
    const missing = { ...partial, missingPrimary: ["town-hall"] };
    expect(
      classifyArtworkOutcome({
        ...scene,
        selection: {
          source: "catalogue",
          assetType: "scene",
          evidence: missing,
        },
      }).outcome,
    ).toBe("fallback");
  });

  it.each([
    [{ primaryCues: [], unmapped: true }, "vocabulary-gap"],
    [{ primaryCues: [], unmapped: false }, "detection-failure"],
    [{ unmapped: true }, "catalogue-gap"],
    [
      { type: "monster", primaryCues: ["creature"], unmapped: true },
      "vocabulary-gap",
    ],
    [
      { type: "monster", primaryCues: ["creature"], unmapped: false },
      "detection-failure",
    ],
    [{ genre: "unknown" }, "unavailable"],
    [{ catalogueStatus: "loading" }, "unavailable"],
    [{ reason: "dismissed" }, "dismissed"],
    [{ reason: "disabled" }, "disabled"],
    [{ reason: "saved-asset-unavailable" }, "unavailable"],
    [{ reason: "vault-image", selection: { source: "private" } }, "private"],
    [
      {
        reason: "saved-override",
        selection: {
          source: "override",
          assetType: "location",
          evidence: null,
        },
      },
      "saved-override",
    ],
  ] as const)("distinguishes %j from artwork demand", (override, expected) => {
    expect(classifyArtworkOutcome({ ...base, ...override }).outcome).toBe(
      expected,
    );
  });

  it("keeps a failed load separate from semantic suitability", () => {
    const match = matchArtworkWithEvidence(seedArtwork, {
      type: "location",
      genre: "fantasy",
      primaryCues: ["forest"],
    })!;
    const result = classifyArtworkOutcome({
      ...base,
      type: "location",
      primaryCues: ["forest"],
      candidateEvidence: match.evidence,
      selection: {
        source: "catalogue",
        assetType: "location",
        evidence: match.evidence,
      },
      displayStatus: "failed",
    });
    expect(result).toMatchObject({ outcome: "exact", displayStatus: "failed" });
  });

  it("treats missing monster preferred traits as partial (optional-missing) rather than fallback, and recognises specific creature families & open anchors (#6002)", () => {
    const partialMonster = classifyArtworkOutcome({
      ...base,
      type: "monster",
      primaryCues: ["chimera", "three-heads-total"],
      selection: {
        source: "catalogue",
        assetType: "monster",
        evidence: {
          score: 30,
          genre: "exact",
          coverage: "partial",
          matchedPrimary: ["chimera", "three-heads-total"],
          missingPrimary: [],
          additionalPrimary: [],
          matchedPreferred: [],
          missingPreferred: ["tawny-fur", "heat-shimmer"],
          matchedSetting: [],
          missingSetting: ["desert"],
          matchedMood: [],
          missingMood: [],
          matchedTime: [],
          missingTime: [],
          matchedDemographic: [],
          missingDemographic: [],
          matchedFeature: [],
          matchedVisualIdentity: [],
          missingVisualIdentity: [],
          matchedCulturalContext: [],
          missingCulturalContext: [],
          identityCoverage: "not-requested",
        },
      },
    });
    expect(partialMonster).toMatchObject({
      outcome: "partial",
      reason: "optional-missing",
      gap: "none",
      candidateQuality: "none",
    });

    expect(
      classifyArtworkOutcome({
        ...base,
        type: "monster",
        primaryCues: ["basilisk"],
        unmapped: false,
        selection: { source: "none" },
      }).outcome,
    ).toBe("catalogue-gap");

    expect(
      classifyArtworkOutcome({
        ...base,
        type: "monster",
        primaryCues: ["chimera"],
        unmapped: false,
        selection: { source: "none" },
      }).outcome,
    ).toBe("catalogue-gap");
  });

  it("downgrades role-only NPC matches on non-human portraits and guards synthetic complete evidence", () => {
    const baseNpc = seedArtwork.find((a) => a.type === "npc")!;
    const orcNobleAsset = {
      ...structuredClone(baseNpc),
      id: "npc-fantasy-noble-official-orc-01",
      genres: ["fantasy" as const],
      primaryCues: ["noble", "official", "orc"],
      demographicCues: ["female", "adult"],
      featureCues: [],
      settingCues: [],
      moodCues: [],
      timeCues: [],
    };

    const match = matchArtworkWithEvidence([orcNobleAsset], {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["noble"],
      demographicCues: ["female", "adult"],
    });
    expect(match).not.toBeNull();
    expect(match!.evidence.coverage).toBe("partial");
    expect(match!.evidence.additionalPrimary).toContain("orc");

    const assessed = classifyArtworkOutcome({
      ...base,
      type: "npc",
      genre: "fantasy",
      primaryCues: ["noble"],
      candidateEvidence: match!.evidence,
      selection: {
        source: "catalogue",
        assetType: "npc",
        evidence: match!.evidence,
      },
    });
    expect(assessed).toMatchObject({
      outcome: "partial",
      reason: "optional-missing",
      gap: "none",
    });

    // Defensive guard: synthetic evidence claiming coverage: "complete" with unrequested non-human ancestry
    const syntheticCompleteEvidence = {
      ...match!.evidence,
      coverage: "complete" as const,
      additionalPrimary: ["orc"],
    };
    expect(
      classifyArtworkOutcome({
        ...base,
        type: "npc",
        genre: "fantasy",
        primaryCues: ["noble"],
        candidateEvidence: syntheticCompleteEvidence,
        selection: {
          source: "catalogue",
          assetType: "npc",
          evidence: syntheticCompleteEvidence,
        },
      }),
    ).toMatchObject({
      outcome: "partial",
      reason: "optional-missing",
    });

    // Non-NPC types are not downgraded by the NPC ancestry guard on synthetic complete evidence
    expect(
      classifyArtworkOutcome({
        ...base,
        type: "location",
        genre: "fantasy",
        primaryCues: ["noble"],
        selection: {
          source: "catalogue",
          assetType: "location",
          evidence: syntheticCompleteEvidence,
        },
      }).outcome,
    ).toBe("exact");
  });
});
