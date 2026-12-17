import type { AdminNpcVisualIdentity } from "./admin-artwork";
import type { ProposalIdentityContextData } from "./proposal-identity-context";

export type GenreStyleBucket = "tech" | "historical";

export interface PortraitProposalLike {
  readonly genre: string;
  readonly archetype: string;
  readonly requiredPrimary: readonly string[];
  readonly requiredDemographic: readonly string[];
  readonly optionalCues: readonly string[];
  readonly identityContext?: ProposalIdentityContextData;
}

export interface PortraitCompositionAxes {
  readonly pose: string;
  readonly framing: string;
  readonly cameraAngle: string;
  readonly expression: string;
  readonly age: string;
  readonly physique: string;
  readonly genderPresentation: string;
  readonly lightingMood: string;
}

export interface PortraitPromptClauses {
  readonly lightingMood?: string | null;
  readonly expression?: string | null;
  readonly pose?: string | null;
  readonly framing?: string | null;
  readonly cameraAngle?: string | null;
  readonly age?: string | null;
  readonly physique?: string | null;
  readonly genderPresentation?: string | null;
}

export interface NpcIdentityCandidateData {
  readonly genre: string;
  readonly archetype: string;
  readonly requiredPrimary: readonly string[];
  readonly requiredDemographic: readonly string[];
  readonly optionalCues: readonly string[];
  readonly identityContext?: ProposalIdentityContextData;
  readonly composition: PortraitCompositionAxes;
  readonly clauses?: PortraitPromptClauses;
  readonly previousSummary?: string;
  readonly collectionSummary?: string;
  readonly preservedIdentity?: AdminNpcVisualIdentity;
  /** Enforce ANCESTRY_CONFLICTS checks (default: true when omitted). */
  readonly enforceAncestryConflicts?: boolean;
}

export interface NpcIdentityLlmMessage {
  readonly role: "system" | "user";
  readonly content: string;
}

export type NpcVisualIdentityValidationResult =
  | { readonly ok: true; readonly value: AdminNpcVisualIdentity }
  | { readonly ok: false; readonly issues: readonly string[] };

export interface NpcPortraitEnrichment {
  readonly prompt: string;
  readonly identity: AdminNpcVisualIdentity;
}

export type NpcPortraitEnrichmentValidationResult =
  | { readonly ok: true; readonly value: NpcPortraitEnrichment }
  | { readonly ok: false; readonly issues: readonly string[] };

export interface IdentityValidationContext {
  readonly composition: Pick<
    PortraitCompositionAxes,
    "age" | "genderPresentation" | "physique"
  > &
    Partial<
      Pick<
        PortraitCompositionAxes,
        "pose" | "framing" | "cameraAngle" | "expression" | "lightingMood"
      >
    >;
  readonly genreBucket?: GenreStyleBucket;
  readonly explicit?: {
    readonly ancestry: string | null;
    readonly identityContext?: ProposalIdentityContextData;
  };
  readonly preservedIdentity?: AdminNpcVisualIdentity;
  /** Enforce ANCESTRY_CONFLICTS checks (default: true when omitted). */
  readonly enforceAncestryConflicts?: boolean;
}

export interface BuildNpcSubjectTextOptions {
  /** Include explicit requested complexion/hair facets in the subject line (default: true). */
  readonly includeExplicitAppearance?: boolean;
}

const TECH_GENRES = new Set([
  "cyberpunk",
  "science-fiction",
  "contemporary",
  "urban-noir",
  "mecha",
  "space-western",
  "superhero",
  "post-apocalyptic",
]);

/** Maps a demand genre slug to its tech-vs-historical phrasing bucket. */
export function genreStyleBucket(genre: string): GenreStyleBucket {
  return TECH_GENRES.has(genre.trim().toLowerCase()) ? "tech" : "historical";
}

const MEDIEVAL_FANTASY_GENRES = new Set(["fantasy", "dark-fantasy"]);

/** True when a genre slug expects pre-industrial medieval-fantasy attire, props, and arms. */
export function isMedievalFantasyGenre(genre: string | undefined): boolean {
  return Boolean(
    genre && MEDIEVAL_FANTASY_GENRES.has(genre.trim().toLowerCase()),
  );
}

export const PORTRAIT_ANCESTRY_TOKENS = new Set([
  "human",
  "elf",
  "dwarf",
  "halfling",
  "half-elf",
  "half-orc",
  "orc",
  "tiefling",
  "dragonborn",
  "aasimar",
  "goliath",
  "gnome",
  "goblin",
]);

export function collectIdentityTokens(
  proposal: PortraitProposalLike,
): Set<string> {
  return new Set(
    [
      ...proposal.requiredDemographic,
      ...proposal.requiredPrimary,
      ...proposal.optionalCues,
      ...proposal.archetype.split("+"),
    ]
      .map((token) => token.trim().toLowerCase().replace(/\s+/g, "-"))
      .filter(Boolean),
  );
}

/** Extracts the first explicit ancestry cue from proposal facets or archetype. */
export function extractExplicitAncestry(
  proposal: PortraitProposalLike,
): string | null {
  for (const token of collectIdentityTokens(proposal)) {
    if (PORTRAIT_ANCESTRY_TOKENS.has(token)) return token;
  }
  return null;
}

const ENRICHMENT_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["prompt", "identity"],
  properties: {
    prompt: { type: "string", minLength: 1 },
    identity: {
      type: "object",
      additionalProperties: false,
      required: [
        "apparentAge",
        "physique",
        "presentation",
        "faceMorphology",
        "hairAndGrooming",
        "complexionAndMarks",
        "attireAndAccessories",
        "speciesTraits",
      ],
      properties: {
        apparentAge: { type: "string", minLength: 1 },
        physique: { type: "string", minLength: 1 },
        presentation: { type: "string", minLength: 1 },
        faceMorphology: { type: "string", minLength: 1 },
        hairAndGrooming: { type: "string", minLength: 1 },
        complexionAndMarks: { type: "string", minLength: 1 },
        attireAndAccessories: { type: "string", minLength: 1 },
        speciesTraits: {
          anyOf: [{ type: "string" }, { type: "null" }],
        },
      },
    },
  },
} as const;

/** Returns a flat JSON Schema (no `$ref`, no `maxLength`) describing `{ prompt, identity }` for structured LLM calls. */
export function getNpcVisualIdentityJsonSchema(): Record<string, unknown> {
  return structuredClone(ENRICHMENT_JSON_SCHEMA) as unknown as Record<
    string,
    unknown
  >;
}
