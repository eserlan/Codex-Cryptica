import {
  collectIdentityTokens,
  extractExplicitAncestry,
  genreStyleBucket,
  type IdentityValidationContext,
  type PortraitProposalLike,
} from "./npc-portrait-identity-types";
import { WEAPON_BEARD_RE } from "./npc-portrait-identity-patterns";

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function stripWeaponBeards(text: string): string {
  return text.replace(WEAPON_BEARD_RE, "");
}

export function isExplicitFacet(facet: {
  readonly requirement: string;
  readonly status: string;
}): boolean {
  return facet.requirement === "requested" && facet.status === "explicit";
}

export function resolveIdentityValidationMeta(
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
