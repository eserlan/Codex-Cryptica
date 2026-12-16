import { type AdminNpcVisualIdentity } from "./admin-artwork";
import {
  PRESENTATION_CONFLICTS,
  PROMPT_HAIR_BUCKET_PATTERNS,
  PROMPT_COMPLEXION_PALE_RE,
  PROMPT_COMPLEXION_DARK_RE,
  HAIR_COLOUR_BUCKET_PATTERNS,
  HAIR_COLOUR_CONFLICT_BUCKETS,
  BALD_SCALP_RE,
  HAIR_TEXTURE_CONFLICTS,
} from "./npc-portrait-identity-patterns";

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

function checkPreservedPresentation(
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
}

function checkPreservedHairColour(
  prompt: string,
  identity: AdminNpcVisualIdentity,
  preservedIdentity: AdminNpcVisualIdentity,
  issues: string[],
): void {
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

export function checkPromptIdentityConsistency(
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
  checkPreservedPresentation(prompt, identity, preservedIdentity, issues);
  checkPreservedHairColour(prompt, identity, preservedIdentity, issues);
}
