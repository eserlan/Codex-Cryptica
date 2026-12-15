import {
  AdminNpcVisualIdentitySchema,
  NPC_PORTRAIT_PROMPT_MAX_CHARS,
  NPC_PORTRAIT_PROMPT_MIN_CHARS,
  hasControlChars,
  type AdminNpcVisualIdentity,
} from "./admin-artwork";
import {
  PORTRAIT_ANCESTRY_TOKENS,
  collectIdentityTokens,
  extractExplicitAncestry,
  genreStyleBucket,
  type GenreStyleBucket,
  type IdentityValidationContext,
  type NpcPortraitEnrichmentValidationResult,
  type NpcVisualIdentityValidationResult,
  type PortraitProposalLike,
} from "./npc-portrait-identity-types";
import type { ProposalIdentityContextData } from "./proposal-identity-context";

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
    /\b(?:elder|elderly|aged|wizened|middle-aged|fifties|50s|sixties|60s|seventies|70s|eighties|80s|geriatric)\b|(?<!-)\bold\s+(?:man|woman|person|folk|face|skin)\b/i,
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
const WEAPON_BEARD_RE = /\bbearded\s+(?:axe|halberd|blade)\b/gi;
const CLEAN_SHAVEN_RE = /\b(?:clean[- ]shaven|beardless|smooth[- ]cheeked)\b/i;

const PUNCTUATION_ARTEFACT_RE = /[.,];|,[.,]|;;|::|\.\s*,|,\s*,/;
const RAW_AXIS_SLUGS_RE =
  /\b(?:focused-calm|weary-steely|amused-curious|intense-determined|guarded-suspicious|average-build|lean-wiry|broad-stocky|environmental-medium|seated-command|leaning-negotiation|hunched-study|preparing-craft|imposing-stance|side-tinkering|watchful-perch|gesturing-address|crouched-inspecting|arms-behind-back|glancing-over-shoulder|underlit-glow|overcast-soft|warm-ambient|moody-backlit|three-quarter-angle|wry-smile)\b/i;
const TIGHT_CROP_OUT_OF_FRAME_RE =
  /\bfull[- ]?length\b|\bfull[- ]?figure\b|\bhead[- ]?to[- ]?toe\b|\b(?:bare|furred|hairy|muddy|shod)\s+feet\b|\bboots?\b/i;
const BOOTS_RE = /\bboots?\b/i;
const BARE_OR_FURRED_FEET_RE = /\b(?:bare|furred|hairy)\s+feet\b|\bbarefoot\b/i;

const PROMPT_HAIR_BUCKET_PATTERNS: Readonly<Record<string, RegExp>> = {
  black:
    /\b(?:jet[- ]black|ebony[- ]black|raven[- ]black|black hair|raven hair)\b/i,
  blonde: /\b(?:blonde?|platinum[- ]blonde|flaxen hair|golden[- ]blonde)\b/i,
  red: /\b(?:ginger hair|redhead|red[- ]haired|strawberry[- ]blonde|copper hair)\b/i,
  auburn: /\b(?:auburn|reddish[- ]brown hair)\b/i,
  white: /\b(?:snow[- ]white hair|chalk[- ]white hair|pure white hair)\b/i,
  brown: /\b(?:brunette|chestnut hair|brown hair)\b/i,
};

const PROMPT_COMPLEXION_PALE_RE =
  /\b(?:pale|very pale|porcelain|alabaster|fair[- ]skinned|chalk[- ]white)\b/i;
const PROMPT_COMPLEXION_DARK_RE =
  /\b(?:dark[- ]brown|deep[- ]brown|rich[- ]brown|mahogany|ebony|obsidian|dark[- ]skinned)\b/i;

const ANCESTRY_CONFLICTS: Readonly<Record<string, RegExp>> = {
  human:
    /\b(?:pointed ears?|elven ears?|elf ears?|tusks?|orc tusks?|demon(?:ic)? horns?|ram horns?|curved horns?|bull horns?|tiefling|dragonborn|reptilian scales?|draconic scales?|prehensile tail|spade tail)\b/i,
  elf: /\b(?:tusks?|orc tusks?|demon(?:ic)? horns?|ram horns?|dragonborn|reptilian scales?)\b/i,
  "half-elf":
    /\b(?:tusks?|orc tusks?|demon(?:ic)? horns?|ram horns?|dragonborn|reptilian scales?)\b/i,
  dwarf:
    /\b(?:pointed ears?|elven ears?|tusks?|orc tusks?|demon(?:ic)? horns?|reptilian scales?|prehensile tail)\b/i,
  orc: /\b(?:elven ears?|demon(?:ic)? horns?|dragonborn|reptilian scales?)\b/i,
  "half-orc":
    /\b(?:elven ears?|demon(?:ic)? horns?|dragonborn|reptilian scales?)\b/i,
  tiefling: /\b(?:orc tusks?|dragonborn|reptilian scales?|elven ears?)\b/i,
  dragonborn: /\b(?:elven ears?|pointed ears?|orc tusks?)\b/i,
};

