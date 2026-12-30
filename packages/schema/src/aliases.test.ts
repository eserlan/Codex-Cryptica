import { describe, expect, it } from "vitest";
import {
  MAX_ENTITY_ALIAS_CHARS,
  normalizeEntityAlias,
  normalizeEntityAliases,
  normalizeEntityAliasKey,
} from "./aliases";

describe("schema/aliases", () => {
  describe("normalizeEntityAlias", () => {
    it("trims surrounding whitespace, collapses internal whitespace, and preserves display casing", () => {
      expect(normalizeEntityAlias("  Edith   Marchbank\t ")).toBe(
        "Edith Marchbank",
      );
    });

    it("applies NFC normalisation", () => {
      expect(normalizeEntityAlias("E\u0301dith")).toBe("\u00c9dith");
    });

    it("rejects non-strings and blank-after-trim strings", () => {
      expect(normalizeEntityAlias(null)).toBeNull();
      expect(normalizeEntityAlias(undefined)).toBeNull();
      expect(normalizeEntityAlias(42)).toBeNull();
      expect(normalizeEntityAlias({})).toBeNull();
      expect(normalizeEntityAlias("")).toBeNull();
      expect(normalizeEntityAlias("   \t  ")).toBeNull();
    });

    it("rejects control characters (\\r, \\n, \\0)", () => {
      expect(normalizeEntityAlias("Edith\nMarchbank")).toBeNull();
      expect(normalizeEntityAlias("Edith\rMarchbank")).toBeNull();
      expect(normalizeEntityAlias("Edith\0Marchbank")).toBeNull();
    });

    it("enforces MAX_ENTITY_ALIAS_CHARS boundary (240 accepted, 241 rejected)", () => {
      const atLimit = "a".repeat(MAX_ENTITY_ALIAS_CHARS);
      const overLimit = "a".repeat(MAX_ENTITY_ALIAS_CHARS + 1);
      expect(normalizeEntityAlias(atLimit)).toBe(atLimit);
      expect(normalizeEntityAlias(overLimit)).toBeNull();
    });
  });

  describe("normalizeEntityAliasKey", () => {
    it("returns NFC-normalised, trimmed, whitespace-collapsed lowercase key", () => {
      expect(normalizeEntityAliasKey("  Edith   Marchbank ")).toBe(
        "edith marchbank",
      );
      expect(normalizeEntityAliasKey("E\u0301dith")).toBe("\u00e9dith");
      expect(normalizeEntityAliasKey("\u00c9dith")).toBe("\u00e9dith");
    });

    it("returns null for invalid aliases", () => {
      expect(normalizeEntityAliasKey("")).toBeNull();
      expect(normalizeEntityAliasKey("a\nb")).toBeNull();
      expect(normalizeEntityAliasKey(123)).toBeNull();
    });
  });

  describe("normalizeEntityAliases", () => {
    it("drops invalid entries and deduplicates by key while preserving first-seen display casing and order", () => {
      expect(
        normalizeEntityAliases([
          "  Edith  Marchbank ",
          "edith marchbank",
          "E\u0301dith",
          "\u00c9dith",
          "",
          "   ",
          "Bad\nAlias",
          "Bad\0Alias",
          123,
          null,
          "a".repeat(MAX_ENTITY_ALIAS_CHARS + 1),
          "Hester Malkin",
        ]),
      ).toEqual(["Edith Marchbank", "\u00c9dith", "Hester Malkin"]);
    });

    it("returns an empty array for undefined or null input", () => {
      expect(normalizeEntityAliases(undefined)).toEqual([]);
      expect(normalizeEntityAliases(null)).toEqual([]);
    });
  });
});
