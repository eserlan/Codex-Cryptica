import type { IntendedPortraitComposition } from "./catalogue";
import {
  assemblePortraitPromptText,
  formatNpcPortraitPrompt,
  planForNpcComposition,
  planNpcPortraitComposition,
  type PortraitCompositionOptions,
  type PortraitCompositionPlan,
  type PortraitProposalInput,
} from "./portrait-diversity";
import {
  NPC_VISUAL_IDENTITY_FALLBACK_REASONS,
  NPC_VISUAL_IDENTITY_MAX_BYTES,
  NPC_VISUAL_IDENTITY_PROMPT_VERSION,
  NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
  NPC_VISUAL_IDENTITY_SOURCES,
  NpcVisualIdentityProvenanceSchema,
  NpcVisualIdentitySchema,
  type NpcVisualIdentity,
  type NpcVisualIdentityFallbackReason,
  type NpcVisualIdentityProvenance,
  type NpcVisualIdentitySource,
} from "./portrait-identity-schema";

export {
  planForNpcComposition,
  NPC_VISUAL_IDENTITY_FALLBACK_REASONS,
  NPC_VISUAL_IDENTITY_MAX_BYTES,
  NPC_VISUAL_IDENTITY_PROMPT_VERSION,
  NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
  NPC_VISUAL_IDENTITY_SOURCES,
  NpcVisualIdentityProvenanceSchema,
  NpcVisualIdentitySchema,
  type NpcVisualIdentity,
  type NpcVisualIdentityFallbackReason,
  type NpcVisualIdentityProvenance,
  type NpcVisualIdentitySource,
};

export interface NpcIdentityCandidate {
  readonly genre: string;
  readonly archetype: string;
  readonly requiredPrimary: readonly string[];
  readonly requiredDemographic: readonly string[];
  readonly optionalCues: readonly string[];
  readonly composition: Required<IntendedPortraitComposition>;
}

export interface NpcIdentityLlmMessage {
  readonly role: "system" | "user";
  readonly content: string;
}

export type NpcVisualIdentityValidationResult =
  | { readonly ok: true; readonly value: NpcVisualIdentity }
  | { readonly ok: false; readonly issues: readonly string[] };

export interface AssembleNpcPortraitOptions extends PortraitCompositionOptions {
  readonly identity?: NpcVisualIdentity | null;
  readonly composition?: Required<IntendedPortraitComposition>;
}

const IDENTITY_JSON_SCHEMA = {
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
  ],
  properties: {
    apparentAge: { type: "string", minLength: 1, maxLength: 60 },
    physique: { type: "string", minLength: 1, maxLength: 80 },
    presentation: { type: "string", minLength: 1, maxLength: 60 },
    faceMorphology: { type: "string", minLength: 1, maxLength: 160 },
    hairAndGrooming: { type: "string", minLength: 1, maxLength: 140 },
    complexionAndMarks: { type: "string", minLength: 1, maxLength: 140 },
    attireAndAccessories: { type: "string", minLength: 1, maxLength: 180 },
    speciesTraits: {
      anyOf: [{ type: "string", maxLength: 120 }, { type: "null" }],
    },
  },
} as const;

/** Returns a flat JSON Schema (no `$ref`) describing `NpcVisualIdentity` for structured LLM calls. */
export function getNpcVisualIdentityJsonSchema(): Record<string, unknown> {
  return structuredClone(IDENTITY_JSON_SCHEMA) as unknown as Record<
    string,
    unknown
  >;
}

const EMPTY_SPECIES_RE = /^(?:none|n\/a|not applicable|human|unspecified|-)$/i;
const EXACT_FILLER_RE =
  /^(?:none|n\/a|unknown|average|generic|standard|normal|default|unspecified|tbd)$/i;
const FILLER_PHRASE_RE =
  /\b(?:placeholder|tbd|lorem ipsum|n\/a|unspecified|generic (?:face|features|appearance|character|person|look)|typical (?:face|features|appearance|character)|standard (?:face|features|appearance|character)|ordinary looking)\b/i;
const BOILERPLATE_RE =
  /\b(?:no text|watermarks?|borders?|3:4|painterly|camera angle|ui)\b/i;

const AGE_CONFLICTS: Readonly<Record<string, RegExp>> = {
  aged: /\b(?:young|youth|youthful|teen|teenage|adolescent|child|boyish|girlish|twenties|20s|thirties|30s)\b/i,
  young:
    /\b(?:elder|elderly|old|aged|wizened|middle-aged|fifties|50s|sixties|60s|seventies|70s|eighties|80s|geriatric)\b/i,
  "middle-aged":
    /\b(?:teen|teenage|adolescent|child|twenties|20s|elderly|eighties|80s|nineties|90s|geriatric)\b/i,
  adult:
    /\b(?:child|teen|teenage|adolescent|elderly|seventies|70s|eighties|80s|nineties|90s|geriatric)\b/i,
};

