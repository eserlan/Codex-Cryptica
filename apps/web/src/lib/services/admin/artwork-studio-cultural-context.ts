import { isArtworkCue } from "@codex/adventure-artwork-engine/gaps-contract";
import {
  MAX_CULTURAL_HERITAGE_VALUES,
  MAX_NATIONALITY_VALUES,
  resolveIdentityTerm,
} from "@codex/adventure-artwork-engine/npc-identity";
import type { ProposalIdentityContextData } from "schema";

export function listFacet(values: readonly string[] | undefined) {
  return values?.length
    ? {
        requirement: "requested" as const,
        values: [...values],
        status: "explicit" as const,
      }
    : {
        requirement: "unknown" as const,
        values: [] as string[],
        status: "unspecified" as const,
      };
}

export function singleFacet(value: string | undefined) {
  return value
    ? {
        requirement: "requested" as const,
        value,
        status: "explicit" as const,
      }
    : {
        requirement: "unknown" as const,
        value: null,
        status: "unspecified" as const,
      };
}

export function culturalContextFromIdentityContext(
  context: ProposalIdentityContextData | undefined,
): string[] {
  if (!context) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of [
    ...context.facets.culturalHeritage.values,
    ...context.facets.nationality.values,
  ]) {
    if (!seen.has(value)) {
      seen.add(value);
      out.push(value);
    }
  }
  return out;
}

export function parseCulturalContextInput(raw: string): {
  values: string[];
  invalid: string[];
  overLimit: boolean;
} {
  const values: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  for (const segment of raw
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)) {
    const resolved =
      resolveIdentityTerm("culturalHeritage", segment) ??
      resolveIdentityTerm("nationality", segment);
    const candidate = resolved ?? segment.toLowerCase().replace(/\s+/g, "-");
    if (!isArtworkCue(candidate)) {
      invalid.push(segment.toLowerCase());
      continue;
    }
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    values.push(candidate);
  }
  if (values.length > MAX_CULTURAL_HERITAGE_VALUES) {
    return {
      values: values.slice(0, MAX_CULTURAL_HERITAGE_VALUES),
      invalid,
      overLimit: true,
    };
  }
  return { values, invalid, overLimit: false };
}

function sameListOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, idx) => item === b[idx]);
}

function hasUnspecifiedFacet(facet: {
  readonly requirement: string;
  readonly status: string;
}): boolean {
  return facet.requirement === "unknown" && facet.status === "unspecified";
}

function partitionCulturalTerms(values: readonly string[]): {
  nationality: string[];
  culturalHeritage: string[];
} {
  const nationality: string[] = [];
  const culturalHeritage: string[] = [];
  for (const value of values) {
    const nat = resolveIdentityTerm("nationality", value);
    const heritage = resolveIdentityTerm("culturalHeritage", value);
    if (nat && !nationality.includes(nat)) nationality.push(nat);
    if (heritage && !culturalHeritage.includes(heritage)) {
      culturalHeritage.push(heritage);
    }
    if (!nat && !heritage && !culturalHeritage.includes(value)) {
      culturalHeritage.push(value);
    }
  }
  return {
    nationality: nationality.slice(0, MAX_NATIONALITY_VALUES),
    culturalHeritage: culturalHeritage.slice(0, MAX_CULTURAL_HERITAGE_VALUES),
  };
}

function preserveExistingVisualFacets(
  base: ProposalIdentityContextData | undefined,
) {
  const complexion = base?.facets.complexion ?? singleFacet(undefined);
  const hairColour = base?.facets.hairColour ?? listFacet(undefined);
  const hairTexture = base?.facets.hairTexture ?? singleFacet(undefined);
  const hasVisualDetails =
    !hasUnspecifiedFacet(complexion) ||
    !hasUnspecifiedFacet(hairColour) ||
    !hasUnspecifiedFacet(hairTexture) ||
    Boolean(base?.representativeAppearanceHints?.length);
  const hasRequestedVisual =
    complexion.requirement === "requested" ||
    hairColour.requirement === "requested" ||
    hairTexture.requirement === "requested";
  return {
    complexion,
    hairColour,
    hairTexture,
    hasVisualDetails,
    hasRequestedVisual,
  };
}

export function mergeCulturalContextIntoIdentity(
  base: ProposalIdentityContextData | undefined,
  values: readonly string[],
): ProposalIdentityContextData | undefined {
  if (base && sameListOrder(culturalContextFromIdentityContext(base), values)) {
    return base;
  }
  if (!base && values.length === 0) return undefined;

  const { nationality, culturalHeritage } = partitionCulturalTerms(values);
  const visual = preserveExistingVisualFacets(base);
  const hasCulture = nationality.length > 0 || culturalHeritage.length > 0;
  if (!hasCulture && !visual.hasVisualDetails) return undefined;

  const variantMode =
    hasCulture || visual.hasRequestedVisual
      ? "requested-identity"
      : (base?.variantMode ?? "requested-identity");
  const hints = base?.representativeAppearanceHints;

  return {
    version: 1,
    variantMode,
    signalOrigin: base?.signalOrigin ?? "unknown",
    representativeVariantSuggested:
      base?.representativeVariantSuggested ?? false,
    nonDeterministicContext: true,
    facets: {
      nationality: listFacet(nationality),
      culturalHeritage: listFacet(culturalHeritage),
      complexion: visual.complexion,
      hairColour: visual.hairColour,
      hairTexture: visual.hairTexture,
    },
    ...(hints?.length ? { representativeAppearanceHints: hints } : {}),
  };
}
