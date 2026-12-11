import { describe, expect, it } from "vitest";
import type { StatSheetField } from "schema";
import {
  ESSER_ADVERSARY_TIERS,
  ESSER_CHARACTER_TEMPLATE,
  parseEsserTier,
  readEsserCharacter,
  validateAdversary,
  validateCharacterBuild,
  type EsserCharacterBuild,
} from "../src";

const starter = (
  overrides: Partial<EsserCharacterBuild> = {},
): EsserCharacterBuild => ({
  level: 1,
  build: "Starter",
  attributes: { might: 0, agility: 2, mind: 1, charm: 0 },
  skills: [
    { name: "Stealth", tier: 3 },
    { name: "Acrobatics", tier: 2 },
    { name: "Deception", tier: 2 },
    { name: "Awareness", tier: 1 },
    { name: "Ranged", tier: 1 },
    { name: "Mobility", tier: 1 },
  ],
  ...overrides,
});

describe("ESSER adversary tiers (#5838)", () => {
  it("matches the rules' tier table", () => {
    expect(ESSER_ADVERSARY_TIERS.minion).toMatchObject({
      strikes: 1,
      bonusMin: 0,
      bonusMax: 2,
    });
    expect(ESSER_ADVERSARY_TIERS.tough).toMatchObject({
      strikes: 2,
      bonusMin: 2,
      bonusMax: 4,
    });
    expect(ESSER_ADVERSARY_TIERS.elite).toMatchObject({
      strikes: 3,
      bonusMin: 4,
      bonusMax: 5,
    });
    expect(ESSER_ADVERSARY_TIERS.boss).toMatchObject({
      strikes: 3,
      minStrikes: 3,
      bonusMin: 5,
      bonusMax: 6,
    });
  });

  it("parses tier names case-insensitively", () => {
    expect(parseEsserTier(" Boss ")).toBe("boss");
    expect(parseEsserTier("dragon")).toBeNull();
    expect(parseEsserTier(3)).toBeNull();
  });

  it("accepts valid adversaries, including a Boss above 3 strikes", () => {
    expect(validateAdversary({ tier: "Minion", bonus: 1, strikes: 1 })).toEqual(
      [],
    );
    expect(validateAdversary({ tier: "Boss", bonus: 6, strikes: 5 })).toEqual(
      [],
    );
  });

  it("warns on a Boss below 3 strikes", () => {
    const issues = validateAdversary({ tier: "boss", bonus: 5, strikes: 2 });
    expect(issues).toEqual([
      { field: "strikes", message: "A Boss has at least 3 Strikes." },
    ]);
  });

  it("warns on a bonus outside the tier and strikes off the tier", () => {
    const issues = validateAdversary({ tier: "tough", bonus: 6, strikes: 3 });
    expect(issues.map((i) => i.field)).toEqual(["bonus", "strikes"]);
    expect(issues[0].message).toContain("+2 to +4");
  });

  it("reports an unknown tier without other checks", () => {
    expect(
      validateAdversary({ tier: "legendary", bonus: 9, strikes: 0 }),
    ).toHaveLength(1);
  });
});

describe("ESSER character build validation (#5838)", () => {
  it("accepts a valid starting character", () => {
    expect(validateCharacterBuild(starter())).toEqual([]);
  });

  it("warns when the starting attributes are not +2/+1/+0/+0", () => {
    const issues = validateCharacterBuild(
      starter({ attributes: { might: 2, agility: 2, mind: 0, charm: 0 } }),
    );
    expect(issues.map((i) => i.field)).toEqual(["attributes"]);
  });

  it("warns when a starter has two Masters", () => {
    const build = starter();
    build.skills[1] = { name: "Acrobatics", tier: 3 };
    const messages = validateCharacterBuild(build).map((i) => i.message);
    expect(messages).toEqual([
      "A starting character has 1 Master skill (+3); this sheet has 2.",
      "A starting character has 2 Expert skills (+2); this sheet has 1.",
    ]);
  });

  it("relaxes the starting spread after level 1 but keeps the +3 cap", () => {
    const build = starter({
      level: 3,
      attributes: { might: 3, agility: 2, mind: 1, charm: 0 },
      skills: [
        { name: "Stealth", tier: 3 },
        { name: "Melee", tier: 3 },
      ],
    });
    expect(validateCharacterBuild(build)).toEqual([]);
    build.attributes.might = 4;
    expect(validateCharacterBuild(build)).toEqual([
      { field: "might", message: "Might can be at most +3." },
    ]);
  });

  it("gives an advanced or homebrew build no rule warnings", () => {
    const build = starter({
      build: "Homebrew",
      attributes: { might: 4, agility: 4, mind: 0, charm: 0 },
    });
    expect(validateCharacterBuild(build)).toEqual([]);
  });

  it("treats an empty Build as Starter", () => {
    const build = starter({
      build: "  ",
      attributes: { might: 3, agility: 3, mind: 0, charm: 0 },
    });
    expect(validateCharacterBuild(build).length).toBeGreaterThan(0);
  });

  it("warns when a skill is listed twice, ignoring case", () => {
    const build = starter({ build: "Advanced" });
    build.skills.push({ name: " stealth ", tier: 1 });
    expect(validateCharacterBuild(build)).toEqual([
      { field: "skills", message: "stealth is listed more than once." },
    ]);
  });

  it("does not let unnamed skills fill the starter tiers", () => {
    const build = starter();
    build.skills = build.skills.map((s) => ({ ...s, name: "" }));
    const fields = validateCharacterBuild(build).map((i) => i.field);
    expect(fields.filter((f) => f === "skills")).toHaveLength(9);
    expect(validateCharacterBuild(build)[0]).toEqual({
      field: "skills",
      message: "Every skill needs a name.",
    });
  });

  it("always checks level range and skill tiers, even for homebrew", () => {
    const issues = validateCharacterBuild(
      starter({
        build: "Homebrew",
        level: 8,
        skills: [{ name: "Hacking", tier: 4 }],
      }),
    );
    expect(issues.map((i) => i.field)).toEqual(["level", "skills"]);
  });
});

