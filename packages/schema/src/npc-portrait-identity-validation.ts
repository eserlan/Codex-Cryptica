import {
  AdminNpcVisualIdentitySchema,
  type AdminNpcVisualIdentity,
} from "./admin-artwork";
import {
  collectIdentityTokens,
  extractExplicitAncestry,
  genreStyleBucket,
  type GenreStyleBucket,
  type IdentityValidationContext,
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
): void {
  if (!hairTextureIsBald && BALD_SCALP_RE.test(hairText)) {
    issues.push(
      `hairAndGrooming is bald despite explicit hairColour "${requestedValues.join(", ")}"`,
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
          `hairAndGrooming overrides explicit requested hairColour "${value}"`,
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
    context.explicit?.ancestry !== undefined
      ? context.explicit.ancestry
      : extractExplicitAncestry(proposal);
  const identityContext =
    context.explicit?.identityContext ?? proposal.identityContext;

  checkFillerAndBoilerplate(parsed.data, issues);
  checkCompositionAlignment(parsed.data, context.composition, tokens, issues);
  checkCuesAndGenre(parsed.data, genreBucket, ancestry, tokens, issues);
  checkExplicitIdentityAppearance(parsed.data, identityContext, issues);

  return issues.length > 0
    ? { ok: false, issues }
    : { ok: true, value: parsed.data };
}
