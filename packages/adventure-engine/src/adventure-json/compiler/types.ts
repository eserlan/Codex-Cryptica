import type { AdventurePreflightReport } from "../preflight";
import type { AdventureJsonV1, TargetParty } from "../schema";
import type { AdventureJsonValidationError } from "../validator";

export type CompilablePrepMode = "full" | "horizon";
export type CompilableAct = 1 | 2 | 3 | 4;
export type CompilableTier = "entry" | "core" | "crucible";
export type CompilableDetailState = "detailed" | "horizon";

export interface CompilableHorizonSketch {
  hook: string;
  stakes: string;
  gate?: string;
  factionOwner?: string;
}

export interface CompilableLocationCard {
  id: string;
  name: string;
  act: CompilableAct;
  tier?: CompilableTier;
  detailState: CompilableDetailState;
  isEntry?: boolean;
  isCrucible?: boolean;
  connectsTo: readonly string[];
  gatedBy?: string;
  description: string;
  hazard?: string;
  leverage?: string;
  dilemma?: string;
  role?: string;
  relation?: string;
  horizon?: CompilableHorizonSketch;
  expandedFromPlayContext?: string;
}

export interface CompilableNpcCard {
  id: string;
  name: string;
  act: CompilableAct;
  detailState: CompilableDetailState;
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
  horizon?: CompilableHorizonSketch;
  expandedFromPlayContext?: string;
}

export interface CompilableThreatCard {
  id: string;
  title: string;
  act: CompilableAct;
  detailState: CompilableDetailState;
  text: string;
  escalates?: string;
  involves: readonly string[];
  horizon?: CompilableHorizonSketch;
  expandedFromPlayContext?: string;
}

export interface CompilableDiscoveryCard {
  id: string;
  title: string;
  act: CompilableAct;
  detailState: CompilableDetailState;
  text: string;
  foundAt: readonly string[];
  opens: string;
  involves: readonly string[];
  horizon?: CompilableHorizonSketch;
  expandedFromPlayContext?: string;
}

export interface CompilableEscalationBeat {
  phase: string;
  act?: CompilableAct;
  trigger: string;
  consequence: string;
  involves?: readonly string[];
}

export interface CompilableClimaxSetPiece {
  id: string;
  title: string;
  act: CompilableAct;
  detailState: CompilableDetailState;
  location: string;
  situation: string;
  dynamicElements: string;
  stakes: string;
  involves?: readonly string[];
  horizon?: CompilableHorizonSketch;
  expandedFromPlayContext?: string;
}

export interface CompilableAsset {
  name: string;
  status: string;
  place: string;
  heldBy: string;
}

export type CompilableClockMode = "time" | "events";

export interface CompilableClockStepMark {
  step: number;
  at: number;
}

export interface CompilableClockSpec {
  mode: CompilableClockMode;
  unit?: string;
  length?: number;
  unitLasts?: string;
  steps?: number;
  stepMarks?: readonly CompilableClockStepMark[];
  movedBy?: string;
  local?: boolean;
  startsAt?: string;
  climaxAt?: string;
  fastestRouteCost?: number;
  spareBudget?: number;
  delayCost?: number;
  midpointCost?: number;
  hasTravelTimes: boolean;
}

export type CompilableRouteStatus =
  | "open"
  | "locked"
  | "closed-shortcut"
  | "alternate-open";

export interface CompilableRouteEntry {
  from: string;
  to: string;
  twoWay: boolean;
  cost?: number;
  unit?: string;
  status: CompilableRouteStatus;
  opensAt?: string;
  gatedBy?: string;
  pastLockCost?: number;
}

export interface CompilableCompiledRouteEntry extends CompilableRouteEntry {
  fromLocationId?: string;
  toLocationId?: string;
}

export interface CompilableRouteSummary {
  hasTravelTimes: boolean;
  unit?: string;
  entryPlace?: string;
  climaxPlace?: string;
  fastestRouteCost?: number;
  quickestApproachFrom?: string;
  assumesLocksOpen?: boolean;
  entries: readonly CompilableRouteEntry[];
}

export interface CompilableCompiledRouteSummary extends Omit<
  CompilableRouteSummary,
  "entries"
> {
  entries: readonly CompilableCompiledRouteEntry[];
}

export interface CompilableAdventureTopologyClock {
  mode: CompilableClockMode;
  unit?: string;
  length?: number;
  unitLasts?: string;
  steps?: number;
  movedBy?: string;
  local?: boolean;
  fastestRouteCost?: number;
  spareBudget?: number;
  delayCost?: number;
  hasTravelTimes: boolean;
}

export interface CompilableAdventureTopologyNode {
  id: string;
  title: string;
  act?: CompilableAct;
  tier?: CompilableTier;
  detailState?: CompilableDetailState;
  isEntry?: boolean;
  isCrucible?: boolean;
  gatedBy?: string;
  connectsTo?: readonly string[];
}

export interface CompilableAdventureTopologyEdge {
  id?: string;
  from: string;
  to: string;
  twoWay: boolean;
  status: CompilableRouteStatus;
  cost?: number;
  unit?: string;
  opensAt?: string;
  gatedBy?: string;
  pastLockCost?: number;
}

