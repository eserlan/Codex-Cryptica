import type { StatSheetField } from "schema";

/**
 * ESSER v2.0 build rules (#5838): adversary tiers and character build
 * checks. Every check returns plain-language warnings; none blocks a save.
 */

export interface EsserIssue {
  /** Sheet field id the issue is about. */
  field: string;
  message: string;
}

// ── Adversary tiers ─────────────────────────────────────────────────────

export type EsserTier = "minion" | "tough" | "elite" | "boss";

export interface EsserTierDefinition {
  label: string;
  description: string;
  /** Default Strike capacity. */
  strikes: number;
  /** Lowest valid capacity. Only a Boss may go above `strikes`. */
  minStrikes: number;
  bonusMin: number;
  bonusMax: number;
}

/**
 * The tier table from the rules. Boss capacity follows the table ("3+"),
 * not the quick reference ("2-3+"): owner decision on #5838.
 */
export const ESSER_ADVERSARY_TIERS: Readonly<
  Record<EsserTier, EsserTierDefinition>
> = {
  minion: {
    label: "Minion",
    description: "Weak or numerous",
    strikes: 1,
    minStrikes: 1,
    bonusMin: 0,
    bonusMax: 2,
  },
  tough: {
    label: "Tough",
    description: "Skilled or notable",
    strikes: 2,
    minStrikes: 2,
    bonusMin: 2,
    bonusMax: 4,
  },
  elite: {
    label: "Elite",
    description: "Dangerous or enhanced",
    strikes: 3,
    minStrikes: 3,
    bonusMin: 4,
    bonusMax: 5,
  },
  boss: {
    label: "Boss",
    description: "Main threat",
    strikes: 3,
    minStrikes: 3,
    bonusMin: 5,
    bonusMax: 6,
  },
};

export function parseEsserTier(text: unknown): EsserTier | null {
  if (typeof text !== "string") return null;
  const key = text.trim().toLowerCase();
  return Object.hasOwn(ESSER_ADVERSARY_TIERS, key) ? (key as EsserTier) : null;
}

