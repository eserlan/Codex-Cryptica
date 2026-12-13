import { describe, it, expect } from "vitest";
import type { StorageLike } from "#lib/utils/runtime-deps.js";
import {
  INTENT_CATEGORY_ENTITY_TYPE,
  INTENT_QUICK_CREATE_STORAGE_KEY,
  readQuickCreatePreference,
  resolveIntentContext,
  resolveQuickCreateSpec,
  writeQuickCreatePreference,
} from "./contextual-intent-helper";

describe("resolveIntentContext", () => {
  it("maps standard intent categories to their generator id and auto-generates", () => {
    expect(resolveIntentContext("character").generatorId).toBe("npc");
    expect(resolveIntentContext("place").generatorId).toBe("settlement");
    expect(resolveIntentContext("faction").generatorId).toBe("faction");
    expect(resolveIntentContext("event").generatorId).toBe("event");
    expect(resolveIntentContext("item").generatorId).toBe("magic-item");
    expect(resolveIntentContext("character").autoGenerate).toBe(true);
  });

  it("leaves custom without a generator id and does not auto-generate", () => {
    const result = resolveIntentContext("custom");
    expect(result.generatorId).toBeNull();
    expect(result.autoGenerate).toBe(false);
  });

  it("infers the active entity as source context when present", () => {
    const result = resolveIntentContext("character", {
      activeEntity: { id: "e-1", title: "Oakhaven", type: "location" },
    });
    expect(result.sourceEntityId).toBe("e-1");
  });

  it("has no source entity context when nothing is active", () => {
    const result = resolveIntentContext("faction");
    expect(result.sourceEntityId).toBeNull();
  });
});

describe("INTENT_CATEGORY_ENTITY_TYPE", () => {
  it("maps all six intent categories to vault entity types", () => {
    expect(INTENT_CATEGORY_ENTITY_TYPE).toEqual({
      character: "character",
      place: "location",
      faction: "faction",
      event: "event",
      item: "item",
      custom: "note",
    });
  });
});

describe("resolveQuickCreateSpec", () => {
  it.each([
    ["character", "character", "Untitled Character"],
    ["place", "location", "Untitled Place"],
    ["faction", "faction", "Untitled Faction"],
    ["event", "event", "Untitled Event"],
    ["item", "item", "Untitled Item"],
    ["custom", "note", "Untitled Note"],
  ] as const)(
    "uses fallback title for %s when rawTitle is empty or whitespace",
    (category, expectedType, expectedTitle) => {
      expect(resolveQuickCreateSpec(category, "")).toEqual({
        entityType: expectedType,
        title: expectedTitle,
      });
      expect(resolveQuickCreateSpec(category, "   \t\n  ")).toEqual({
        entityType: expectedType,
        title: expectedTitle,
      });
      expect(resolveQuickCreateSpec(category)).toEqual({
        entityType: expectedType,
        title: expectedTitle,
      });
    },
  );

  it("trims non-empty rawTitle values", () => {
    expect(resolveQuickCreateSpec("place", "  Iron Spire  ")).toEqual({
      entityType: "location",
      title: "Iron Spire",
    });
  });
});

describe("quick create preference storage helpers", () => {
  function createMemoryStorage(): StorageLike {
    const store = new Map<string, string>();
    return {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => {
        store.set(key, value);
      },
      removeItem: (key) => {
        store.delete(key);
      },
    };
  }

  it("defaults to false when key is absent or storage is null", () => {
    const storage = createMemoryStorage();
    expect(readQuickCreatePreference(storage)).toBe(false);
    expect(readQuickCreatePreference(null)).toBe(false);
  });

  it("reads and writes boolean values under codex_intent_quick_create", () => {
    const storage = createMemoryStorage();
    writeQuickCreatePreference(true, storage);
    expect(storage.getItem(INTENT_QUICK_CREATE_STORAGE_KEY)).toBe("true");
    expect(readQuickCreatePreference(storage)).toBe(true);

    writeQuickCreatePreference(false, storage);
    expect(storage.getItem(INTENT_QUICK_CREATE_STORAGE_KEY)).toBe("false");
    expect(readQuickCreatePreference(storage)).toBe(false);
  });

  it("handles throwing or unavailable storage gracefully", () => {
    const throwingStorage: StorageLike = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {
        throw new Error("SecurityError");
      },
    };

    expect(readQuickCreatePreference(throwingStorage)).toBe(false);
    expect(() =>
      writeQuickCreatePreference(true, throwingStorage),
    ).not.toThrow();
    expect(() => writeQuickCreatePreference(true, null)).not.toThrow();
  });
});
