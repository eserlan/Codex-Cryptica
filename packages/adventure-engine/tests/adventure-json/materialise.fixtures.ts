import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { CompilableAdventureScenarioDocument } from "../../src/adventure-json/compiler/types";
import type { AdventureJsonV1 } from "../../src/adventure-json/schema";
import type * as M from "../../src/adventure-json/materialise";

export const ROOT = resolve(import.meta.dir, "../../../..");
export const loadJson = <T>(p: string) =>
  JSON.parse(readFileSync(resolve(ROOT, p), "utf8")) as T;
export const MINIMAL_V1_PATH =
  "apps/web/static/schemas/adventure-json/examples/minimal.v1.json";

export const mkNpc = (id: string, name: string, role = "Official") => ({
  id,
  name,
  role,
  motivation: "Port",
  knows: "Debt",
  reaction: "Calm",
  cues: "Key",
});

export const makeOneShot = (): M.MaterialisableOneShotInput => ({
  version: 1,
  title: "Lanterns of Dusk",
  genre: "Mystery",
  system: "System-neutral",
  emphasis: "Investigation",
  structure: "Three-act",
  durationMinutes: 180,
  partySize: 4,
  antagonistId: "npc-2",
  epilogueHook: "A salvaged crate bears a royal seal.",
  briefing: {
    premise: "Beacon dark.",
    hook: "Coin.",
    objective: "Relight.",
    secret: "Vance quenched the lamp.",
    stakes: "Wreck.",
    prep: "Map.",
  },
  opening: {
    situation: "Rain.",
    readAloud: "Cold rain hammers the sea wall.",
    firstDecision: "Row.",
    involvement: ["Crewmate."],
  },
  scenes: [
    {
      id: "scene-1",
      title: "Harbour Steps",
      kind: "opening",
      essential: true,
      minutes: 45,
      purpose: "Launch",
      situation: "Pier",
      location: "Old Pier",
      npcIds: ["npc-1"],
      approaches: ["Parley"],
      clueIds: ["clue-1"],
      outcomes: ["Cross"],
      next: ["scene-2"],
      shorten: "Trim",
      whereabouts: [{ who: "npc-1", kind: "npc", state: "free" }],
      routes: [{ to: "scene-2", risk: "Wet", find: "Oar" }],
      challenge: { type: "social", description: "Bribe", failForward: "Late" },
    },
    {
      id: "scene-2",
      title: "The Lens Room",
      kind: "climax",
      essential: true,
      minutes: 60,
      purpose: "Relight",
      situation: "Tower",
      location: "Beacon Tower",
      npcIds: ["npc-2"],
      approaches: ["Fight"],
      clueIds: [],
      outcomes: ["Beam"],
      next: [],
      shorten: "Skip",
      skip: "Cave.",
      exit: [{ who: "npc-2", kind: "npc", state: "captive" }],
      challenge: { type: "combat", description: "Fight", failForward: "Crack" },
    },
  ],
  npcs: [
    mkNpc("npc-1", "Harbourmaster Fen"),
    mkNpc("npc-2", "Keeper Vance", "Keeper"),
  ],
  clues: [
    {
      id: "clue-1",
      label: "Tarred Logbook",
      text: "Skips moonless nights.",
      essential: true,
      routes: [{ sceneId: "scene-1", method: "Shed" }],
      supports: ["t1"],
    },
  ],
  endings: [
    {
      id: "end-bright",
      title: "Beacon Lit",
      condition: "Before bell.",
      consequence: "Safe.",
      requires: { dec_amnesty: true },
    },
    {
      id: "end-dark",
      title: "Shoals Claim the Convoy",
      condition: "Beacon stays dark.",
      consequence: "Cargo lost.",
    },
  ],
  turn: {
    sceneId: "scene-1",
    trigger: "Lantern.",
    change: "Doused.",
    after: "Confront.",
  },
  decisions: [
    { id: "dec_amnesty", question: "Offer amnesty?", introducedIn: "scene-1" },
  ],
  resources: [
    {
      id: "res-1",
      name: "Dry Lanterns",
      start: 3,
      spends: [{ sceneId: "scene-1", what: "Jetty", amount: 1 }],
      whenEmpty: "Dark.",
    },
  ],
  theories: [
    {
      id: "t1",
      name: "Smuggling Signal",
      summary: "Vance doused it.",
      isTrue: true,
    },
  ],
  solution: {
    summary: "Relight.",
    requirements: [
      { what: "Oil Valve Key", detail: "Belt", sceneIds: ["scene-2"] },
    ],
    steps: ["Open"],
    alternatives: ["Flares"],
    mistakes: ["Spill"],
  },
  clock: {
    name: "Convoy Approach",
    advances: "Scene.",
    ticks: [{ trigger: "Bell 1", effect: "Fog." }],
    slow: "Flares.",
  },
  timeBudget: { bufferMinutes: 20, runningLate: ["Cut jetty."] },
});

