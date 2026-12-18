/**
 * Player-Safe AI Prompt Builder & Response Parser for Adventure Canvas Node
 * Hydration (#6026).
 */

import { asRecord, parseFencedJson } from "../llm-response-utils";
import { buildCreaturePrompt } from "../public-creature";
import { buildFactionPrompt } from "../public-faction";
import { buildMinorMagicItemPrompt } from "../public-minor-magic-item";
import { isHumanOnlyNpcTheme, NPC_THEME_VOICE } from "../public-npc-constants";
import { buildTableCardSystemInstruction } from "../public-npc-table-card";
import { buildSettlementPrompt } from "../public-settlement";
import { buildTomePrompt } from "../public-tome";
import { buildVillainPrompt } from "../public-villain";
import type { Rng } from "../random-utils";
import type { AdventureHydrationKind } from "./adventure-graph-types";
import {
  TOME_CLUE_CUE_PATTERN,
  buildSafePlayerCampaignContext,
  createSeededRng,
  finalizeHydratedDraft,
  resolveGenreLabel,
} from "./adventure-node-hydration-finalize";
import {
  findPlayerContentLeaks,
  resolveEffectiveSensitiveTerms,
} from "./adventure-node-hydration-leak-guard";
import type {
  AdventureNodeHydrationContext,
  AdventureNodeHydrationPrompt,
  HydrateAdventureNodeOptions,
  HydratedAdventureEntityDraft,
} from "./adventure-node-hydration-types";
import { partitionAdventureNeighborsByPlayerVisibility } from "./adventure-node-hydration-visibility";

const SPECIALIST_GUIDANCE_BUILDERS: Record<
  AdventureHydrationKind,
  (title: string, genreLabel: string, safeContext: string, rng: Rng) => string
> = {
  character: (_title, genreLabel, safeContext) =>
    buildTableCardSystemInstruction(
      NPC_THEME_VOICE[genreLabel] ?? "tabletop RPG",
      "",
      false,
      safeContext,
      isHumanOnlyNpcTheme(genreLabel),
    ),
  faction: (_title, genreLabel, safeContext, rng) =>
    buildFactionPrompt(
      { theme: genreLabel, campaignContext: safeContext },
      "",
      rng,
    ).systemInstruction,
  villain: (_title, genreLabel, safeContext, rng) =>
    buildVillainPrompt(
      { genre: genreLabel, campaignContext: safeContext },
      "",
      rng,
    ).userMessage,
  creature: (_title, genreLabel, safeContext, rng) =>
    buildCreaturePrompt(
      { genre: genreLabel, campaignContext: safeContext },
      "",
      rng,
    ).userMessage,
  item: (title, genreLabel, safeContext, rng) =>
    TOME_CLUE_CUE_PATTERN.test(title)
      ? buildTomePrompt(
          { genre: genreLabel, concept: title, campaignContext: safeContext },
          "",
          rng,
        ).userMessage
      : buildMinorMagicItemPrompt(
          { genre: genreLabel, campaignContext: safeContext },
          "",
          rng,
        ).userMessage,
  note: (title, genreLabel, safeContext, rng) =>
    buildTomePrompt(
      { genre: genreLabel, concept: title, campaignContext: safeContext },
      "",
      rng,
    ).userMessage,
  location: (_title, genreLabel, safeContext, rng) =>
    buildSettlementPrompt(
      { genre: genreLabel, campaignContext: safeContext },
      "",
      rng,
    ).userMessage,
};

function formatPromptNeighbor(
  n: AdventureNodeHydrationContext["neighbors"][number],
) {
  const roleSuffix = n.role ? `, ${n.role}` : "";
  return `- [${n.direction} ${n.relation}] ${n.title} (${n.type}${roleSuffix})`;
}

function buildPublicNeighborLines(
  neighbors: readonly AdventureNodeHydrationContext["neighbors"][number][],
): string {
  const { publicNeighbors } =
    partitionAdventureNeighborsByPlayerVisibility(neighbors);
  return publicNeighbors.length
    ? publicNeighbors.map(formatPromptNeighbor).join("\n")
    : "- None";
}

function buildSafePublicRelation(
  context: AdventureNodeHydrationContext,
): string | undefined {
  const raw = context.node.data.relation?.trim();
  if (!raw) return undefined;
  const withoutGate = raw.replace(/\s*\(\s*Gated\s+by\s*:[^)]*\)/gi, "").trim();
  if (!withoutGate) return undefined;
  const secrecyContext = {
    ...context,
    sensitiveTerms: resolveEffectiveSensitiveTerms(context),
  };
  const safeSegments = withoutGate
    .split("|")
    .map((segment) => segment.trim())
    .filter(
      (segment) =>
        segment.length > 0 &&
        findPlayerContentLeaks(segment, secrecyContext).length === 0,
    );
  return safeSegments.length > 0 ? safeSegments.join(" | ") : undefined;
}

/**
 * Builds the player-safe AI prompt for hydrating one AdventureNode. Excludes
 * all GM-only fields and non-public edges/nodes so player `content` and
 * `publicCues` cannot be derived from GM secrets.
 */
