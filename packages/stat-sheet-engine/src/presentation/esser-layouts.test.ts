import { describe, expect, it } from "vitest";
import type { PresentationTemplate, StatSheetTemplate } from "schema";
import {
  ESSER_CHARACTER_TEMPLATE,
  ESSER_CHARACTER_TEMPLATE_ID,
  ESSER_NPC_TEMPLATE,
  ESSER_NPC_TEMPLATE_ID,
} from "../rules-sources/esser-templates";
import { getBuiltInPresentationTemplates } from "./built-ins";
import { getEsserPresentationTemplates } from "./esser-layouts";
import { parseTemplate } from "./parse";
import { validateAst } from "./validate";

type Found = Record<string, unknown> & {
  fieldId?: string;
  requestedDisplayMode?: string;
};

function collect(node: unknown, types: string[], out: Found[] = []): Found[] {
  if (Array.isArray(node)) {
    for (const child of node) collect(child, types, out);
  } else if (node && typeof node === "object") {
    const record = node as Record<string, unknown>;
    if (typeof record.type === "string" && types.includes(record.type)) {
      out.push(record as Found);
    }
    for (const value of Object.values(record)) collect(value, types, out);
  }
  return out;
}

function validated(layout: PresentationTemplate, schema: StatSheetTemplate) {
  const parsed = parseTemplate(layout.source, layout.formatVersion);
  if (!parsed.ok) throw new Error(`${layout.name} did not parse`);
  return validateAst(parsed.ast, schema);
}

const cases = [
  [
    ESSER_CHARACTER_TEMPLATE,
    ["ESSER Character Sheet", "ESSER Quick Reference"],
  ],
  [ESSER_NPC_TEMPLATE, ["ESSER Adversary Card"]],
] as const;

describe("ESSER built-in layouts (#5848)", () => {
  it.each(cases)("offers only the ESSER layouts for %s", (schema, names) => {
    const layouts = getBuiltInPresentationTemplates(schema.id);
    expect(layouts.map((l) => l.name)).toEqual(names);
    expect(layouts).toEqual(getEsserPresentationTemplates(schema.id));
    for (const layout of layouts) {
      expect(layout).toMatchObject({
        schemaTemplateId: schema.id,
        isBuiltIn: true,
        vaultId: null,
        formatVersion: 1,
      });
      expect(layout.id).toContain(schema.id);
    }
  });

  it("gives every layout a unique id", () => {
    const ids = cases.flatMap(([schema]) =>
      getEsserPresentationTemplates(schema.id).map((l) => l.id),
    );
    expect(new Set(ids).size).toBe(ids.length);
  });

  describe.each(cases)("%s layouts", (schema) => {
    it.each(
      getEsserPresentationTemplates(schema.id).map((l) => [l.name, l] as const),
    )("%s resolves every field with a compatible display", (_n, layout) => {
      const ast = validated(layout, schema);
      expect(collect(ast, ["missing-field"])).toEqual([]);
      expect(collect(ast, ["unknown-directive"])).toEqual([]);
      const refs = collect(ast, ["field-reference"]);
      expect(refs.length).toBeGreaterThan(0);
      // An incompatible display mode is silently overridden; flag it here.
      expect(refs.filter((r) => r.requestedDisplayMode)).toEqual([]);
    });

    it("shows Strikes", () => {
      for (const layout of getEsserPresentationTemplates(schema.id)) {
        const refs = collect(validated(layout, schema), ["field-reference"]);
        expect(refs.map((r) => r.fieldId)).toContain("strikes");
      }
    });
  });

  it("puts the skills table and all four attributes on the character sheet", () => {
    const [sheet] = getEsserPresentationTemplates(ESSER_CHARACTER_TEMPLATE_ID);
    const ids = collect(validated(sheet, ESSER_CHARACTER_TEMPLATE), [
      "field-reference",
    ]).map((r) => r.fieldId);
    expect(ids).toEqual(
      expect.arrayContaining(["might", "agility", "mind", "charm", "skills"]),
    );
  });

  it("shows tier, bonus and trait on the adversary card", () => {
    const [card] = getEsserPresentationTemplates(ESSER_NPC_TEMPLATE_ID);
    const ids = collect(validated(card, ESSER_NPC_TEMPLATE), [
      "field-reference",
    ]).map((r) => r.fieldId);
    expect(ids).toEqual(expect.arrayContaining(["tier", "bonus", "trait"]));
  });

  it("returns nothing for other schemas, which keep their own layouts", () => {
    expect(getEsserPresentationTemplates("builtin-dnd-npc")).toEqual([]);
    const generic = getBuiltInPresentationTemplates("builtin-dnd-npc");
    expect(generic.map((l) => l.name)).toContain("Standard Form");
    expect(generic.map((l) => l.name)).not.toContain("ESSER Adversary Card");
  });
});
