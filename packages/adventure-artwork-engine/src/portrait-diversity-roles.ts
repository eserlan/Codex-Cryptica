import type { ProposalIdentityContextData } from "schema";
import {
  extractExplicitAncestry,
  PORTRAIT_ANCESTRY_TOKENS as ANCESTRY_TOKENS,
} from "../../schema/src/npc-portrait-identity";
import { isPortraitExpressionCue } from "./cues";

export interface PortraitProposalInput {
  readonly key?: string;
  readonly type?: string;
  readonly genre: string;
  readonly archetype: string;
  readonly requiredPrimary: readonly string[];
  readonly requiredDemographic: readonly string[];
  readonly optionalCues: readonly string[];
  /** The character's own posture and hands; replaces the picked pose (#6367). */
  readonly bearingCues?: readonly string[];
  readonly identityContext?: ProposalIdentityContextData;
}

export interface ExplicitPortraitConstraints {
  readonly age: string | null;
  readonly genderPresentation: string | null;
  readonly ancestry: string | null;
  readonly roles: readonly string[];
  readonly setting: "interior" | "exterior" | null;
  /** The expression the cues name from the studio's list, if any. */
  readonly expression: string | null;
  readonly lighting: string | null;
  readonly daypart: string | null;
  readonly features: readonly string[];
}

export const GENERAL_POSE_IDS: readonly string[] = [
  "mid-stride",
  "leaning-negotiation",
  "watchful-perch",
  "glancing-over-shoulder",
  "gesturing-address",
  "arms-behind-back",
];

