import {
  AdminNpcVisualIdentitySchema,
  type AdminNpcVisualIdentity,
} from "./admin-artwork";
import {
  type GenreStyleBucket,
  type IdentityValidationContext,
  type NpcVisualIdentityValidationResult,
  type PortraitProposalLike,
} from "./npc-portrait-identity-types";
import {
  FILLER_PHRASE_RE,
  AGE_CONFLICTS,
  PRESENTATION_CONFLICTS,
  PHYSIQUE_CONFLICTS,
  HISTORICAL_TECH_GEAR_RE,
  TECH_MEDIEVAL_GEAR_RE,
  BEARD_TERMS_RE,
  CLEAN_SHAVEN_RE,
  ANCESTRY_CONFLICTS,
} from "./npc-portrait-identity-patterns";
import { resolveIdentityValidationMeta } from "./npc-portrait-identity-helpers";
import { checkExplicitIdentityAppearance } from "./npc-portrait-identity-appearance";

const EMPTY_SPECIES_RE = /^(?:none|n\/a|not applicable|human|unspecified|-)$/i;

const EXACT_FILLER_RE =
  /^(?:none|n\/a|unknown|average|generic|standard|normal|default|unspecified|tbd)$/i;

const BOILERPLATE_RE =
  /\b(?:no text|watermarks?|borders?|3:4|painterly|camera angle|ui)\b/i;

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

/** Validates an LLM-generated visual identity against schema bounds and proposal invariants. */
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
