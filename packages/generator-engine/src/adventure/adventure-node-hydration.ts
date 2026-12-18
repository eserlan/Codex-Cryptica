/**
 * Specialist Adventure Canvas Node Hydration Classifier, Context Collector &
 * Orchestrator (#6026).
 */

import { throwIfAborted } from "../staged-runtime";
import {
  ADVENTURE_HYDRATION_KINDS,
  type AdventureEdge,
  type AdventureHydrationKind,
  type AdventureNode,
} from "./adventure-graph-types";
import { planAdventureNodeHydrationLocal } from "./adventure-node-hydration-fallback";
import {
  buildAdventureNodeHydrationPrompt,
  parseAdventureNodeHydrationResponse,
} from "./adventure-node-hydration-prompts";
import { collectSensitiveTerms } from "./adventure-node-hydration-leak-guard";
import type {
  AdventureHydrationNeighborContext,
  AdventureNodeHydrationContext,
  HydrateAdventureNodeOptions,
  HydratedAdventureEntityDraft,
} from "./adventure-node-hydration-types";
import {
  collectHiddenNeighborTitles,
  isNeighborPlayerVisible,
  resolveAdventureNodeEffectiveVisibility,
  isHydrationKindAllowedForNodeType,
} from "./adventure-node-hydration-visibility";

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
  if (
    candidate &&
    VALID_HYDRATION_KIND_SET.has(candidate) &&
    isHydrationKindAllowedForNodeType(node.type, candidate)
  ) {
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
  const fields: Pick<
    AdventureHydrationNeighborContext,
    "edgeLabel" | "role" | "detailState"
  > = {};
  if (edge.label) fields.edgeLabel = edge.label;
  if (other.data.role) fields.role = other.data.role;
  if (other.data.detailState) fields.detailState = other.data.detailState;
  return fields;
}

function toNeighborContext(
  edge: AdventureEdge,
  nodeId: string,
  nodeById: ReadonlyMap<string, AdventureNode>,
): AdventureHydrationNeighborContext | null {
  const isOutgoing = edge.source === nodeId;
  if (!isOutgoing && edge.target !== nodeId) return null;
  const other = nodeById.get(isOutgoing ? edge.target : edge.source);
  if (!other) return null;
  const base: Omit<AdventureHydrationNeighborContext, "playerVisible"> = {
    nodeId: other.id,
    title: other.data.title,
    type: other.type,
    relation: edge.type ?? "leads_to",
    direction: isOutgoing ? "outgoing" : "incoming",
    visibility: resolveAdventureNodeEffectiveVisibility(other),
    ...buildNeighborOptionalFields(edge, other),
  };
  return {
    ...base,
    playerVisible: isNeighborPlayerVisible(base),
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
  const hiddenNeighborTitles = collectHiddenNeighborTitles(neighbors);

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

  const kindOverride = options?.hydrationKindOverride;
  const effectiveContext: AdventureNodeHydrationContext =
    isHydrationKindAllowedForNodeType(context.node.type, kindOverride) &&
    kindOverride !== context.hydrationKind
      ? { ...context, hydrationKind: kindOverride }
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
