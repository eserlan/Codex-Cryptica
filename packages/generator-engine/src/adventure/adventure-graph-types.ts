/**
 * Adventure Canvas Spatial Graph Types.
 *
 * Defines the spatial document, nodes, and typed edges for the Adventure Canvas
 * Spatial Graph Builder (#1881).
 *
 * Mirrors the product boundary: packages/generator-engine owns the domain graph
 * model and topology generator; apps/web owns the @xyflow/svelte UI layer and
 * IndexedDB/OPFS persistence.
 */

import type { AdventureHorizonSketch } from "./adventure-scenario-types";

export const ADVENTURE_NODE_TYPES = [
  "situation",
  "location",
  "npc",
  "clue",
  "threat",
  "outcome",
] as const;

export type AdventureNodeType = (typeof ADVENTURE_NODE_TYPES)[number];

export const ADVENTURE_NODE_TYPE_SET: ReadonlySet<string> = new Set(
  ADVENTURE_NODE_TYPES,
);

export const ADVENTURE_EDGE_TYPES = [
  "leads_to",
  "holds_clue",
  "threatens",
  "fears",
  "opposes",
  "resolves_to",
  "requires",
] as const;

export type AdventureEdgeType = (typeof ADVENTURE_EDGE_TYPES)[number];

export const ADVENTURE_EDGE_TYPE_SET: ReadonlySet<string> = new Set(
  ADVENTURE_EDGE_TYPES,
);

export const ADVENTURE_HYDRATION_KINDS = [
  "character",
  "faction",
  "creature",
  "villain",
  "item",
  "note",
  "location",
] as const;

export type AdventureHydrationKind = (typeof ADVENTURE_HYDRATION_KINDS)[number];

export const ADVENTURE_NODE_PLAY_STATES = [
  "undiscovered",
  "active",
  "resolved",
  "burned",
] as const;

export type AdventureNodePlayState =
  (typeof ADVENTURE_NODE_PLAY_STATES)[number];

export const MAX_OUTCOME_NOTE_CHARS = 180;

export interface AdventureCanvasMetadata extends Record<string, unknown> {
  kind?: string;
  sourceEntityId?: string;
  sourceLore?: string;
  escalationStep?: number;
  lastHorizonExpandedAt?: number;
  /** The shape the adventure's skeleton was built on; absent on older adventures. */
  shape?: { id: string; label: string };
}

export interface AdventureNodePosition {
  x: number;
  y: number;
}

export interface AdventureNodeData {
  title: string;
  type: AdventureNodeType;
  summary?: string;
  description?: string;
  role?: string;
  relation?: string;
  leverage?: string;
  dilemma?: string;
  wants?: string;
  secret?: string;
  act?: 1 | 2 | 3 | 4;
  tier?: "entry" | "core" | "crucible";
  detailState?: "detailed" | "horizon";
  horizon?: AdventureHorizonSketch;
  expandedFromPlayContext?: string;
  hazard?: string;
  agenda?: string;
  tactic?: string;
  coldOpen?: string;
  hiddenTruth?: string;
  /** Optional GM-only motive when a person or faction leads the threat (#6420). */
  villainMotive?: string;
  midpointTurn?: string;
  escalationBeats?: string[];
  climaxSetPiece?: string;
  gatedBy?: string;
  /** Optional linked Codex Cryptica vault entity ID. */
  entityId?: string;
  /** Optional linked vault entity category (e.g. 'location', 'concept', 'character', 'faction'). */
  entityCategory?: string;
  /** Optional GM override for specialist entity hydration kind. */
  hydrationKindOverride?: AdventureHydrationKind;
  /** Epoch ms timestamp when this node was last hydrated into the Vault. */
  hydratedAt?: number;
  /** Persisted player visibility preference chosen prior to hydration. */
  hydratedVisibility?: "visible" | "hidden";
  /** Flags whether this location can launch the Dungeon Structural Builder. */
  canLaunchDungeon?: boolean;
  /** Live GM play-state tracking for this node on Adventure Canvas. */
  playState?: AdventureNodePlayState;
  /** Optional concise 1-line GM table outcome note (max 180 chars). */
  outcomeNote?: string;
}

export interface AdventureNode {
  id: string;
  type: AdventureNodeType;
  position: AdventureNodePosition;
  data: AdventureNodeData;
}

export interface AdventureEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  type?: AdventureEdgeType;
}

export interface AdventureGraphValidationWarning {
  id: string;
  nodeId?: string;
  edgeId?: string;
  severity: "warning" | "info";
  message: string;
}

export interface AdventureCanvasDocument {
  id: string;
  title: string;
  summary: string;
  genre: string;
  nodes: AdventureNode[];
  edges: AdventureEdge[];
  warnings?: AdventureGraphValidationWarning[];
  metadata?: AdventureCanvasMetadata;
  createdAt: string;
  updatedAt: string;
}
