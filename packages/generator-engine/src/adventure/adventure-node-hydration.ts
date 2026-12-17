/**
 * Specialist Adventure Canvas Node Hydration Planner & Orchestrator (#6026).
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
import { throwIfAborted } from "../staged-runtime";
import {
  ADVENTURE_HYDRATION_KINDS,
  type AdventureEdge,
  type AdventureHydrationKind,
  type AdventureNode,
} from "./adventure-graph-types";
import {
  buildSafePlayerCampaignContext,
  createSeededRng,
  finalizeHydratedDraft,
  planAdventureNodeHydrationLocal,
  resolveGenreLabel,
} from "./adventure-node-hydration-fallback";
import {
  collectSensitiveTerms,
  findPlayerContentLeaks,
} from "./adventure-node-hydration-secrecy";
import type {
  AdventureHydrationNeighborContext,
  AdventureNodeHydrationContext,
  AdventureNodeHydrationPrompt,
  HydrateAdventureNodeOptions,
  HydratedAdventureEntityDraft,
} from "./adventure-node-hydration-types";

const VALID_HYDRATION_KIND_SET: ReadonlySet<string> = new Set(
  ADVENTURE_HYDRATION_KINDS,
);

const FACTION_NPC_CUE_PATTERN =
  /\b(?:guild|syndicate|cult|order|council|company|watch|covenant|clan|house|cartel|faction|alliance|circle|league|crew|brotherhood|sisterhood|assembly|directorate|consortium|chapter|tribunal|network|cell|cabal|union|church|monastery|sect|brigade|corps|bureau|ministry)\b/i;

const CREATURE_THREAT_CUE_PATTERN =
  /\b(?:beast|monster|dragon|wyrm|wyvern|drake|griffin|manticore|chimera|hydra|kraken|leviathan|basilisk|cockatrice|golem|construct|automaton|drone|mech|wraith|specter|spectre|ghost|phantom|banshee|lich|ghoul|undead|aberration|horror|ooze|slime|swarm|spider|serpent|wolf|hound|bear|elemental|demon|devil|fiend|stalker|predator|lurker|crawler|parasite|fungus|spore|wendigo|troll|ogre|giant|sphinx|harpy|gargoyle|mimic|mutant)\b/i;

const VILLAIN_THREAT_CUE_PATTERN =
  /\b(?:lord|lady|baron|count|duke|duchess|archmage|magister|mastermind|captain|commander|warden|inquisitor|king|queen|emperor|director|ceo|overseer|hierophant|boss|warlord|general|archon|chancellor|doctor|professor|agent|marshal|magistrate|vicar|abbot|prefect|governor)\b/i;

const ITEM_CLUE_CUE_PATTERN =
  /\b(?:key|ring|signet|amulet|talisman|coin|medallion|locket|dagger|blade|compass|lantern|idol|relic|artifact|artefact|seal|token|vial|flask|device|chip|drive|module|core|stone|gem|crystal|crown|chalice|mask|skull|box|chest|instrument|beacon|prism|shard|totem|badge|crest|emblem|brooch|bracelet)\b/i;

const NOTE_CLUE_CUE_PATTERN =
  /\b(?:ledger|letter|diary|journal|note|map|chart|manifest|blueprint|schematic|scroll|tome|book|codex|grimoire|dossier|report|transcript|recording|log|memo|contract|deed|will|testament|cipher|missive|telegram|folio|manual|register|pamphlet|notice|inscription|tablet|handout)\b/i;

const TOME_CLUE_CUE_PATTERN =
  /\b(?:tome|book|codex|grimoire|journal|diary|ledger|chronicle|register|manuscript|folio|treatise)\b/i;

export class AdventureHorizonGuardError extends Error {
  constructor(
    message = "Expand this Horizon sketch before materializing it to your Vault.",
  ) {
    super(message);
    this.name = "AdventureHorizonGuardError";
  }
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return error instanceof DOMException && error.name === "AbortError";
}

export function isAdventureNodeHydratable(node: AdventureNode): {
  ok: boolean;
  reason?: string;
} {
  if (node.data.detailState === "horizon") {
    return {
      ok: false,
      reason:
        "Expand this Horizon sketch before materializing it to your Vault.",
    };
  }
  return { ok: true };
}

/**
 * Infers the specialist Vault hydration kind from an AdventureNode's type and
 * cues, honouring any explicit override.
 */
export function inferAdventureHydrationKind(
  node: AdventureNode,
  override?: AdventureHydrationKind,
): AdventureHydrationKind {
  const candidate = override ?? node.data.hydrationKindOverride;
  if (candidate && VALID_HYDRATION_KIND_SET.has(candidate)) {
    return candidate;
  }

  const cueText = [
    node.data.title,
    node.data.role,
    node.data.description,
    node.data.summary,
    node.data.relation,
  ]
    .filter(Boolean)
    .join(" ");

  switch (node.type) {
    case "npc":
      return FACTION_NPC_CUE_PATTERN.test(cueText) ? "faction" : "character";
    case "threat":
      return CREATURE_THREAT_CUE_PATTERN.test(cueText) &&
        !VILLAIN_THREAT_CUE_PATTERN.test(cueText)
        ? "creature"
        : "villain";
    case "clue":
      return ITEM_CLUE_CUE_PATTERN.test(cueText) &&
        !NOTE_CLUE_CUE_PATTERN.test(cueText)
        ? "item"
        : "note";
    case "location":
      return "location";
    case "situation":
    case "outcome":
      return "note";
  }
}

