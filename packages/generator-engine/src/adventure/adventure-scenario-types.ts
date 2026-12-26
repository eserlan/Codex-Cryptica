/**
 * Structured Scenario Document & Progressive Horizon Types (Phase 2).
 */

import type { PublicGeneratorOutput } from "../public-generator-types";
import type {
  AdventureScenarioDetailState,
  AdventureScenarioGraph,
  AdventureScenarioTier,
} from "./adventure-scenario-graph";

export type AdventurePrepMode = "full" | "horizon";

export interface AdventureHorizonSketch {
  hook: string;
  stakes: string;
  gate?: string;
  factionOwner?: string;
}

export interface AdventureLocationCard {
  id: string;
  name: string;
  act: 1 | 2 | 3 | 4;
  tier: AdventureScenarioTier;
  detailState: AdventureScenarioDetailState;
  isEntry?: boolean;
  isCrucible?: boolean;
  connectsTo: string[];
  gatedBy?: string;
  description: string;
  hazard?: string;
  leverage?: string;
  dilemma?: string;
  role?: string;
  relation?: string;
  horizon?: AdventureHorizonSketch;
  expandedFromPlayContext?: string;
}

export interface AdventureNpcCard {
  id: string;
  name: string;
  act: 1 | 2 | 3 | 4;
  detailState: AdventureScenarioDetailState;
  operatesAt?: string;
  opposes?: string;
  role: string;
  agenda?: string;
  tactic?: string;
  goal?: string;
  secret?: string;
  leverage?: string;
  dilemma?: string;
  relation?: string;
  horizon?: AdventureHorizonSketch;
  expandedFromPlayContext?: string;
}

export interface AdventureThreatCard {
  id: string;
  title: string;
  act: 1 | 2 | 3 | 4;
  detailState: AdventureScenarioDetailState;
  text: string;
  escalates?: string;
  involves: string[];
  horizon?: AdventureHorizonSketch;
  expandedFromPlayContext?: string;
}

export interface AdventureDiscoveryCard {
  id: string;
  title: string;
  act: 1 | 2 | 3 | 4;
  detailState: AdventureScenarioDetailState;
  text: string;
  foundAt: string[];
  opens: string;
  involves: string[];
  /** Set when this discovery leads to the midpoint turn (#6099). */
  foreshadowsMidpoint?: boolean;
  horizon?: AdventureHorizonSketch;
  expandedFromPlayContext?: string;
}

export interface AdventureEscalationBeat {
  phase: string;
  act?: 1 | 2 | 3 | 4;
  trigger: string;
  consequence: string;
  involves?: string[];
}

export interface AdventureClimaxSetPiece {
  id: string;
  title: string;
  act: 1 | 2 | 3 | 4;
  detailState: AdventureScenarioDetailState;
  location: string;
  situation: string;
  dynamicElements: string;
  stakes: string;
  involves?: string[];
  horizon?: AdventureHorizonSketch;
  expandedFromPlayContext?: string;
}

export type AdventureClockMode = "time" | "events";

export interface AdventureClockStepMark {
  step: number;
  at: number;
}

export interface AdventureClockSpec {
  mode: AdventureClockMode;
  unit?: string;
  length?: number;
  unitLasts?: string;
  steps?: number;
  stepMarks?: AdventureClockStepMark[];
  movedBy?: string;
  local?: boolean;
  startsAt?: string;
  climaxAt?: string;
  fastestRouteCost?: number;
  spareBudget?: number;
  delayCost?: number;
  midpointCost?: number;
  /** True iff edge travel costs are meaningful (false for events, local, or unclocked). */
  hasTravelTimes: boolean;
}

export type AdventureRouteStatus =
  | "open"
  | "locked"
  | "closed-shortcut"
  | "alternate-open";

export interface AdventureRouteEntry {
  from: string;
  to: string;
  twoWay: boolean;
  /** Omitted whenever `hasTravelTimes === false`. */
  cost?: number;
  unit?: string;
  status: AdventureRouteStatus;
  opensAt?: string;
  gatedBy?: string;
  pastLockCost?: number;
}

export interface AdventureRouteSummary {
  hasTravelTimes: boolean;
  unit?: string;
  entryPlace?: string;
  climaxPlace?: string;
  fastestRouteCost?: number;
  quickestApproachFrom?: string;
  assumesLocksOpen?: boolean;
  entries: AdventureRouteEntry[];
}

export interface AdventureLockedTruth {
  coldOpen: string;
  initialSituation: string;
  primaryObjective: string;
  /** Every link's travel time and the fastest way to the climax, from the structure. */
  routes?: string;
  /** How the countdown runs, from the structure's clock (#6188). */
  clock?: string;
  clockSpec?: AdventureClockSpec;
  routeSummary?: AdventureRouteSummary;
  hiddenTruth: string;
  /** Optional GM-only motive when a person or faction leads the threat (#6420). */
  villainMotive?: string;
  midpointTurn: string;
  assets: Array<{
    name: string;
    status: string;
    place: string;
    heldBy: string;
  }>;
}

export interface AdventurePlayUpdate {
  id: string;
  targetLabel: string;
  summary: string;
  timestamp: string;
}

export interface AdventureScenarioDocument {
  version: 1;
  prepMode: AdventurePrepMode;
  themeId: string;
  genre: string;
  archetype: string;
  scale: string;
  tone: string;
  title: string;
  summary: string;
  throughline: string;
  lockedTruth: AdventureLockedTruth;
  locations: AdventureLocationCard[];
  npcs: AdventureNpcCard[];
  threats: AdventureThreatCard[];
  discoveries: AdventureDiscoveryCard[];
  escalationBeats: AdventureEscalationBeat[];
  climaxSetPieces: AdventureClimaxSetPiece[];
  complications: string[];
  rewards: string[];
  outcomes: string[];
  hooks: string[];
  graph: AdventureScenarioGraph;
  playUpdates: AdventurePlayUpdate[];
  escalationStep?: number;
}

export type AdventureExpandTarget =
  | { kind: "node"; nodeId: string }
  | { kind: "climax"; climaxId: string }
  | { kind: "act"; act: 2 | 3 | 4 };

export interface AdventureExpandResult {
  document: AdventureScenarioDocument;
  output: PublicGeneratorOutput;
  expandedNodeIds: string[];
  warnings: string[];
  aiFallback?: boolean;
}