const COMPLEXION_CONFLICTS: Readonly<Record<string, RegExp>> = {
  pale: /\b(?:dark[- ]brown|deep[- ]brown|rich[- ]brown|mahogany|ebony|obsidian|dark[- ]skinned|very dark)\b/i,
  fair: /\b(?:dark[- ]brown|deep[- ]brown|rich[- ]brown|mahogany|ebony|obsidian|dark[- ]skinned|very dark)\b/i,
  rosy: /\b(?:ebony|obsidian|ashen|pallid|chalk[- ]white)\b/i,
  olive:
    /\b(?:porcelain|alabaster|snow[- ]white|chalk[- ]white|ebony|obsidian)\b/i,
  golden:
    /\b(?:porcelain|alabaster|snow[- ]white|chalk[- ]white|ebony|obsidian)\b/i,
  tan: /\b(?:porcelain|alabaster|snow[- ]white|chalk[- ]white|ebony|obsidian)\b/i,
  "medium-brown":
    /\b(?:pale|very pale|porcelain|alabaster|fair[- ]skinned|chalk[- ]white)\b/i,
  "dark-brown":
    /\b(?:pale|very pale|porcelain|alabaster|fair|fair[- ]skinned|light[- ]skinned|pallid|rosy)\b/i,
  "deep-brown":
    /\b(?:pale|very pale|porcelain|alabaster|fair|fair[- ]skinned|light[- ]skinned|pallid|rosy)\b/i,
  deep: /\b(?:pale|very pale|porcelain|alabaster|fair|fair[- ]skinned|light[- ]skinned|pallid|rosy)\b/i,
  freckled: /\b(?:freckle[- ]free|unfreckled)\b/i,
  weathered: /\b(?:porcelain|alabaster|unblemished baby[- ]smooth)\b/i,
  ashen: /\b(?:rosy|ruddy|sun[- ]tanned|golden[- ]tan)\b/i,
};

const HAIR_COLOUR_BUCKET_PATTERNS: Readonly<Record<string, RegExp>> = {
  black:
    /\b(?:jet[- ]black|ebony[- ]black|raven[- ]black|black hair|raven hair)\b/i,
  blonde:
    /\b(?:blonde?|platinum|platinum[- ]blonde|flaxen|golden[- ]blonde)\b/i,
  red: /\b(?:ginger|copper|crimson|redhead|red[- ]haired|strawberry[- ]blonde)\b/i,
  auburn: /\b(?:auburn|reddish[- ]brown)\b/i,
  white: /\b(?:snow[- ]white|chalk[- ]white|pure white hair)\b/i,
  brown: /\b(?:brunette|chestnut|brown hair)\b/i,
};

const HAIR_COLOUR_CONFLICT_BUCKETS: Readonly<
  Record<string, readonly (keyof typeof HAIR_COLOUR_BUCKET_PATTERNS)[]>
> = {
  black: ["blonde", "red", "auburn", "white"],
  "dark-brown": ["blonde", "white"],
  brown: ["black", "blonde", "white"],
  "light-brown": ["black"],
  auburn: ["black", "blonde", "white"],
  red: ["black", "blonde", "white"],
  blonde: ["black", "red", "auburn"],
  "dirty-blonde": ["black", "red"],
  grey: ["black", "blonde", "red", "auburn"],
  silver: ["black", "blonde", "red", "auburn"],
  white: ["black", "red", "auburn", "brown"],
};

const BALD_SCALP_RE =
  /\b(?:bald|completely bald|shaved head|clean[- ]shaven head|hairless scalp)\b/i;

