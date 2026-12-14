import { isNpcAncestryCue, isNpcGenericRoleCue, isNpcPersonCue } from "../cues";
import type { ArtworkDemandGenre } from "../demand-telemetry";
import {
  IDENTITY_FACET_RESOLUTIONS,
  type ApprovedNpcIdentityHandoff,
  type IdentityFacetResolution,
} from "../npc-identity-schema";
import {
  BUNDLED_COMPILED_NPC_IDENTITY_VOCABULARY,
  NPC_IDENTITY_LIMITS,
  isSupportedIdentityTerm,
  type CompiledNpcIdentityVocabulary,
} from "../npc-identity-vocabulary";

export const NPC_IDENTITY_DEMAND_VERSION = 1 as const;
export const IDENTITY_DEMAND_PROTOCOL = 1 as const;
export const IDENTITY_DEMAND_THRESHOLDS = Object.freeze({
  minObservations: 5,
  minDays: 2,
} as const);
export const IDENTITY_DEMAND_RETENTION_DAYS = 180 as const;

export const IDENTITY_DEMAND_FACETS = [
  "nationality",
  "culturalHeritage",
  "complexion",
  "hairColour",
  "hairTexture",
] as const;
export type IdentityDemandFacet = (typeof IDENTITY_DEMAND_FACETS)[number];

export const IDENTITY_DEMAND_MULTI_FACETS = [
  "nationality",
  "culturalHeritage",
  "hairColour",
] as const;
export type IdentityDemandMultiFacet =
  (typeof IDENTITY_DEMAND_MULTI_FACETS)[number];

export const IDENTITY_DEMAND_SINGLE_FACETS = [
  "complexion",
  "hairTexture",
] as const;
export type IdentityDemandSingleFacet =
  (typeof IDENTITY_DEMAND_SINGLE_FACETS)[number];

export const IDENTITY_DEMAND_OUTCOME_BUCKETS = [
  "exact",
  "partial",
  "fallback",
  "missing",
  "excluded",
] as const;
export type IdentityDemandOutcomeBucket =
  (typeof IDENTITY_DEMAND_OUTCOME_BUCKETS)[number];

export interface NpcIdentityFacetList {
  status: IdentityFacetResolution;
  values: string[];
}

export interface NpcIdentityFacetSingle {
  status: IdentityFacetResolution;
  value: string | null;
}

export interface NpcIdentityDemand {
  version: 1;
  nationality: NpcIdentityFacetList;
  culturalHeritage: NpcIdentityFacetList;
  complexion: NpcIdentityFacetSingle;
  hairColour: NpcIdentityFacetList;
  hairTexture: NpcIdentityFacetSingle;
}

export interface IdentityDemandCoverage {
  explicit: number;
  unspecified: number;
  ambiguous: number;
  contradictory: number;
  historicalUnknown: number;
}

export interface IdentityDemandItem {
  requestedGenre: ArtworkDemandGenre;
  roleCue: string;
  facet: IdentityDemandFacet;
  value: string;
  outcomeBucket: IdentityDemandOutcomeBucket;
  observationCount: number;
  distinctDays: number;
}

export interface IdentityDemandCoarseItem {
  facet: IdentityDemandFacet;
  value: string;
  observationCount: number;
  distinctDays: number;
}

export interface IdentityDemandStatusSummary {
  facet: IdentityDemandFacet;
  resolution: Exclude<IdentityFacetResolution, "explicit" | "unspecified">;
  observationCount: number;
  distinctDays: number;
}

export interface IdentityDemandExport {
  protocolVersion: 1;
  countUnit: "facet-observations";
  coverageCountUnit: "observations";
  thresholds: { minObservations: number; minDays: number };
  retentionDays: number;
  coverage: IdentityDemandCoverage;
  items: IdentityDemandItem[];
  coarseItems: IdentityDemandCoarseItem[];
  statusSummary: IdentityDemandStatusSummary[];
  suppressed: { cells: number; observations: number };
  truncated: boolean;
}

export interface IdentityFacetRowInput {
  readonly facet: IdentityDemandFacet;
  readonly resolution: Exclude<IdentityFacetResolution, "unspecified">;
  readonly value: string;
}

const DEMAND_ROOT_KEYS = ["version", ...IDENTITY_DEMAND_FACETS] as const;
const MULTI_FACET_KEYS = ["status", "values"] as const;
const SINGLE_FACET_KEYS = ["status", "value"] as const;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasExactKeys(
  record: Record<string, unknown>,
  expected: readonly string[],
): boolean {
  const keys = Object.keys(record);
  if (keys.length !== expected.length) return false;
  return expected.every((key) => Object.hasOwn(record, key));
}

function isResolution(value: unknown): value is IdentityFacetResolution {
  return (
    typeof value === "string" &&
    (IDENTITY_FACET_RESOLUTIONS as readonly string[]).includes(value)
  );
}

function parseExplicitMultiValues(
  values: readonly unknown[],
  facet: IdentityDemandMultiFacet,
  vocab: CompiledNpcIdentityVocabulary,
): string[] | null {
  const max = NPC_IDENTITY_LIMITS.maxValuesPerDimension[facet];
  if (values.length === 0 || values.length > max) return null;
  const seen = new Set<string>();
  for (const item of values) {
    if (
      typeof item !== "string" ||
      seen.has(item) ||
      !isSupportedIdentityTerm(facet, item, vocab)
    ) {
      return null;
    }
    seen.add(item);
  }
  return [...seen].sort();
}

