import { describe, expect, it } from "vitest";
import type { StatSheetField } from "schema";
import {
  ESSER_CHARACTER_TEMPLATE_ID,
  ESSER_NPC_TEMPLATE_ID,
  TOV_CHARACTER_TEMPLATE_ID,
  esserAttributeValue,
  esserSkillOptions,
  esserStrikeCapacity,
  esserStrikesTaken,
  isEsserCharacterTemplate,
  isEsserStrikesField,
  isEsserTemplate,
  parseEsserAttribute,
  readEsserAdversary,
} from "../src";

const skills = (rows: NonNullable<StatSheetField["rows"]>): StatSheetField => ({
  id: "skills",
  label: "Skills",
  type: "item-table",
  rows,
});

describe("ESSER field detection (#5839)", () => {
  it("matches only the strikes counter on ESSER sheets", () => {
    const strikes = { id: "strikes", type: "counter" as const };
    expect(isEsserStrikesField(ESSER_CHARACTER_TEMPLATE_ID, strikes)).toBe(
      true,
    );
    expect(isEsserStrikesField(ESSER_NPC_TEMPLATE_ID, strikes)).toBe(true);
    expect(isEsserStrikesField(TOV_CHARACTER_TEMPLATE_ID, strikes)).toBe(false);
    expect(isEsserStrikesField(null, strikes)).toBe(false);
    expect(
      isEsserStrikesField(ESSER_CHARACTER_TEMPLATE_ID, {
        id: "strikes",
        type: "number",
      }),
    ).toBe(false);
    expect(
      isEsserStrikesField(ESSER_CHARACTER_TEMPLATE_ID, {
        id: "hp",
        type: "counter",
      }),
    ).toBe(false);
  });

  it("knows ESSER templates and the character template", () => {
    expect(isEsserTemplate(ESSER_NPC_TEMPLATE_ID)).toBe(true);
    expect(isEsserTemplate("builtin-dnd-character")).toBe(false);
    expect(isEsserCharacterTemplate(ESSER_CHARACTER_TEMPLATE_ID)).toBe(true);
    expect(isEsserCharacterTemplate(ESSER_NPC_TEMPLATE_ID)).toBe(false);
  });
});

describe("ESSER strike capacity and count (#5839)", () => {
  it.each([
    [{ max: 3 }, 3, false],
    [{ max: 5 }, 5, false],
    [{}, 3, false],
    [{ max: 0 }, 3, true],
    [{ max: -2 }, 3, true],
    [{ max: 2.5 }, 3, true],
  ])("capacity of %j is %i (fallback %s)", (field, capacity, fallback) => {
    expect(esserStrikeCapacity(field)).toEqual({ capacity, fallback });
  });

  it.each([
    [2, 2],
    ["1", 1],
    [undefined, 0],
    [-1, 0],
    [1.5, 0],
    ["lots", 0],
  ])("strikes taken from %j is %i", (value, taken) => {
    expect(esserStrikesTaken({ value: value as StatSheetField["value"] })).toBe(
      taken,
    );
  });
});

describe("esserSkillOptions (#5839)", () => {
  it("offers trained skills in order with genre names, then Untrained", () => {
    const options = esserSkillOptions([
      skills([
        { skill: "Melee", alias: "Close Combat", tier: 3, attribute: "Might" },
        { skill: "Stealth", tier: "2", attribute: "agility" },
        { skill: "Persuasion", tier: 1, attribute: "Wits" },
      ]),
    ]);
    expect(options.map((o) => [o.label, o.tier, o.attribute])).toEqual([
      ["Close Combat", 3, "might"],
      ["Stealth", 2, "agility"],
      ["Persuasion", 1, null],
      ["Untrained", 0, null],
    ]);
    expect(options[0].name).toBe("Melee");
  });

  it("pairs Interface with Mind whatever the row says", () => {
    const [option] = esserSkillOptions([
      skills([
        { skill: "Interface", alias: "Hacking", tier: 2, attribute: "Charm" },
      ]),
    ]);
    expect(option).toMatchObject({ label: "Hacking", attribute: "mind" });
  });

  it("skips rows without a name or with a tier outside 1-3", () => {
    const options = esserSkillOptions([
      skills([
        { skill: "", tier: 3 },
        { skill: "Stealth", tier: 4 },
        { skill: "Awareness", tier: "" },
        { skill: "Ranged", tier: 1 },
      ]),
    ]);
    expect(options.map((o) => o.label)).toEqual(["Ranged", "Untrained"]);
    expect(options[0].key).toBe("3");
  });

  it("offers only Untrained without a skills table", () => {
    expect(esserSkillOptions([]).map((o) => o.key)).toEqual(["untrained"]);
  });
});

describe("attribute helpers (#5839)", () => {
  it("parses attribute names case-insensitively", () => {
    expect(parseEsserAttribute(" MIND ")).toBe("mind");
    expect(parseEsserAttribute("Wits")).toBeNull();
    expect(parseEsserAttribute(2)).toBeNull();
  });

  it("reads an attribute value, blank or broken as +0", () => {
    const fields: StatSheetField[] = [
      { id: "might", label: "Might", type: "number", value: 2 },
      { id: "mind", label: "Mind", type: "number", value: "x" },
    ];
    expect(esserAttributeValue(fields, "might")).toBe(2);
    expect(esserAttributeValue(fields, "mind")).toBe(0);
    expect(esserAttributeValue(fields, "charm")).toBe(0);
  });
});

describe("readEsserAdversary (#5839)", () => {
  it("reads tier, bonus, capacity and trait", () => {
    const { adversary, issues } = readEsserAdversary([
      { id: "tier", label: "Tier", type: "text", value: "Boss" },
      { id: "bonus", label: "Bonus", type: "number", value: 6 },
      { id: "strikes", label: "Strikes", type: "counter", max: 4, value: 1 },
      {
        id: "trait",
        label: "Trait",
        type: "longtext",
        value: " Ties count as wins. ",
      },
    ]);
    expect(issues).toEqual([]);
    expect(adversary).toEqual({
      tier: "boss",
      bonus: 6,
      capacity: 4,
      trait: "Ties count as wins.",
    });
  });

  it("falls back to the tier's lowest bonus when blank, silently", () => {
    const { adversary, issues } = readEsserAdversary([
      { id: "tier", label: "Tier", type: "text", value: "elite" },
    ]);
    expect(adversary).toMatchObject({ tier: "elite", bonus: 4, capacity: 3 });
    expect(issues).toEqual([]);
  });

  it("reports a non-numeric bonus and an empty sheet reads as Tough", () => {
    const broken = readEsserAdversary([
      { id: "bonus", label: "Bonus", type: "number", value: "big" },
    ]);
    expect(broken.adversary).toMatchObject({
      tier: null,
      bonus: 2,
      capacity: 2,
    });
    expect(broken.issues).toEqual([
      { field: "bonus", message: "Bonus is not a number; counted as +2." },
    ]);
    expect(readEsserAdversary([]).adversary).toEqual({
      tier: null,
      bonus: 2,
      capacity: 2,
      trait: "",
    });
  });
});