const HAIR_TEXTURE_CONFLICTS: Readonly<Record<string, RegExp>> = {
  straight:
    /\b(?:coily|tight coils|afro[- ]textured|tightly curled|ringlets|curly|dreadlocks|locs|bald|shaved head)\b/i,
  wavy: /\b(?:pin[- ]straight|poker[- ]straight|tight coils|afro[- ]textured|bald|shaved head)\b/i,
  curly:
    /\b(?:pin[- ]straight|poker[- ]straight|sleek straight|straight hair|bald|shaved head)\b/i,
  coily:
    /\b(?:pin[- ]straight|poker[- ]straight|sleek straight|straight hair|loose waves|silky straight|bald|shaved head)\b/i,
  braided: /\b(?:unbraided|loose flowing|bald|shaved head)\b/i,
  locs: /\b(?:pin[- ]straight|sleek straight|bald|shaved head)\b/i,
  coarse: /\b(?:bald|shaved head)\b/i,
  fine: /\b(?:bald|shaved head)\b/i,
  cropped:
    /\b(?:waist[- ]length|shoulder[- ]length|flowing locks|long flowing)\b/i,
  bald: /\b(?:long hair|flowing hair|waist[- ]length|shoulder[- ]length|thick braid|curly locks|wavy hair|ponytail|bun)\b/i,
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
  enforceAncestryConflicts = true,
): void {
  if (!enforceAncestryConflicts) return;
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

const HAIR_BUCKET_BY_VALUE: Record<string, string> = {
  black: "black",
  blonde: "blonde",
  "dirty-blonde": "blonde",
  red: "red",
  auburn: "auburn",
  white: "white",
  brown: "brown",
  "dark-brown": "brown",
  "light-brown": "brown",
};

function checkExplicitHairColour(
  hairText: string,
  requestedValues: readonly string[],
  hairTextureIsBald: boolean,
  issues: string[],
  fieldLabel = "hairAndGrooming",
): void {
  if (!hairTextureIsBald && BALD_SCALP_RE.test(hairText)) {
    issues.push(
      `${fieldLabel} is bald despite explicit hairColour "${requestedValues.join(", ")}"`,
    );
    return;
  }
  const allowedBuckets = new Set(
    requestedValues
      .map((value) => HAIR_BUCKET_BY_VALUE[value])
      .filter((bucket): bucket is string => Boolean(bucket)),
  );
  for (const value of requestedValues) {
    const conflictingBuckets = HAIR_COLOUR_CONFLICT_BUCKETS[value] ?? [];
    for (const bucket of conflictingBuckets) {
      if (allowedBuckets.has(bucket)) continue;
      if (HAIR_COLOUR_BUCKET_PATTERNS[bucket]?.test(hairText)) {
        issues.push(
          `${fieldLabel} overrides explicit requested hairColour "${value}"`,
        );
        return;
      }
    }
  }
}

function isExplicitFacet(facet: {
  readonly requirement: string;
  readonly status: string;
}): boolean {
  return facet.requirement === "requested" && facet.status === "explicit";
}

function checkExplicitSinglePattern(
  text: string,
  requestedValue: string | null,
  conflicts: Record<string, RegExp>,
  messagePrefix: string,
  issues: string[],
): void {
  if (!requestedValue) return;
  if (conflicts[requestedValue]?.test(text)) {
    issues.push(`${messagePrefix} "${requestedValue}"`);
  }
}

function checkExplicitIdentityAppearance(
  identity: AdminNpcVisualIdentity,
  identityContext: ProposalIdentityContextData | undefined,
  issues: string[],
): void {
  if (!identityContext) return;
  const { complexion, hairColour, hairTexture } = identityContext.facets;

  checkExplicitSinglePattern(
    identity.complexionAndMarks,
    isExplicitFacet(complexion) ? complexion.value : null,
    COMPLEXION_CONFLICTS,
    "complexionAndMarks overrides explicit requested complexion",
    issues,
  );

  const explicitHairTexture = isExplicitFacet(hairTexture)
    ? hairTexture.value
    : null;
  checkExplicitSinglePattern(
    identity.hairAndGrooming,
    explicitHairTexture,
    HAIR_TEXTURE_CONFLICTS,
    "hairAndGrooming overrides explicit requested hairTexture",
    issues,
  );

  if (isExplicitFacet(hairColour) && hairColour.values.length > 0) {
    checkExplicitHairColour(
      identity.hairAndGrooming,
      hairColour.values,
      explicitHairTexture === "bald" || explicitHairTexture === "cropped",
      issues,
    );
  }
}

function checkCuesAndGenre(
  identity: AdminNpcVisualIdentity,
  genreBucket: GenreStyleBucket,
  ancestry: string | null,
  tokens: ReadonlySet<string>,
  issues: string[],
  enforceAncestryConflicts = true,
): void {
  const allText = Object.values(identity)
    .filter((value): value is string => typeof value === "string")
    .join(" ");

  checkFacialHairAndBeardCues(identity, allText, tokens, issues);
  checkAncestryCues(
    identity,
    allText,
    ancestry,
    issues,
    enforceAncestryConflicts,
  );

  if (genreBucket === "historical" && HISTORICAL_TECH_GEAR_RE.test(allText)) {
    issues.push(
      "Identity includes modern/cyberpunk gear in a historical genre",
    );
  }
  if (genreBucket === "tech" && TECH_MEDIEVAL_GEAR_RE.test(allText)) {
    issues.push("Identity includes medieval fantasy gear in a tech genre");
  }
}

function resolveIdentityValidationMeta(
  proposal: PortraitProposalLike,
  context: IdentityValidationContext,
) {
  return {
    tokens: collectIdentityTokens(proposal),
    genreBucket: context.genreBucket ?? genreStyleBucket(proposal.genre),
    ancestry:
      context.explicit?.ancestry !== undefined
        ? context.explicit.ancestry
        : extractExplicitAncestry(proposal),
    identityContext:
      context.explicit?.identityContext ?? proposal.identityContext,
  };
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
  const { tokens, genreBucket, ancestry, identityContext } =
    resolveIdentityValidationMeta(proposal, context);

  checkFillerAndBoilerplate(parsed.data, issues);
  checkCompositionAlignment(parsed.data, context.composition, tokens, issues);
  checkCuesAndGenre(
    parsed.data,
    genreBucket,
    ancestry,
    tokens,
    issues,
    context.enforceAncestryConflicts !== false,
  );
  checkExplicitIdentityAppearance(parsed.data, identityContext, issues);

  return issues.length > 0
    ? { ok: false, issues }
    : { ok: true, value: parsed.data };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripWeaponBeards(text: string): string {
  return text.replace(WEAPON_BEARD_RE, "");
}

const ANCESTRY_MENTION_PATTERNS: Record<string, RegExp> = {
  "half-elf": /\bhalf[- ]?elf\b|\bhalf[- ]?elven\b/i,
  "half-orc": /\bhalf[- ]?orc\b|\bhalf[- ]?orcish\b/i,
  elf: /\b(?:elf|elven|elvish)\b/i,
  dwarf: /\b(?:dwarf|dwarven|dwarvish)\b/i,
  orc: /\b(?:orc|orcish)\b/i,
};

function hasAncestryMention(prompt: string, ancestry: string): boolean {
  if (ancestry === "human") return true;
  const pattern =
    ANCESTRY_MENTION_PATTERNS[ancestry] ??
    new RegExp(`\\b${escapeRegex(ancestry)}\\b`, "i");
  return pattern.test(prompt);
}

const WORD_EQUIVALENTS: Record<string, RegExp> = {
  armour: /\barmour|\barmor/i,
  armor: /\barmour|\barmor/i,
  armoured: /\barmour|\barmor/i,
  armored: /\barmour|\barmor/i,
  colour: /\bcolour|\bcolor/i,
  color: /\bcolour|\bcolor/i,
  grey: /\bgrey|\bgray/i,
  gray: /\bgrey|\bgray/i,
};

const STEM_SUFFIXES: readonly (readonly [number, string])[] = [
  [6, "ing"],
  [5, "ed"],
  [5, "e"],
];

function wordMatchesPrompt(word: string, prompt: string): boolean {
  const lower = word.toLowerCase();
  const equivalent = WORD_EQUIVALENTS[lower];
  if (equivalent) return equivalent.test(prompt);

  let stem = lower;
  for (const [minLen, suffix] of STEM_SUFFIXES) {
    if (stem.length >= minLen && stem.endsWith(suffix)) {
      stem = stem.slice(0, -suffix.length);
      break;
    }
  }
  return new RegExp(`\\b${escapeRegex(stem)}`, "i").test(prompt);
}

function hasRequiredCueInPrompt(cue: string, prompt: string): boolean {
  const parts = cue
    .trim()
    .toLowerCase()
    .split("-")
    .filter((part) => part.length >= 3);
  if (parts.length === 0) return true;
  return parts.every((part) => wordMatchesPrompt(part, prompt));
}

function hasRawTokenDump(
  prompt: string,
  proposal: PortraitProposalLike,
): boolean {
  const candidates = [
    ...proposal.optionalCues,
    ...proposal.requiredPrimary.filter((c) => !PORTRAIT_ANCESTRY_TOKENS.has(c)),
  ]
    .map((c) => c.trim().toLowerCase())
    .filter(Boolean);
  const unique = [...new Set(candidates)];
  if (unique.length < 3) return false;
  const tokenPatterns = unique.map((c) =>
    escapeRegex(c).replaceAll("-", "[\\s-]+"),
  );
  const runRe = new RegExp(
    `\\b(?:${tokenPatterns.join("|")})(?:[ \\t]+(?:${tokenPatterns.join("|")})){2,}\\b`,
    "gi",
  );
  for (const match of prompt.matchAll(runRe)) {
    const words = match[0].toLowerCase().trim().split(/\s+/);
    if (new Set(words).size >= 3) return true;
  }
  return false;
}

const PROMPT_FORMAT_RULES: readonly {
  readonly test: (prompt: string) => boolean;
  readonly message: string;
}[] = [
  {
    test: (p) => hasControlChars(p),
    message: "Prompt contains control characters",
  },
  {
    test: (p) => p.length < NPC_PORTRAIT_PROMPT_MIN_CHARS,
    message: `Prompt is too short (minimum ${NPC_PORTRAIT_PROMPT_MIN_CHARS} chars)`,
  },
  {
    test: (p) => p.length > NPC_PORTRAIT_PROMPT_MAX_CHARS,
    message: `Prompt exceeds ${NPC_PORTRAIT_PROMPT_MAX_CHARS} chars`,
  },
  {
    test: (p) =>
      !/\b3:4\b/i.test(p) || /\b16:9\b|\bwide\s+landscape\b/i.test(p),
    message: 'Prompt must specify vertical "3:4" portrait framing',
  },
  {
    test: (p) => !/\bno\s+text\b/i.test(p) || !/\bwatermarks?\b/i.test(p),
    message: 'Prompt must preserve "No text, watermarks" constraints',
  },
  {
    test: (p) => PUNCTUATION_ARTEFACT_RE.test(p),
    message: "Prompt contains malformed punctuation artefacts",
  },
  {
    test: (p) => FILLER_PHRASE_RE.test(p),
    message: "Prompt contains generic filler phrasing",
  },
];

function checkPromptFormatAndArtefacts(
  prompt: string,
  proposal: PortraitProposalLike,
  issues: string[],
): void {
  for (const rule of PROMPT_FORMAT_RULES) {
    if (rule.test(prompt)) issues.push(rule.message);
  }
  const slugMatch = RAW_AXIS_SLUGS_RE.exec(prompt);
  if (slugMatch) {
    issues.push(
      `Prompt leaks raw internal composition axis slugs (${slugMatch[0]})`,
    );
  }
  if (hasRawTokenDump(prompt, proposal)) {
    issues.push("Prompt echoes an unpunctuated raw cue token dump");
  }
}

function checkPromptAncestryAndPrimary(
  prompt: string,
  proposal: PortraitProposalLike,
  ancestry: string | null,
  issues: string[],
  enforceAncestryConflicts = true,
): void {
  if (ancestry) {
    if (
      enforceAncestryConflicts &&
      ANCESTRY_CONFLICTS[ancestry]?.test(prompt)
    ) {
      issues.push(`Prompt traits contradict ancestry "${ancestry}"`);
    }
    if (!hasAncestryMention(prompt, ancestry)) {
      issues.push(`Prompt omits required ancestry "${ancestry}"`);
    }
  }
  for (const primary of proposal.requiredPrimary) {
    const normalized = primary.trim().toLowerCase();
    if (!normalized || PORTRAIT_ANCESTRY_TOKENS.has(normalized)) continue;
    if (!hasRequiredCueInPrompt(normalized, prompt)) {
      issues.push(`Prompt omits required role or cue "${primary}"`);
    }
  }
}

function checkPromptNationalityAndHeritage(
  prompt: string,
  facets: ProposalIdentityContextData["facets"],
  issues: string[],
): void {
  const { nationality, culturalHeritage } = facets;
  const requiredNationalities = isExplicitFacet(nationality)
    ? nationality.values
    : [];
  const nationalitySet = new Set(
    requiredNationalities.map((v) => v.toLowerCase()),
  );
  const requiredHeritages = isExplicitFacet(culturalHeritage)
    ? culturalHeritage.values.filter(
        (v) => !nationalitySet.has(v.toLowerCase()),
      )
    : [];
  for (const label of [...requiredNationalities, ...requiredHeritages]) {
    const phrase = label.replaceAll("-", " ");
    if (!new RegExp(`\\b${escapeRegex(phrase)}\\b`, "i").test(prompt)) {
      issues.push(`Prompt omits requested identity context "${phrase}"`);
    }
  }
}

function checkPromptRequestedContext(
  prompt: string,
  identityContext: ProposalIdentityContextData | undefined,
  issues: string[],
): void {
  if (!identityContext) return;
  const { facets } = identityContext;
  checkPromptNationalityAndHeritage(prompt, facets, issues);

  checkExplicitSinglePattern(
    prompt,
    isExplicitFacet(facets.complexion) ? facets.complexion.value : null,
    COMPLEXION_CONFLICTS,
    "Prompt overrides explicit requested complexion",
    issues,
  );
  const explicitTexture = isExplicitFacet(facets.hairTexture)
    ? facets.hairTexture.value
    : null;
  checkExplicitSinglePattern(
    prompt,
    explicitTexture,
    HAIR_TEXTURE_CONFLICTS,
    "Prompt overrides explicit requested hairTexture",
    issues,
  );
  if (
    isExplicitFacet(facets.hairColour) &&
    facets.hairColour.values.length > 0
  ) {
    checkExplicitHairColour(
      prompt,
      facets.hairColour.values,
      explicitTexture === "bald" || explicitTexture === "cropped",
      issues,
      "Prompt",
    );
  }
}

function checkPromptSourceRequirements(
  prompt: string,
  proposal: PortraitProposalLike,
  ancestry: string | null,
  identityContext: ProposalIdentityContextData | undefined,
  tokens: ReadonlySet<string>,
  issues: string[],
  enforceAncestryConflicts = true,
): void {
  checkPromptAncestryAndPrimary(
    prompt,
    proposal,
    ancestry,
    issues,
    enforceAncestryConflicts,
  );
  checkPromptRequestedContext(prompt, identityContext, issues);
  if (tokens.has("bearded") && CLEAN_SHAVEN_RE.test(prompt)) {
    issues.push('Prompt is clean-shaven despite explicit "bearded" cue');
  }
  if (
    tokens.has("clean-shaven") &&
    BEARD_TERMS_RE.test(stripWeaponBeards(prompt))
  ) {
    issues.push(
      'Prompt includes facial hair despite explicit "clean-shaven" cue',
    );
  }
}

const CLOSE_UP_OUT_OF_CROP_RULES: readonly {
  readonly pattern: RegExp;
  readonly allowedTokens: readonly string[];
  readonly label: string;
}[] = [
  { pattern: /\btail\b/i, allowedTokens: ["tail"], label: "tail" },
  {
    pattern: /\bcoin\s+pouch\b/i,
    allowedTokens: ["coin-pouch", "pouch"],
    label: "coin pouch",
  },
  { pattern: /\bwaist\b/i, allowedTokens: ["waist"], label: "waist" },
  { pattern: /\bknees?\b/i, allowedTokens: ["knees"], label: "knees" },
];

function checkCloseUpTightCropLeaks(
  prompt: string,
  framing: "close-up" | "medium-close",
  tokens: ReadonlySet<string>,
  issues: string[],
): void {
  if (TIGHT_CROP_OUT_OF_FRAME_RE.test(prompt)) {
    issues.push(
      `Prompt describes out-of-frame full-body or footwear details for "${framing}" framing`,
    );
  }
  if (framing !== "close-up") return;
  for (const rule of CLOSE_UP_OUT_OF_CROP_RULES) {
    const allowed = rule.allowedTokens.some((tok) => tokens.has(tok));
    if (!allowed && rule.pattern.test(prompt)) {
      issues.push(
        `Prompt depicts out-of-crop "${rule.label}" in "close-up" framing`,
      );
    }
  }
}

const FRAMING_RANGE_CONFLICTS: Record<
  string,
  { readonly pattern: RegExp; readonly message: string }
> = {
  "waist-up": {
    pattern: /\bfull[- ]?length\b|\bhead[- ]?to[- ]?toe\b/i,
    message:
      'Prompt conflicts with "waist-up" framing by specifying full-length body',
  },
  "three-quarter": {
    pattern: /\bfull[- ]?length\b|\bhead[- ]?to[- ]?toe\b/i,
    message:
      'Prompt conflicts with "three-quarter" framing by specifying full-length body',
  },
  "full-figure": {
    pattern:
      /\btight\s+close[- ]up\b|\bhead[- ]and[- ]shoulders\b|\bchest[- ]up\b/i,
    message:
      'Prompt conflicts with "full-figure" framing by specifying tight crop',
  },
};

function checkPromptCropAndFraming(
  prompt: string,
  framing: string | undefined,
  tokens: ReadonlySet<string>,
  issues: string[],
): void {
  if (BOOTS_RE.test(prompt) && BARE_OR_FURRED_FEET_RE.test(prompt)) {
    issues.push("Prompt simultaneously depicts boots and bare or furred feet");
  }
  if (!framing) return;
  if (framing === "close-up" || framing === "medium-close") {
    checkCloseUpTightCropLeaks(prompt, framing, tokens, issues);
    return;
  }
  const rangeConflict = FRAMING_RANGE_CONFLICTS[framing];
  if (rangeConflict?.pattern.test(prompt)) issues.push(rangeConflict.message);
}

const CAMERA_ANGLE_CONFLICTS: Record<
  string,
  { readonly pattern: RegExp; readonly message: string }
> = {
  "low-angle": {
    pattern: /\bhigh[- ]angle\b|\blooking\s+downward\b/i,
    message: 'Prompt conflicts with "low-angle" camera perspective',
  },
  "high-angle": {
    pattern: /\blow[- ]angle\b|\blooking\s+upward\b/i,
    message: 'Prompt conflicts with "high-angle" camera perspective',
  },
  "side-profile": {
    pattern: /\bfront[- ]facing\b|\bstraight[- ]on\b/i,
    message: 'Prompt conflicts with "side-profile" camera perspective',
  },
  "front-facing": {
    pattern:
      /\bside[- ]profile\b|\bprofile\s+view\b|\bfacing\s+away\b|\b(?:viewed|seen|shot)\s+from\s+behind\b/i,
    message: 'Prompt conflicts with "front-facing" camera perspective',
  },
};

const GENRE_GEAR_CONFLICTS: Partial<
  Record<
    GenreStyleBucket,
    { readonly pattern: RegExp; readonly message: string }
  >
> = {
  historical: {
    pattern: HISTORICAL_TECH_GEAR_RE,
    message: "Prompt includes modern/cyberpunk gear in a historical genre",
  },
  tech: {
    pattern: TECH_MEDIEVAL_GEAR_RE,
    message: "Prompt includes medieval fantasy gear in a tech genre",
  },
};

const NIGHT_OR_FIRE_LIGHT_TOKENS = [
  "moonlit",
  "torchlit",
  "candlelit",
  "neon-lit",
] as const;

function checkPromptCameraLightingGenre(
  prompt: string,
  composition: IdentityValidationContext["composition"],
  genreBucket: GenreStyleBucket,
  tokens: ReadonlySet<string>,
  issues: string[],
): void {
  const camConflict = composition.cameraAngle
    ? CAMERA_ANGLE_CONFLICTS[composition.cameraAngle]
    : undefined;
  if (camConflict?.pattern.test(prompt)) issues.push(camConflict.message);

  const allowsDarkLighting = NIGHT_OR_FIRE_LIGHT_TOKENS.some((tok) =>
    tokens.has(tok),
  );
  if (
    composition.lightingMood === "overcast-soft" &&
    !allowsDarkLighting &&
    /\b(?:moonlit|torchlit|candlelit|neon[- ]lit)\b/i.test(prompt)
  ) {
    issues.push('Prompt lighting conflicts with "overcast-soft" daylight');
  }
  const genreConflict = GENRE_GEAR_CONFLICTS[genreBucket];
  if (genreConflict?.pattern.test(prompt)) issues.push(genreConflict.message);
}

function checkPromptCompositionAndGenre(
  prompt: string,
  context: IdentityValidationContext,
  genreBucket: GenreStyleBucket,
  tokens: ReadonlySet<string>,
  issues: string[],
): void {
  const { composition } = context;
  const axisChecks: readonly [RegExp | undefined, string][] = [
    [
      AGE_CONFLICTS[composition.age],
      `Prompt conflicts with age axis "${composition.age}"`,
    ],
    [
      PRESENTATION_CONFLICTS[composition.genderPresentation],
      `Prompt conflicts with gender axis "${composition.genderPresentation}"`,
    ],
    [
      PHYSIQUE_CONFLICTS[composition.physique],
      `Prompt conflicts with physique axis "${composition.physique}"`,
    ],
  ];
  for (const [re, msg] of axisChecks) {
    if (re && re.test(prompt)) issues.push(msg);
  }
  if (
    composition.genderPresentation === "female" &&
    !tokens.has("bearded") &&
    BEARD_TERMS_RE.test(stripWeaponBeards(prompt))
  ) {
    issues.push(
      'Prompt introduces facial hair without an explicit "bearded" cue',
    );
  }
  checkPromptCropAndFraming(prompt, composition.framing, tokens, issues);
  checkPromptCameraLightingGenre(
    prompt,
    composition,
    genreBucket,
    tokens,
    issues,
  );
}

function detectUnambiguousHairBucket(hairText: string): string | null {
  if (
    /\b(?:grey|gray|silver|streaked|salt[- ]and[- ]pepper)\b/i.test(hairText)
  ) {
    return null;
  }
  const matches = Object.entries(HAIR_COLOUR_BUCKET_PATTERNS)
    .filter(([, re]) => re.test(hairText))
    .map(([bucket]) => bucket);
  return matches.length === 1 ? matches[0]! : null;
}

function detectComplexionExtreme(text: string): "pale" | "dark" | null {
  const isPale = PROMPT_COMPLEXION_PALE_RE.test(text);
  const isDark = PROMPT_COMPLEXION_DARK_RE.test(text);
  if (isPale && !isDark) return "pale";
  if (isDark && !isPale) return "dark";
  return null;
}

const AGE_BAND_PATTERNS: readonly (readonly [RegExp, string])[] = [
  [/\b(?:twenties|20s)\b/i, "twenties"],
  [/\b(?:thirties|30s)\b/i, "thirties"],
  [/\b(?:forties|40s)\b/i, "forties"],
  [/\b(?:fifties|50s)\b/i, "fifties"],
  [/\b(?:sixties|60s|seventies|70s|eighties|80s|elder|elderly)\b/i, "aged"],
];

function detectAgeBand(ageText: string): string | null {
  for (const [re, band] of AGE_BAND_PATTERNS) {
    if (re.test(ageText)) return band;
  }
  return null;
}

function hasHairConflictForBucket(
  sourceBucket: string | null,
  matcher: (bucket: string) => boolean,
): boolean {
  if (!sourceBucket) return false;
  const conflicts = HAIR_COLOUR_CONFLICT_BUCKETS[sourceBucket];
  return Boolean(conflicts?.some(matcher));
}

function checkPromptVsOwnIdentity(
  prompt: string,
  identity: AdminNpcVisualIdentity,
  idComplexion: "pale" | "dark" | null,
  promptComplexion: "pale" | "dark" | null,
  issues: string[],
): void {
  if (
    BALD_SCALP_RE.test(identity.hairAndGrooming) &&
    HAIR_TEXTURE_CONFLICTS.bald.test(prompt)
  ) {
    issues.push("Prompt describes hair despite bald identity");
  }
  if (idComplexion && promptComplexion && idComplexion !== promptComplexion) {
    issues.push(
      `Prompt complexion ("${promptComplexion}") contradicts identity complexion ("${idComplexion}")`,
    );
  }
  const idHairBucket = detectUnambiguousHairBucket(identity.hairAndGrooming);
  if (
    hasHairConflictForBucket(idHairBucket, (bucket) =>
      Boolean(PROMPT_HAIR_BUCKET_PATTERNS[bucket]?.test(prompt)),
    )
  ) {
    issues.push(
      `Prompt hair colour contradicts identity hair colour ("${idHairBucket}")`,
    );
  }
}

function checkPreservedHairAndPresentation(
  prompt: string,
  identity: AdminNpcVisualIdentity,
  preservedIdentity: AdminNpcVisualIdentity,
  issues: string[],
): void {
  const preservedPres = preservedIdentity.presentation.toLowerCase();
  for (const [axis, conflictRe] of Object.entries(PRESENTATION_CONFLICTS)) {
    const hasAxis = new RegExp(`\\b${axis}\\b`, "i").test(preservedPres);
    if (hasAxis && conflictRe.test(`${identity.presentation} ${prompt}`)) {
      issues.push(
        `Variation contradicts preservedIdentity presentation "${axis}"`,
      );
      break;
    }
  }
  const preservedHair = detectUnambiguousHairBucket(
    preservedIdentity.hairAndGrooming,
  );
  const hairConflicts = hasHairConflictForBucket(preservedHair, (bucket) => {
    const idRe = HAIR_COLOUR_BUCKET_PATTERNS[bucket];
    const pRe = PROMPT_HAIR_BUCKET_PATTERNS[bucket];
    return Boolean(
      (idRe && idRe.test(identity.hairAndGrooming)) ||
      (pRe && pRe.test(prompt)),
    );
  });
  if (hairConflicts) {
    issues.push(
      `Variation contradicts preservedIdentity hair colour ("${preservedHair}")`,
    );
  }
}

function checkPreservedAgeAndComplexion(
  identity: AdminNpcVisualIdentity,
  preservedIdentity: AdminNpcVisualIdentity,
  idComplexion: "pale" | "dark" | null,
  promptComplexion: "pale" | "dark" | null,
  issues: string[],
): void {
  const preservedBand = detectAgeBand(preservedIdentity.apparentAge);
  const newBand = detectAgeBand(identity.apparentAge);
  if (preservedBand && newBand && preservedBand !== newBand) {
    issues.push(
      `New identity apparentAge ("${newBand}") drifts from preservedIdentity ("${preservedBand}")`,
    );
  }
  const preservedComplexion = detectComplexionExtreme(
    preservedIdentity.complexionAndMarks,
  );
  if (!preservedComplexion) return;
  const mismatch =
    (idComplexion !== null && idComplexion !== preservedComplexion) ||
    (promptComplexion !== null && promptComplexion !== preservedComplexion);
  if (mismatch) {
    issues.push(
      `Variation contradicts preservedIdentity complexion ("${preservedComplexion}")`,
    );
  }
}

function checkPromptIdentityConsistency(
  prompt: string,
  identity: AdminNpcVisualIdentity,
  preservedIdentity: AdminNpcVisualIdentity | undefined,
  issues: string[],
): void {
  const idComplexion = detectComplexionExtreme(identity.complexionAndMarks);
  const promptComplexion = detectComplexionExtreme(prompt);
  checkPromptVsOwnIdentity(
    prompt,
    identity,
    idComplexion,
    promptComplexion,
    issues,
  );
  if (!preservedIdentity) return;
  checkPreservedAgeAndComplexion(
    identity,
    preservedIdentity,
    idComplexion,
    promptComplexion,
    issues,
  );
  checkPreservedHairAndPresentation(
    prompt,
    identity,
    preservedIdentity,
    issues,
  );
}

/** Validates combined `{ prompt, identity }` LLM portrait enrichment against schema, proposal constraints, crop coherence, and identity consistency. */
export function validateNpcPortraitEnrichment(
  raw: unknown,
  proposal: PortraitProposalLike,
  context: IdentityValidationContext,
): NpcPortraitEnrichmentValidationResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ok: false,
      issues: [
        "Portrait enrichment must be a JSON object with prompt and identity",
      ],
    };
  }
  const record = raw as Record<string, unknown>;
  if (typeof record.prompt !== "string") {
    return { ok: false, issues: ['Enrichment requires a string "prompt"'] };
  }
  const prompt = record.prompt.trim();
  const issues: string[] = [];

  const identityResult = validateNpcVisualIdentity(
    record.identity,
    proposal,
    context,
  );
  if (!identityResult.ok) {
    issues.push(...identityResult.issues);
  }

  const { tokens, genreBucket, ancestry, identityContext } =
    resolveIdentityValidationMeta(proposal, context);

  checkPromptFormatAndArtefacts(prompt, proposal, issues);
  checkPromptSourceRequirements(
    prompt,
    proposal,
    ancestry,
    identityContext,
    tokens,
    issues,
    context.enforceAncestryConflicts !== false,
  );
  checkPromptCompositionAndGenre(prompt, context, genreBucket, tokens, issues);
  if (identityResult.ok) {
    checkPromptIdentityConsistency(
      prompt,
      identityResult.value,
      context.preservedIdentity,
      issues,
    );
  }

  return issues.length > 0 || !identityResult.ok
    ? { ok: false, issues }
    : { ok: true, value: { prompt, identity: identityResult.value } };
}
