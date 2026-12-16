import { type AdminNpcVisualIdentity } from "./admin-artwork";
import { type ProposalIdentityContextData } from "./proposal-identity-context";
import {
  COMPLEXION_CONFLICTS,
  HAIR_COLOUR_BUCKET_PATTERNS,
  HAIR_COLOUR_CONFLICT_BUCKETS,
  BALD_SCALP_RE,
  HAIR_TEXTURE_CONFLICTS,
} from "./npc-portrait-identity-patterns";
import { isExplicitFacet } from "./npc-portrait-identity-helpers";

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

export function checkExplicitHairColour(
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

export function checkExplicitSinglePattern(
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

export function checkExplicitIdentityAppearance(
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
