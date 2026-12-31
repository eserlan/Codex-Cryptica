import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { CompilableAdventureScenarioDocument } from "../../src/adventure-json/compiler/types";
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