function parseMultiFacet(
  raw: unknown,
  facet: IdentityDemandMultiFacet,
  vocab: CompiledNpcIdentityVocabulary,
): NpcIdentityFacetList | null {
  if (!isPlainRecord(raw) || !hasExactKeys(raw, MULTI_FACET_KEYS)) return null;
  const { status, values } = raw;
  if (!isResolution(status) || !Array.isArray(values)) return null;
  if (status !== "explicit") {
    return values.length === 0 ? { status, values: [] } : null;
  }
  const parsed = parseExplicitMultiValues(values, facet, vocab);
  return parsed ? { status: "explicit", values: parsed } : null;
}

function parseSingleFacet(
  raw: unknown,
  facet: IdentityDemandSingleFacet,
  vocab: CompiledNpcIdentityVocabulary,
): NpcIdentityFacetSingle | null {
  if (!isPlainRecord(raw) || !hasExactKeys(raw, SINGLE_FACET_KEYS)) return null;
  const { status, value } = raw;
  if (!isResolution(status)) return null;
  if (status !== "explicit") {
    return value === null ? { status, value: null } : null;
  }
  if (
    typeof value !== "string" ||
    !isSupportedIdentityTerm(facet, value, vocab)
  ) {
    return null;
  }
  return { status: "explicit", value };
}

/** Validates and canonicalises a wire `NpcIdentityDemand` payload against the reviewed identity vocabulary. */
export function parseNpcIdentityDemand(
  raw: unknown,
  vocab: CompiledNpcIdentityVocabulary = BUNDLED_COMPILED_NPC_IDENTITY_VOCABULARY,
): NpcIdentityDemand | null {
  if (!isPlainRecord(raw) || !hasExactKeys(raw, DEMAND_ROOT_KEYS)) return null;
  if (raw.version !== NPC_IDENTITY_DEMAND_VERSION) return null;
  const nationality = parseMultiFacet(raw.nationality, "nationality", vocab);
  const culturalHeritage = parseMultiFacet(
    raw.culturalHeritage,
    "culturalHeritage",
    vocab,
  );
  const complexion = parseSingleFacet(raw.complexion, "complexion", vocab);
  const hairColour = parseMultiFacet(raw.hairColour, "hairColour", vocab);
  const hairTexture = parseSingleFacet(raw.hairTexture, "hairTexture", vocab);
  if (
    !nationality ||
    !culturalHeritage ||
    !complexion ||
    !hairColour ||
    !hairTexture
  ) {
    return null;
  }
  return {
    version: NPC_IDENTITY_DEMAND_VERSION,
    nationality,
    culturalHeritage,
    complexion,
    hairColour,
    hairTexture,
  };
}

/** Projects a local `#5959` `ApprovedNpcIdentityHandoff` into the bounded wire `NpcIdentityDemand`. */
export function toNpcIdentityDemand(
  handoff: ApprovedNpcIdentityHandoff,
  vocab: CompiledNpcIdentityVocabulary = BUNDLED_COMPILED_NPC_IDENTITY_VOCABULARY,
): NpcIdentityDemand | null {
  return parseNpcIdentityDemand(
    {
      version: NPC_IDENTITY_DEMAND_VERSION,
      nationality: {
        status: handoff.nationality.status,
        values: [...handoff.nationality.values],
      },
      culturalHeritage: {
        status: handoff.culturalHeritage.status,
        values: [...handoff.culturalHeritage.values],
      },
      complexion: {
        status: handoff.visualAppearance.complexion.status,
        value: handoff.visualAppearance.complexion.value,
      },
      hairColour: {
        status: handoff.visualAppearance.hairColour.status,
        values: [...handoff.visualAppearance.hairColour.values],
      },
      hairTexture: {
        status: handoff.visualAppearance.hairTexture.status,
        value: handoff.visualAppearance.hairTexture.value,
      },
    },
    vocab,
  );
}

/** Derives the single unambiguous NPC role cue from reviewed `knownCues`, or `""` when absent/ambiguous. */
export function roleCueFromKnownCues(knownCues: readonly string[]): string {
  const roles = knownCues.filter(
    (cue) => isNpcPersonCue(cue) && !isNpcAncestryCue(cue),
  );
  const specific = roles.filter((cue) => !isNpcGenericRoleCue(cue));
  const anchors = specific.length ? specific : roles;
  return anchors.length === 1 ? anchors[0]! : "";
}

/** Classifies an observation's overall identity coverage status (precedence: explicit > contradictory > ambiguous > unspecified). */
export function classifyObservationCoverage(
  identity: NpcIdentityDemand,
): IdentityFacetResolution {
  const statuses = IDENTITY_DEMAND_FACETS.map(
    (facet) => identity[facet].status,
  );
  if (statuses.includes("explicit")) return "explicit";
  if (statuses.includes("contradictory")) return "contradictory";
  if (statuses.includes("ambiguous")) return "ambiguous";
  return "unspecified";
}

/** Expands non-unspecified facets of a validated `NpcIdentityDemand` into canonical aggregate rows. */
export function toIdentityFacetRows(
  identity: NpcIdentityDemand,
): IdentityFacetRowInput[] {
  const rows: IdentityFacetRowInput[] = [];
  for (const facet of IDENTITY_DEMAND_MULTI_FACETS) {
    const entry = identity[facet];
    if (entry.status === "explicit") {
      for (const value of [...entry.values].sort()) {
        rows.push({ facet, resolution: "explicit", value });
      }
    } else if (entry.status !== "unspecified") {
      rows.push({ facet, resolution: entry.status, value: "" });
    }
  }
  for (const facet of IDENTITY_DEMAND_SINGLE_FACETS) {
    const entry = identity[facet];
    if (entry.status === "explicit" && entry.value !== null) {
      rows.push({ facet, resolution: "explicit", value: entry.value });
    } else if (entry.status !== "unspecified") {
      rows.push({ facet, resolution: entry.status, value: "" });
    }
  }
  return rows;
}
