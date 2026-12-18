/**
 * Deterministic Offline Specialist Builders for Adventure Canvas Nodes (#6026).
 */

import type { PublicGeneratorOutput } from "../public-generator-types";
import { generateCreatureLocal } from "../public-creature";
import { generateFactionLocal } from "../public-faction";
import { generateMinorMagicItemLocal } from "../public-minor-magic-item";
import { generateNpcLocal } from "../public-npc";
import { generateSettlementLocal } from "../public-settlement";
import { generateTomeLocal } from "../public-tome";
import { generateVillainLocal } from "../public-villain";
import type { Rng } from "../random-utils";
import type { AdventureHydrationKind } from "./adventure-graph-types";
import {
  TOME_CLUE_CUE_PATTERN,
  buildSafePlayerCampaignContext,
  createSeededRng,
  finalizeHydratedDraft,
  resolveGenreLabel,
} from "./adventure-node-hydration-finalize";
import type {
  AdventureNodeHydrationContext,
  HydrateAdventureNodeOptions,
  HydratedAdventureEntityDraft,
} from "./adventure-node-hydration-types";

interface SpecialtyBody {
  summary: string;
  content: string;
  lore: string;
  labels: string[];
}

function wrapSpecialtyOutput(
  context: AdventureNodeHydrationContext,
  generated: PublicGeneratorOutput,
  extraTag: string,
): SpecialtyBody {
  const title = context.node.data.title.trim();
  const leadText =
    context.node.data.description?.trim() || context.node.data.summary?.trim();
  const lead = leadText ? `### Field Observation\n${leadText}` : "";
  return {
    summary:
      context.node.data.summary?.trim() || generated.summary || `${title}.`,
    content: [lead, generated.content].filter(Boolean).join("\n\n"),
    lore: generated.lore ?? "",
    labels: [
      ...new Set([...(generated.labels ?? []), "adventure-canvas", extraTag]),
    ],
  };
}

function buildFramingNodeBody(
  context: AdventureNodeHydrationContext,
): SpecialtyBody {
  const { node } = context;
  const title = node.data.title.trim();
  const publicText =
    node.data.coldOpen?.trim() ||
    node.data.summary?.trim() ||
    node.data.description?.trim() ||
    title;
  const lore = node.data.escalationBeats?.length
    ? `### Escalation Beats\n${node.data.escalationBeats.map((b) => `- ${b}`).join("\n")}`
    : "";
  return {
    summary: node.data.summary?.trim() || `${title} (${node.type}).`,
    content: `### Overview\n${publicText}`,
    lore,
    labels: ["adventure-canvas", node.type],
  };
}

const LOCAL_SPECIALTY_BUILDERS: Record<
  AdventureHydrationKind,
  (
    context: AdventureNodeHydrationContext,
    genreLabel: string,
    safeContext: string,
    rng: Rng,
  ) => SpecialtyBody
> = {
  character: (context, genreLabel, safeContext, rng) =>
    wrapSpecialtyOutput(
      context,
      generateNpcLocal(
        {
          theme: genreLabel,
          role: context.node.data.role,
          campaignContext: safeContext,
          mode: "table-card",
        },
        rng,
      ),
      "npc",
    ),
  faction: (context, genreLabel, safeContext, rng) =>
    wrapSpecialtyOutput(
      context,
      generateFactionLocal(
        { theme: genreLabel, campaignContext: safeContext },
        rng,
      ),
      "faction",
    ),
  villain: (context, genreLabel, safeContext, rng) =>
    wrapSpecialtyOutput(
      context,
      generateVillainLocal(
        { genre: genreLabel, campaignContext: safeContext },
        rng,
      ),
      "villain",
    ),
  creature: (context, genreLabel, safeContext, rng) =>
    wrapSpecialtyOutput(
      context,
      generateCreatureLocal(
        { genre: genreLabel, campaignContext: safeContext },
        rng,
      ),
      "creature",
    ),
  item: (context, genreLabel, safeContext, rng) => {
    const title = context.node.data.title.trim();
    const isTome = TOME_CLUE_CUE_PATTERN.test(
      `${title} ${context.node.data.description ?? ""}`,
    );
    const generated = isTome
      ? generateTomeLocal(
          { genre: genreLabel, concept: title, campaignContext: safeContext },
          rng,
        )
      : generateMinorMagicItemLocal(
          { genre: genreLabel, campaignContext: safeContext },
          rng,
        );
    return wrapSpecialtyOutput(context, generated, "clue");
  },
  note: (context, genreLabel, safeContext, rng) => {
    const title = context.node.data.title.trim();
    const generated = generateTomeLocal(
      { genre: genreLabel, concept: title, campaignContext: safeContext },
      rng,
    );
    const excerpt =
      context.node.data.description?.trim() ||
      context.node.data.summary?.trim() ||
      `Recovered document or field record concerning ${title}.`;
    return {
      summary: context.node.data.summary?.trim() || `Player handout: ${title}.`,
      content: `### Physical Form & Inspection\n${excerpt}\n\n${generated.content}`,
      lore: generated.lore ?? "",
      labels: ["clue-handout", "handout", "adventure-canvas", "clue"],
    };
  },
  location: (context, genreLabel, safeContext, rng) =>
    wrapSpecialtyOutput(
      context,
      generateSettlementLocal(
        { genre: genreLabel, campaignContext: safeContext },
        rng,
      ),
      "location",
    ),
};

/**
 * Deterministic offline planner producing a secrecy-split, artwork-matched
 * Vault entity draft from an AdventureNode and its scenario context.
 */
export function planAdventureNodeHydrationLocal(
  context: AdventureNodeHydrationContext,
  options?: Pick<
    HydrateAdventureNodeOptions,
    "rng" | "visibilityOverride" | "artworkAssets" | "artworkAliases"
  >,
): HydratedAdventureEntityDraft {
  const rng =
    options?.rng ??
    createSeededRng(
      `${context.node.id}::${context.node.data.title}::${context.genre}`,
    );
  const genreLabel = resolveGenreLabel(context.genre, context.themeId);
  const title = context.node.data.title.trim() || "Untitled Entry";
  const safeContext = buildSafePlayerCampaignContext(context);

  const built =
    context.node.type === "situation" || context.node.type === "outcome"
      ? buildFramingNodeBody(context)
      : LOCAL_SPECIALTY_BUILDERS[context.hydrationKind](
          context,
          genreLabel,
          safeContext,
          rng,
        );

  return finalizeHydratedDraft({
    context,
    title,
    summary: built.summary,
    rawContent: built.content,
    rawLore: built.lore,
    labels: built.labels,
    aiFallback: true,
    options,
  });
}
