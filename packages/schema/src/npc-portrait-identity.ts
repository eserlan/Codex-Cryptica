import {
  AdminNpcVisualIdentitySchema,
  type AdminNpcVisualIdentity,
} from "./admin-artwork";

export type GenreStyleBucket = "tech" | "historical";

export interface PortraitProposalLike {
  readonly genre: string;
  readonly archetype: string;
  readonly requiredPrimary: readonly string[];
  readonly requiredDemographic: readonly string[];
  readonly optionalCues: readonly string[];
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

export interface NpcIdentityCandidateData {
  readonly genre: string;
  readonly archetype: string;
  readonly requiredPrimary: readonly string[];
  readonly requiredDemographic: readonly string[];
  readonly optionalCues: readonly string[];
  readonly composition: PortraitCompositionAxes;
}

export interface NpcIdentityLlmMessage {
  readonly role: "system" | "user";
  readonly content: string;
}

export type NpcVisualIdentityValidationResult =
  | { readonly ok: true; readonly value: AdminNpcVisualIdentity }
  | { readonly ok: false; readonly issues: readonly string[] };

export interface PortraitPromptClauses {
  readonly lightingMood?: string | null;
  readonly expression?: string | null;
  readonly pose?: string | null;
  readonly framing?: string | null;
  readonly cameraAngle?: string | null;
}

export interface IdentityValidationContext {
  readonly composition: Pick<
    PortraitCompositionAxes,
    "age" | "genderPresentation" | "physique"
  >;
  readonly genreBucket?: GenreStyleBucket;
  readonly explicit?: { readonly ancestry: string | null };
}

const TECH_GENRES = new Set([
  "cyberpunk",
  "science-fiction",
  "contemporary",
  "mecha",
  "space-western",
  "superhero",
  "post-apocalyptic",
]);

/** Maps a demand genre slug to its tech-vs-historical phrasing bucket. */
export function genreStyleBucket(genre: string): GenreStyleBucket {
  return TECH_GENRES.has(genre.trim().toLowerCase()) ? "tech" : "historical";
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
  "gnome",
  "goblin",
]);

function collectIdentityTokens(proposal: PortraitProposalLike): Set<string> {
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

function faceAndHairText(identity: AdminNpcVisualIdentity): string {
  return `${identity.faceMorphology} ${identity.hairAndGrooming} ${identity.complexionAndMarks}`;
}

function checkFillerAndBoilerplate(
  identity: AdminNpcVisualIdentity,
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

function checkCompositionAlignment(
  identity: AdminNpcVisualIdentity,
  composition: IdentityValidationContext["composition"],
  tokens: ReadonlySet<string>,
  issues: string[],
): void {
  const ageConflict = AGE_CONFLICTS[composition.age];
  if (ageConflict?.test(identity.apparentAge)) {
    issues.push(`apparentAge conflicts with age axis "${composition.age}"`);
  }

  const gender = composition.genderPresentation;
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

  const physiqueConflict = PHYSIQUE_CONFLICTS[composition.physique];
  if (physiqueConflict?.test(identity.physique)) {
    issues.push(
      `physique conflicts with physique axis "${composition.physique}"`,
    );
  }
}

function checkFacialHairAndBeardCues(
  identity: AdminNpcVisualIdentity,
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
  identity: AdminNpcVisualIdentity,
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
  identity: AdminNpcVisualIdentity,
  genreBucket: GenreStyleBucket,
  ancestry: string | null,
  tokens: ReadonlySet<string>,
  issues: string[],
): void {
  const allText = Object.values(identity)
    .filter((value): value is string => typeof value === "string")
    .join(" ");

  checkFacialHairAndBeardCues(identity, allText, tokens, issues);
  checkAncestryCues(identity, allText, ancestry, issues);

  if (genreBucket === "historical" && HISTORICAL_TECH_GEAR_RE.test(allText)) {
    issues.push(
      "Identity includes modern/cyberpunk gear in a historical genre",
    );
  }
  if (genreBucket === "tech" && TECH_MEDIEVAL_GEAR_RE.test(allText)) {
    issues.push("Identity includes medieval fantasy gear in a tech genre");
  }
}

/** Validates an LLM-generated visual identity against schema bounds and #5944/proposal invariants. */
export function validateNpcVisualIdentity(
  raw: unknown,
  proposal: PortraitProposalLike,
  context: IdentityValidationContext,
): NpcVisualIdentityValidationResult {
  const normalized = normalizeRawIdentity(raw);
  if (!normalized) {
    return { ok: false, issues: ["Visual identity must be a JSON object"] };
  }
  const parsed = AdminNpcVisualIdentitySchema.safeParse(normalized);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((issue) => issue.message),
    };
  }

  const issues: string[] = [];
  const tokens = collectIdentityTokens(proposal);
  const genreBucket = context.genreBucket ?? genreStyleBucket(proposal.genre);
  const ancestry =
    context.explicit !== undefined
      ? context.explicit.ancestry
      : extractExplicitAncestry(proposal);
  checkFillerAndBoilerplate(parsed.data, issues);
  checkCompositionAlignment(parsed.data, context.composition, tokens, issues);
  checkCuesAndGenre(parsed.data, genreBucket, ancestry, tokens, issues);

  return issues.length > 0
    ? { ok: false, issues }
    : { ok: true, value: parsed.data };
}

/** Builds a short non-identifying facial/hair summary so "New identity" avoids repeating the same person. */
export function summarizeNpcVisualIdentity(
  identity: AdminNpcVisualIdentity,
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
  candidate: NpcIdentityCandidateData,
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
    PortraitProposalLike,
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

function capitalize(value: string): string {
  return value.length > 0
    ? `${value.charAt(0).toUpperCase()}${value.slice(1)}`
    : value;
}

/** Joins non-empty portrait clauses with house lighting, genre palette, and negative constraints. */
export function assemblePortraitPromptText(
  genre: string,
  lightingMood: string | null | undefined,
  detailParts: readonly (string | null | undefined)[],
): string {
  const details = detailParts.filter((part): part is string =>
    Boolean(part && part.trim()),
  );
  const lightingClause = lightingMood
    ? capitalize(lightingMood)
    : "Consistent scene lighting";
  const palette = `cohesive ${genre.replaceAll("-", " ")} palette`;
  return `Painterly tabletop RPG character illustration, vertical 3:4 portrait: ${details.join(", ")}. ${lightingClause}, ${palette}. No text, watermarks, borders or UI.`;
}

/** Assembles a portrait prompt from a proposal, subject phrase, validated visual identity, and composition clauses. */
export function assemblePortraitFromClauses(
  proposal: Pick<PortraitProposalLike, "genre" | "archetype">,
  subjectText: string,
  identity: AdminNpcVisualIdentity,
  clauses?: PortraitPromptClauses | null,
): string {
  const subject =
    subjectText.trim() ||
    proposal.archetype.replaceAll("+", " ").replaceAll("-", " ") ||
    "character";

  return assemblePortraitPromptText(proposal.genre, clauses?.lightingMood, [
    subject,
    identity.apparentAge,
    identity.presentation,
    identity.physique,
    identity.speciesTraits,
    identity.faceMorphology,
    identity.hairAndGrooming,
    identity.complexionAndMarks,
    identity.attireAndAccessories,
    clauses?.expression,
    clauses?.pose,
    clauses?.framing,
    clauses?.cameraAngle,
  ]);
}
