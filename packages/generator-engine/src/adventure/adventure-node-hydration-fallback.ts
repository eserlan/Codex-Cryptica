/**
 * Deterministic Offline Hydration Builders for Adventure Canvas Nodes (#6026).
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
import {
  resolveHorrorVampireThemeAlias,
  themeIdToLabel,
} from "../theme-id-labels";
import type { AdventureHydrationKind } from "./adventure-graph-types";
import {
  assertPlayerContentLeakFree,
  assertPlayerCuesLeakFree,
  extractPlayerVisibleVisualCues,
  isConfidentialAdventureEdge,
  partitionAdventureNeighborsByPlayerVisibility,
  resolveAdventureNodeArtwork,
  sanitizeHydratedContentAndLore,
  sanitizeHydratedLabels,
} from "./adventure-node-hydration-secrecy";
import type {
  AdventureNodeHydrationContext,
  HydrateAdventureNodeOptions,
  HydratedAdventureEntityDraft,
  HydratedVaultEntityType,
} from "./adventure-node-hydration-types";

const TOME_CLUE_CUE_PATTERN =
  /\b(?:tome|book|codex|grimoire|journal|diary|ledger|chronicle|register|manuscript|folio|treatise)\b/i;
const DUNGEON_LOCATION_CUE_PATTERN =
  /\b(?:dungeon|delve|crypt|catacomb|vault|ruin|ruins|sanctum|tomb|barrow|bunker|facility|cavern|sewer|lair|mine|citadel|keep)\b/i;

const HYDRATION_VAULT_TARGETS: Record<
  Exclude<AdventureHydrationKind, "location">,
  {
    entityType: HydratedVaultEntityType;
    kind?: string;
    defaultVisibility: "visible" | "hidden";
  }
> = {
  character: { entityType: "character", defaultVisibility: "visible" },
  faction: { entityType: "faction", defaultVisibility: "visible" },
  villain: {
    entityType: "character",
    kind: "villain",
    defaultVisibility: "hidden",
  },
  creature: {
    entityType: "creature",
    kind: "creature",
    defaultVisibility: "hidden",
  },
  item: {
    entityType: "item",
    kind: "clue-handout",
    defaultVisibility: "hidden",
  },
  note: {
    entityType: "note",
    kind: "clue-handout",
    defaultVisibility: "hidden",
  },
};

export function createSeededRng(seedKey: string): Rng {
  let hash = 2166136261;
  for (let i = 0; i < seedKey.length; i++) {
    hash ^= seedKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  let state = hash >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function resolveGenreLabel(genre: string, themeId?: string): string {
  const normalizedTheme = themeId?.trim().toLowerCase();
  if (normalizedTheme && Object.hasOwn(themeIdToLabel, normalizedTheme)) {
    return themeIdToLabel[normalizedTheme]!;
  }
  const trimmedGenre = genre.trim();
  return trimmedGenre
    ? resolveHorrorVampireThemeAlias(trimmedGenre)
    : "Classic Fantasy";
}

export function buildSafePlayerCampaignContext(
  context: AdventureNodeHydrationContext,
): string {
  const parts: string[] = [];
  if (context.scenarioTitle) parts.push(`Scenario: ${context.scenarioTitle}.`);
  const lead = context.node.data.description ?? context.node.data.summary;
  if (lead) parts.push(lead);
  const { publicNeighbors } = partitionAdventureNeighborsByPlayerVisibility(
    context.neighbors,
  );
  const publicLinks = publicNeighbors
    .map((n) => `${n.title} (${n.relation.replace(/_/g, " ")})`)
    .slice(0, 4);
  if (publicLinks.length > 0) {
    parts.push(`Connected elements: ${publicLinks.join(", ")}.`);
  }
  return parts.join(" ").trim();
}

function buildGmOperationalLore(
  context: AdventureNodeHydrationContext,
): string {
  const d = context.node.data;
  const opensEdges = context.neighbors
    .filter((n) => isConfidentialAdventureEdge(n.relation))
    .map((n) => `${n.title} (${n.relation})`)
    .join("; ");
  const neighborLines = context.neighbors
    .map(
      (n) =>
        `${n.direction === "outgoing" ? "->" : "<-"} ${n.title} [${n.relation}]`,
    )
    .join("; ");

  const rows: ReadonlyArray<readonly [string, string | undefined]> = [
    ["Scenario Role", d.role],
    ["Wants / Drive", d.wants],
    ["Agenda", d.agenda],
    ["Active Move", d.tactic],
    ["Secret", d.secret],
    ["Leverage", d.leverage],
    ["Dilemma", d.dilemma],
    ["Set-Piece / Hazard", d.hazard],
    ["Gated By", d.gatedBy],
    ["Climax Set-Piece", d.climaxSetPiece],
    ["Unlocks / Opens", opensEdges || undefined],
    ["Scenario Hidden Truth", context.hiddenTruth],
    ["Midpoint Turn Tie-In", context.midpointTurn],
    ["Graph Neighbours", neighborLines || undefined],
  ];

  const lines = rows
    .filter((entry): entry is readonly [string, string] => Boolean(entry[1]))
    .map(([label, value]) => `- **${label}**: ${value}`);
  return lines.length > 0
    ? `### Adventure Canvas GM Reference\n${lines.join("\n")}`
    : "";
}

function appendMissingEscalationBeatsLore(
  lore: string,
  escalationBeats: readonly string[] | undefined,
): string {
  const cleanBeats = (escalationBeats ?? [])
    .map((beat) => beat.trim())
    .filter(Boolean);
  if (cleanBeats.length === 0) return lore.trim();

  const lowerLore = lore.toLowerCase();
  const missing = cleanBeats.filter(
    (beat) => !lowerLore.includes(beat.toLowerCase()),
  );
  if (missing.length === 0) return lore.trim();

  const base = lore.trim();
  const heading = base.includes("### Escalation Beats")
    ? ""
    : "### Escalation Beats\n";
  const block = `${heading}${missing.map((beat) => `- ${beat}`).join("\n")}`;
  return base ? `${base}\n\n${block}` : block;
}

function mergeOperationalAndEscalationLore(
  lore: string,
  context: AdventureNodeHydrationContext,
): string {
  const base = lore.trim();
  const refBlock = buildGmOperationalLore(context);
  const withRef =
    refBlock && !base.includes("### Adventure Canvas GM Reference")
      ? [base, refBlock].filter(Boolean).join("\n\n")
      : base;
  return appendMissingEscalationBeatsLore(
    withRef,
    context.node.data.escalationBeats,
  );
}

export function resolveVaultTargetForHydrationKind(
  nodeType: AdventureNodeHydrationContext["node"]["type"],
  hydrationKind: AdventureHydrationKind,
  canLaunchDungeon?: boolean,
  title = "",
  description = "",
): {
  entityType: HydratedVaultEntityType;
  kind?: string;
  defaultVisibility: "visible" | "hidden";
} {
  if (nodeType === "situation") {
    return {
      entityType: "event",
      kind: "situation",
      defaultVisibility: "visible",
    };
  }
  if (nodeType === "outcome") {
    return { entityType: "note", kind: "outcome", defaultVisibility: "hidden" };
  }
  if (hydrationKind === "location") {
    const isDungeon =
      Boolean(canLaunchDungeon) ||
      DUNGEON_LOCATION_CUE_PATTERN.test(`${title} ${description}`);
    return {
      entityType: "location",
      kind: isDungeon ? "dungeon" : "location",
      defaultVisibility: "visible",
    };
  }
  return HYDRATION_VAULT_TARGETS[hydrationKind];
}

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
 * Shared secrecy verification, artwork matching, and draft assembly used by
 * both AI parsing and deterministic offline hydration.
 */