const empty: never[] = [];
export const makeScenario = (): CompilableAdventureScenarioDocument => ({
  version: 1,
  prepMode: "full",
  themeId: "arcane",
  genre: "Fantasy",
  archetype: "Heist",
  scale: "One-Shot",
  tone: "Tense",
  title: "Vault of Brass",
  summary: "Bank.",
  throughline: "Ledger.",
  lockedTruth: {
    coldOpen: "Gears.",
    initialSituation: "Noon.",
    primaryObjective: "Ledger.",
    hiddenTruth: "Archivist hired party.",
    villainMotive: "Hide.",
    midpointTurn: "Seals.",
    assets: [
      { name: "Key", status: "Ready", place: "Hall", heldBy: "Contact" },
    ],
  },
  locations: [
    {
      id: "l1",
      name: "Clockwork Hall",
      act: 1,
      tier: "entry",
      detailState: "detailed",
      isEntry: true,
      connectsTo: [],
      description: "Hall",
    },
  ],
  npcs: [
    {
      id: "n1",
      name: "Archivist Orin",
      act: 1,
      detailState: "detailed",
      operatesAt: "Clockwork Hall",
      role: "Patron",
      motivation: "Burn.",
      secret: "Framed.",
    },
  ],
  threats: empty,
  discoveries: empty,
  escalationBeats: empty,
  climaxSetPieces: empty,
  complications: empty,
  rewards: empty,
  outcomes: ["Ledger Burned: Debts vanish."],
  hooks: ["Opens at chimes."],
  graph: {
    nodes: [
      {
        id: "l1",
        kind: "location",
        title: "Clockwork Hall",
        act: 1,
        tier: "entry",
        detailState: "detailed",
        isEntry: true,
      },
    ],
    edges: empty,
  },
});

export function makeGmEncounterV1(): AdventureJsonV1 {
  const base = loadJson<AdventureJsonV1>(MINIMAL_V1_PATH);
  const scId = base.scenes[0]!.id;
  const pub = {
    visibility: "player-visible" as const,
    epistemicStatus: "explicit" as const,
  };
  const gm = {
    visibility: "gm-only" as const,
    epistemicStatus: "explicit" as const,
  };
  return {
    ...base,
    actors: [
      {
        id: "act-gm",
        name: "Secret Assassin",
        kind: "character",
        summary: "Spy",
        ...pub,
      },
      {
        id: "act-pub",
        name: "Town Guard",
        kind: "character",
        summary: "Guard",
        ...pub,
      },
    ],
    scenes: [{ ...base.scenes[0]!, visibility: "player-visible" }],
    encounters: [
      {
        id: "enc-gm",
        title: "Hidden Ambush",
        sceneId: scId,
        actorIds: ["act-gm", "act-pub"],
        description: "Ambush",
        alternativeSolutions: [],
        ...gm,
      },
      {
        id: "enc-pub",
        title: "Gate Watch",
        sceneId: scId,
        actorIds: ["act-pub"],
        description: "Patrol",
        alternativeSolutions: [],
        ...pub,
      },
    ],
  };
}

