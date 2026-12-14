import {
  isMoodCue,
  isNpcFeatureCue,
  isSettingCue,
  isTimeCue,
  parseCatalogue,
  type ArtworkAsset,
  type IntendedPortraitComposition,
  type IntendedPortraitIdentity,
  type NpcVisualIdentityProvenance,
  type ReviewedPortraitIdentity,
} from "@codex/adventure-artwork-engine";
import {
  assembleNpcPortraitPrompt,
  buildNpcSubjectText,
  toIntendedPortraitIdentity,
  type ArtProposal,
  type NpcVisualIdentity,
  type PortraitCompositionPlan,
} from "@codex/adventure-artwork-engine/curation";
import {
  withArtworkVocabulary,
  type ArtworkVocabulary,
} from "@codex/adventure-artwork-engine/vocabulary";
import type { ArtworkOrientation } from "schema";

/**
 * Pure prompt, id, and catalogue-entry helpers for ArtworkStudio (extracted
 * from `artwork-curation.ts` per Constitution XIV).
 */

export interface PublishedVariant {
  key: string;
  url: string;
  sha256: string;
  bytes: number;
  width: number;
  height: number;
  existed: boolean;
}

const ARTWORK_MODEL = "gpt-image-2";

const ID_PREFIX: Record<ArtProposal["type"], string> = {
  npc: "npc",
  location: "loc",
  scene: "scene",
  atmosphere: "atmo",
  monster: "monster",
};

export function orientationFor(type: ArtProposal["type"]): ArtworkOrientation {
  return type === "npc" || type === "monster" ? "portrait" : "landscape";
}

/** The subject line: required facets first, then the common context. */
function proposalSubject(
  proposal: ArtProposal,
  includeExplicitAppearance = true,
): string {
  return buildNpcSubjectText(proposal, { includeExplicitAppearance });
}

/** Concise default alt text seeded from the proposal; the operator can edit it freely. */
export function suggestedAlt(proposal: ArtProposal): string {
  const subject = proposalSubject(proposal).trim();
  const genre = proposal.genre.replaceAll("-", " ").trim();
  if (!subject) return "";
  const prefix =
    orientationFor(proposal.type) === "portrait" ? "Portrait of" : "Scene of";
  const body = genre ? `${genre} ${subject}` : subject;
  return `${prefix} ${body}.`;
}

export interface HousePromptOptions {
  readonly catalogue?: readonly ArtworkAsset[];
  readonly variantIndex?: number;
  readonly seed?: string;
  readonly identity?: NpcVisualIdentity | null;
  readonly composition?: Required<IntendedPortraitComposition>;
}

/** Plans an NPC house prompt together with its intended 8-axis composition and optional visual identity. */
export function planNpcHousePrompt(
  proposal: ArtProposal,
  options: HousePromptOptions = {},
): { prompt: string; plan: PortraitCompositionPlan } {
  return assembleNpcPortraitPrompt(
    proposal,
    proposalSubject(proposal, !options.identity),
    options,
  );
}