export const ROLE_POSE_POOL: Readonly<Record<string, readonly string[]>> = {
  corporate: [
    "seated-command",
    "arms-behind-back",
    "leaning-negotiation",
    "mid-stride",
  ],
  executive: [
    "seated-command",
    "arms-behind-back",
    "leaning-negotiation",
    "mid-stride",
  ],
  fixer: [
    "leaning-negotiation",
    "watchful-perch",
    "gesturing-address",
    "seated-command",
  ],
  hacker: [
    "hunched-study",
    "watchful-perch",
    "side-tinkering",
    "glancing-over-shoulder",
  ],
  netrunner: [
    "hunched-study",
    "watchful-perch",
    "side-tinkering",
    "glancing-over-shoulder",
  ],
  medtech: [
    "preparing-craft",
    "hunched-study",
    "crouched-inspecting",
    "leaning-negotiation",
  ],
  medic: [
    "preparing-craft",
    "hunched-study",
    "crouched-inspecting",
    "leaning-negotiation",
  ],
  doctor: [
    "preparing-craft",
    "hunched-study",
    "crouched-inspecting",
    "leaning-negotiation",
  ],
  solo: [
    "imposing-stance",
    "mid-stride",
    "watchful-perch",
    "glancing-over-shoulder",
  ],
  mercenary: [
    "imposing-stance",
    "mid-stride",
    "watchful-perch",
    "glancing-over-shoulder",
  ],
  bodyguard: [
    "imposing-stance",
    "arms-behind-back",
    "watchful-perch",
    "mid-stride",
  ],
  techie: [
    "side-tinkering",
    "crouched-inspecting",
    "preparing-craft",
    "hunched-study",
  ],
  engineer: [
    "side-tinkering",
    "crouched-inspecting",
    "preparing-craft",
    "hunched-study",
  ],
  mechanic: [
    "side-tinkering",
    "crouched-inspecting",
    "preparing-craft",
    "watchful-perch",
  ],
  official: [
    "seated-command",
    "arms-behind-back",
    "gesturing-address",
    "leaning-negotiation",
  ],
  noble: [
    "seated-command",
    "arms-behind-back",
    "gesturing-address",
    "mid-stride",
  ],
  elder: [
    "seated-command",
    "arms-behind-back",
    "gesturing-address",
    "leaning-negotiation",
  ],
  merchant: [
    "leaning-negotiation",
    "preparing-craft",
    "gesturing-address",
    "watchful-perch",
  ],
  innkeeper: [
    "leaning-negotiation",
    "preparing-craft",
    "gesturing-address",
    "watchful-perch",
  ],
  scholar: [
    "hunched-study",
    "preparing-craft",
    "gesturing-address",
    "arms-behind-back",
  ],
  wizard: [
    "hunched-study",
    "gesturing-address",
    "preparing-craft",
    "arms-behind-back",
  ],
  necromancer: [
    "hunched-study",
    "gesturing-address",
    "imposing-stance",
    "glancing-over-shoulder",
  ],
  witch: [
    "preparing-craft",
    "hunched-study",
    "gesturing-address",
    "crouched-inspecting",
  ],
  cleric: [
    "gesturing-address",
    "arms-behind-back",
    "preparing-craft",
    "hunched-study",
  ],
  warlock: [
    "glancing-over-shoulder",
    "gesturing-address",
    "hunched-study",
    "imposing-stance",
  ],
  healer: [
    "preparing-craft",
    "crouched-inspecting",
    "gesturing-address",
    "watchful-perch",
  ],
  druid: [
    "crouched-inspecting",
    "preparing-craft",
    "watchful-perch",
    "mid-stride",
  ],
  smith: [
    "side-tinkering",
    "preparing-craft",
    "imposing-stance",
    "watchful-perch",
  ],
  guard: [
    "imposing-stance",
    "watchful-perch",
    "mid-stride",
    "arms-behind-back",
  ],
  fighter: [
    "imposing-stance",
    "mid-stride",
    "watchful-perch",
    "glancing-over-shoulder",
  ],
  paladin: [
    "imposing-stance",
    "arms-behind-back",
    "mid-stride",
    "gesturing-address",
  ],
  barbarian: [
    "imposing-stance",
    "mid-stride",
    "crouched-inspecting",
    "glancing-over-shoulder",
  ],
  monk: [
    "arms-behind-back",
    "mid-stride",
    "crouched-inspecting",
    "watchful-perch",
  ],
  ranger: [
    "crouched-inspecting",
    "mid-stride",
    "watchful-perch",
    "glancing-over-shoulder",
  ],
  explorer: [
    "mid-stride",
    "crouched-inspecting",
    "watchful-perch",
    "glancing-over-shoulder",
  ],
  traveller: [
    "mid-stride",
    "watchful-perch",
    "glancing-over-shoulder",
    "leaning-negotiation",
  ],
  rogue: [
    "glancing-over-shoulder",
    "watchful-perch",
    "leaning-negotiation",
    "crouched-inspecting",
  ],
  bandit: [
    "glancing-over-shoulder",
    "watchful-perch",
    "imposing-stance",
    "crouched-inspecting",
  ],
  informant: [
    "leaning-negotiation",
    "glancing-over-shoulder",
    "watchful-perch",
    "gesturing-address",
  ],
  urchin: [
    "crouched-inspecting",
    "glancing-over-shoulder",
    "watchful-perch",
    "mid-stride",
  ],
  bard: [
    "gesturing-address",
    "leaning-negotiation",
    "watchful-perch",
    "mid-stride",
  ],
  cultist: [
    "gesturing-address",
    "hunched-study",
    "glancing-over-shoulder",
    "imposing-stance",
  ],
  worker: ["side-tinkering", "preparing-craft", "mid-stride", "watchful-perch"],
};

const AGE_TOKENS = new Set([
  "child",
  "teen",
  "young",
  "adult",
  "middle-aged",
  "aged",
]);

const AGE_TOKEN_ALIASES: Readonly<Record<string, string>> = {
  child: "child",
  kid: "child",
  "street-child": "child",
  teen: "teen",
  teenager: "teen",
  adolescent: "teen",
  youth: "teen",
  young: "young",
  "young-adult": "young",
  "middle-aged": "middle-aged",
  middleaged: "middle-aged",
  aged: "aged",
  elder: "aged",
  elderly: "aged",
  old: "aged",
  ancient: "aged",
  senior: "aged",
  adult: "adult",
};

/** Normalizes a raw age token or synonym to a canonical `PORTRAIT_AGES` id, or `null` if not an age token. */
function normalizeAgeToken(raw: string): string | null {
  const token = normalizeToken(raw);
  return Object.hasOwn(AGE_TOKEN_ALIASES, token)
    ? AGE_TOKEN_ALIASES[token]!
    : null;
}

