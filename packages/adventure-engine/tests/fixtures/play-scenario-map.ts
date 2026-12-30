import {
  AdventureJsonV1Schema,
  type AdventureJsonV1,
} from "../../src/adventure-json";
import type { PlayScenarioMapSession } from "../../src/play-scenario-map";

export function mapPackage(
  overrides: Partial<AdventureJsonV1> = {},
): AdventureJsonV1 {
  return AdventureJsonV1Schema.parse({
    formatVersion: "adventure-json/v1",
    id: "map",
    title: "Map",
    version: "1.0.0",
    source: { title: "Map" },
    premise: { background: "A journey", hook: "Explore" },
    locations: [
      {
        id: "a",
        name: "Ash Pier",
        summary: "Pier",
        visibility: "player-visible",
        epistemicStatus: "explicit",
        connections: [
          { targetLocationId: "b", travelConditions: ["Travel: 1 hours"] },
        ],
      },
      {
        id: "b",
        name: "Belfry",
        summary: "Tower",
        visibility: "player-visible",
        epistemicStatus: "explicit",
        connections: [{ targetLocationId: "a" }, { targetLocationId: "c" }],
      },
      {
        id: "c",
        name: "Cove",
        summary: "Hidden",
        visibility: "gm-only",
        epistemicStatus: "explicit",
      },
    ],
    scenes: [
      {
        id: "sa",
        title: "Arrival",
        summary: "Arrival",
        locationId: "a",
        visibility: "player-visible",
        epistemicStatus: "explicit",
      },
      {
        id: "sb",
        title: "Bells",
        summary: "Bells",
        locationId: "b",
        visibility: "player-visible",
        epistemicStatus: "explicit",
      },
    ],
    actors: [],
    factions: [],
    encounters: [],
    clues: [],
    rumours: [],
    items: [],
    secrets: [],
    endings: [],
    unresolved: [],
    ...overrides,
  });
}

export function mapSession(
  overrides: Partial<PlayScenarioMapSession> = {},
): PlayScenarioMapSession {
  return {
    packageProgress: { sceneId: "sa" },
    visibleState: {
      objectives: [],
      activeCharacters: [],
      knownFacts: [],
      relationships: [],
    },
    ...overrides,
  };
}
