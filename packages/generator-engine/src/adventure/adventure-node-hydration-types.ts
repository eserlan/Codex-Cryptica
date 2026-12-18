/**
 * Domain Contracts for Specialist Adventure Canvas Node Hydration (#6026).
 */

import type {
  ArtworkAliases,
  ArtworkAsset,
} from "@codex/adventure-artwork-engine";
import type { Rng } from "../random-utils";
import type {
  AdventureEdgeType,
  AdventureHydrationKind,
  AdventureNode,
  AdventureNodeType,
} from "./adventure-graph-types";

export type HydratedVaultEntityType =
  | "character"
  | "faction"
  | "creature"
  | "item"
  | "note"
  | "location"
  | "event";

export interface AdventureHydrationNeighborContext {
  nodeId: string;
  title: string;
  type: AdventureNodeType;
  relation: AdventureEdgeType;
  edgeLabel?: string;
  direction: "incoming" | "outgoing";
  role?: string;
  detailState?: "detailed" | "horizon";
  visibility?: "visible" | "hidden";
  playerVisible?: boolean;
}

export interface AdventureNodeHydrationContext {
  node: AdventureNode;
  hydrationKind: AdventureHydrationKind;
  genre: string;
  themeId?: string;
  scenarioTitle?: string;
  scenarioSummary?: string;
  hiddenTruth?: string;
  midpointTurn?: string;
  neighbors: readonly AdventureHydrationNeighborContext[];
  sensitiveTerms: readonly string[];
}

export interface AdventureHydrationArtworkResult {
  illustrationId?: string;
  silhouette: string;
  publicCues: string[];
}

export interface HydratedAdventureEntityDraft {
  nodeId: string;
  hydrationKind: AdventureHydrationKind;
  entityType: HydratedVaultEntityType;
  kind?: string;
  visibility: "visible" | "hidden";
  title: string;
  summary: string;
  content: string;
  lore: string;
  labels: string[];
  publicCues: string[];
  illustrationId?: string;
  silhouette: string;
  aiFallback: boolean;
  warnings: string[];
}

export interface AdventureNodeHydrationPrompt {
  systemInstruction: string;
  userMessage: string;
  context: AdventureNodeHydrationContext;
}

export type AdventureHydrationModelCompleter = (
  systemInstruction: string,
  userMessage: string,
  signal?: AbortSignal,
) => Promise<string>;

export interface HydrateAdventureNodeOptions {
  useAI?: boolean;
  aiDisabled?: boolean;
  hydrationKindOverride?: AdventureHydrationKind;
  visibilityOverride?: "visible" | "hidden";
  complete?: AdventureHydrationModelCompleter;
  signal?: AbortSignal;
  artworkAssets?: readonly ArtworkAsset[];
  artworkAliases?: ArtworkAliases;
  rng?: Rng;
}
