import { describe, expect, it } from "vitest";
import { slugMeta } from "./generator-page-meta";
import {
  resolveWorldThemeId,
  resolveGeneratorShareTheme,
  resolveShareThemeId,
  resolveGeneratorType,
  resolveGeneratedNoun,
  resolveGeneratedSingular,
} from "./generator-page-identity";

describe("resolveWorldThemeId", () => {
  it("maps a known theme label to its world theme id", () => {
    expect(resolveWorldThemeId("Classic Fantasy")).toBe("fantasy");
    expect(resolveWorldThemeId("Gothic Horror")).toBe("horror");
    expect(resolveWorldThemeId("Vampire / Urban Noir")).toBe("vampire");
    expect(resolveWorldThemeId("Vampire / Gothic Noir")).toBe("horror");
    expect(resolveWorldThemeId("Sci-Fi / Space Opera")).toBe("scifi");
    expect(resolveWorldThemeId("Space Western")).toBe("space-western");
    expect(resolveWorldThemeId("Space Opera Resistance")).toBe(
      "space-opera-resistance",
    );
    expect(resolveWorldThemeId("Superhero / Comic Book")).toBe("superhero");
  });

  it("falls back to the workspace theme for an unrecognized label", () => {
    expect(resolveWorldThemeId("Not A Real Theme")).toBe("workspace");
  });
});

describe("resolveGeneratorShareTheme", () => {
  it("accepts both stored theme labels and theme ids", () => {
    expect(resolveGeneratorShareTheme("Classic Fantasy")).toBe(
      "Classic Fantasy",
    );
    expect(resolveGeneratorShareTheme("fantasy")).toBe("Classic Fantasy");
  });

  it("rejects unknown public metadata", () => {
    expect(resolveGeneratorShareTheme("Not A Real Theme")).toBeUndefined();
  });
});

describe("resolveShareThemeId", () => {
  it("resolves canonical theme IDs and light/dark variants", () => {
    expect(resolveShareThemeId("fantasy")).toBe("fantasy");
    expect(resolveShareThemeId("FANTASY")).toBe("fantasy");
    expect(resolveShareThemeId("fantasy_dark")).toBe("fantasy");
    expect(resolveShareThemeId("cosmic_horror")).toBe("cosmic_horror");
    expect(resolveShareThemeId("space-western")).toBe("space-western");
    expect(resolveShareThemeId("workspace")).toBe("workspace");
  });

  it("resolves display labels and template names case-insensitively", () => {
    expect(resolveShareThemeId("Classic Fantasy")).toBe("fantasy");
    expect(resolveShareThemeId("  classic fantasy  ")).toBe("fantasy");
    expect(resolveShareThemeId("Cyberpunk / Corporate")).toBe("cyberpunk");
    expect(resolveShareThemeId("Sci-Fi / Space Opera")).toBe("scifi");
    expect(resolveShareThemeId("Star Wars")).toBe("starwars");
    expect(resolveShareThemeId("Space Western")).toBe("space-western");
    expect(resolveShareThemeId("Space Opera Resistance")).toBe(
      "space-opera-resistance",
    );
    expect(resolveShareThemeId("Gothic Horror")).toBe("horror");
    expect(resolveShareThemeId("Vampire / Urban Noir")).toBe("vampire");
    expect(resolveShareThemeId("Vampire / Gothic Noir")).toBe("horror");
    expect(resolveShareThemeId("Crimson Velvet")).toBe("vampire");
    expect(resolveShareThemeId("Ancient Parchment")).toBe("fantasy");
  });

  it("returns null for missing, empty, or unknown theme metadata", () => {
    expect(resolveShareThemeId(undefined)).toBeNull();
    expect(resolveShareThemeId(null)).toBeNull();
    expect(resolveShareThemeId("")).toBeNull();
    expect(resolveShareThemeId("   ")).toBeNull();
    expect(resolveShareThemeId("Not A Real Theme")).toBeNull();
    expect(resolveShareThemeId("__proto__")).toBeNull();
    expect(resolveShareThemeId("constructor")).toBeNull();
  });
});

describe("resolveGeneratorType", () => {
  it("uses the last segment of the canonical path when present", () => {
    expect(resolveGeneratorType("/generators/npc", "NPC Generator")).toBe(
      "npc",
    );
  });

  it("labels the point crawl generator's funnel events `point-crawl` (#4372)", () => {
    const { canonicalPath, eyebrow } = slugMeta["point-crawl"];
    expect(resolveGeneratorType(canonicalPath, eyebrow)).toBe("point-crawl");
  });

  it("falls back to a slugified eyebrow when there is no canonical path", () => {
    expect(resolveGeneratorType(undefined, "RPG Faction Generator")).toBe(
      "rpg-faction-generator",
    );
  });

  it("falls back to unknown when neither source yields a slug", () => {
    expect(resolveGeneratorType(undefined, "")).toBe("unknown");
    expect(resolveGeneratorType("/", "")).toBe("unknown");
  });
});

describe("resolveGeneratedNoun", () => {
  it("matches the most specific eyebrow keyword", () => {
    expect(resolveGeneratedNoun("RPG NPC Generator")).toBe("RPG NPCs");
    expect(resolveGeneratedNoun("D&D NPC Generator")).toBe("D&D NPCs");
    expect(resolveGeneratedNoun("Name Generator")).toBe("fantasy names");
    expect(resolveGeneratedNoun("Deity Generator")).toBe("deities");
    expect(resolveGeneratedNoun("God Generator")).toBe("deities");
  });

  it("falls back to a generic label for an unrecognized eyebrow", () => {
    expect(resolveGeneratedNoun("Ship Generator")).toBe("RPG elements");
  });
});

describe("resolveGeneratedSingular", () => {
  it("strips the word Generator from the eyebrow", () => {
    expect(resolveGeneratedSingular("Faction Generator")).toBe("Faction");
    expect(resolveGeneratedSingular("RPG NPC Generator")).toBe("RPG NPC");
  });

  it("falls back to Draft when nothing is left", () => {
    expect(resolveGeneratedSingular("Generator")).toBe("Draft");
    expect(resolveGeneratedSingular("")).toBe("Draft");
  });
});
