import { describe, expect, it } from "vitest";
import {
  generateAdventureLocal,
  selectAdventureForPlay,
} from "generator-engine";
import {
  areSoloStartSeedsEqual,
  buildSoloSurpriseSeed,
  createDefaultSoloStartDraft,
  resolveSoloCustomStart,
  SOLO_READY_CHARACTERS,
  SOLO_THEME_OPTIONS,
} from "./solo-adventure-start.js";

function seededRng(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

describe("solo-adventure-start (#6107)", () => {
  it("resolves named character + premise and optional rules without an entity editor", () => {
    const draft = {
      ...createDefaultSoloStartDraft(),
      characterName: "Mara Vale",
      characterNotes: "Knows every rope bridge.",
      premise: "Find the drowned watchtower bell before dawn.",
      themeId: "fantasy" as const,
      rulesId: "classic-d20" as const,
    };

    const resolved = resolveSoloCustomStart(draft);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.seed.title).toBe("Find the drowned watchtower bell before");
    expect(resolved.seed.playerCharacter).toMatchObject({
      kind: "provisional",
      name: "Mara Vale",
    });
    expect(resolved.seed.dicePresets).toEqual([
      { label: "d20 check", expression: "1d20" },
    ]);
    expect(resolved.seed.loadingPreview).toEqual({
      title: resolved.seed.title,
      characterName: "Mara Vale",
    });

    const retry = resolveSoloCustomStart(draft);
    expect(retry.ok && retry.seed.draftKey).toBe(resolved.seed.draftKey);
    expect(retry.ok && areSoloStartSeedsEqual(resolved.seed, retry.seed)).toBe(
      true,
    );
  });

  it("distinguishes seeds when premise past offset 64, notes, theme, or rules change", () => {
    const sharedPrefix =
      "A lantern flickers above the salt-stained harbor gate while fog rolls";
    const baseDraft = {
      ...createDefaultSoloStartDraft(),
      title: "Harbor Gate",
      characterName: "Mara Vale",
      characterNotes: "Knows every rope bridge.",
      premise: `${sharedPrefix} in from the eastern reefs.`,
      themeId: "fantasy" as const,
      rulesId: "story-first" as const,
    };
    const base = resolveSoloCustomStart(baseDraft);
    expect(base.ok).toBe(true);
    if (!base.ok) return;

    const variants = [
      { ...baseDraft, premise: `${sharedPrefix} out past the sunken beacon.` },
      { ...baseDraft, characterNotes: "Carries a forged harbor pass." },
      { ...baseDraft, themeId: "scifi" as const },
      { ...baseDraft, rulesId: "classic-d20" as const },
    ];
    for (const variantDraft of variants) {
      const variant = resolveSoloCustomStart(variantDraft);
      expect(variant.ok).toBe(true);
      if (!variant.ok) continue;
      expect(variant.seed.draftKey).not.toBe(base.seed.draftKey);
      expect(areSoloStartSeedsEqual(base.seed, variant.seed)).toBe(false);
    }
  });

  it("accepts a ready-made character preset and rejects blank character or premise", () => {
    const blank = resolveSoloCustomStart(createDefaultSoloStartDraft());
    expect(blank.ok).toBe(false);

    const noPremise = resolveSoloCustomStart({
      ...createDefaultSoloStartDraft(),
      characterPresetId: SOLO_READY_CHARACTERS[0]!.id,
    });
    expect(noPremise.ok).toBe(false);

    const withPreset = resolveSoloCustomStart({
      ...createDefaultSoloStartDraft(),
      characterPresetId: SOLO_READY_CHARACTERS[1]!.id,
      premise: "Track the forged harbor manifest.",
      rulesId: "powered-2d6",
    });
    expect(withPreset.ok).toBe(true);
    if (!withPreset.ok) return;
    expect(withPreset.seed.playerCharacter.name).toBe("Kaelen Ward");
    expect(withPreset.seed.dicePresets).toEqual([
      { label: "2d6 roll", expression: "2d6" },
    ]);
  });

  it("keeps GM-only truth, threats, and cast out of Surprise me previews and premises across all themes", () => {
    for (const theme of SOLO_THEME_OPTIONS) {
      let seq = 0;
      const seed = buildSoloSurpriseSeed({
        themeId: theme.id,
        rng: seededRng(42),
        idGenerator: () => `adv-${++seq}`,
      });
      const baseline = selectAdventureForPlay(
        generateAdventureLocal(
          { themeId: theme.id, genre: theme.genre },
          seededRng(42),
        ),
        undefined,
        "adv-1",
      );

      expect(seed.scenarioSeed?.gmOnly.truth).toBeTruthy();
      expect(seed.scenarioSeed?.gmOnly.ifInvestigated).toBeTruthy();
      const playerFacing = JSON.stringify({
        title: seed.title,
        premise: seed.premise,
        loadingPreview: seed.loadingPreview,
      });
      expect(playerFacing).not.toContain(baseline.gmOnly.truth);
      expect(playerFacing).not.toContain(baseline.gmOnly.ifInvestigated);
      for (const actor of baseline.gmOnly.npcsAndFactions) {
        if (actor.length >= 6 && !seed.premise.includes(actor)) {
          expect(playerFacing).not.toContain(actor);
        }
      }
    }
  });
});
