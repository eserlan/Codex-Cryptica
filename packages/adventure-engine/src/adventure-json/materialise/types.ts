import type {
  AdventureCompileInput,
  AdventureCompileOptions,
} from "../compiler/types";
import type {
  AdventureJsonActor,
  AdventureJsonClue,
  AdventureJsonEncounter,
  AdventureJsonEnding,
  AdventureJsonFaction,
  AdventureJsonItem,
  AdventureJsonLocation,
  AdventureJsonRumour,
  AdventureJsonScene,
  AdventureJsonSecret,
  AdventureJsonUnresolved,
  AdventureSourceMetadata,
  EpistemicStatus,
  Premise,
  SystemInfo,
  Visibility,
} from "../schema";
import type { AdventureJsonValidationErrorCode } from "../validator";

export const MAX_MATERIALISE_EDGES = 4_000;
export const MAX_CLUE_EXPANSION_CHARS = 512_000;

export type SourceFormat =
  | "adventure-json/v1"
  | "one-shot/v1"
  | "legacy-source-package"
  | "adventure-scenario/v1";
export type SourceRole =
  | "root"
  | "scene"
  | "actor"
  | "location"
  | "faction"
  | "item"
  | "clue"
  | "ending"
  | "gm-briefing";

type RO<T> = readonly T[];
type BoolRec = Readonly<Record<string, boolean>>;
type UnknownMap = Record<string, unknown>;
type WithUnknown<T> = T & { unknownFields?: UnknownMap };
type MetaLists = { aliases: string[]; labels: string[] };
type Strip<T, K extends keyof T> = WithUnknown<Omit<T, K>>;
type BaseInput<K extends string, D> = {
  kind: K;
  data: D;
  packageId?: string;
  packageHash?: string;
};

export interface MaterialisableOneShotWhereabout {
  who: string;
  kind: "npc" | "object";
  state: string;
  where?: string;
  how?: string;
}
export interface MaterialisableOneShotNpc {
  id: string;
  name: string;
  role: string;
  motivation: string;
  knows: string;
  reaction: string;
  cues: string;
  backstory?: string;
  tactics?: string;
  stopIf?: string;
  limits?: string;
}
export interface MaterialisableOneShotScene {
  id: string;
  title: string;
  kind: "opening" | "middle" | "climax";
  essential: boolean;
  minutes: number;
  purpose: string;
  situation: string;
  location: string;
  npcIds: RO<string>;
  approaches: RO<string>;
  clueIds: RO<string>;
  outcomes: RO<string>;
  next: RO<string>;
  shorten: string;
  skip?: string;
  challenge: {
    type: "combat" | "social" | "exploration" | "puzzle" | "hazard";
    description: string;
    success?: string;
    otherApproaches?: RO<string>;
    opposition?: string;
    failForward: string;
  };
  whereabouts?: RO<MaterialisableOneShotWhereabout>;
  exit?: RO<MaterialisableOneShotWhereabout>;
  routes?: RO<{ to: string; risk: string; find: string }>;
}

export interface MaterialisableOneShotInput {
  version: 1;
  title: string;
  genre: string;
  system: string;
  emphasis: string;
  structure: string;
  tone?: string;
  durationMinutes: number;
  partySize: number;
  partyLevel?: string;
  antagonistId?: string;
  epilogueHook?: string;
  briefing: {
    premise: string;
    hook: string;
    objective: string;
    secret: string;
    trigger?: string;
    stakes: string;
    prep: string;
    questions?: RO<{ question: string; answer: string }>;
    environment?: string;
  };
  opening: {
    situation: string;
    readAloud?: string;
    firstDecision: string;
    involvement: RO<string>;
  };
  scenes: RO<MaterialisableOneShotScene>;
  npcs: RO<MaterialisableOneShotNpc>;
  clues: RO<{
    id: string;
    label?: string;
    text: string;
    essential: boolean;
    routes: RO<{ sceneId: string; method: string }>;
    supports?: RO<string>;
    contradicts?: RO<string>;
  }>;
  endings: RO<{
    id: string;
    title: string;
    condition: string;
    consequence: string;
    requires?: BoolRec;
  }>;
  turn?: { sceneId: string; trigger: string; change: string; after: string };
  threads?: RO<{
    about?: string;
    kind?: string;
    setup: string;
    payoff: string;
    sceneIds: RO<string>;
  }>;
  decisions?: RO<{
    id: string;
    question: string;
    when?: BoolRec;
    introducedIn?: string;
    fromTurn?: boolean;
  }>;
  resources?: RO<{
    id: string;
    name: string;
    start: number;
    unit?: string;
    spends: RO<{ sceneId: string; what: string; amount: number }>;
    whenEmpty: string;
  }>;
  theories?: RO<{
    id: string;
    name: string;
    summary: string;
    isTrue: boolean;
    obvious?: boolean;
  }>;
  solution?: {
    summary: string;
    requirements: RO<{
      kind?: string;
      what: string;
      detail: string;
      sceneIds: RO<string>;
    }>;
    steps: RO<string>;
    alternatives: RO<string>;
    mistakes: RO<string>;
  };
  clock?: {
    name: string;
    advances: string;
    schedule?: RO<string>;
    startsAt?: number;
    pushes?: string;
    ticks: RO<{ trigger: string; effect: string }>;
    slow: string;
    deadline?: string;
    counts?: string;
  };
  timeBudget: { bufferMinutes: number; runningLate: RO<string> };
}