function buildNeighborOptionalFields(
  edge: AdventureEdge,
  other: AdventureNode,
): Pick<
  AdventureHydrationNeighborContext,
  "edgeLabel" | "role" | "detailState"
> {
  return {
    ...(edge.label ? { edgeLabel: edge.label } : {}),
    ...(other.data.role ? { role: other.data.role } : {}),
    ...(other.data.detailState ? { detailState: other.data.detailState } : {}),
  };
}

function toNeighborContext(
  edge: AdventureEdge,
  nodeId: string,
  nodeById: ReadonlyMap<string, AdventureNode>,
): AdventureHydrationNeighborContext | null {
  if (edge.source !== nodeId && edge.target !== nodeId) return null;
  const isOutgoing = edge.source === nodeId;
  const other = nodeById.get(isOutgoing ? edge.target : edge.source);
  if (!other) return null;
  return {
    nodeId: other.id,
    title: other.data.title,
    type: other.type,
    relation: edge.type ?? "leads_to",
    direction: isOutgoing ? "outgoing" : "incoming",
    ...buildNeighborOptionalFields(edge, other),
  };
}

/**
 * Collects the full scenario and incident-edge neighbour context required for
 * AI or deterministic offline node hydration.
 */
export function collectNodeHydrationContext(params: {
  node: AdventureNode;
  nodes: readonly AdventureNode[];
  edges: readonly AdventureEdge[];
  genre: string;
  themeId?: string;
  scenarioTitle?: string;
  scenarioSummary?: string;
  hiddenTruth?: string;
  midpointTurn?: string;
  hydrationKindOverride?: AdventureHydrationKind;
}): AdventureNodeHydrationContext {
  const { node, nodes, edges } = params;
  const nodeById = new Map(nodes.map((entry) => [entry.id, entry]));
  const neighbors = edges
    .map((edge) => toNeighborContext(edge, node.id, nodeById))
    .filter((n): n is AdventureHydrationNeighborContext => n !== null);

  const hiddenTruth = params.hiddenTruth ?? node.data.hiddenTruth;
  const midpointTurn = params.midpointTurn ?? node.data.midpointTurn;
  const publicNeighborTitles = new Set(
    neighbors
      .filter((n) => n.relation !== "requires" && n.relation !== "holds_clue")
      .map((n) => n.title.trim().toLowerCase()),
  );
  const hiddenNeighborTitles = neighbors
    .filter((n) => n.relation === "requires" || n.relation === "holds_clue")
    .map((n) => n.title)
    .filter((title) => !publicNeighborTitles.has(title.trim().toLowerCase()));

  return {
    node,
    hydrationKind: inferAdventureHydrationKind(
      node,
      params.hydrationKindOverride,
    ),
    genre: params.genre || "Classic Fantasy",
    ...(params.themeId ? { themeId: params.themeId } : {}),
    ...(params.scenarioTitle ? { scenarioTitle: params.scenarioTitle } : {}),
    ...(params.scenarioSummary
      ? { scenarioSummary: params.scenarioSummary }
      : {}),
    ...(hiddenTruth ? { hiddenTruth } : {}),
    ...(midpointTurn ? { midpointTurn } : {}),
    neighbors,
    sensitiveTerms: collectSensitiveTerms(node, {
      hiddenTruth,
      midpointTurn,
      hiddenNeighborTitles,
    }),
  };
}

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

function buildPromptNeighborSections(
  neighbors: readonly AdventureNodeHydrationContext["neighbors"][number][],
): { neighborLines: string; hiddenNeighborLines: string } {
  const publicNeighbors: AdventureNodeHydrationContext["neighbors"][number][] =
    [];
  const hiddenNeighbors: AdventureNodeHydrationContext["neighbors"][number][] =
    [];
  for (const n of neighbors) {
    if (n.relation === "requires" || n.relation === "holds_clue") {
      hiddenNeighbors.push(n);
    } else {
      publicNeighbors.push(n);
    }
  }
  return {
    neighborLines: publicNeighbors.length
      ? publicNeighbors.map(formatPromptNeighbor).join("\n")
      : "- None",
    hiddenNeighborLines: hiddenNeighbors.length
      ? hiddenNeighbors.map(formatPromptNeighbor).join("\n")
      : "- None",
  };
}