function signed(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

export function validateAdversary(input: {
  tier: unknown;
  bonus: number;
  strikes: number;
}): EsserIssue[] {
  const tier = parseEsserTier(input.tier);
  if (!tier) {
    return [
      {
        field: "tier",
        message: "Tier should be Minion, Tough, Elite or Boss.",
      },
    ];
  }
  const def = ESSER_ADVERSARY_TIERS[tier];
  const issues: EsserIssue[] = [];

  if (!Number.isInteger(input.bonus)) {
    issues.push({ field: "bonus", message: "Bonus must be a whole number." });
  } else if (input.bonus < def.bonusMin || input.bonus > def.bonusMax) {
    issues.push({
      field: "bonus",
      message: `A ${def.label}'s bonus is usually ${signed(def.bonusMin)} to ${signed(def.bonusMax)}.`,
    });
  }

  if (!Number.isInteger(input.strikes) || input.strikes < 1) {
    issues.push({
      field: "strikes",
      message: "Strikes must be a whole number of at least 1.",
    });
  } else if (tier === "boss" && input.strikes < def.minStrikes) {
    issues.push({
      field: "strikes",
      message: `A Boss has at least ${def.minStrikes} Strikes.`,
    });
  } else if (tier !== "boss" && input.strikes !== def.strikes) {
    issues.push({
      field: "strikes",
      message: `A ${def.label} has ${def.strikes} Strike${def.strikes === 1 ? "" : "s"}.`,
    });
  }
  return issues;
}

// ── Characters ──────────────────────────────────────────────────────────

export const ESSER_ATTRIBUTES = ["might", "agility", "mind", "charm"] as const;
export type EsserAttribute = (typeof ESSER_ATTRIBUTES)[number];

export const ESSER_ATTRIBUTE_LABELS: Readonly<Record<EsserAttribute, string>> =
  { might: "Might", agility: "Agility", mind: "Mind", charm: "Charm" };

/** Skill tier bonus to name. Untrained skills are +0 and have no row. */
export const ESSER_SKILL_TIERS: Readonly<Record<1 | 2 | 3, string>> = {
  1: "Skilled",
  2: "Expert",
  3: "Master",
};

export const ESSER_LEVEL_MIN = 1;
export const ESSER_LEVEL_MAX = 7;
export const ESSER_ATTRIBUTE_MAX = 3;

/** Level 1 build: attributes +2/+1/+0/+0; 1 Master, 2 Expert, 3 Skilled. */
export const ESSER_STARTER_BUILD = {
  attributes: [2, 1, 0, 0],
  skillsPerTier: { 3: 1, 2: 2, 1: 3 },
} as const;

/** The `build` value that turns on the level-1 checks. */
export const ESSER_STARTER_BUILD_LABEL = "Starter";

export interface EsserSkill {
  name: string;
  tier: number;
}

export interface EsserCharacterBuild {
  level: number;
  /** "Starter" (default) or anything else for an advanced or homebrew build. */
  build: string;
  attributes: Record<EsserAttribute, number>;
  skills: EsserSkill[];
}

export function isEsserStarterBuild(build: string | undefined): boolean {
  const value = (build ?? "").trim().toLowerCase();
  return value === "" || value === ESSER_STARTER_BUILD_LABEL.toLowerCase();
}

function structuralIssues(build: EsserCharacterBuild): EsserIssue[] {
  const issues: EsserIssue[] = [];
  if (
    !Number.isInteger(build.level) ||
    build.level < ESSER_LEVEL_MIN ||
    build.level > ESSER_LEVEL_MAX
  ) {
    issues.push({
      field: "level",
      message: `Level must be a whole number from ${ESSER_LEVEL_MIN} to ${ESSER_LEVEL_MAX}.`,
    });
  }
  issues.push(...skillListIssues(build.skills));
  return issues;
}

/** Repeated skill names and tiers outside +1 to +3. */
function skillListIssues(skills: readonly EsserSkill[]): EsserIssue[] {
  const issues: EsserIssue[] = [];
  const seen = new Set<string>();
  for (const skill of skills) {
    const name = skill.name.trim();
    if (!name) {
      issues.push({ field: "skills", message: "Every skill needs a name." });
    }
    const key = name.toLowerCase();
    if (key && seen.has(key)) {
      issues.push({
        field: "skills",
        message: `${name} is listed more than once.`,
      });
    }
    seen.add(key);
    if (![1, 2, 3].includes(skill.tier)) {
      issues.push({
        field: "skills",
        message: `${name || "A skill"} needs a tier of +1, +2 or +3.`,
      });
    }
  }
  return issues;
}

function attributeIssues(build: EsserCharacterBuild): EsserIssue[] {
  const issues: EsserIssue[] = [];
  for (const attr of ESSER_ATTRIBUTES) {
    const value = build.attributes[attr];
    const label = ESSER_ATTRIBUTE_LABELS[attr];
    if (!Number.isInteger(value) || value < 0) {
      issues.push({
        field: attr,
        message: `${label} must be a whole number of +0 or more.`,
      });
    } else if (value > ESSER_ATTRIBUTE_MAX) {
      issues.push({
        field: attr,
        message: `${label} can be at most +${ESSER_ATTRIBUTE_MAX}.`,
      });
    }
  }
  return issues;
}

function starterIssues(build: EsserCharacterBuild): EsserIssue[] {
  const issues: EsserIssue[] = [];
  const attrs = ESSER_ATTRIBUTES.map((a) => build.attributes[a]).sort(
    (a, b) => b - a,
  );
  if (attrs.join() !== ESSER_STARTER_BUILD.attributes.join()) {
    issues.push({
      field: "attributes",
      message:
        "A starting character spreads +2, +1, +0, +0 across Might, Agility, Mind and Charm.",
    });
  }
  for (const tier of [3, 2, 1] as const) {
    const expected = ESSER_STARTER_BUILD.skillsPerTier[tier];
    const actual = build.skills.filter(
      (s) => s.tier === tier && s.name.trim() !== "",
    ).length;
    if (actual !== expected) {
      issues.push({
        field: "skills",
        message: `A starting character has ${expected} ${ESSER_SKILL_TIERS[tier]} skill${expected === 1 ? "" : "s"} (+${tier}); this sheet has ${actual}.`,
      });
    }
  }
  return issues;
}

/**
 * Checks a character against the build rules. Level, skill tiers and
 * repeated skills are always checked. A Starter build also checks the attribute cap, and at
 * level 1 the starting spread. Any other `build` value is advanced or
 * homebrew and gets no rule warnings. Never throws, never blocks.
 */
export function validateCharacterBuild(
  build: EsserCharacterBuild,
): EsserIssue[] {
  const issues = structuralIssues(build);
  if (!isEsserStarterBuild(build.build)) return issues;
  issues.push(...attributeIssues(build));
  if (build.level === ESSER_LEVEL_MIN) issues.push(...starterIssues(build));
  return issues;
}

// ── Reading a sheet ─────────────────────────────────────────────────────

type Row = NonNullable<StatSheetField["rows"]>[number];

function toNumber(value: unknown): number | null {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value.trim().replace(/^\+/, ""));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function isBlank(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  );
}