/** The house prompt format from `.agent/skills/adventure-artwork/SKILL.md`. */
export function housePrompt(
  proposal: ArtProposal,
  options: HousePromptOptions = {},
): string {
  if (proposal.type === "npc") {
    return planNpcHousePrompt(proposal, options).prompt;
  }
  const palette = `cohesive ${proposal.genre.replaceAll("-", " ")} palette`;
  const tail = `Atmospheric lighting, ${palette}. No text, watermarks, borders or UI.`;
  if (proposal.type === "monster") {
    return `Painterly tabletop RPG creature illustration, vertical 3:4 portrait, clear full-body silhouette: ${proposalSubject(proposal)}. ${tail}`;
  }
  return `Painterly tabletop RPG environment illustration, wide 16:9 scene: ${proposalSubject(proposal)}. ${tail}`;
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** `<prefix>-<genre>-<archetype>-NN`, the first number not already taken. */
export function nextFreeId(
  proposal: Pick<ArtProposal, "type" | "genre" | "archetype">,
  existingIds: ReadonlySet<string>,
): string {
  const base = [
    ID_PREFIX[proposal.type],
    slug(proposal.genre),
    slug(proposal.archetype) || "artwork",
  ].join("-");
  for (let n = 1; n < 100; n++) {
    const id = `${base}-${String(n).padStart(2, "0")}`;
    if (!existingIds.has(id)) return id;
  }
  throw new Error("No free artwork id");
}

export interface CatalogueEntryInput {
  proposal: ArtProposal;
  id: string;
  alt: string;
  prompt: string;
  model?: string;
  intendedComposition?: IntendedPortraitComposition;
  intendedIdentity?: IntendedPortraitIdentity;
  visualIdentity?: NpcVisualIdentityProvenance;
  identityReview?: ReviewedPortraitIdentity;
  date: string;
  preview: PublishedVariant;
  display: PublishedVariant;
  vocabulary?: ArtworkVocabulary;
}

const variantOf = (published: PublishedVariant) => ({
  url: published.url,
  mime: "image/webp" as const,
  width: published.width,
  height: published.height,
  bytes: published.bytes,
  sha256: published.sha256,
});

function buildNpcFields(input: CatalogueEntryInput) {
  const { proposal } = input;
  if (proposal.type !== "npc") {
    return {
      featureCues: [] as string[],
      demographic: {},
      provenanceExtras: {},
      reviewExtras: {},
    };
  }
  const featureCues = [
    ...new Set(proposal.optionalCues.filter(isNpcFeatureCue)),
  ].slice(0, 4);
  const intendedIdentity =
    input.intendedIdentity ??
    toIntendedPortraitIdentity(proposal.identityContext);
  return {
    featureCues,
    demographic: { demographicCues: [...proposal.requiredDemographic] },
    provenanceExtras: {
      ...(input.intendedComposition
        ? { intendedComposition: input.intendedComposition }
        : {}),
      ...(intendedIdentity ? { intendedIdentity } : {}),
      ...(input.visualIdentity ? { visualIdentity: input.visualIdentity } : {}),
    },
    reviewExtras: input.identityReview
      ? { identityReview: input.identityReview }
      : {},
  };
}

/** The catalogue entry for a published image, as the next release will carry it. */
export function catalogueEntry(input: CatalogueEntryInput): ArtworkAsset {
  const build = (): ArtworkAsset => {
    const { proposal } = input;
    const optional = proposal.optionalCues;
    const npc = buildNpcFields(input);
    const model =
      typeof input.model === "string" && input.model.trim()
        ? input.model.trim()
        : ARTWORK_MODEL;
    return {
      id: input.id,
      version: 1,
      type: proposal.type,
      genres: [proposal.genre],
      primaryCues: [...proposal.requiredPrimary],
      ...npc.demographic,
      ...(npc.featureCues.length ? { featureCues: npc.featureCues } : {}),
      settingCues: optional.filter(isSettingCue),
      moodCues: optional.filter(isMoodCue),
      timeCues: optional.filter(isTimeCue),
      excludes: [],
      alt: input.alt.trim(),
      variants: {
        preview: variantOf(input.preview),
        display: variantOf(input.display),
      },
      origin: "team-generated-ai",
      provenance: {
        tool: "OpenAI image generation",
        model,
        generatedAt: input.date,
        prompt: input.prompt,
        creator: "Codex Cryptica Team",
        distributionBasis: "First-party team-generated artwork",
        referencePermissions: "None required",
        attribution: "Codex Cryptica Team (AI-assisted)",
        ...npc.provenanceExtras,
      },
      review: {
        status: "approved",
        reviewer: "Codex Cryptica Team",
        date: input.date,
        notes: "Reviewed in the admin artwork console.",
        ...npc.reviewExtras,
      },
    };
  };
  return input.vocabulary
    ? withArtworkVocabulary(input.vocabulary, build)
    : build();
}

/**
 * Validates the entry the way the app will: inside the whole catalogue, so a
 * clashing id or a full catalogue shows up before the Worker is asked.
 */
export function checkCatalogueEntry(
  entry: ArtworkAsset,
  catalogue: readonly ArtworkAsset[],
  vocabulary?: ArtworkVocabulary,
): string | null {
  if (catalogue.some((asset) => asset.id === entry.id)) {
    return `Duplicate artwork asset id: ${entry.id}`;
  }
  try {
    const validate = () => parseCatalogue([entry]);
    if (vocabulary) withArtworkVocabulary(vocabulary, validate);
    else validate();
    return null;
  } catch (cause) {
    const issues = (cause as { issues?: { message: string }[] }).issues;
    if (issues?.length) {
      return [...new Set(issues.map((issue) => issue.message))].join("; ");
    }
    return cause instanceof Error ? cause.message : "Invalid catalogue entry";
  }
}
