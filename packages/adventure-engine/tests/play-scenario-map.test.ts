import { describe, expect, it } from "vitest";
import {
  AdventureJsonV1Schema,
  type AdventureJsonV1,
  type AdventureSession,
} from "../src";
import { projectPlayScenarioMap } from "../src/play-scenario-map";

function makeBasePackage(
  overrides: Partial<AdventureJsonV1> = {},
): AdventureJsonV1 {
  return AdventureJsonV1Schema.parse({
    formatVersion: "adventure-json/v1",
    id: "fog-of-war-fixture",
    title: "The Sunken Belfry",
    version: "1.0.0",
    premise: {
      background: "The tide rises beneath the old pier.",
      hook: "Reach the tide vault before midnight.",
    },
    source: { title: "The Sunken Belfry" },
    locations: [
      {
        id: "loc-pier",
        name: "Ash Pier",
        summary: "GM_SUMMARY_PIER",
        description: "GM_DESC_PIER",
        visibility: "player-visible",
        epistemicStatus: "explicit",
        connections: [
          {
            targetLocationId: "loc-gate",
            description: "To Lantern Gate.",
            travelConditions: ["Travel: 0.75 stages"],
          },
          {
            targetLocationId: "loc-smuggler",
            description: "Hidden sea cave.",
          },
        ],
      },
      {
        id: "loc-gate",
        name: "Lantern Gate",
        summary: "GM_SUMMARY_GATE",
        description: "GM_DESC_GATE",
        visibility: "player-visible",
        epistemicStatus: "explicit",
        connections: [
          {
            targetLocationId: "loc-pier",
            description: "Back to Ash Pier.",
            travelConditions: ["Travel: 0.75 stages"],
          },
          {
            targetLocationId: "loc-vault",
            description: "To Tide Vault.",
            travelConditions: [
              "Gated by: Brass Tide-Key",
              "Travel: 1.5 stages",
            ],
          },
        ],
      },
      {
        id: "loc-vault",
        name: "Tide Vault",
        summary: "GM_SUMMARY_VAULT",
        description: "GM_DESC_VAULT",
        visibility: "player-visible",
        epistemicStatus: "explicit",
        connections: [
          {
            targetLocationId: "loc-pier",
            description: "Flooded shortcut.",
            travelConditions: ["Closed shortcut until Tide Vault"],
          },
        ],
      },
      {
        id: "loc-smuggler",
        name: "Smuggler Cove",
        summary: "GM_SUMMARY_SMUGGLER",
        description: "GM_DESC_SMUGGLER",
        visibility: "gm-only",
        epistemicStatus: "explicit",
        connections: [
          {
            targetLocationId: "loc-vault",
            description: "Secret tunnel.",
          },
        ],
      },
    ],
    actors: [],
    factions: [],
    scenes: [
      {
        id: "scene-pier",
        title: "Arrival at Ash Pier",
        summary: "Cold spray lashes the pilings.",
        locationId: "loc-pier",
        visibility: "player-visible",
        epistemicStatus: "explicit",
      },
      {
        id: "scene-gate",
        title: "Beneath Lantern Gate",
        summary: "Iron chains rattle above.",
        locationId: "loc-gate",
        visibility: "player-visible",
        epistemicStatus: "explicit",
      },
      {
        id: "scene-vault",
        title: "Inside the Tide Vault",
        summary: "The bell hangs in darkness.",
        locationId: "loc-vault",
        visibility: "player-visible",
        epistemicStatus: "explicit",
      },
      {
        id: "scene-smuggler",
        title: "Smuggler Ambush",
        summary: "Quiet oars in the cove.",
        locationId: "loc-smuggler",
        visibility: "gm-only",
        epistemicStatus: "explicit",
      },
    ],
    encounters: [],
    clues: [
      {
        id: "clue-tide-key",
        text: "Harbormaster's Brass Tide-Key",
        reveals: "Opens the Tide Vault.",
        leadTargetId: "loc-vault",
        placedLocationId: "loc-gate",
        placedSceneId: "scene-gate",
        visibility: "player-visible",
        fieldVisibility: { reveals: "gm-only" },
        epistemicStatus: "explicit",
      },
      {
        id: "clue-unrelated",
        text: "Weathered Logbook",
        reveals: "Mentions the Tide Vault lock.",
        leadTargetId: "loc-vault",
        placedLocationId: "loc-pier",
        placedSceneId: "scene-pier",
        visibility: "player-visible",
        fieldVisibility: { reveals: "gm-only" },
        epistemicStatus: "explicit",
      },
      {
        id: "clue-gm-key",
        text: "Brass Tide-Key (GM Copy)",
        reveals: "Secret copy.",
        visibility: "gm-only",
        epistemicStatus: "explicit",
      },
    ],
    rumours: [],
    items: [],
    secrets: [
      {
        id: "sec-1",
        text: "GM_CANARY_SECRET_TEXT",
        visibility: "gm-only",
        epistemicStatus: "explicit",
      },
    ],
    endings: [],
    unresolved: [],
    ...overrides,
  });
}