function cellText(row: Row, key: string): string {
  const value = row[key];
  return typeof value === "string" || typeof value === "number"
    ? String(value).trim()
    : "";
}

/**
 * Reads a number field. Blank means `fallback` silently; anything else that
 * is not a number also means `fallback`, and is reported.
 */
function readNumber(
  raw: unknown,
  fallback: number,
  report: () => EsserIssue,
  issues: EsserIssue[],
): number {
  const n = toNumber(raw);
  if (n === null && !isBlank(raw)) issues.push(report());
  return n ?? fallback;
}

/** Skill rows with a name and a numeric tier; others are reported. */
function readSkillRows(
  rows: readonly Row[],
  issues: EsserIssue[],
): EsserSkill[] {
  const skills: EsserSkill[] = [];
  for (const row of rows) {
    const name = cellText(row, "skill");
    const rawTier = cellText(row, "tier");
    if (!name && !rawTier) continue;
    const tier = toNumber(rawTier);
    if (tier === null) {
      issues.push({
        field: "skills",
        message: `${name || "A skill"} has no tier; it was left out.`,
      });
    } else if (!name) {
      issues.push({
        field: "skills",
        message: `A skill with tier +${tier} has no name; it was left out.`,
      });
    } else {
      skills.push({ name, tier });
    }
  }
  return skills;
}

/**
 * Pulls an ESSER character out of sheet fields (the built-in template's
 * field ids). Blank attributes count as +0 and a blank level as 1, as on a
 * fresh sheet; values that are not numbers get the same fallback and are
 * reported. Skill rows without a name or tier are left out and reported.
 */
export function readEsserCharacter(fields: readonly StatSheetField[]): {
  build: EsserCharacterBuild;
  issues: EsserIssue[];
} {
  const byId = new Map(fields.map((f) => [f.id, f]));
  const issues: EsserIssue[] = [];

  const attributes = {} as Record<EsserAttribute, number>;
  for (const attr of ESSER_ATTRIBUTES) {
    attributes[attr] = readNumber(
      byId.get(attr)?.value,
      0,
      () => ({
        field: attr,
        message: `${ESSER_ATTRIBUTE_LABELS[attr]} is not a number; counted as +0.`,
      }),
      issues,
    );
  }

  const skills = readSkillRows(byId.get("skills")?.rows ?? [], issues);

  const level = readNumber(
    byId.get("level")?.value,
    ESSER_LEVEL_MIN,
    () => ({
      field: "level",
      message: `Level is not a number; counted as ${ESSER_LEVEL_MIN}.`,
    }),
    issues,
  );
  const rawBuild = byId.get("build")?.value;
  const build = typeof rawBuild === "string" ? rawBuild : "";

  return { build: { level, build, attributes, skills }, issues };
}