export interface CompilableAdventureTopologyDiscovery {
  id: string;
  title: string;
  foundAt: readonly string[];
  opens?: string;
}

export interface CompilableAdventureTopology {
  shapeLabel?: string;
  hasTravelTimes: boolean;
  unit?: string;
  clock?: CompilableAdventureTopologyClock;
  nodes: readonly CompilableAdventureTopologyNode[];
  edges: readonly CompilableAdventureTopologyEdge[];
  discoveries?: readonly CompilableAdventureTopologyDiscovery[];
}

export interface CompilableLockedTruth {
  coldOpen: string;
  initialSituation: string;
  primaryObjective: string;
  routes?: string;
  clock?: string;
  clockSpec?: CompilableClockSpec;
  routeSummary?: CompilableRouteSummary;
  hiddenTruth: string;
  villainMotive?: string;
  midpointTurn: string;
  assets: readonly CompilableAsset[];
}

export interface CompilableAdventureNode {
  id: string;
  kind: string;
  title: string;
  act: CompilableAct;
  tier?: CompilableTier;
  detailState: CompilableDetailState;
  horizon?: CompilableHorizonSketch;
  expandedFromPlayContext?: string;
  gatedBy?: string;
  agenda?: string;
  isEntry?: boolean;
  isCrucible?: boolean;
}

export interface CompilableAdventureEdge {
  from: string;
  to: string;
  type: string;
  label?: string;
  cost?: number;
  unit?: string;
  routeStatus?: CompilableRouteStatus;
}

export interface CompilableAdventureGraph {
  nodes: readonly CompilableAdventureNode[];
  edges: readonly CompilableAdventureEdge[];
}

export interface CompilableAdventureScenarioDocument {
  version?: 1;
  prepMode: CompilablePrepMode;
  themeId: string;
  genre: string;
  archetype: string;
  scale: string;
  tone: string;
  title: string;
  summary: string;
  throughline: string;
  lockedTruth: CompilableLockedTruth;
  locations: readonly CompilableLocationCard[];
  npcs: readonly CompilableNpcCard[];
  threats: readonly CompilableThreatCard[];
  discoveries: readonly CompilableDiscoveryCard[];
  escalationBeats: readonly CompilableEscalationBeat[];
  climaxSetPieces: readonly CompilableClimaxSetPiece[];
  complications: readonly string[];
  rewards: readonly string[];
  outcomes: readonly string[];
  hooks: readonly string[];
  graph: CompilableAdventureGraph;
  playUpdates?: ReadonlyArray<{
    id: string;
    targetLabel: string;
    summary: string;
    timestamp: string;
  }>;
}

export interface CompilableLegacyMarkdownInput {
  title?: string;
  summary?: string;
  content?: string;
  lore?: string;
  labels?: readonly string[];
  adventureGraph?: CompilableAdventureGraph;
  adventureScenario?: CompilableAdventureScenarioDocument;
  adventureTopology?: CompilableAdventureTopology;
}

export interface CompilableCanvasNode {
  id: string;
  type?: string;
  data?: Record<string, unknown>;
}

export interface CompilableCanvasEdge {
  id?: string;
  source: string;
  target: string;
  type?: string;
  label?: unknown;
  data?: Record<string, unknown>;
}

export interface CompilableCanvasInput {
  name?: string;
  title?: string;
  /** True when `nodes` and `edges` reflect the authoritative live Canvas snapshot. */
  isLiveSnapshot?: boolean;
  nodes: readonly CompilableCanvasNode[];
  edges: readonly CompilableCanvasEdge[];
  metadata?: Record<string, unknown>;
  linkedNote?: CompilableLegacyMarkdownInput;
}

export type AdventureCompileInput =
  | CompilableAdventureScenarioDocument
  | CompilableLegacyMarkdownInput
  | {
      scenario?: CompilableAdventureScenarioDocument;
      output?: CompilableLegacyMarkdownInput;
      canvas?: CompilableCanvasInput;
      adventureTopology?: CompilableAdventureTopology;
    };

export interface AdventureCompileOptions {
  packageId?: string;
  version?: string;
  author?: string;
  systemName?: string;
  targetParty?: TargetParty;
  sourceTitle?: string;
  sourceUrl?: string;
  sourceDocumentHash?: string;
}

export type CompileAdventureFailureReason =
  | "empty-adventure-input"
  | "validation-failed";

export type CompiledAdventureJsonSyncResult =
  | {
      ok: true;
      package: AdventureJsonV1;
      preflight: AdventurePreflightReport;
      warnings: string[];
    }
  | {
      ok: false;
      reason: CompileAdventureFailureReason;
      preflight: AdventurePreflightReport;
      errors: AdventureJsonValidationError[];
    };

export type CompiledAdventureJsonResult =
  | {
      ok: true;
      package: AdventureJsonV1;
      hash: string;
      canonicalJson: string;
      preflight: AdventurePreflightReport;
      warnings: string[];
    }
  | {
      ok: false;
      reason: CompileAdventureFailureReason;
      preflight: AdventurePreflightReport;
      errors: AdventureJsonValidationError[];
    };