function makeSession(
  overrides: Partial<AdventureSession> = {},
): AdventureSession {
  return {
    schemaVersion: 3,
    id: "sess-1",
    vaultId: "vault-1",
    title: "The Sunken Belfry",
    status: "active",
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T00:00:00.000Z",
    lastPlayedAt: "2026-12-20T00:00:00.000Z",
    revision: 1,
    playerCharacter: {
      kind: "provisional",
      name: "Mara",
      description: "Explorer",
    },
    premise: "Find the vault.",
    sourceRecords: [],
    packageProgress: { sceneId: "scene-pier" },
    visibleState: {
      objectives: [],
      activeCharacters: [],
      knownFacts: [],
      relationships: [],
    },
    hiddenState: { secrets: [], gmThreads: [] },
    provisionalFacts: [],
    turns: [],
    pendingRoll: null,
    dicePresets: [],
    resourceCounters: [],
    ...overrides,
  };
}

describe("projectPlayScenarioMap (#6448)", () => {
  it("projects Turn 1 entry + 1-hop player-visible frontier using connections[] fallback and strips GM prose/2-hop rooms", () => {
    const pkg = makeBasePackage();
    const session = makeSession();
    const projection = projectPlayScenarioMap(pkg, session);

    expect(projection).not.toBeNull();
    expect(projection!.shapeLabel).toBeUndefined();
    expect(projection!.hasTravelTimes).toBe(true);
    expect(projection!.unit).toBe("stages");
    expect(projection!.nodes.map((n) => n.id)).toEqual([
      "loc-pier",
      "loc-gate",
    ]);

    const pier = projection!.nodes.find((n) => n.id === "loc-pier")!;
    const gate = projection!.nodes.find((n) => n.id === "loc-gate")!;
    expect(pier).toMatchObject({
      id: "loc-pier",
      title: "Ash Pier",
      act: 1,
      tier: "entry",
      detailState: "detailed",
      isEntry: true,
      isCrucible: false,
      isCurrent: true,
      playState: "visited",
      connectsTo: ["Lantern Gate"],
    });
    expect(gate).toMatchObject({
      id: "loc-gate",
      title: "Lantern Gate",
      act: 1,
      tier: "core",
      detailState: "detailed",
      isEntry: false,
      isCrucible: false,
      playState: "frontier",
      connectsTo: ["Ash Pier"],
    });
    expect(gate.isCurrent).toBeUndefined();
    // Frontier connectsTo must NOT reveal 2-hop Tide Vault or gm-only Smuggler Cove
    expect(gate.connectsTo).not.toContain("Tide Vault");

    expect(projection!.edges).toHaveLength(1);
    expect(projection!.edges[0]).toMatchObject({
      from: "loc-pier",
      to: "loc-gate",
      twoWay: true,
      status: "open",
      cost: 0.75,
      unit: "stages",
      costBadge: "0.75 stages",
      costLabel: "three quarters of a stage",
    });

    const serialized = JSON.stringify(projection);
    expect(serialized).not.toContain("GM_SUMMARY");
    expect(serialized).not.toContain("GM_DESC");
    expect(serialized).not.toContain("Smuggler Cove");
    expect(serialized).not.toContain("Tide Vault");
    expect(serialized).not.toContain("GM_CANARY_SECRET_TEXT");
  });

  it("reads extensions['com.codexcryptica.scenario'].routeSummary via fromLocationId/toLocationId with name fallback and honours clockSpec", () => {
    const pkg = makeBasePackage({
      extensions: {
        "com.codexcryptica.scenario": {
          version: 1,
          shapeLabel: "GM_SHAPE_SPOILER",
          clockSpec: {
            mode: "time",
            unit: "watches",
            hasTravelTimes: true,
          },
          routeSummary: {
            hasTravelTimes: true,
            unit: "watches",
            entryPlace: "Ash Pier",
            climaxPlace: "Tide Vault",
            entries: [
              {
                fromLocationId: "loc-pier",
                toLocationId: "loc-gate",
                from: "Stale Name",
                to: "Also Stale",
                twoWay: true,
                cost: 1.5,
                unit: "watches",
                status: "alternate-open",
              },
              {
                from: "Lantern Gate",
                to: "Tide Vault",
                twoWay: false,
                cost: 2,
                unit: "watches",
                status: "locked",
                gatedBy: "Brass Tide-Key",
                pastLockCost: 3,
              },
            ],
          },
        },
      },
    });
    const session = makeSession({
      packageProgress: {
        sceneId: "scene-gate",
        events: [
          {
            id: "ev-1",
            turnId: "t1",
            recordId: "scene-pier",
            kind: "scene",
            from: "unvisited",
            to: "resolved",
            certainty: "confirmed",
            note: "Left pier",
          },
          {
            id: "ev-2",
            turnId: "t2",
            recordId: "scene-gate",
            kind: "scene",
            from: "unvisited",
            to: "active",
            certainty: "confirmed",
            note: "Reached gate",
          },
        ],
      },
    });

    const projection = projectPlayScenarioMap(pkg, session)!;
    expect(projection.shapeLabel).toBeUndefined();
    expect(projection.hasTravelTimes).toBe(true);
    expect(projection.unit).toBe("watches");
    expect(projection.nodes.map((n) => n.id)).toEqual([
      "loc-pier",
      "loc-gate",
      "loc-vault",
    ]);
    expect(projection.nodes.find((n) => n.id === "loc-pier")?.playState).toBe(
      "visited",
    );
    expect(projection.nodes.find((n) => n.id === "loc-gate")?.isCurrent).toBe(
      true,
    );
    expect(projection.nodes.find((n) => n.id === "loc-vault")).toMatchObject({
      playState: "frontier",
      isLocked: true,
      isCrucible: false,
    });
    // Unfound Brass Tide-Key and pastLockCostLabel must not leak
    expect(
      projection.nodes.find((n) => n.id === "loc-vault")?.gatedBy,
    ).toBeUndefined();
    const lockedEdge = projection.edges.find((e) => e.to === "loc-vault")!;
    expect(lockedEdge.status).toBe("locked");
    expect(lockedEdge.gatedBy).toBeUndefined();
    expect(lockedEdge.pastLockCostLabel).toBeUndefined();
    expect(projection.edges[0]?.status).toBe("alternate-open");
    expect(projection.edges[0]?.costBadge).toBe("1.5 watches");
  });

  it("omits edge travel costs when clockSpec.mode === 'events' or clockSpec.local === true", () => {
    for (const clockSpec of [
      { mode: "events", hasTravelTimes: true },
      { mode: "time", local: true, unit: "stages", hasTravelTimes: true },
    ]) {
      const pkg = makeBasePackage({
        extensions: {
          "com.codexcryptica.scenario": {
            clockSpec,
            routeSummary: {
              hasTravelTimes: true,
              unit: "stages",
              entries: [
                {
                  fromLocationId: "loc-pier",
                  toLocationId: "loc-gate",
                  from: "Ash Pier",
                  to: "Lantern Gate",
                  twoWay: true,
                  cost: 1,
                  unit: "stages",
                  status: "open",
                },
              ],
            },
          },
        },
      });
      const projection = projectPlayScenarioMap(pkg, makeSession())!;
      expect(projection.hasTravelTimes).toBe(false);
      expect(projection.unit).toBeUndefined();
      expect(projection.edges[0]?.cost).toBeUndefined();
      expect(projection.edges[0]?.costBadge).toBeUndefined();
      expect(projection.edges[0]?.costLabel).toBeUndefined();
    }
  });

  it("gates locked edge/node gatedBy behind confirmed player-visible found clues and respects #6439 leadTargetId without inventing keys", () => {
    const pkg = makeBasePackage();
    const withUnrelatedClue = makeSession({
      packageProgress: {
        sceneId: "scene-gate",
        events: [
          {
            id: "ev-1",
            turnId: "t1",
            recordId: "scene-gate",
            kind: "scene",
            from: "unvisited",
            to: "active",
            certainty: "confirmed",
            note: "Gate",
          },
          {
            id: "ev-2",
            turnId: "t1",
            recordId: "clue-unrelated",
            kind: "clue",
            from: "unvisited",
            to: "resolved",
            certainty: "confirmed",
            note: "Found logbook",
          },
          {
            id: "ev-3",
            turnId: "t1",
            recordId: "clue-gm-key",
            kind: "clue",
            from: "unvisited",
            to: "resolved",
            certainty: "confirmed",
            note: "GM clue never leaks",
          },
        ],
      },
    });

    const hiddenGateProj = projectPlayScenarioMap(pkg, withUnrelatedClue)!;
    const vaultNode1 = hiddenGateProj.nodes.find((n) => n.id === "loc-vault")!;
    const vaultEdge1 = hiddenGateProj.edges.find((e) => e.to === "loc-vault")!;
    expect(vaultNode1.isLocked).toBe(true);
    expect(vaultNode1.gatedBy).toBeUndefined();
    expect(vaultEdge1.gatedBy).toBeUndefined();
    expect(JSON.stringify(hiddenGateProj)).not.toContain("Brass Tide-Key");
    expect(JSON.stringify(hiddenGateProj)).not.toContain("Weathered Logbook");

    // Now confirm the matching player-visible clue
    const withMatchingClue = makeSession({
      packageProgress: {
        sceneId: "scene-gate",
        events: [
          ...withUnrelatedClue.packageProgress!.events!,
          {
            id: "ev-4",
            turnId: "t2",
            recordId: "clue-tide-key",
            kind: "clue",
            from: "unvisited",
            to: "resolved",
            certainty: "confirmed",
            note: "Found key",
          },
        ],
      },
    });
    const revealedGateProj = projectPlayScenarioMap(pkg, withMatchingClue)!;
    expect(
      revealedGateProj.nodes.find((n) => n.id === "loc-vault")?.gatedBy,
    ).toBe("Brass Tide-Key");
    expect(
      revealedGateProj.edges.find((e) => e.to === "loc-vault")?.gatedBy,
    ).toBe("Brass Tide-Key");
  });

  it("enforces fieldVisibility on locations[].name, locations[].connections, and scenes[].locationId, and keeps gm-only rooms hidden unless confirmed visited", () => {
    const pkg = makeBasePackage();
    // 1. Name-only place match cannot unhide gm-only Smuggler Cove
    const nameGuessSession = makeSession({
      packageProgress: undefined,
      places: [
        { id: "p-1", name: "Ash Pier" },
        { id: "p-2", name: "Smuggler Cove" },
      ],
      currentPlaceId: "p-1",
    });
    const p1 = projectPlayScenarioMap(pkg, nameGuessSession)!;
    expect(p1.nodes.map((n) => n.id)).not.toContain("loc-smuggler");

    // 2. gm-only scene cannot reveal gm-only room
    const gmSceneSession = makeSession({
      packageProgress: {
        sceneId: "scene-smuggler",
        events: [
          {
            id: "ev-1",
            turnId: "t1",
            recordId: "scene-pier",
            kind: "scene",
            from: "unvisited",
            to: "active",
            certainty: "confirmed",
            note: "Pier",
          },
          {
            id: "ev-2",
            turnId: "t2",
            recordId: "scene-smuggler",
            kind: "scene",
            from: "unvisited",
            to: "active",
            certainty: "confirmed",
            note: "Cove",
          },
        ],
      },
    });
    const p2 = projectPlayScenarioMap(pkg, gmSceneSession)!;
    expect(p2.nodes.map((n) => n.id)).not.toContain("loc-smuggler");
    expect(p2.nodes.find((n) => n.id === "loc-pier")?.isCurrent).toBe(true);

    // 3. Explicit sourceRecordId from engine places DOES show visited gm-only room (unless name is gm-only)
    const confirmedPlaceSession = makeSession({
      places: [
        { id: "p-1", name: "Ash Pier", sourceRecordId: "loc-pier" },
        { id: "p-2", name: "Smuggler Cove", sourceRecordId: "loc-smuggler" },
      ],
      currentPlaceId: "p-2",
      packageProgress: undefined,
    });
    const p3 = projectPlayScenarioMap(pkg, confirmedPlaceSession)!;
    expect(p3.nodes.map((n) => n.id)).toContain("loc-smuggler");
    expect(p3.nodes.find((n) => n.id === "loc-smuggler")?.isCurrent).toBe(true);

    // 4. fieldVisibility.name / connections / locationId
    const redactedPkg = makeBasePackage({
      locations: pkg.locations.map((loc) => {
        if (loc.id === "loc-pier") {
          return { ...loc, fieldVisibility: { connections: "gm-only" } };
        }
        if (loc.id === "loc-gate") {
          return { ...loc, fieldVisibility: { name: "gm-only" } };
        }
        return loc;
      }),
      scenes: pkg.scenes.map((scene) =>
        scene.id === "scene-vault"
          ? { ...scene, fieldVisibility: { locationId: "gm-only" } }
          : scene,
      ),
    });
    // Pier's connections are gm-only and only neighbour is name-redacted Gate / gm-only Cove -> < 2 nodes -> null
    expect(projectPlayScenarioMap(redactedPkg, makeSession())).toBeNull();
    // scene-vault's locationId is gm-only -> cannot resolve loc-vault as visited
    const vaultSession = makeSession({
      packageProgress: { sceneId: "scene-vault" },
    });
    expect(projectPlayScenarioMap(redactedPkg, vaultSession)).toBeNull();
  });

  it("gates opensAt on visitedLocationIds and parses PR 4a travelConditions strings", () => {
    const pkg = makeBasePackage({
      locations: [
        {
          id: "loc-pier",
          name: "Ash Pier",
          summary: "Pier",
          visibility: "player-visible",
          epistemicStatus: "explicit",
          connections: [
            {
              targetLocationId: "loc-gate",
              travelConditions: ["Locked route: needs Lantern Pass"],
            },
            {
              targetLocationId: "loc-vault",
              travelConditions: ["Closed shortcut until Lantern Gate"],
            },
          ],
        },
        {
          id: "loc-gate",
          name: "Lantern Gate",
          summary: "Gate",
          visibility: "player-visible",
          epistemicStatus: "explicit",
          connections: [],
        },
        {
          id: "loc-vault",
          name: "Tide Vault",
          summary: "Vault",
          visibility: "player-visible",
          epistemicStatus: "explicit",
          connections: [],
        },
      ],
    });

    // At Turn 1 (only Ash Pier visited), Lantern Gate is NOT visited yet -> opensAt stripped
    const turn1 = projectPlayScenarioMap(pkg, makeSession())!;
    const shortcutTurn1 = turn1.edges.find((e) => e.to === "loc-vault")!;
    expect(shortcutTurn1.status).toBe("closed-shortcut");
    expect(shortcutTurn1.opensAt).toBeUndefined();
    const lockedTurn1 = turn1.edges.find((e) => e.to === "loc-gate")!;
    expect(lockedTurn1.status).toBe("locked");
    expect(lockedTurn1.gatedBy).toBeUndefined();

    // Once Lantern Gate IS visited, opensAt is safe to show
    const turn2 = projectPlayScenarioMap(
      pkg,
      makeSession({
        packageProgress: {
          sceneId: "scene-gate",
          events: [
            {
              id: "ev-1",
              turnId: "t1",
              recordId: "scene-pier",
              kind: "scene",
              from: "unvisited",
              to: "resolved",
              certainty: "confirmed",
              note: "Pier",
            },
            {
              id: "ev-2",
              turnId: "t2",
              recordId: "scene-gate",
              kind: "scene",
              from: "unvisited",
              to: "active",
              certainty: "confirmed",
              note: "Gate",
            },
          ],
        },
      }),
    )!;
    const shortcutTurn2 = turn2.edges.find((e) => e.to === "loc-vault")!;
    expect(shortcutTurn2.opensAt).toBe("Lantern Gate");
  });

  it("returns null for absent pkg, < 2 locations, or zero resolved visited locations", () => {
    const singleLoc = makeBasePackage({
      locations: [makeBasePackage().locations[0]!],
    });
    expect(projectPlayScenarioMap(null, makeSession())).toBeNull();
    expect(projectPlayScenarioMap(singleLoc, makeSession())).toBeNull();
    expect(
      projectPlayScenarioMap(
        makeBasePackage(),
        makeSession({ packageProgress: { sceneId: "missing-scene" } }),
      ),
    ).toBeNull();
  });

  it("reveals full graph including gm-only rooms and unfound gates when revealAllGmSpoilers is true", () => {
    const pkg = makeBasePackage({
      extensions: {
        "com.codexcryptica.scenario": {
          shapeLabel: "Looping Shortcut",
          routeSummary: {
            hasTravelTimes: true,
            unit: "stages",
            entries: [
              {
                fromLocationId: "loc-pier",
                toLocationId: "loc-gate",
                from: "Ash Pier",
                to: "Lantern Gate",
                twoWay: true,
                cost: 0.75,
                unit: "stages",
                status: "open",
              },
              {
                fromLocationId: "loc-gate",
                toLocationId: "loc-vault",
                from: "Lantern Gate",
                to: "Tide Vault",
                twoWay: false,
                cost: 1.5,
                unit: "stages",
                status: "locked",
                gatedBy: "Brass Tide-Key",
                pastLockCost: 0.5,
              },
              {
                fromLocationId: "loc-pier",
                toLocationId: "loc-smuggler",
                from: "Ash Pier",
                to: "Smuggler Cove",
                twoWay: false,
                cost: 1,
                unit: "stages",
                status: "open",
              },
            ],
          },
        },
      },
    });
    const gmProj = projectPlayScenarioMap(pkg, makeSession(), {
      revealAllGmSpoilers: true,
    })!;

    expect(gmProj.shapeLabel).toBe("Looping Shortcut");
    expect(gmProj.nodes).toHaveLength(4);
    expect(gmProj.nodes.every((n) => n.act === 1)).toBe(true);
    expect(gmProj.nodes.find((n) => n.id === "loc-pier")).toMatchObject({
      isCurrent: true,
      playState: "visited",
    });
    expect(gmProj.nodes.find((n) => n.id === "loc-smuggler")).toMatchObject({
      isGmOnly: true,
    });
    expect(
      gmProj.nodes.find((n) => n.id === "loc-gate")?.playState,
    ).toBeUndefined();
    const lockedEdge = gmProj.edges.find((e) => e.to === "loc-vault")!;
    expect(lockedEdge.gatedBy).toBe("Brass Tide-Key");
    expect(lockedEdge.pastLockCostLabel).toBe("half a stage");
  });
});