const PRESENTATION_CONFLICTS: Readonly<Record<string, RegExp>> = {
  female: /\b(?:male|man|masculine man|gentleman|boy)\b/i,
  male: /\b(?:female|woman|feminine woman|lady|girl)\b/i,
  androgynous: /\b(?:male|female|man|woman|masculine man|feminine woman)\b/i,
};

const PHYSIQUE_CONFLICTS: Readonly<Record<string, RegExp>> = {
  "lean-wiry":
    /\b(?:heavy-set|heavyset|corpulent|portly|rotund|burly|hulking|obese|paunchy|stout)\b/i,
  "heavy-set":
    /\b(?:waifish|gaunt|emaciated|spindly|slight|slender|willowy|scrawny|thin|wiry)\b/i,
  "broad-stocky":
    /\b(?:waifish|spindly|frail|gaunt|slender|willowy|scrawny)\b/i,
  athletic: /\b(?:frail|obese|paunchy|emaciated|corpulent|rotund)\b/i,
};

const HISTORICAL_TECH_GEAR_RE =
  /\b(?:cybernetic|cyberware|neural|holographic|smartwatch|smartphone|headset|earpiece|datajack|neon|chrome implant|kevlar|tactical vest|hoodie|sneakers|baseball cap|sunglasses|aviators|laser|digital|bluetooth)\b/i;

const TECH_MEDIEVAL_GEAR_RE =
  /\b(?:chainmail|plate armour|plate armor|wizard hat|spellbook|parchment scroll|doublet|tabard)\b/i;

const BEARD_TERMS_RE =
  /\b(?:beard|bearded|goatee|moustache|mustache|muttonchops|full beard|stubble)\b/i;
const CLEAN_SHAVEN_RE = /\b(?:clean[- ]shaven|beardless|smooth[- ]cheeked)\b/i;

const ANCESTRY_CONFLICTS: Readonly<Record<string, RegExp>> = {
  human:
    /\b(?:pointed ears?|elven ears?|elf ears?|tusks?|orc tusks?|demon(?:ic)? horns?|ram horns?|curved horns?|bull horns?|tiefling|dragonborn|reptilian scales?|draconic scales?|prehensile tail|spade tail)\b/i,
  elf: /\b(?:tusks?|orc tusks?|demon(?:ic)? horns?|ram horns?|dragonborn|reptilian scales?)\b/i,
  "half-elf":
    /\b(?:tusks?|orc tusks?|demon(?:ic)? horns?|ram horns?|dragonborn|reptilian scales?)\b/i,
  dwarf:
    /\b(?:pointed ears?|elven ears?|tusks?|orc tusks?|demon(?:ic)? horns?|reptilian scales?|prehensile tail)\b/i,
  orc: /\b(?:elven ears?|pointed ears?|demon(?:ic)? horns?|dragonborn|reptilian scales?)\b/i,
  "half-orc":
    /\b(?:elven ears?|pointed ears?|demon(?:ic)? horns?|dragonborn|reptilian scales?)\b/i,
  tiefling: /\b(?:orc tusks?|dragonborn|reptilian scales?|elven ears?)\b/i,
  dragonborn: /\b(?:elven ears?|pointed ears?|orc tusks?)\b/i,
};

function normalizeRawIdentity(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const copy: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
  if (copy.speciesTraits === null) {
    delete copy.speciesTraits;
  } else if (typeof copy.speciesTraits === "string") {
    const trimmed = copy.speciesTraits.trim();
    if (!trimmed || EMPTY_SPECIES_RE.test(trimmed)) {
      delete copy.speciesTraits;
    }
  }
  return copy;
}

function collectIdentityTokens(proposal: PortraitProposalInput): Set<string> {
  return new Set(
    [
      ...proposal.requiredPrimary,
      ...proposal.requiredDemographic,
      ...proposal.optionalCues,
      ...proposal.archetype.split("+"),
    ]
      .map((token) => token.trim().toLowerCase().replace(/\s+/g, "-"))
      .filter(Boolean),
  );
}

function checkFillerAndBoilerplate(
  identity: NpcVisualIdentity,
  issues: string[],
): void {
  for (const [key, value] of Object.entries(identity)) {
    if (typeof value !== "string") continue;
    if (EXACT_FILLER_RE.test(value) || FILLER_PHRASE_RE.test(value)) {
      issues.push(`Field "${key}" contains generic filler`);
    }
    if (BOILERPLATE_RE.test(value)) {
      issues.push(`Field "${key}" contains prompt or camera boilerplate`);
    }
  }
}