describe("readEsserCharacter (#5838)", () => {
  const withValues = (
    values: Record<string, StatSheetField["value"]>,
    skillRows: NonNullable<StatSheetField["rows"]> = [],
  ): StatSheetField[] =>
    ESSER_CHARACTER_TEMPLATE.fields.map((f) => {
      if (f.id === "skills") return { ...f, rows: skillRows };
      return f.id in values ? { ...f, value: values[f.id] } : f;
    });

  it("reads attributes, level, build and skills from the template", () => {
    const { build, issues } = readEsserCharacter(
      withValues({ might: 2, agility: 1, mind: "+0", level: 2 }, [
        { skill: "Melee", alias: "Close Combat", tier: 3, attribute: "Might" },
        { skill: "Interface", tier: "2" },
        { skill: "", tier: "" },
      ]),
    );
    expect(issues).toEqual([]);
    expect(build).toEqual({
      level: 2,
      build: "",
      attributes: { might: 2, agility: 1, mind: 0, charm: 0 },
      skills: [
        { name: "Melee", tier: 3 },
        { name: "Interface", tier: 2 },
      ],
    });
  });

  it("reads a fresh sheet as a level 1 Starter with +0 attributes", () => {
    const { build, issues } = readEsserCharacter(
      ESSER_CHARACTER_TEMPLATE.fields,
    );
    expect(issues).toEqual([]);
    expect(build).toEqual({
      level: 1,
      build: "",
      attributes: { might: 0, agility: 0, mind: 0, charm: 0 },
      skills: [],
    });
  });

  it("reads an empty sheet without throwing", () => {
    const { build, issues } = readEsserCharacter([]);
    expect(issues).toEqual([]);
    expect(build.level).toBe(1);
    expect(build.skills).toEqual([]);
    expect(validateCharacterBuild(build).map((i) => i.field)).toEqual([
      "attributes",
      "skills",
      "skills",
      "skills",
    ]);
  });

  it("reports a non-numeric level instead of reading it as level 1 silently", () => {
    const { build, issues } = readEsserCharacter([
      { id: "level", label: "Level", type: "number", value: "many" },
    ]);
    expect(build.level).toBe(1);
    expect(issues).toEqual([
      { field: "level", message: "Level is not a number; counted as 1." },
    ]);
  });

  it("leaves out and reports a skill row with a tier but no name", () => {
    const { build, issues } = readEsserCharacter([
      {
        id: "skills",
        label: "Skills",
        type: "item-table",
        rows: [
          { skill: "  ", tier: 3 },
          { skill: "Stealth", tier: 2 },
        ],
      },
    ]);
    expect(build.skills).toEqual([{ name: "Stealth", tier: 2 }]);
    expect(issues).toEqual([
      {
        field: "skills",
        message: "A skill with tier +3 has no name; it was left out.",
      },
    ]);
  });

  it("counts broken values as +0 and reports them", () => {
    const { build, issues } = readEsserCharacter([
      { id: "might", label: "Might", type: "number", value: "strong" },
      {
        id: "skills",
        label: "Skills",
        type: "item-table",
        rows: [{ skill: "Stealth", tier: "lots" }],
      },
    ]);
    expect(build.attributes).toEqual({
      might: 0,
      agility: 0,
      mind: 0,
      charm: 0,
    });
    expect(build.skills).toEqual([]);
    expect(build.level).toBe(1);
    expect(issues.map((i) => i.field)).toEqual(["might", "skills"]);
  });
});