function buildPromptGmSeedBlock(
  context: AdventureNodeHydrationContext,
  hiddenNeighborLines: string,
): string {
  const d = context.node.data;
  const wantsLine =
    [d.agenda, d.wants].filter(Boolean).join(" | ") || undefined;
  const fields: ReadonlyArray<readonly [string, string | undefined]> = [
    ["Secret", d.secret],
    ["Leverage", d.leverage],
    ["Active Move / Tactic", d.tactic],
    ["Dilemma", d.dilemma],
    ["Agenda / Wants", wantsLine],
    ["Hazard / Set-Piece", d.hazard],
    ["Gated By", d.gatedBy],
    ["Climax Set-Piece", d.climaxSetPiece],
    ["Scenario Hidden Truth", context.hiddenTruth],
    ["Midpoint Turn", context.midpointTurn],
  ];
  const lines = fields.map(
    ([label, value]) => `- ${label}: ${value ?? "None"}`,
  );
  lines.push(
    `- Hidden Connections (clue-holders & prerequisites):\n${hiddenNeighborLines}`,
  );
  return lines.join("\n");
}

function buildSafePublicRelation(
  context: AdventureNodeHydrationContext,
): string | undefined {
  const raw = context.node.data.relation?.trim();
  if (!raw) return undefined;
  const withoutGate = raw.replace(/\s*\(\s*Gated\s+by\s*:[^)]*\)/gi, "").trim();
  if (!withoutGate) return undefined;
  const safeSegments = withoutGate
    .split("|")
    .map((segment) => segment.trim())
    .filter(
      (segment) =>
        segment.length > 0 &&
        findPlayerContentLeaks(segment, context).length === 0,
    );
  return safeSegments.length > 0 ? safeSegments.join(" | ") : undefined;
}

/**
 * Builds the secrecy-enforced AI prompt for hydrating one AdventureNode.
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
Your job is to materialize a single Adventure Canvas node into a rich Vault entry with a STRICT player-safe vs. GM-only secrecy boundary.

CRITICAL SECRECY RULES:
1. "content" MUST be 100% player-safe. NEVER include Secret, Leverage, Active Move, Tactic, Dilemma, Agenda, Wants / Drive, Set-Piece / Hazard, Gated By, Escalation, Opens unlock, Hidden Truth, Midpoint Turn, "Knowledge & Secrets", "Why they are dangerous", or author-deception / Adventure Hooks meta notes inside "content".
2. "lore" holds ALL GM-only secrets, leverage, tactics, dilemmas, hazards, escalation beats, gate unlocks, and tie-ins to the scenario's Hidden Truth.
3. "publicCues" must contain 3-10 compact lowercase kebab-case visual cues derived strictly from observable appearance or setting (never secrets or lore).
4. Return ONLY valid JSON with keys: { "title": string, "summary": string, "content": string, "lore": string, "labels": string[], "publicCues": string[] }.`;

  const { neighborLines, hiddenNeighborLines } = buildPromptNeighborSections(
    context.neighbors,
  );
  const gmSeedBlock = buildPromptGmSeedBlock(context, hiddenNeighborLines);

  const userMessage = `Hydrate this Adventure Canvas node as specialist kind "${context.hydrationKind}" (${genreLabel}).

PLAYER-VISIBLE NODE SEED:
- Title: ${d.title}
- Node Type: ${context.node.type}
- Role: ${d.role ?? "Unspecified"}
- Public Summary / Description: ${d.description ?? d.summary ?? "None"}
- Relation: ${safeRelation ?? "None"}

GM-ONLY OPERATIONAL SEED (place ONLY in "lore", NEVER in "content", "title", "summary", "labels", or "publicCues"):
${gmSeedBlock}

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

/**
 * Hydrates a single AdventureNode into a secrecy-safe, artwork-matched Vault
 * entity draft using AI when enabled or deterministic offline fallback.
 */
export async function hydrateAdventureNodeDraft(
  context: AdventureNodeHydrationContext,
  options?: HydrateAdventureNodeOptions,
): Promise<HydratedAdventureEntityDraft> {
  throwIfAborted(options?.signal);

  if (context.node.data.detailState === "horizon") {
    throw new AdventureHorizonGuardError();
  }

  const effectiveContext: AdventureNodeHydrationContext =
    options?.hydrationKindOverride &&
    options.hydrationKindOverride !== context.hydrationKind
      ? { ...context, hydrationKind: options.hydrationKindOverride }
      : context;

  if (options?.useAI && !options.aiDisabled && options.complete) {
    try {
      const prompt = buildAdventureNodeHydrationPrompt(
        effectiveContext,
        options.rng,
      );
      const raw = await options.complete(
        prompt.systemInstruction,
        prompt.userMessage,
        options.signal,
      );
      throwIfAborted(options.signal);
      return parseAdventureNodeHydrationResponse(
        raw,
        effectiveContext,
        options,
      );
    } catch (error) {
      if (isAbortError(error, options.signal)) {
        throw error;
      }
      const fallback = planAdventureNodeHydrationLocal(
        effectiveContext,
        options,
      );
      const reason =
        error instanceof Error ? error.message : "AI hydration unavailable";
      return {
        ...fallback,
        warnings: [`Used offline deterministic hydration (${reason}).`],
      };
    }
  }

  return planAdventureNodeHydrationLocal(effectiveContext, options);
}
