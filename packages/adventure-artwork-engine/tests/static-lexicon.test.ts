import { describe, expect, it } from "vitest";
import { seedArtwork } from "../src/catalogue/seed";
import { CREATURE_ALIASES } from "../src/creature-lexicon";
import {
  isArtworkCue,
  isKnownArtworkCue,
  isNpcDemographicCue,
  isNpcPersonCue,
  isTimeCue,
  lookupArtworkAlias,
  normalizeArtworkCue,
  normalizeArtworkCues,
  normalizeKnownArtworkCue,
  parseArtworkAliases,
  resolveArtworkSynonym,
} from "../src/cues";
import { sanitizePublicGeneratorCues } from "../src/public-generator-cues";
import { extractVisualCueTokens } from "../src/visual-cues";
import { matchArtworkWithEvidence } from "../src/matching";
import {
  ANCESTRY_CUES,
  ARTWORK_ALIASES,
  KNOWN_ARTWORK_CUES,
  KNOWN_ROLE_CUES,
  LIGHTING_CUES,
  NON_CUE_META_LABELS,
  SETTING_CUES,
} from "../src/static-lexicon";

describe("static-lexicon & open kebab-case cues (#5977)", () => {
  it("resolves static aliases and generator option mappings to canonical cues", () => {
    expect(normalizeArtworkCue("innkeeper")).toBe("innkeeper");
    expect(normalizeArtworkCue("Tavern Keeper")).toBe("innkeeper");
    expect(normalizeArtworkCue("Blacksmith")).toBe("smith");
    expect(normalizeArtworkCue("half elf")).toBe("half-elf");
    expect(normalizeArtworkCue("Dragonborn")).toBe("dragonborn");
    expect(normalizeArtworkCue("Tavern / Inn")).toBe("tavern");
    expect(normalizeArtworkCue("General Store / Market")).toBe("market");
    expect(ARTWORK_ALIASES.get("blacksmith")).toBe("smith");
    expect(normalizeArtworkCue("Farmer")).toBe("farmer");
    expect(ANCESTRY_CUES.has("tiefling")).toBe(true);
    expect(KNOWN_ROLE_CUES.has("smuggler")).toBe(false);
    expect(SETTING_CUES.has("tavern")).toBe(true);
    expect(KNOWN_ARTWORK_CUES.size).toBeGreaterThan(80);
  });

  it("accepts open kebab-case tags via normalizeArtworkCue while rejecting NON_CUE_META_LABELS and non-kebab input", () => {
    expect(normalizeArtworkCue("Smuggler")).toBe("smuggler");
    expect(normalizeArtworkCue("Farmer")).toBe("farmer");
    expect(normalizeArtworkCue("cybernetic-arm")).toBe("cybernetic-arm");
    expect(normalizeArtworkCue("void-stalker")).toBe("void-stalker");
    expect(isArtworkCue("cybernetic-arm")).toBe(true);
    expect(isArtworkCue("Not Valid")).toBe(false);
    expect(normalizeArtworkCue("table-card")).toBeUndefined();
    expect(normalizeArtworkCue("Not Valid!")).toBeUndefined();
    expect(normalizeArtworkCue("old road")).toBe("old-road");
    for (const meta of NON_CUE_META_LABELS) {
      expect(normalizeArtworkCue(meta)).toBeUndefined();
      expect(isKnownArtworkCue(meta)).toBe(false);
    }
  });

  it("keeps normalizeKnownArtworkCue strict so free-text/noise never matches unknown words", () => {
    expect(normalizeKnownArtworkCue("guard")).toBe("guard");
    expect(normalizeKnownArtworkCue("Blacksmith")).toBe("smith");
    expect(normalizeKnownArtworkCue("smuggler")).toBeUndefined();
    expect(normalizeKnownArtworkCue("apolonia")).toBeUndefined();
    expect(isKnownArtworkCue("table-card")).toBe(false);
  });

  it("returns null (missing) instead of falsely matching a worker when an open role cue is requested", () => {
    const match = matchArtworkWithEvidence(seedArtwork, {
      type: "npc",
      genre: "fantasy",
      primaryCues: ["human", "farmer"],
    });
    expect(match).toBeNull();
  });

  it("layers runtime aliases above ARTWORK_ALIASES with single-hop and meta-label safety (#5991)", () => {
    const runtime = {
      warrior: "fighter",
      blacksmith: "armourer",
      "town-watchman": "guard",
      "meta-bad": "table-card",
      hop1: "hop2",
      hop2: "guard",
    };
    const runtimeMap = new Map(Object.entries(runtime));

    expect(lookupArtworkAlias("Warrior", runtime)).toBe("fighter");
    expect(lookupArtworkAlias("Town Watchman", runtimeMap)).toBe("guard");
    expect(resolveArtworkSynonym("Blacksmith", runtime)).toBe("armourer");
    expect(normalizeArtworkCue("Warrior", runtime)).toBe("fighter");
    expect(normalizeArtworkCue("Town Watchman", runtimeMap)).toBe("guard");
    expect(normalizeKnownArtworkCue("Warrior", runtime)).toBe("fighter");
    // Runtime alias overrides static ARTWORK_ALIASES ("blacksmith" -> "smith")
    expect(normalizeArtworkCue("Blacksmith", runtime)).toBe("armourer");
    // Meta-label targets are rejected safely
    expect(normalizeArtworkCue("meta-bad", runtime)).toBeUndefined();
    // Single-hop lookup does not recursively follow hop1 -> hop2 -> guard
    expect(normalizeArtworkCue("hop1", runtime)).toBe("hop2");
    expect(
      normalizeArtworkCues(["warrior", "hop1", "meta-bad"], 24, runtime),
    ).toEqual(["fighter", "hop2"]);

    expect(
      parseArtworkAliases({
        z: "guard",
        warrior: "fighter",
        self: "self",
        meta: "fantasy",
        badKey: "guard",
      }),
    ).toEqual({ warrior: "fighter" });
  });

  it("normalizes hyphenated and space-separated *-lit lighting aliases while keeping neon-lit hyphenated", () => {
    const cases: Array<[string, string]> = [
      ["lantern-lit", "lanternlit"],
      ["lantern lit", "lanternlit"],
      ["Lantern lit", "lanternlit"],
      ["lanternlight", "lanternlit"],
      ["candle-lit", "candlelit"],
      ["candle lit", "candlelit"],
      ["torch-lit", "torchlit"],
      ["torch lit", "torchlit"],
      ["fire-lit", "firelit"],
      ["fire lit", "firelit"],
      ["firelight", "firelit"],
      ["moon-lit", "moonlit"],
      ["moon lit", "moonlit"],
      ["sun-lit", "sunlit"],
      ["sun lit", "sunlit"],
      ["star-lit", "starlit"],
      ["star lit", "starlit"],
    ];
    for (const [raw, expected] of cases) {
      expect(lookupArtworkAlias(raw)).toBe(expected);
      expect(normalizeArtworkCue(raw)).toBe(expected);
      expect(normalizeKnownArtworkCue(raw)).toBe(expected);
    }

    expect(normalizeArtworkCue("neon-lit")).toBe("neon-lit");
    expect(normalizeKnownArtworkCue("neon-lit")).toBe("neon-lit");
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        visualCues: ["neon lit", "lantern lit"],
        allowSpaceToKebab: true,
      }),
    ).toEqual(["neon-lit", "lanternlit"]);

    for (const cue of ["lanternlit", "overcast", "noon"]) {
      expect(normalizeArtworkCue(cue)).toBe(cue);
      expect(normalizeKnownArtworkCue(cue)).toBe(cue);
      expect(isTimeCue(cue)).toBe(true);
      expect(isNpcPersonCue(cue)).toBe(false);
    }

    // Multi-word freeform cues normalize to kebab-case; punctuation and unknown lexicon words in strict mode remain rejected
    expect(normalizeArtworkCue("old road")).toBe("old-road");
    expect(normalizeArtworkCue("old road!")).toBeUndefined();
    expect(normalizeKnownArtworkCue("shift-change")).toBeUndefined();
  });

  it("maps sci-fi, modern, and hearth/lamp lighting aliases to canonical LIGHTING_CUES", () => {
    const newAliases: Array<[string, string, string?]> = [
      ["screen-lit", "neon-lit", "screen lit"],
      ["monitor-glow", "neon-lit", "monitor glow"],
      ["neonlight", "neon-lit"],
      ["neon-glow", "neon-lit", "neon glow"],
      ["emergency-lit", "emergency-lighting", "emergency lit"],
      ["emergency-light", "emergency-lighting", "emergency light"],
      ["hearth-lit", "firelit", "hearth lit"],
      ["hearthlit", "firelit"],
      ["lamplit", "lanternlit"],
      ["lamp-lit", "lanternlit", "lamp lit"],
    ];

    for (const [alias, target, spaced] of newAliases) {
      expect(LIGHTING_CUES.has(target)).toBe(true);
      expect(ARTWORK_ALIASES.get(target)).toBeUndefined();
      expect(ARTWORK_ALIASES.get(alias)).toBe(target);

      const forms = spaced ? [alias, spaced] : [alias];
      for (const form of forms) {
        expect(lookupArtworkAlias(form)).toBe(target);
        expect(normalizeArtworkCue(form)).toBe(target);
        expect(normalizeKnownArtworkCue(form)).toBe(target);
        const extracted = extractVisualCueTokens([`A ${form} corridor`]);
        if (spaced) {
          expect(extracted).toContain(target);
        } else {
          expect(extracted).toContain(form);
          expect(normalizeArtworkCues(extracted)).toContain(target);
        }
      }

      expect(isTimeCue(target)).toBe(true);
      expect(isNpcPersonCue(target)).toBe(false);
    }

    expect(
      sanitizePublicGeneratorCues({
        type: "location",
        visualCues: [
          "screen lit",
          "monitor glow",
          "emergency light",
          "hearth lit",
          "lamp lit",
        ],
        allowSpaceToKebab: true,
      }),
    ).toEqual(["neon-lit", "emergency-lighting", "firelit", "lanternlit"]);

    for (const unmapped of ["dim", "neon", "fluorescent"]) {
      expect(lookupArtworkAlias(unmapped)).toBeUndefined();
      expect(normalizeKnownArtworkCue(unmapped)).toBeUndefined();
    }
    expect(normalizeArtworkCue("screen-lit!")).toBeUndefined();
    expect(normalizeArtworkCue("table-card")).toBeUndefined();
  });

  it("normalizes arcane/wizard role synonyms to wizard and matches elf+wizard over elf+guard", () => {
    const wizardSynonyms = [
      "mage",
      "archmage",
      "battlemage",
      "battle-mage",
      "battle mage",
      "warmage",
      "war-mage",
      "war mage",
      "evoker",
      "abjurer",
      "conjurer",
      "diviner",
      "enchanter",
      "illusionist",
      "transmuter",
      "arcanist",
      "spellcaster",
      "spellsword",
      "sorcerer",
    ];
    for (const raw of wizardSynonyms) {
      expect(lookupArtworkAlias(raw)).toBe("wizard");
      expect(normalizeArtworkCue(raw)).toBe("wizard");
      expect(normalizeKnownArtworkCue(raw)).toBe("wizard");
    }

    // Distinct primary cues must stay distinct rather than collapsing to wizard
    expect(normalizeKnownArtworkCue("necromancer")).toBe("necromancer");
    expect(normalizeKnownArtworkCue("warlock")).toBe("warlock");
    expect(normalizeKnownArtworkCue("unknown-caster")).toBeUndefined();

    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        curatedFields: ["Mage", "Elf"],
        visualCues: ["elf", "battlemage"],
      }),
    ).toEqual(["wizard", "elf"]);

    const elfWizard = {
      ...seedArtwork.find((a) => a.id === "npc-fantasy-elf-wizard-01")!,
      id: "test-elf-wizard",
      primaryCues: ["elf", "wizard"],
    };
    const elfGuard = {
      ...elfWizard,
      id: "test-elf-guard",
      primaryCues: ["elf", "guard"],
    };
    const pool = [elfGuard, elfWizard];

    for (const roleCue of wizardSynonyms) {
      const poolMatch = matchArtworkWithEvidence(pool, {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["elf", roleCue],
      });
      expect(poolMatch?.asset.id).toBe("test-elf-wizard");
      expect(poolMatch?.evidence.matchedPrimary).toEqual(["elf", "wizard"]);

      const seedMatch = matchArtworkWithEvidence(seedArtwork, {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["elf", roleCue],
      });
      expect(seedMatch?.asset.id).toBe("npc-fantasy-elf-wizard-01");
    }

    // Negative matching: distinct necromancer role does not match wizard or guard
    expect(
      matchArtworkWithEvidence(pool, {
        type: "npc",
        genre: "fantasy",
        primaryCues: ["elf", "necromancer"],
      }),
    ).toBeNull();
  });

  it("aliases *-presenting gender forms to canonical demographic cues while preserving armored -> armoured", () => {
    const presentationAliases: Array<[string, string]> = [
      ["female-presenting", "female"],
      ["female presenting", "female"],
      ["male-presenting", "male"],
      ["male presenting", "male"],
      ["feminine-presenting", "female"],
      ["masculine-presenting", "male"],
      ["non-binary-presenting", "androgynous"],
      ["non-binary presenting", "androgynous"],
    ];

    for (const [raw, expected] of presentationAliases) {
      expect(lookupArtworkAlias(raw)).toBe(expected);
      expect(normalizeArtworkCue(raw)).toBe(expected);
      expect(isNpcDemographicCue(expected)).toBe(true);
    }

    expect(CREATURE_ALIASES.get("armored")).toBe("armoured");
    expect(CREATURE_ALIASES.get("armoured")).toBeUndefined();
    expect(normalizeArtworkCue("table-card")).toBeUndefined();
    expect(normalizeArtworkCue("npc-generator")).toBeUndefined();
  });
});
