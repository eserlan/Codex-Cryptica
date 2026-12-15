import { describe, expect, it } from "bun:test";
import {
  HALF_ELF_ROGUE_BATCH_PROPOSAL,
  MATCHED_CORPUS,
  gradePromptRecord,
  runOfflineDryRun,
  summarizeCondition,
} from "./artwork-prompt-ab";

describe("artwork-prompt-ab offline harness (#5975)", () => {
  it("runs deterministic offline dry-run over the 24-sample matched corpus and 10-run half-elf batch", () => {
    expect(MATCHED_CORPUS).toHaveLength(24);
    const first = runOfflineDryRun();
    const second = runOfflineDryRun();
    expect(first).toEqual(second);

    expect(first.matchedBaseline.count).toBe(24);
    expect(first.batchBaseline.count).toBe(10);
    expect(first.matchedBaseline.promptLength.min).toBeGreaterThan(80);
    expect(first.matchedBaseline.fallbackRate).toBe(0);
    expect(HALF_ELF_ROGUE_BATCH_PROPOSAL.archetype).toBe("half-elf+rogue");
  });

  it("grades v3 prompts, excludes locked motifs from avoidable repetition, and detects identity collisions", () => {
    const map = new Map(MATCHED_CORPUS.map((s) => [s.id, s]));
    const pirate = MATCHED_CORPUS.find(
      (s) => s.id === "half-elf-rogue-pirate-cord",
    )!;
    const scarredSolo = MATCHED_CORPUS.find(
      (s) => s.id === "cyberpunk-solo-scarred",
    )!;

    const validPirate = gradePromptRecord(
      pirate,
      "v3-with-context",
      "Painterly tabletop RPG character illustration, vertical 3:4 portrait: An adult female half-elf rogue in her forties, lean wiry build, subtly pointed ears, dark brown wavy hair under a salt-stained cap, ordinary unmarked tan skin, wearing a weathered coat cinched with a knotted cord sash and a curved cutlass at her hip, waist-up framing, glancing back over one shoulder, soft overcast daylight. Cohesive pirate palette. No text, watermarks, borders or UI.",
      {
        apparentAge: "early forties",
        physique: "lean, wiry build",
        presentation: "female",
        faceMorphology: "sharp cheekbones, grey eyes",
        hairAndGrooming: "wavy dark-brown hair beneath a cap",
        complexionAndMarks: "ordinary unmarked tan skin",
        attireAndAccessories:
          "weathered coat with knotted cord sash and cutlass",
        speciesTraits: "subtly pointed half-elf ears",
      },
      {
        repaired: false,
        fallback: false,
        modelKey: "luna-fast",
        promptTokens: 300,
        completionTokens: 150,
        latencyMs: 650,
      },
    );
    expect(validPirate.validEnrichment).toBe(true);
    expect(validPirate.rawTokenDumps).toBe(0);
    expect(validPirate.punctuationArtefacts).toBe(0);

    // Locked "scarred" on cyberpunk-solo-scarred should NOT increment nonLockedMotifCounts.scarOrMark
    const lockedScarRecord = gradePromptRecord(
      scarredSolo,
      "v3-with-context",
      "Painterly tabletop RPG character illustration, vertical 3:4 portrait: An adult male solo in his late thirties, broad-shouldered build, cybernetic cheek plating and a jagged facial scar, cropped black hair, armoured vest, three-quarter framing, eye-level angle, crisp neon rim lighting. Cohesive cyberpunk palette. No text, watermarks, borders or UI.",
      {
        apparentAge: "late thirties",
        physique: "broad-shouldered build",
        presentation: "male",
        faceMorphology: "square jaw, steel eyes",
        hairAndGrooming: "cropped black hair",
        complexionAndMarks: "pale scarred skin",
        attireAndAccessories: "armoured tactical vest",
      },
      {
        repaired: false,
        fallback: false,
        modelKey: "luna-fast",
        promptTokens: 300,
        completionTokens: 150,
        latencyMs: 700,
      },
    );

    const summary = summarizeCondition(
      "v3-with-context",
      [validPirate, lockedScarRecord],
      map,
    );
    expect(summary.enrichmentValidRate).toBe(1);
    expect(summary.nonLockedMotifCounts.scarOrMark).toBe(0);
    expect(summary.estimatedUsd).toBeGreaterThan(0);
  });
});
