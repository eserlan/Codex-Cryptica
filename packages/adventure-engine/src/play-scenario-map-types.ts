import { type AdventureJsonV1 } from "./adventure-json";
import { type AdventureSession } from "./types";

export type PlayScenarioRouteStatus =
  | "open"
  | "locked"
  | "closed-shortcut"
  | "alternate-open";

export interface PlayScenarioMapNode {
  id: string;
  title: string;
  act: 1 | 2 | 3 | 4;
  tier: "entry" | "core" | "crucible";
  detailState: "detailed" | "horizon";
  isEntry: boolean;
  isCrucible: boolean;
  gatedBy?: string;
  connectsTo: string[];
  isCurrent?: boolean;
  playState?: "visited" | "frontier";
  isLocked?: boolean;
  isGmOnly?: boolean;
}

export interface PlayScenarioMapEdge {
  id: string;
  from: string;
  to: string;
  twoWay: boolean;
  status: PlayScenarioRouteStatus;
  cost?: number;
  unit?: string;
  costBadge?: string;
  costLabel?: string;
  opensAt?: string;
  gatedBy?: string;
  pastLockCostLabel?: string;
}

export interface PlayScenarioMapProjection {
  shapeLabel?: string;
  hasTravelTimes: boolean;
  unit?: string;
  nodes: PlayScenarioMapNode[];
  edges: PlayScenarioMapEdge[];
}

export interface PlayScenarioMapOptions {
  revealAllGmSpoilers?: boolean;
}

export type PlayScenarioMapSession = Pick<
  AdventureSession,
  "packageProgress" | "currentPlaceId" | "places" | "visibleState"
>;

export type AdventureLocation = AdventureJsonV1["locations"][number];

export type AdventureScene = AdventureJsonV1["scenes"][number];

export interface ParsedClockSpec {
  mode?: "time" | "events";
  local?: boolean;
  hasTravelTimes?: boolean;
  unit?: string;
}

export interface ParsedRouteEntry {
  fromLocationId?: string;
  toLocationId?: string;
  from?: string;
  to?: string;
  twoWay: boolean;
  status: PlayScenarioRouteStatus;
  cost?: number;
  unit?: string;
  opensAt?: string;
  gatedBy?: string;
  pastLockCost?: number;
}

export interface ParsedRouteSummary {
  hasTravelTimes?: boolean;
  unit?: string;
  entryPlace?: string;
  climaxPlace?: string;
  shapeLabel?: string;
  entries: ParsedRouteEntry[];
}

export interface ParsedScenarioExtension {
  clockSpec?: ParsedClockSpec;
  routeSummary?: ParsedRouteSummary;
  shapeLabel?: string;
}

export interface RawEdgeCandidate {
  from: string;
  to: string;
  twoWay: boolean;
  status: PlayScenarioRouteStatus;
  cost?: number;
  unit?: string;
  opensAt?: string;
  gatedBy?: string;
  pastLockCost?: number;
}

export interface LocationLookups {
  locationById: Map<string, AdventureLocation>;
  sceneById: Map<string, AdventureScene>;
  allNameMap: Map<string, string>;
  visibleNameMap: Map<string, string>;
}