export type AdventureMaterialisationInput =
  | BaseInput<"adventure-json-v1", unknown>
  | BaseInput<"one-shot", MaterialisableOneShotInput>
  | BaseInput<"legacy-source-package", unknown>
  | (BaseInput<"adventure-scenario", AdventureCompileInput> & {
      compileOptions?: AdventureCompileOptions;
    });

export interface ExistingEntitySummary {
  id: string;
  type: string;
  title: string;
  kind?: string;
  aliases?: RO<string>;
  labels?: RO<string>;
  parent?: string;
  visibility?: "visible" | "hidden";
  connections?: RO<{
    target: string;
    type: string;
    label?: string;
    hidden?: boolean;
  }>;
  adventureSource?: {
    packageId: string;
    packageVersion?: string;
    packageHash: string;
    sourceId?: string;
    adventureLabel?: string;
    [key: string]: unknown;
  };
}

export interface PlanOptions {
  parentId?: string;
  gmOnlyDefault?: boolean;
  existingEntities?: RO<ExistingEntitySummary>;
  confirmedReuse?: Readonly<Record<string, string>>;
  forceNewCopy?: boolean;
  allowUnknownFields?: boolean;
  snapshotMode?: "embedded" | "external-ref";
  prefixSceneOrder?: boolean;
  packageHash?: string;
  computeDigest?: (canonicalJson: string) => string;
}

export interface MaterialisedAdventureSource {
  packageId: string;
  packageVersion: string;
  packageHash: string;
  actorIds: string[];
  encounterIds: string[];
  sourceTitle: string;
  sourceAuthors?: string[];
  sourceLicense?: string;
  artCredit?: string;
  sourceId: string;
  sourceFormat: SourceFormat;
  sourceRole: SourceRole;
  adventureLabel: string;
  order?: number;
}

export interface PlannedEntityNode {
  nodeKey: string;
  sourceId: string;
  role: SourceRole;
  type: "note" | "character" | "creature" | "location" | "faction" | "item";
  kind?: "adventure" | "gm-briefing" | "ending" | "scene";
  title: string;
  parentNodeKey?: string;
  parentEntityId?: string;
  content: string;
  lore: string;
  labels: string[];
  aliases: string[];
  visibility: "visible" | "hidden";
  adventureSource: MaterialisedAdventureSource;
}

export interface PlannedConnectionEdge {
  sourceNodeKey: string;
  targetNodeKey: string;
  targetEntityId?: string;
  targetSourceId: string;
  type: "related_to" | "located_in" | "part_of" | "owns";
  label: string;
  /** GM-only: saved as the connection's `gmOnly`, so the GM still sees it. */
  hidden: boolean;
  dedupeKey: string;
}

export interface ReusedEntityPlan {
  sourceId: string;
  nodeKey: string;
  role: SourceRole;
  entityId: string;
  title: string;
  type: string;
  matchStatus: "reuse-provenance" | "reuse-confirmed";
  needsAdventureLabel: boolean;
  labelsToAdd: string[];
  isHidden: boolean;
}

export type EntityMatchStatus =
  | "create"
  | "reuse-provenance"
  | "reuse-confirmed"
  | "ambiguous-title"
  | "ambiguous-duplicate";
export interface EntityMatchCandidate {
  entityId: string;
  title: string;
  type: string;
  matchedBy: "provenance" | "title" | "alias";
}
export interface EntityMatchDecision {
  sourceId: string;
  nodeKey: string;
  role: SourceRole;
  title: string;
  entityType: string;
  status: EntityMatchStatus;
  matchedEntityId?: string;
  candidates: EntityMatchCandidate[];
  reason?: string;
}

type Diag<C> = { code: C; message: string; path?: string; entityId?: string };
type WorldRec<T, ExtraKeys extends keyof T = never> = WithUnknown<
  Omit<T, "id" | "aliases" | "labels" | ExtraKeys>
> &
  MetaLists & { sourceId: string };

export type MaterialisationWarningCode =
  | "UNKNOWN_FIELD_PRESERVED"
  | "REUSED_ENTITY_EDGE_SKIPPED";