function faceAndHairText(identity: NpcVisualIdentity): string {
  return `${identity.faceMorphology} ${identity.hairAndGrooming} ${identity.complexionAndMarks}`;
}

function checkCompositionAlignment(
  identity: NpcVisualIdentity,
  plan: PortraitCompositionPlan,
  tokens: ReadonlySet<string>,
  issues: string[],
): void {
  const ageConflict = AGE_CONFLICTS[plan.composition.age];
  if (ageConflict?.test(identity.apparentAge)) {
    issues.push(
      `apparentAge conflicts with age axis "${plan.composition.age}"`,
    );
  }

  const gender = plan.composition.genderPresentation;
  const presentationConflict = PRESENTATION_CONFLICTS[gender];
  if (presentationConflict?.test(identity.presentation)) {
    issues.push(`presentation conflicts with gender axis "${gender}"`);
  }
  if (
    gender === "female" &&
    !tokens.has("bearded") &&
    BEARD_TERMS_RE.test(faceAndHairText(identity))
  ) {
    issues.push(
      'hairAndGrooming introduces facial hair without an explicit "bearded" cue',
    );
  }

  const physiqueConflict = PHYSIQUE_CONFLICTS[plan.composition.physique];
  if (physiqueConflict?.test(identity.physique)) {
    issues.push(
      `physique conflicts with physique axis "${plan.composition.physique}"`,
    );
  }
}

function checkFacialHairAndBeardCues(
  identity: NpcVisualIdentity,
  allText: string,
  tokens: ReadonlySet<string>,
  issues: string[],
): void {
  if (tokens.has("bearded") && CLEAN_SHAVEN_RE.test(allText)) {
    issues.push('Identity is clean-shaven despite explicit "bearded" cue');
  }
  if (
    tokens.has("clean-shaven") &&
    BEARD_TERMS_RE.test(faceAndHairText(identity))
  ) {
    issues.push(
      'Identity includes facial hair despite explicit "clean-shaven" cue',
    );
  }
}

function checkAncestryCues(
  identity: NpcVisualIdentity,
  allText: string,
  ancestry: string | null,
  issues: string[],
): void {
  if (ancestry) {
    if (ANCESTRY_CONFLICTS[ancestry]?.test(allText)) {
      issues.push(`Identity traits contradict ancestry "${ancestry}"`);
    }
    return;
  }
  if (
    identity.speciesTraits &&
    ANCESTRY_CONFLICTS.human.test(identity.speciesTraits)
  ) {
    issues.push(
      "speciesTraits introduces non-human anatomy when no non-human ancestry was requested",
    );
  }
}

function checkCuesAndGenre(
  identity: NpcVisualIdentity,
  plan: PortraitCompositionPlan,
  tokens: ReadonlySet<string>,
  issues: string[],
): void {
  const allText = Object.values(identity)
    .filter((value): value is string => typeof value === "string")
    .join(" ");

  checkFacialHairAndBeardCues(identity, allText, tokens, issues);
  checkAncestryCues(identity, allText, plan.explicit.ancestry, issues);

  if (
    plan.genreBucket === "historical" &&
    HISTORICAL_TECH_GEAR_RE.test(allText)
  ) {
    issues.push(
      "Identity includes modern/cyberpunk gear in a historical genre",
    );
  }
  if (plan.genreBucket === "tech" && TECH_MEDIEVAL_GEAR_RE.test(allText)) {
    issues.push("Identity includes medieval fantasy gear in a tech genre");
  }
}

/** Validates an LLM-generated visual identity against schema bounds and #5944/proposal invariants. */
export function validateNpcVisualIdentity(
  raw: unknown,
  proposal: PortraitProposalInput,
  plan: PortraitCompositionPlan,
): NpcVisualIdentityValidationResult {
  const normalized = normalizeRawIdentity(raw);
  if (!normalized) {
    return { ok: false, issues: ["Visual identity must be a JSON object"] };
  }
  const parsed = NpcVisualIdentitySchema.safeParse(normalized);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((issue) => issue.message),
    };
  }

  const issues: string[] = [];
  const tokens = collectIdentityTokens(proposal);
  checkFillerAndBoilerplate(parsed.data, issues);
  checkCompositionAlignment(parsed.data, plan, tokens, issues);
  checkCuesAndGenre(parsed.data, plan, tokens, issues);

  return issues.length > 0
    ? { ok: false, issues }
    : { ok: true, value: parsed.data };
}

