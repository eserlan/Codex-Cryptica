import { describe, expect, it } from "vitest";
import type { Entity } from "schema";
import {
  deriveAdventureCharacterSheet,
  projectEntityStatSheetToStructuredCharacter,
  resolveVaultStructuredCharacter,
} from "./solo-character-sheet-adapter.js";

function makeCharacterEntity(overrides: Partial<Entity> = {}): Entity {
  return {
    id: "char-1",
    type: "character",
    title: "Lira",
    labels: [],
    aliases: [],
    connections: [],
    content: "",
    status: "active",
    ...overrides,
  };
}

describe("solo-character-sheet-adapter", () => {
  it("maps number, counter, and item-table fields including unknown/empty values", () => {
    const entity = makeCharacterEntity({
      statSheet: {
        templateId: null,
        fields: [
          { id: "grit", label: "Grit", type: "number", value: 0 },
          { id: "lore", label: "Lore", type: "number" },
          { id: "hp", label: "HP", type: "counter", value: 7, max: 12 },
          { id: "luck", label: "Luck", type: "counter" },
          {
            id: "gear",
            label: "Gear",
            type: "item-table",
            rows: [
              {
                rowId: "r1",
                name: "Storm Lantern",
                quantity: 1,
                note: "Brass",
              },
              { rowId: "r2", item: "Rope", qty: 50 },
              { rowId: "r3", skill: "Stealth", tier: 2 },
            ],
          },
          { id: "bio", label: "Bio", type: "longtext", value: "Wanderer" },
        ],
      },
    });

    const result = projectEntityStatSheetToStructuredCharacter(entity);
    expect(result).toEqual({
      abilities: [
        { id: "grit", label: "Grit", value: 0 },
        { id: "lore", label: "Lore", value: null },
      ],
      resources: [
        { id: "hp", label: "HP", value: 7, detail: "of 12" },
        { id: "luck", label: "Luck", value: null },
      ],
      inventory: [
        {
          id: "r1",
          name: "Storm Lantern",
          quantity: 1,
          note: "Brass",
          source: "sheet",
        },
        {
          id: "r2",
          name: "Rope",
          quantity: 50,
          source: "sheet",
        },
      ],
    });
  });

  it("returns null when no mappable fields exist or when entity is gm-only/hidden", () => {
    expect(projectEntityStatSheetToStructuredCharacter(undefined)).toBeNull();
    expect(
      projectEntityStatSheetToStructuredCharacter(
        makeCharacterEntity({
          statSheet: {
            templateId: null,
            fields: [{ id: "bio", label: "Bio", type: "text", value: "Scout" }],
          },
        }),
      ),
    ).toBeNull();

    const gmOnly = makeCharacterEntity({
      visibility: "hidden",
      statSheet: {
        templateId: null,
        fields: [{ id: "str", label: "Strength", type: "number", value: 14 }],
      },
    });
    expect(projectEntityStatSheetToStructuredCharacter(gmOnly)).toBeNull();

    const explicitGmOnly = {
      ...gmOnly,
      visibility: "gm-only",
    } as unknown as Entity;
    expect(
      projectEntityStatSheetToStructuredCharacter(explicitGmOnly),
    ).toBeNull();
  });

  it("guards against cross-Vault sheet bleed in resolveVaultStructuredCharacter", () => {
    const entity = makeCharacterEntity({
      statSheet: {
        templateId: null,
        fields: [{ id: "wit", label: "Wit", type: "number", value: 3 }],
      },
    });
    const session = {
      vaultId: "vault-solo-1",
      playerCharacter: {
        kind: "canonical" as const,
        name: "Lira",
        recordId: "char-1",
      },
    };

    expect(
      resolveVaultStructuredCharacter(session, {
        isGuest: false,
        isInitialized: true,
        activeVaultId: "vault-other",
        entities: { "char-1": entity },
      }),
    ).toBeNull();

    expect(
      resolveVaultStructuredCharacter(session, {
        isGuest: true,
        isInitialized: true,
        activeVaultId: "vault-solo-1",
        entities: { "char-1": entity },
      }),
    ).toBeNull();

    expect(
      resolveVaultStructuredCharacter(session, {
        isGuest: false,
        isInitialized: true,
        activeVaultId: "vault-solo-1",
        entities: { "char-1": entity },
      }),
    ).toEqual({
      abilities: [{ id: "wit", label: "Wit", value: 3 }],
      resources: [],
      inventory: [],
    });
  });

  it("safely derives a fallback character sheet on partial test sessions", () => {
    const fallback = deriveAdventureCharacterSheet(null, null, null);
    expect(fallback.name).toBe("Adventurer");
    expect(fallback.hasStructuredSheet).toBe(false);
  });
});