export type MaterialisationWarning = Diag<MaterialisationWarningCode>;
export type MaterialisationErrorCode =
  | AdventureJsonValidationErrorCode
  | "PAYLOAD_TOO_LARGE"
  | "UNSAFE_KEY"
  | "INVALID_REUSE_TARGET"
  | "EMPTY_ADVENTURE_INPUT"
  | "MISSING_PACKAGE_HASH";
export type MaterialisationError = Diag<MaterialisationErrorCode>;

export interface AdventureMaterialisationPlan {
  packageId: string;
  packageVersion: string;
  packageHash: string;
  sourceFormat: SourceFormat;
  sourceTitle: string;
  adventureLabel: string;
  rootNodeKey: string;
  snapshotMode: "embedded" | "external-ref";
  nodes: PlannedEntityNode[];
  edges: PlannedConnectionEdge[];
  reusedEntities: ReusedEntityPlan[];
  matchDecisions: EntityMatchDecision[];
  ambiguities: EntityMatchDecision[];
  warnings: MaterialisationWarning[];
  summary: {
    createdCount: number;
    reusedCount: number;
    edgeCount: number;
    ambiguityCount: number;
    warningCount: number;
    hiddenCount: number;
  };
}

export type AdventureMaterialisationResult =
  | { ok: true; plan: AdventureMaterialisationPlan }
  | {
      ok: false;
      errors: MaterialisationError[];
      warnings: MaterialisationWarning[];
    };

export type MaterialisedLocation = WorldRec<
  AdventureJsonLocation,
  "connections"
> & { connections: NonNullable<AdventureJsonLocation["connections"]> };
export type MaterialisedActor = WorldRec<AdventureJsonActor, "kind"> & {
  kind: "character" | "creature";
  isAntagonist?: boolean;
  cues?: string;
  knows?: string;
  reaction?: string;
  backstory?: string;
  tactics?: string;
  stopIf?: string;
  limits?: string;
};
export type MaterialisedFaction = WorldRec<AdventureJsonFaction>;
export type MaterialisedItem = WorldRec<AdventureJsonItem>;
export type MaterialisedEncounter = Strip<
  AdventureJsonEncounter,
  "actorIds" | "epistemicStatus"
> & {
  actorIds: string[];
  opposition?: string;
  success?: string;
  otherApproaches?: string[];
  failForward?: string;
  epistemicStatus?: EpistemicStatus;
};
export type MaterialisedClue = Strip<AdventureJsonClue, "epistemicStatus"> & {
  label?: string;
  essential?: boolean;
  routes?: Array<{ sceneId: string; method: string }>;
  supports?: string[];
  contradicts?: string[];
  epistemicStatus?: EpistemicStatus;
};
export type MaterialisedEnding = Strip<AdventureJsonEnding, "id"> & {
  sourceId: string;
  requires?: BoolRec;
  consequence?: string;
};
export type MaterialisedScene = Strip<
  AdventureJsonScene,
  "id" | "branches" | "epistemicStatus"
> & {
  sourceId: string;
  order: number;
  locationName?: string;
  kind?: "opening" | "middle" | "climax";
  oneShot?: {
    scene: MaterialisableOneShotScene;
    openingSituation?: string;
    openingFirstDecision?: string;
    turn?: MaterialisableOneShotInput["turn"];
    resourceSpends?: Array<{
      resourceName: string;
      what: string;
      amount: number;
    }>;
    decisionsIntroduced?: Array<{ id: string; question: string }>;
  };
  branches: Array<{
    targetSceneId: string;
    description: string;
    condition?: string;
    optional?: boolean;
  }>;
  actorIds: string[];
  encounters: MaterialisedEncounter[];
  clues: MaterialisedClue[];
  epistemicStatus?: EpistemicStatus;
  fieldVisibility?: Partial<Record<string, Visibility>>;
};

export interface MaterialisedGmBriefing {
  oneShot?: MaterialisableOneShotInput;
  secrets: AdventureJsonSecret[];
  rumours: AdventureJsonRumour[];
  unattachedClues: MaterialisedClue[];
  unattachedEncounters: MaterialisedEncounter[];
  unresolved: AdventureJsonUnresolved[];
  unknownFields?: UnknownMap;
}

export interface MaterialisationDocument {
  packageId: string;
  packageVersion: string;
  sourceFormat: SourceFormat;
  title: string;
  description?: string;
  isOneShot: boolean;
  premise: Premise;
  source: AdventureSourceMetadata;
  system?: SystemInfo;
  extensions?: UnknownMap;
  rootUnknownFields?: UnknownMap;
  snapshotPayload: unknown;
  gmBriefing: MaterialisedGmBriefing;
  locations: MaterialisedLocation[];
  actors: MaterialisedActor[];
  factions: MaterialisedFaction[];
  items: MaterialisedItem[];
  scenes: MaterialisedScene[];
  endings: MaterialisedEnding[];
}
