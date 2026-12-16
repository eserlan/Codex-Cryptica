import { describe, it, expect } from "vitest";
import {
  adaptNPC,
  adaptFaction,
  adaptSettlement,
  adaptMagicItem,
  adaptEvent,
  adaptVampire,
  adaptDarkFaction,
  adaptLanguage,
  adaptDungeon,
} from "./public-generator-adapters";
import { factionConfig } from "./public-faction-constants";

describe("public generator adapters (T052)", () => {
  it("adaptNPC returns PublicGeneratorOutput shape", () => {
    const result = adaptNPC();
    expect(typeof result.type).toBe("string");
    expect(typeof result.title).toBe("string");
    expect(typeof result.content).toBe("string");
    expect(typeof result.lore).toBe("string");
    expect(Array.isArray(result.labels)).toBe(true);
    expect(result.title).toBeTruthy();
    expect(result.type).toBe("character");
  });

  it("adaptFaction returns PublicGeneratorOutput shape", () => {
    const result = adaptFaction();
    expect(result.type).toBe("faction");
    expect(result.title.length).toBeGreaterThan(0);
    expect(result.lore.length).toBeGreaterThan(0);
  });

  it("adaptSettlement returns PublicGeneratorOutput shape", () => {
    const result = adaptSettlement();
    expect(result.type).toBe("location");
    expect(result.title.length).toBeGreaterThan(0);
  });

  it("adaptDungeon returns PublicGeneratorOutput shape", () => {
    const result = adaptDungeon();
    expect(result.type).toBe("location");
    expect(result.title.length).toBeGreaterThan(0);
    expect(result.lore.length).toBeGreaterThan(0);
    expect(result.labels).toContain("dungeon");
  });

  it("adaptMagicItem returns PublicGeneratorOutput shape", () => {
    const result = adaptMagicItem();
    expect(result.type).toBe("item");
    expect(result.title.length).toBeGreaterThan(0);
  });

  it("accepts themeId and produces output without throwing", () => {
    expect(() => adaptNPC({}, "fantasy")).not.toThrow();
    expect(() => adaptSettlement({}, "cyberpunk")).not.toThrow();
    expect(() => adaptDungeon({}, "scifi")).not.toThrow();
    expect(() => adaptFaction({}, "horror")).not.toThrow();
  });

  it("unknown themeId falls back gracefully", () => {
    expect(() => adaptNPC({}, "gothic")).not.toThrow();
  });

  it("adaptEvent maps to the event vault category", () => {
    const result = adaptEvent();
    expect(result.type).toBe("event");
    expect(result.title.length).toBeGreaterThan(0);
    expect(result.content.length).toBeGreaterThan(0);
  });

  it("adaptVampire generates a faction under Vampire / Urban Noir and preserves the legacy alias", () => {
    const vampireTypes = factionConfig.typesByTheme["Vampire / Urban Noir"];
    const fantasyTypes = new Set(factionConfig.typesByTheme["Classic Fantasy"]);
    const gothicTypes = factionConfig.typesByTheme["Gothic Horror"];

    const defaultLabels = Array.from({ length: 25 }, () => {
      const result = adaptVampire();
      expect(result.type).toBe("faction");
      expect(result.title.length).toBeGreaterThan(0);
      expect(vampireTypes).toContain(result.labels[0]);
      return result.labels[0];
    });
    expect(defaultLabels.some((label) => !fantasyTypes.has(label))).toBe(true);

    const legacyLabels = Array.from({ length: 25 }, () => {
      const result = adaptVampire({}, "vampire-gothic-noir");
      expect(vampireTypes).toContain(result.labels[0]);
      return result.labels[0];
    });
    expect(legacyLabels.some((label) => !fantasyTypes.has(label))).toBe(true);

    const horrorResult = adaptVampire({}, "horror");
    expect(gothicTypes).toContain(horrorResult.labels[0]);
  });

  it("adaptDarkFaction returns PublicGeneratorOutput shape", () => {
    const result = adaptDarkFaction();
    expect(result.type).toBe("faction");
    expect(result.title.length).toBeGreaterThan(0);
    expect(result.labels).toContain("dark-fantasy-faction");
  });

  it("adaptLanguage returns PublicGeneratorOutput shape", () => {
    const result = adaptLanguage();
    expect(result.type).toBe("note");
    expect(result.title.length).toBeGreaterThan(0);
    expect(result.lore.length).toBeGreaterThan(0);
    expect(result.languageProfileVersion).toBe(1);
    expect(result.languageProfile?.lexicon).toHaveLength(10);
  });

  it("content carries the rich body, never the empty string, for every adapter", () => {
    for (const adapt of [
      adaptNPC,
      adaptFaction,
      adaptSettlement,
      adaptMagicItem,
      adaptEvent,
      adaptVampire,
      adaptDarkFaction,
      adaptLanguage,
      adaptDungeon,
    ]) {
      const result = adapt();
      // content falls back to lore (then summary) and must never be blank
      expect(result.content.length).toBeGreaterThan(0);
    }
  });
});