export function finalizeHydratedDraft(input: {
  context: AdventureNodeHydrationContext;
  title: string;
  summary: string;
  rawContent: string;
  rawLore: string;
  labels: string[];
  extraCues?: readonly string[];
  aiFallback: boolean;
  options?: Pick<
    HydrateAdventureNodeOptions,
    "visibilityOverride" | "artworkAssets" | "artworkAliases"
  >;
}): HydratedAdventureEntityDraft {
  const { context, title, summary, rawContent, rawLore, labels, options } =
    input;
  const opensNeighbor = context.neighbors.find(
    (n) => n.relation === "requires",
  );
  const sanitized = sanitizeHydratedContentAndLore(rawContent, rawLore, {
    opens: opensNeighbor?.title,
    hiddenTruth: context.hiddenTruth,
  });

  if (!sanitized.content.trim()) {
    throw new Error(
      "Player-safe hydrated content is empty after secrecy sanitation.",
    );
  }

  assertPlayerContentLeakFree(sanitized.content, context);
  assertPlayerContentLeakFree(title, context);
  assertPlayerContentLeakFree(summary, context);
  if (labels.length > 0) {
    assertPlayerContentLeakFree(labels.join("\n"), context);
  }
  assertPlayerCuesLeakFree(input.extraCues, context);
  const safeLabels = sanitizeHydratedLabels([...labels, "adventure-canvas"]);

  const target = resolveVaultTargetForHydrationKind(
    context.node.type,
    context.hydrationKind,
    context.node.data.canLaunchDungeon,
    title,
    context.node.data.description,
  );
  const genreLabel = resolveGenreLabel(context.genre, context.themeId);
  const publicCues = extractPlayerVisibleVisualCues(
    context.node,
    genreLabel,
    context.themeId,
    input.extraCues,
    context,
  );
  if (publicCues.length > 0) {
    assertPlayerContentLeakFree(publicCues.join(" "), context);
  }
  const artwork = resolveAdventureNodeArtwork({
    hydrationKind: context.hydrationKind,
    entityType: target.entityType,
    entityKind: target.kind,
    title,
    labels: safeLabels,
    content: sanitized.content,
    publicCues,
    genre: genreLabel,
    themeId: context.themeId,
    assets: options?.artworkAssets,
    aliases: options?.artworkAliases,
  });

  const finalLore = mergeOperationalAndEscalationLore(sanitized.lore, context);
  const visibility =
    options?.visibilityOverride ??
    context.node.data.hydratedVisibility ??
    target.defaultVisibility;

  return {
    nodeId: context.node.id,
    hydrationKind: context.hydrationKind,
    entityType: target.entityType,
    ...(target.kind ? { kind: target.kind } : {}),
    visibility,
    title,
    summary,
    content: sanitized.content,
    lore: finalLore,
    labels: safeLabels,
    publicCues: artwork.publicCues,
    ...(artwork.illustrationId
      ? { illustrationId: artwork.illustrationId }
      : {}),
    silhouette: artwork.silhouette,
    aiFallback: input.aiFallback,
    warnings: [],
  };
}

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