export function buildAdventureNodeHydrationPrompt(
  context: AdventureNodeHydrationContext,
  rng = createSeededRng(
    `${context.node.id}::${context.node.data.title}::${context.genre}`,
  ),
): AdventureNodeHydrationPrompt {
  const genreLabel = resolveGenreLabel(context.genre, context.themeId);
  const safeContext = buildSafePlayerCampaignContext(context);
  const titleHint =
    `${context.node.data.title.trim()} ${context.node.data.description ?? ""}`.trim();
  const specialistGuidance = SPECIALIST_GUIDANCE_BUILDERS[
    context.hydrationKind
  ](titleHint, genreLabel, safeContext, rng);
  const d = context.node.data;
  const safeRelation = buildSafePublicRelation(context);

  const systemInstruction = `You are a Codex Cryptica TTRPG Adventure Node Hydration specialist writing in British English.
Your job is to materialize the player-facing side of a single Adventure Canvas node into a rich Vault entry.

CRITICAL SECRECY RULES:
1. "content" MUST be 100% player-safe. NEVER include Secret, Leverage, Active Move, Tactic, Dilemma, Agenda, Wants / Drive, Set-Piece / Hazard, Gated By, Escalation, Opens unlock, Hidden Truth, Midpoint Turn, "Knowledge & Secrets", "Why they are dangerous", HTML comments, or author-deception / Adventure Hooks meta notes inside "content".
2. "lore" holds GM-only hooks or danger notes (authored GM secrets and escalation beats are merged deterministically after generation).
3. "publicCues" must contain 3-10 compact lowercase kebab-case visual cues derived strictly from observable appearance or setting.
4. Return ONLY valid JSON with keys: { "title": string, "summary": string, "content": string, "lore": string, "labels": string[], "publicCues": string[] }.`;

  const neighborLines = buildPublicNeighborLines(context.neighbors);

  const userMessage = `Hydrate this Adventure Canvas node as specialist kind "${context.hydrationKind}" (${genreLabel}).

PLAYER-VISIBLE NODE SEED:
- Title: ${d.title}
- Node Type: ${context.node.type}
- Role: ${d.role ?? "Unspecified"}
- Public Summary / Description: ${d.description ?? d.summary ?? "None"}
- Relation: ${safeRelation ?? "None"}

INCIDENT GRAPH NEIGHBOURS (publicly observable links):
${neighborLines}

SPECIALIST CRAFT GUIDANCE (adapt cleanly into the JSON schema above, respecting the secrecy rules):
${specialistGuidance.slice(0, 2200)}`;

  return { systemInstruction, userMessage, context };
}

function readOptionalTrimmedString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function readTrimmedWithFallback(
  primary: unknown,
  secondary: unknown,
  fallback: string,
): string {
  return (
    readOptionalTrimmedString(primary) ??
    readOptionalTrimmedString(secondary) ??
    fallback
  );
}

function readHydrationLabels(
  value: unknown,
  hydrationKind: AdventureNodeHydrationContext["hydrationKind"],
): string[] {
  if (!Array.isArray(value)) return ["adventure-canvas", hydrationKind];
  return value.filter(
    (item): item is string =>
      typeof item === "string" && item.trim().length > 0,
  );
}

function parseRawHydrationPayload(
  rawText: string,
  context: AdventureNodeHydrationContext,
) {
  const data = asRecord(parseFencedJson<unknown>(rawText));
  if (Object.keys(data).length === 0) {
    throw new Error("Hydration response must be a JSON object.");
  }

  const rawContent = readOptionalTrimmedString(data.content);
  const rawLore = readOptionalTrimmedString(data.lore);
  if (!rawContent || !rawLore) {
    throw new Error(
      "Hydration response must include non-empty content and lore.",
    );
  }

  const title = readTrimmedWithFallback(
    data.title,
    context.node.data.title,
    "Untitled Entry",
  );
  const summary = readTrimmedWithFallback(
    data.summary,
    context.node.data.summary,
    `${title}.`,
  );
  const labels = readHydrationLabels(data.labels, context.hydrationKind);
  const extraCues = Array.isArray(data.publicCues)
    ? data.publicCues.filter((item): item is string => typeof item === "string")
    : [];

  return { title, summary, rawContent, rawLore, labels, extraCues };
}

/**
 * Parses and secrecy-validates an AI hydration response. Throws if the JSON
 * shape is invalid or if player-facing `content` leaks GM-only material.
 */
export function parseAdventureNodeHydrationResponse(
  rawText: string,
  context: AdventureNodeHydrationContext,
  options?: Pick<
    HydrateAdventureNodeOptions,
    "visibilityOverride" | "artworkAssets" | "artworkAliases"
  >,
): HydratedAdventureEntityDraft {
  const payload = parseRawHydrationPayload(rawText, context);
  return finalizeHydratedDraft({
    context,
    ...payload,
    aiFallback: false,
    options,
  });
}
