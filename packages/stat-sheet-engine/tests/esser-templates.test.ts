import { describe, expect, it } from "vitest";
import {
  ESSER_SYSTEM_PROFILE,
  StatSheetTemplateSchema,
  TOV_SYSTEM_PROFILE,
  defaultTemplateIdFor,
} from "schema";
import {
  ESSER_CHARACTER_TEMPLATE,
  ESSER_CHARACTER_TEMPLATE_ID,
  ESSER_NPC_TEMPLATE,
  ESSER_NPC_TEMPLATE_ID,
  ESSER_TEMPLATES,
  TOV_TEMPLATES,
  partitionTemplatesForCategory,
} from "../src";

const ids = (fields: { id: string }[]) => fields.map((f) => f.id);

describe("ESSER stat sheet templates (#5838)", () => {
  it("uses the ids the ESSER profile points at", () => {
    expect(ESSER_CHARACTER_TEMPLATE_ID).toBe(
      ESSER_SYSTEM_PROFILE.capabilities.characterTemplateId,
    );
    expect(ESSER_NPC_TEMPLATE_ID).toBe(
      ESSER_SYSTEM_PROFILE.capabilities.npcTemplateId,
    );
    expect(ESSER_NPC_TEMPLATE_ID).toBe(
      ESSER_SYSTEM_PROFILE.capabilities.creatureTemplateId,
    );
  });

  it("validates against the schema with unique field ids", () => {
    for (const template of ESSER_TEMPLATES) {
      expect(StatSheetTemplateSchema.safeParse(template).success).toBe(true);
      expect(template.systemId).toBe("esser");
      expect(template.isBuiltIn).toBe(true);
      const fieldIds = ids(template.fields);
      expect(new Set(fieldIds).size).toBe(fieldIds.length);
    }
  });

  it("has the ESSER character fields and starts with 0 of 3 strikes", () => {
    const fieldIds = ids(ESSER_CHARACTER_TEMPLATE.fields);
    for (const id of [
      "concept",
      "drive",
      "edge",
      "flaw",
      "level",
      "build",
      "might",
      "agility",
      "mind",
      "charm",
      "skills",
      "interface_flavour",
      "strikes",
      "gear",
    ]) {
      expect(fieldIds).toContain(id);
    }
    const strikes = ESSER_CHARACTER_TEMPLATE.fields.find(
      (f) => f.id === "strikes",
    );
    expect(strikes).toMatchObject({
      type: "counter",
      min: 0,
      max: 3,
      startValue: 0,
    });
    const skills = ESSER_CHARACTER_TEMPLATE.fields.find(
      (f) => f.id === "skills",
    );
    expect(skills?.columns?.map((c) => c.id)).toEqual([
      "skill",
      "alias",
      "tier",
      "attribute",
    ]);
  });

  it("gives the NPC sheet one combined bonus, a tier and strikes", () => {
    expect(ids(ESSER_NPC_TEMPLATE.fields)).toEqual([
      "concept",
      "tier",
      "bonus",
      "strikes",
      "trait",
    ]);
  });

  it("has no HP, AC, damage, initiative, spell slots or gear bonuses", () => {
    const banned =
      /\b(hp|hit points|ac|armou?r class|damage|initiative|spell|slots?|cr|challenge)\b/i;
    for (const template of ESSER_TEMPLATES) {
      for (const field of template.fields) {
        expect(field.id).not.toMatch(banned);
        expect(field.label).not.toMatch(banned);
        for (const column of field.columns ?? []) {
          expect(column.label).not.toMatch(banned);
          expect(column.type).not.toBe("dice");
        }
      }
    }
    const gear = ESSER_CHARACTER_TEMPLATE.fields.find((f) => f.id === "gear");
    expect(gear?.columns?.map((c) => c.id)).toEqual(["name", "permission"]);
  });
});

describe("default template in the picker (#5838)", () => {
  const all = [...TOV_TEMPLATES, ...ESSER_TEMPLATES];

  it("puts the ESSER character sheet first for a character", () => {
    const { suggested } = partitionTemplatesForCategory(
      all,
      "character",
      "esser",
      defaultTemplateIdFor(ESSER_SYSTEM_PROFILE, "character"),
    );
    expect(suggested[0].id).toBe(ESSER_CHARACTER_TEMPLATE_ID);
  });

  it("puts the ESSER adversary sheet first for a creature", () => {
    const { suggested, other } = partitionTemplatesForCategory(
      all,
      "creature",
      "esser",
      defaultTemplateIdFor(ESSER_SYSTEM_PROFILE, "creature"),
    );
    expect(suggested[0].id).toBe(ESSER_NPC_TEMPLATE_ID);
    expect(other.map((t) => t.id)).not.toContain(ESSER_NPC_TEMPLATE_ID);
  });

  it("puts the ToV monster first for a creature in a ToV vault", () => {
    const { suggested } = partitionTemplatesForCategory(
      all,
      "creature",
      "tales-of-the-valiant",
      defaultTemplateIdFor(TOV_SYSTEM_PROFILE, "creature"),
    );
    expect(suggested[0].id).toBe("builtin-tov-monster");
  });

  it("pulls a default out of the other group when its category differs", () => {
    const { suggested, other } = partitionTemplatesForCategory(
      all,
      "location",
      "esser",
      ESSER_NPC_TEMPLATE_ID,
    );
    expect(suggested[0].id).toBe(ESSER_NPC_TEMPLATE_ID);
    expect(other.map((t) => t.id)).not.toContain(ESSER_NPC_TEMPLATE_ID);
  });

  it("leaves the order alone without a default or with an unknown one", () => {
    const base = partitionTemplatesForCategory(all, "character", "esser");
    expect(
      partitionTemplatesForCategory(all, "character", "esser", null),
    ).toEqual(base);
    expect(
      partitionTemplatesForCategory(all, "character", "esser", "missing"),
    ).toEqual(base);
  });
});
