import { describe, expect, it } from "vitest";
import { seedArtwork } from "../src/catalogue/seed";
import {
  isArtworkCue,
  isKnownArtworkCue,
  lookupArtworkAlias,
  normalizeArtworkCue,
  normalizeArtworkCues,
  normalizeKnownArtworkCue,
  parseArtworkAliases,
  resolveArtworkSynonym,
} from "../src/cues";
import { matchArtworkWithEvidence } from "../src/matching";
import {
  ANCESTRY_CUES,
  ARTWORK_ALIASES,
  KNOWN_ARTWORK_CUES,
  KNOWN_ROLE_CUES,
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
    expect(normalizeArtworkCue("old road")).toBeUndefined();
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
});
