/**
 * Shared Draft Finalization, Safe Player Context & GM Lore Assembly for
 * Adventure Canvas Node Hydration (#6026).
 */

import type { Rng } from "../random-utils";
import {
  resolveHorrorVampireThemeAlias,
  themeIdToLabel,
} from "../theme-id-labels";
import type { AdventureHydrationKind } from "./adventure-graph-types";
import {
  assertPlayerCuesLeakFree,
  extractPlayerVisibleVisualCues,
  resolveAdventureNodeArtwork,
} from "./adventure-node-hydration-artwork";
import {
  assertPlayerContentLeakFree,
  resolveEffectiveSensitiveTerms,
} from "./adventure-node-hydration-leak-guard";
import { sanitizeHydratedContentAndLoreWithMeta } from "./adventure-node-hydration-secrecy";
import type {
  AdventureNodeHydrationContext,
  HydrateAdventureNodeOptions,
  HydratedAdventureEntityDraft,
  HydratedVaultEntityType,
} from "./adventure-node-hydration-types";
import {
  isConfidentialAdventureEdge,
  partitionAdventureNeighborsByPlayerVisibility,
  sanitizeHydratedLabels,
} from "./adventure-node-hydration-visibility";

export const TOME_CLUE_CUE_PATTERN =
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
  const { title, summary, rawContent, rawLore, labels, options } = input;
  const effectiveContext: AdventureNodeHydrationContext = {
    ...input.context,
    sensitiveTerms: resolveEffectiveSensitiveTerms(input.context),
  };
  const opensNeighbor = effectiveContext.neighbors.find(
    (n) => n.relation === "requires",
  );
  const sanitized = sanitizeHydratedContentAndLoreWithMeta(
    rawContent,
    rawLore,
    {
      opens: opensNeighbor?.title,
      hiddenTruth: effectiveContext.hiddenTruth,
    },
  );

  if (!sanitized.content.trim()) {
    throw new Error(
      "Player-safe hydrated content is empty after secrecy sanitation.",
    );
  }

  assertPlayerContentLeakFree(sanitized.content, effectiveContext);
  if (sanitized.strippedAttributeValues.length > 0) {
    assertPlayerContentLeakFree(
      sanitized.strippedAttributeValues.join(" "),
      effectiveContext,
    );
  }
  assertPlayerContentLeakFree(title, effectiveContext);
  assertPlayerContentLeakFree(summary, effectiveContext);
  if (labels.length > 0) {
    assertPlayerContentLeakFree(labels.join("\n"), effectiveContext);
  }
  assertPlayerCuesLeakFree(input.extraCues, effectiveContext);
  const safeLabels = sanitizeHydratedLabels([...labels, "adventure-canvas"]);

  const target = resolveVaultTargetForHydrationKind(
    effectiveContext.node.type,
    effectiveContext.hydrationKind,
    effectiveContext.node.data.canLaunchDungeon,
    title,
    effectiveContext.node.data.description,
  );
  const genreLabel = resolveGenreLabel(
    effectiveContext.genre,
    effectiveContext.themeId,
  );
  const publicCues = extractPlayerVisibleVisualCues(
    effectiveContext.node,
    genreLabel,
    effectiveContext.themeId,
    input.extraCues,
    effectiveContext,
  );
  if (publicCues.length > 0) {
    assertPlayerContentLeakFree(publicCues.join(" "), effectiveContext);
  }
  const artwork = resolveAdventureNodeArtwork({
    hydrationKind: effectiveContext.hydrationKind,
    entityType: target.entityType,
    entityKind: target.kind,
    title,
    labels: safeLabels,
    content: sanitized.content,
    publicCues,
    genre: genreLabel,
    themeId: effectiveContext.themeId,
    assets: options?.artworkAssets,
    aliases: options?.artworkAliases,
  });

  const finalLore = mergeOperationalAndEscalationLore(
    sanitized.lore,
    effectiveContext,
  );
  const visibility =
    options?.visibilityOverride ??
    effectiveContext.node.data.hydratedVisibility ??
    target.defaultVisibility;

  return {
    nodeId: effectiveContext.node.id,
    hydrationKind: effectiveContext.hydrationKind,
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