/** Resolves the most specific canonical age from tokens, preferring specific ages over broad `"adult"`. */
export function resolveExplicitAge(tokens: readonly string[]): string | null {
  const normalized: string[] = [];
  for (const token of tokens) {
    const age = normalizeAgeToken(token);
    if (age && !normalized.includes(age)) normalized.push(age);
  }
  if (normalized.length === 0) return null;
  return normalized.find((age) => age !== "adult") ?? normalized[0] ?? null;
}
export const GENDER_TOKENS = new Set(["female", "male", "androgynous"]);
const EXTERIOR_SETTINGS = new Set([
  "exterior",
  "forest",
  "woodland",
  "mountain",
  "hills",
  "plains",
  "desert",
  "swamp",
  "river",
  "coast",
  "ocean",
  "island",
  "tundra",
  "road",
  "wilderness",
  "farm",
  "harbour",
  "market",
]);
const INTERIOR_SETTINGS = new Set([
  "interior",
  "tavern",
  "castle",
  "temple",
  "laboratory",
  "town-hall",
  "space-station",
  "starship",
]);
const LIGHTING_TOKENS = new Set([
  "sunlit",
  "moonlit",
  "starlit",
  "torchlit",
  "candlelit",
  "firelit",
  "lanternlit",
  "neon-lit",
  "emergency-lighting",
]);
const DAYPART_TOKENS = new Set(["day", "noon", "night", "dawn", "dusk"]);

export const LIGHTING_LABELS: Readonly<Record<string, string>> = {
  sunlit: "Sunlit",
  moonlit: "Moonlit",
  starlit: "Starlit",
  torchlit: "Torchlit",
  candlelit: "Candlelit",
  firelit: "Firelit",
  lanternlit: "Lanternlit",
  "neon-lit": "Neon-lit",
  "emergency-lighting": "Emergency lighting",
};

function normalizeToken(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, "-");
}

function collectProposalTokens(proposal: PortraitProposalInput): string[] {
  const raw = [
    ...proposal.requiredDemographic,
    ...proposal.requiredPrimary,
    ...proposal.optionalCues,
    ...proposal.archetype.split("+"),
  ];
  const seen = new Set<string>();
  for (const entry of raw) {
    const token = normalizeToken(entry);
    if (token) seen.add(token);
  }
  return [...seen];
}

function resolveExplicitSetting(
  tokens: readonly string[],
): "interior" | "exterior" | null {
  if (tokens.includes("exterior")) return "exterior";
  if (tokens.includes("interior")) return "interior";
  if (tokens.some((token) => EXTERIOR_SETTINGS.has(token))) return "exterior";
  if (tokens.some((token) => INTERIOR_SETTINGS.has(token))) return "interior";
  return null;
}

function isNonFeatureConstraintToken(token: string): boolean {
  return (
    normalizeAgeToken(token) !== null ||
    AGE_TOKENS.has(token) ||
    GENDER_TOKENS.has(token) ||
    ANCESTRY_TOKENS.has(token) ||
    LIGHTING_TOKENS.has(token) ||
    DAYPART_TOKENS.has(token) ||
    EXTERIOR_SETTINGS.has(token) ||
    INTERIOR_SETTINGS.has(token) ||
    Object.hasOwn(ROLE_POSE_POOL, token)
  );
}

/** Extracts explicit demographic, ancestry, role, setting and lighting constraints from a proposal. */
export function extractExplicitPortraitConstraints(
  proposal: PortraitProposalInput,
): ExplicitPortraitConstraints {
  const tokens = collectProposalTokens(proposal);
  const age = resolveExplicitAge(tokens);

  return {
    age,
    genderPresentation:
      tokens.find((token) => GENDER_TOKENS.has(token)) ?? null,
    ancestry: extractExplicitAncestry(proposal),
    roles: tokens.filter((token) => Object.hasOwn(ROLE_POSE_POOL, token)),
    setting: resolveExplicitSetting(tokens),
    expression: tokens.find(isPortraitExpressionCue) ?? null,
    lighting: tokens.find((token) => LIGHTING_TOKENS.has(token)) ?? null,
    daypart: tokens.find((token) => DAYPART_TOKENS.has(token)) ?? null,
    features: tokens.filter(
      (token) =>
        !isNonFeatureConstraintToken(token) && !isPortraitExpressionCue(token),
    ),
  };
}