export function makeReuseBranchV1(): AdventureJsonV1 {
  const base = loadJson<AdventureJsonV1>(MINIMAL_V1_PATH);
  const s0 = base.scenes[0]!;
  return {
    ...base,
    id: "pkg-reuse-branch",
    scenes: [
      {
        ...s0,
        id: "scene-a",
        title: "Scene A",
        branches: [{ targetSceneId: "scene-b", description: "Take the stair" }],
      },
      { ...s0, id: "scene-b", title: "Scene B", branches: [] },
    ],
  };
}

export function makeOverflowEdgeDoc(
  edgeCount: number,
): M.MaterialisationDocument {
  const branches = Array.from({ length: edgeCount }, (_, i) => ({
    targetSceneId: "scene-2",
    description: `Edge ${i}`,
  }));
  return {
    packageId: "p",
    packageVersion: "1.0.0",
    sourceFormat: "adventure-json/v1",
    title: "T",
    isOneShot: false,
    premise: { background: "b", hook: "h" },
    source: { title: "T" },
    snapshotPayload: {},
    gmBriefing: {
      secrets: [],
      rumours: [],
      unattachedClues: [],
      unattachedEncounters: [],
      unresolved: [],
    },
    locations: [],
    actors: [],
    factions: [],
    items: [],
    scenes: [
      {
        sourceId: "s1",
        order: 0,
        title: "S1",
        summary: "",
        branches,
        actorIds: [],
        encounters: [],
        clues: [],
        visibility: "gm-only",
        aliases: [],
        labels: [],
      },
      {
        sourceId: "scene-2",
        order: 1,
        title: "S2",
        summary: "",
        branches: [],
        actorIds: [],
        encounters: [],
        clues: [],
        visibility: "gm-only",
        aliases: [],
        labels: [],
      },
    ],
    endings: [],
  };
}

const gmVis = (...keys: string[]) =>
  Object.fromEntries(keys.map((k) => [k, "gm-only" as const]));

export function makeRichV1(): AdventureJsonV1 {
  const base = loadJson<AdventureJsonV1>(MINIMAL_V1_PATH);
  const locId = base.locations[0]!.id;
  const scId = base.scenes[0]!.id;
  const vis = {
    visibility: "player-visible" as const,
    epistemicStatus: "explicit" as const,
  };
  return {
    ...base,
    endings: [],
    actors: [
      {
        id: "act-1",
        name: "Iron Hound",
        kind: "creature",
        summary: "Bot",
        motivation: "Protect vault",
        aliases: ["Secret Hound"],
        labels: ["badge"],
        factionId: "fac-1",
        locationId: locId,
        fieldVisibility: gmVis("motivation", "aliases", "labels"),
        ...vis,
      },
    ],
    factions: [
      {
        id: "fac-1",
        name: "Guild",
        summary: "Artisans",
        goals: ["Trade"],
        ...vis,
      },
    ],
    scenes: [
      {
        ...base.scenes[0]!,
        readAloud: "Lanterns sway.",
        body: "Trapdoor under rug.",
        conditions: ["Night"],
        fieldVisibility: gmVis("body", "conditions"),
        visibility: "player-visible",
      },
    ],
    encounters: [
      {
        id: "enc-1",
        title: "Ambush",
        sceneId: scId,
        actorIds: ["act-1"],
        description: "Leaps.",
        alternativeSolutions: [
          {
            method: "Oil whistle",
            description: "Calms",
            socialBypassOfCombat: true,
          },
        ],
        ...vis,
      },
    ],
    clues: [
      {
        id: "clue-1",
        text: "Oil stain",
        reveals: "Vance fled north",
        placedSceneId: scId,
        leadTargetId: "act-1",
        fieldVisibility: gmVis("reveals"),
        ...vis,
      },
    ],
    items: [
      {
        id: "item-1",
        name: "Astrolabe",
        summary: "Brass",
        locationId: locId,
        actorId: "act-1",
        ...vis,
      },
    ],
  };
}