/** Builds a short non-identifying facial/hair/attire summary so "New identity" avoids repeating the same person. */
export function summarizeNpcVisualIdentity(
  identity: NpcVisualIdentity,
): string {
  return [
    identity.faceMorphology,
    identity.hairAndGrooming,
    identity.complexionAndMarks,
  ]
    .join("; ")
    .slice(0, 200)
    .trim();
}

/** Constructs bounded system + user messages for worker-side LLM visual identity generation. */
export function buildNpcVisualIdentityMessages(
  candidate: NpcIdentityCandidate,
  previousSummary?: string,
): NpcIdentityLlmMessage[] {
  const cues = [
    ...candidate.requiredDemographic,
    ...candidate.requiredPrimary,
    ...candidate.optionalCues,
  ]
    .filter(Boolean)
    .join(", ");

  const lines = [
    `Genre: ${candidate.genre}`,
    `Archetype: ${candidate.archetype}`,
    `Required & optional cues: ${cues || "none"}`,
    `Locked composition axes: age=${candidate.composition.age}, physique=${candidate.composition.physique}, genderPresentation=${candidate.composition.genderPresentation}, expression=${candidate.composition.expression}, pose=${candidate.composition.pose}, framing=${candidate.composition.framing}, cameraAngle=${candidate.composition.cameraAngle}, lightingMood=${candidate.composition.lightingMood}`,
  ];
  if (previousSummary?.trim()) {
    lines.push(
      `Previous identity to avoid repeating: ${previousSummary.trim().slice(0, 200)}`,
    );
  }
  lines.push(
    "Respond with a single JSON object matching the visual identity schema.",
  );

  return [
    {
      role: "system",
      content: [
        "You design distinctive visual identities for tabletop RPG character portraits so characters never share the same face.",
        "Return ONLY valid JSON matching the schema: apparentAge, physique, presentation, faceMorphology, hairAndGrooming, complexionAndMarks, attireAndAccessories, and optional speciesTraits (omit or null for humans).",
        "Give concrete, grounded facial structure, hair, skin/marks, and role-appropriate attire details. Match all locked age, gender presentation, physique, ancestry, feature cues, and genre era strictly.",
        "Never use generic filler ('generic', 'typical', 'average', 'unspecified') or art/camera boilerplate ('painterly', '3:4', 'no text', 'watermark'). Keep the whole JSON concise (under 1,200 bytes).",
      ].join(" "),
    },
    {
      role: "user",
      content: lines.join("\n"),
    },
  ];
}

/** Builds the canonical NPC subject phrase from proposal facets without duplicating demographic tokens. */
export function buildNpcSubjectText(
  proposal: Pick<
    PortraitProposalInput,
    "requiredDemographic" | "requiredPrimary" | "optionalCues"
  >,
): string {
  const words = (values: readonly string[]) =>
    values.map((value) => value.replaceAll("-", " "));
  const required = [
    ...new Set(
      words([...proposal.requiredDemographic, ...proposal.requiredPrimary]),
    ),
  ];
  const context = words(proposal.optionalCues);
  return context.length
    ? `${required.join(" ")}, ${context.join(", ")}`
    : required.join(" ");
}

/**
 * Deterministically assembles the final NPC portrait prompt from the proposal,
 * #5944 composition plan, and optional validated visual identity. When `identity`
 * is absent/null, delegates directly to `formatNpcPortraitPrompt()` for exact parity.
 */
export function assembleNpcPortraitPrompt(
  proposal: PortraitProposalInput,
  subjectText: string,
  options: AssembleNpcPortraitOptions = {},
): { prompt: string; plan: PortraitCompositionPlan } {
  const identity = options.identity ?? null;
  if (!identity) {
    return formatNpcPortraitPrompt(proposal, subjectText, options);
  }
  const plan = options.composition
    ? planForNpcComposition(proposal, options.composition)
    : planNpcPortraitComposition(proposal, options);

  const subject =
    subjectText.trim() ||
    proposal.archetype.replaceAll("+", " ").replaceAll("-", " ") ||
    "character";

  const prompt = assemblePortraitPromptText(
    proposal.genre,
    plan.clauses.lightingMood,
    [
      subject,
      identity.apparentAge,
      identity.presentation,
      identity.physique,
      identity.speciesTraits,
      identity.faceMorphology,
      identity.hairAndGrooming,
      identity.complexionAndMarks,
      identity.attireAndAccessories,
      plan.clauses.expression,
      plan.clauses.pose,
      plan.clauses.framing,
      plan.clauses.cameraAngle,
    ],
  );
  return { prompt, plan };
}
