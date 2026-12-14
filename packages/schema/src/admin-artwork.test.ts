import { describe, expect, it } from "vitest";
import {
  ARTWORK_ID_PATTERN,
  ArtworkGenerateRequestSchema,
  ArtworkIdentityRequestSchema,
  CurationReviewsSchema,
  NpcIdentityCandidateSchema,
  artworkOrientationForId,
  normalizeAdminActor,
} from "./admin-artwork";
import {
  assemblePortraitFromClauses,
  buildNpcSubjectText,
} from "./npc-portrait-identity";

describe("admin artwork contract", () => {
  it("accepts review maps keyed by proposal key", () => {
    expect(
      CurationReviewsSchema.parse({
        "npc:fantasy:official:human+official": "approved",
      }),
    ).toEqual({ "npc:fantasy:official:human+official": "approved" });
    expect(
      CurationReviewsSchema.safeParse({ "Bad Key": "approved" }).success,
    ).toBe(false);
    expect(CurationReviewsSchema.safeParse({ key: "maybe" }).success).toBe(
      false,
    );
  });

  it("checks catalogue ids and their orientation", () => {
    expect(ARTWORK_ID_PATTERN.test("loc-fantasy-castle-02")).toBe(true);
    expect(ARTWORK_ID_PATTERN.test("loc-fantasy-castle")).toBe(false);
    expect(ARTWORK_ID_PATTERN.test("portrait-fantasy-castle-02")).toBe(false);
    expect(artworkOrientationForId("npc-fantasy-smith-01")).toBe("portrait");
    expect(artworkOrientationForId("monster-fantasy-wolf-01")).toBe("portrait");
    expect(artworkOrientationForId("atmo-fantasy-fog-01")).toBe("landscape");
  });

  it("bounds generation requests", () => {
    const valid = {
      prompt: " p ",
      orientation: "portrait",
      quality: "high",
      proposalKey: "k",
    };
    expect(ArtworkGenerateRequestSchema.parse(valid).prompt).toBe("p");
    expect(
      ArtworkGenerateRequestSchema.parse({ ...valid, reviewer: "Mira Voss" })
        .reviewer,
    ).toBe("Mira Voss");
    for (const bad of [
      { ...valid, prompt: "x".repeat(4001) },
      { ...valid, orientation: "square" },
      { ...valid, quality: "low" },
      { ...valid, reviewer: "x".repeat(201) },
      { ...valid, extra: true },
    ]) {
      expect(ArtworkGenerateRequestSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("normalizes and bounds operator actor strings", () => {
    expect(normalizeAdminActor(undefined, "", "   ")).toBeUndefined();
    expect(normalizeAdminActor("  Mira\t\nVoss  ")).toBe("Mira Voss");
    expect(normalizeAdminActor(`Mira ${"x".repeat(80)}`)).toHaveLength(64);
    expect(normalizeAdminActor(null, "Fallback")).toBe("Fallback");
  });

  it("validates NPC identity requests and optional generate identity payloads", () => {
    const candidate = {
      proposal: {
        key: "npc:fantasy:smith:smith:female",
        genre: "fantasy",
        archetype: "smith",
        requiredPrimary: ["smith"],
        requiredDemographic: ["female"],
        optionalCues: ["bearded"],
      },
      composition: {
        pose: "side-tinkering",
        framing: "three-quarter",
        cameraAngle: "low-angle",
        expression: "focused-calm",
        age: "middle-aged",
        physique: "broad-stocky",
        genderPresentation: "female",
        lightingMood: "warm-ambient",
      },
    };
    expect(NpcIdentityCandidateSchema.parse(candidate)).toEqual(candidate);
    expect(
      ArtworkIdentityRequestSchema.parse({
        ...candidate,
        previousIdentitySummary: "  square jaw; chestnut braid  ",
        reviewer: "Mira Voss",
      }).previousIdentitySummary,
    ).toBe("square jaw; chestnut braid");

    expect(
      ArtworkIdentityRequestSchema.safeParse({
        ...candidate,
        proposal: { ...candidate.proposal, extraField: "vault-secret" },
      }).success,
    ).toBe(false);

    const withVisualIdentity = {
      prompt: "Painterly tabletop RPG character illustration...",
      orientation: "portrait" as const,
      quality: "high" as const,
      proposalKey: "npc:fantasy:smith:smith:female",
      npcCandidate: candidate,
      visualIdentity: {
        apparentAge: "late forties",
        physique: "broad-shouldered, sturdy frame",
        presentation: "female",
        faceMorphology: "square jaw, hazel eyes",
        hairAndGrooming: "chestnut braid",
        complexionAndMarks: "soot-smudged skin",
        attireAndAccessories: "waxed leather apron",
      },
      visualIdentityMeta: {
        schemaVersion: 1 as const,
        promptVersion: 1 as const,
        source: "llm" as const,
        model: "luna-fast",
      },
    };
    expect(
      ArtworkGenerateRequestSchema.parse(withVisualIdentity).visualIdentityMeta
        ?.source,
    ).toBe("llm");

    const withClauses = {
      ...candidate,
      clauses: {
        pose: "side angle working at an anvil",
        framing: "three-quarter waist-up framing",
        cameraAngle: "low camera angle",
        expression: "focused calm expression",
        lightingMood: null,
      },
    };
    expect(NpcIdentityCandidateSchema.parse(withClauses).clauses?.pose).toBe(
      "side angle working at an anvil",
    );
    expect(
      assemblePortraitFromClauses(
        candidate.proposal,
        buildNpcSubjectText(candidate.proposal),
        withVisualIdentity.visualIdentity,
        withClauses.clauses,
      ),
    ).toContain("side angle working at an anvil");
    expect(
      assemblePortraitFromClauses(
        candidate.proposal,
        buildNpcSubjectText(candidate.proposal),
        withVisualIdentity.visualIdentity,
        null,
      ),
    ).toContain("Consistent scene lighting, cohesive fantasy palette.");
  });
});
