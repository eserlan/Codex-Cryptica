import { afterEach, describe, expect, it, vi } from "vitest";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import type {
  AdventureSession,
  CommittedAdventureTurn,
} from "@codex/adventure-engine";
import { defaultArtworkCatalogue } from "./default-artwork-catalogue.js";
import {
  computeTurnArtworkReveals,
  resolveTurnArtworkReveals,
} from "./turn-artwork-reveals.js";

afterEach(() => vi.restoreAllMocks());

function emptyPatch() {
  return {
    objectives: { add: [], update: [], removeIds: [] },
    activeCharacters: { add: [], update: [], removeIds: [] },
    knownFacts: { add: [], update: [], removeIds: [] },
    relationships: { add: [], update: [], removeIds: [] },
  };
}

function makeTurn(
  sequence: number,
  overrides: Partial<CommittedAdventureTurn> = {},
): CommittedAdventureTurn {
  return {
    id: `turn-${sequence}`,
    sequence,
    inputId: `input-${sequence}`,
    playerAction: `Action ${sequence}`,
    narration: `Narration ${sequence}`,
    visiblePatch: emptyPatch(),
    hiddenPatch: {
      secrets: { add: [], update: [], removeIds: [] },
      gmThreads: { add: [], update: [], removeIds: [] },
    },
    revealedSecretIds: [],
    sourceRecordIds: [],
    provisionalFactIds: [],
    committedAt: "2026-11-13T00:00:00.000Z",
    ...overrides,
  };
}

function makeSession(turns: CommittedAdventureTurn[]): AdventureSession {
  return {
    schemaVersion: 3,
    id: "sess-1",
    vaultId: "vault-1",
    title: "Kettleford",
    status: "active",
    revision: 1,
    createdAt: "2026-11-13T00:00:00.000Z",
    updatedAt: "2026-11-13T00:00:00.000Z",
    lastPlayedAt: "2026-11-13T00:00:00.000Z",
    playerCharacter: {
      kind: "provisional",
      name: "Alden",
      description: "Traveller",
    },
    premise: "Explore Kettleford.",
    places: [
      {
        id: "place-1",
        name: "Kettleford",
        cues: ["village", "river"],
      },
      {
        id: "place-2",
        name: "Old Mill",
        cues: ["forest", "river"],
      },
    ],
    currentPlaceId: "place-1",
    visibleState: {
      location: {
        id: "loc-1",
        text: "Kettleford, a busy river village",
        source: "provisional",
      },
      objectives: [],
      activeCharacters: [],
      knownFacts: [],
      relationships: [],
    },
    hiddenState: {
      secrets: [],
      gmThreads: [],
    },
    turns,
    sourceRecords: [],
    provisionalFacts: [],
    storySoFar: {
      text: "",
      throughSequence: -1,
      updatedAt: "2026-11-13T00:00:00.000Z",
    },
    pendingRoll: null,
    dicePresets: [],
    resourceCounters: [],
    worldTime: { version: 1, elapsedMinutes: 0, events: [] },
  };
}

describe("computeTurnArtworkReveals", () => {
  it("returns an empty map when disabled or vaultId mismatches", () => {
    const session = makeSession([makeTurn(0)]);
    expect(
      computeTurnArtworkReveals({
        session,
        activeVaultId: "vault-1",
        entities: {},
        enabled: false,
        theme: "fantasy",
        catalogue: seedArtwork,
      }).size,
    ).toBe(0);

    expect(
      computeTurnArtworkReveals({
        session,
        activeVaultId: "other-vault",
        entities: {},
        enabled: true,
        theme: "fantasy",
        catalogue: seedArtwork,
      }).size,
    ).toBe(0);
  });

  it("reveals location on turn 0 and when location changes, without repeating unchanged turns", () => {
    const turns = [
      makeTurn(0),
      makeTurn(1),
      makeTurn(2, {
        visiblePatch: {
          ...emptyPatch(),
          location: {
            id: "loc-2",
            text: "Old Mill, a stone watermill",
            source: "provisional",
          },
        },
      }),
    ];
    const reveals = computeTurnArtworkReveals({
      session: makeSession(turns),
      activeVaultId: "vault-1",
      entities: {},
      enabled: true,
      theme: "fantasy",
      catalogue: seedArtwork,
    });

    expect(reveals.get(0)?.location?.name).toBe("Kettleford");
    expect(reveals.has(1)).toBe(false);
    expect(reveals.get(2)?.location?.name).toBe("Old Mill");
  });

  it("retains the world-entry place for the opening reveal when a later turn moved", () => {
    const turns = [
      makeTurn(0),
      makeTurn(1, {
        visiblePatch: {
          ...emptyPatch(),
          location: {
            id: "loc-2",
            text: "Old Mill, a stone watermill",
            source: "provisional",
            placeId: "place-2",
          },
        },
      }),
    ];
    const session = makeSession(turns);
    session.visibleState.location = {
      id: "loc-2",
      text: "Old Mill, a stone watermill",
      source: "provisional",
      placeId: "place-2",
    };
    session.worldEntry = {
      version: 1,
      location: { kind: "provisional", name: "Kettleford" },
      intent: "explore",
    };

    const reveals = computeTurnArtworkReveals({
      session,
      activeVaultId: "vault-1",
      entities: {},
      enabled: true,
      theme: "fantasy",
      catalogue: seedArtwork,
    });

    expect(reveals.get(0)?.location?.name).toBe("Kettleford");
    expect(reveals.get(1)?.location?.name).toBe("Old Mill");
  });

  it("retains the current place and situation after an unresolved location refresh", () => {
    const turns = [
      makeTurn(0),
      makeTurn(1, {
        visiblePatch: {
          ...emptyPatch(),
          location: {
            id: "loc-refresh",
            text: "Beside the altar within Temple",
            source: "provisional",
          },
        },
      }),
      makeTurn(2, {
        visiblePatch: {
          ...emptyPatch(),
          situation: {
            id: "s2",
            text: "Fog settles over the village.",
            sceneEvent: null,
            cues: ["fog", "night"],
            source: "provisional",
            placeId: "place-1",
          },
        },
      }),
    ];
    const session = makeSession(turns);
    session.visibleState.location = {
      id: "loc-1",
      text: "Kettleford, a busy river village",
      source: "provisional",
      placeId: "place-1",
    };
    const reveals = computeTurnArtworkReveals({
      session,
      activeVaultId: "vault-1",
      entities: {},
      enabled: true,
      theme: "fantasy",
      catalogue: seedArtwork,
    });

    expect(reveals.get(0)?.location?.selection).toMatchObject({
      kind: "catalogue",
      asset: { type: "location" },
    });
    expect(reveals.has(1)).toBe(false);
    expect(reveals.get(2)?.location?.selection).toMatchObject({
      kind: "catalogue",
      asset: { type: "atmosphere" },
    });
  });

  it("reveals an NPC on entry, avoids spamming adjacent turns, and reintroduces after long presence", () => {
    const mara = {
      id: "npc-mara",
      text: "Mara Fen, a grey-haired herb-wife",
      source: "provisional" as const,
      cues: ["human", "worker"],
    };
    const turns = [
      makeTurn(0),
      makeTurn(1, {
        visiblePatch: {
          ...emptyPatch(),
          activeCharacters: { add: [mara], update: [], removeIds: [] },
        },
      }),
      makeTurn(2, { narration: "Mara hands you a jar." }),
      makeTurn(9, { narration: "Mara points toward the millstones." }),
    ];

    const reveals = computeTurnArtworkReveals({
      session: makeSession(turns),
      activeVaultId: "vault-1",
      entities: {},
      enabled: true,
      theme: "fantasy",
      catalogue: seedArtwork,
      reintroduceAfterTurns: 8,
    });

    expect(reveals.get(1)?.npcs).toHaveLength(1);
    expect(reveals.get(1)?.npcs[0]?.reason).toBe("entered");
    expect(reveals.has(2)).toBe(false);
    expect(reveals.get(9)?.npcs).toHaveLength(1);
    expect(reveals.get(9)?.npcs[0]?.reason).toBe("reintroduced");
  });

  it("stops reintroducing an NPC once removed from activeCharacters", () => {
    const mara = {
      id: "npc-mara",
      text: "Mara Fen, a grey-haired herb-wife",
      source: "provisional" as const,
      cues: ["human", "worker"],
    };
    const turns = [
      makeTurn(0),
      makeTurn(1, {
        visiblePatch: {
          ...emptyPatch(),
          activeCharacters: { add: [mara], update: [], removeIds: [] },
        },
      }),
      makeTurn(3, {
        visiblePatch: {
          ...emptyPatch(),
          activeCharacters: {
            add: [],
            update: [],
            removeIds: ["npc-mara"],
          },
        },
      }),
      makeTurn(10, { narration: "You recall Mara's warning." }),
    ];

    const reveals = computeTurnArtworkReveals({
      session: makeSession(turns),
      activeVaultId: "vault-1",
      entities: {},
      enabled: true,
      theme: "fantasy",
      catalogue: seedArtwork,
      reintroduceAfterTurns: 8,
    });

    expect(reveals.get(1)?.npcs).toHaveLength(1);
    expect(reveals.has(10)).toBe(false);
  });

  it("assigns distinct portraits to different NPCs with identical cues in the same session", () => {
    const miller = {
      id: "npc-miller",
      text: "The miller of Kettleford Mill",
      source: "provisional" as const,
      cues: ["human", "worker"],
    };
    const apprentice = {
      id: "npc-apprentice",
      text: "The young mill apprentice",
      source: "provisional" as const,
      cues: ["human", "worker"],
    };
    const turns = [
      makeTurn(0),
      makeTurn(1, {
        visiblePatch: {
          ...emptyPatch(),
          activeCharacters: { add: [miller], update: [], removeIds: [] },
        },
      }),
      makeTurn(2, {
        visiblePatch: {
          ...emptyPatch(),
          activeCharacters: { add: [apprentice], update: [], removeIds: [] },
        },
      }),
    ];

    const reveals = computeTurnArtworkReveals({
      session: makeSession(turns),
      activeVaultId: "vault-1",
      entities: {},
      enabled: true,
      theme: "fantasy",
      catalogue: seedArtwork,
    });

    const millerPortrait = reveals.get(1)?.npcs[0]?.selection;
    const apprenticePortrait = reveals.get(2)?.npcs[0]?.selection;
    expect(millerPortrait?.kind).toBe("catalogue");
    expect(apprenticePortrait?.kind).toBe("catalogue");
    if (
      millerPortrait?.kind === "catalogue" &&
      apprenticePortrait?.kind === "catalogue"
    ) {
      expect(millerPortrait.asset.id).not.toBe(apprenticePortrait.asset.id);
    }
  });

  it("does not reveal an NPC before their activeCharacters.add turn even if mentioned earlier", () => {
    const mara = {
      id: "npc-mara",
      text: "Mara Fen, the village herb-wife",
      source: "provisional" as const,
      cues: ["human", "worker"],
    };
    const turns = [
      makeTurn(0, {
        playerAction: "Ask about Mara Fen",
        narration: "Villagers say Mara Fen tends the herb drying shed.",
      }),
      makeTurn(1, {
        visiblePatch: {
          ...emptyPatch(),
          activeCharacters: { add: [mara], update: [], removeIds: [] },
        },
      }),
    ];
    const session = makeSession(turns);
    session.visibleState.activeCharacters = [mara];

    const reveals = computeTurnArtworkReveals({
      session,
      activeVaultId: "vault-1",
      entities: {},
      enabled: true,
      theme: "fantasy",
      catalogue: seedArtwork,
    });

    expect(reveals.get(0)?.npcs ?? []).toHaveLength(0);
    expect(reveals.get(1)?.npcs).toHaveLength(1);
    expect(reveals.get(1)?.npcs[0]?.reason).toBe("entered");
  });
});

it("keeps separate pins for different explicitly linked people with the same visible name", () => {
  const first = {
    id: "first",
    personId: "p1",
    text: "Morgan, human worker",
    source: "provisional" as const,
    cues: ["human", "worker"],
  };
  const second = { ...first, id: "second", personId: "p2" };
  const turns = [first, second].map((fact, i) =>
    makeTurn(i, {
      visiblePatch: {
        ...emptyPatch(),
        activeCharacters: { add: [fact], update: [], removeIds: [] },
      },
    }),
  );
  const session = makeSession(turns);
  const reveals = computeTurnArtworkReveals({
    session: {
      ...session,
      people: [
        { id: "p1", name: "Morgan", aliases: [], linkedFactIds: ["first"] },
        { id: "p2", name: "Morgan", aliases: [], linkedFactIds: ["second"] },
      ],
    },
    activeVaultId: "vault-1",
    entities: {},
    enabled: true,
    theme: "fantasy",
    catalogue: seedArtwork,
  });
  const one = reveals.get(0)?.npcs[0]?.selection;
  const two = reveals.get(1)?.npcs[0]?.selection;
  expect(one?.kind).toBe("catalogue");
  expect(two?.kind).toBe("catalogue");
  if (one?.kind === "catalogue" && two?.kind === "catalogue") {
    expect(one.subjectKey).toBe("person:p1");
    expect(two.subjectKey).toBe("person:p2");
    expect(one.asset.id).not.toBe(two.asset.id);
  }
});

it("replays committed scene and atmosphere beats once without projecting the final situation backwards", () => {
  const fact = (
    id: string,
    text: string,
    sceneEvent: string | null,
    cues: string[] = [],
  ) => ({
    id,
    text,
    sceneEvent,
    cues,
    source: "provisional" as const,
    placeId: "place-1",
  });
  const turns = [
    makeTurn(0),
    makeTurn(1, {
      visiblePatch: {
        ...emptyPatch(),
        situation: fact("s1", "An ambush erupts.", "ambush", ["dusk"]),
      },
    }),
    makeTurn(2, {
      visiblePatch: {
        ...emptyPatch(),
        situation: fact("s2", "The ambush continues.", "ambush", ["dusk"]),
      },
    }),
    makeTurn(3, {
      visiblePatch: {
        ...emptyPatch(),
        situation: fact("s3", "Fog settles.", null, ["fog", "night"]),
      },
    }),
    makeTurn(4, {
      narration: "A ritual begins in a rumour, not a committed event.",
    }),
    makeTurn(5, {
      visiblePatch: {
        ...emptyPatch(),
        situation: fact("s4", "The fog clears.", null, []),
      },
    }),
  ];
  const session = makeSession(turns);
  session.places = [
    { id: "place-1", name: "Forest road", cues: ["forest", "road"] },
  ];
  session.visibleState.location = {
    id: "loc-1",
    text: "Forest road",
    source: "provisional",
    placeId: "place-1",
  };
  session.visibleState.situation = fact("s4", "The fog clears.", null, []);
  const reveals = computeTurnArtworkReveals({
    session,
    activeVaultId: "vault-1",
    entities: {},
    enabled: true,
    theme: "fantasy",
    catalogue: seedArtwork,
  });
  expect(reveals.get(0)?.location?.selection).toMatchObject({
    asset: { type: "location" },
  });
  expect(reveals.get(1)?.location?.selection).toMatchObject({
    asset: { id: "scene-fantasy-ambush-01" },
  });
  expect(reveals.has(2)).toBe(false);
  expect(reveals.get(3)?.location?.selection).toMatchObject({
    asset: { id: "atmo-neutral-night-01" },
  });
  expect(reveals.has(4)).toBe(false);
  expect(reveals.get(5)?.location?.selection).toMatchObject({
    asset: { type: "location" },
  });
});

it("reveals a creature once by stable identity, not from later or absent facts", () => {
  const wolf = {
    id: "wolf",
    text: "Fang, a wolf",
    source: "canonical" as const,
    visualSubject: "monster" as const,
    sourceRecordId: "creature",
    placeId: "place-2",
    cues: ["wolf"],
  };
  const enter = {
    ...emptyPatch(),
    location: {
      id: "loc-2",
      text: "Old Mill",
      source: "provisional" as const,
      placeId: "place-2",
    },
    activeCharacters: {
      add: [wolf, { ...wolf, id: "wolf-duplicate" }],
      update: [],
      removeIds: [],
    },
  };
  const session = makeSession([
    makeTurn(0, {
      narration: "A wolf",
      visiblePatch: {
        ...emptyPatch(),
        location: {
          id: "loc-1",
          text: "Kettleford",
          source: "provisional",
          placeId: "place-1",
        },
      },
    }),
    makeTurn(1, { visiblePatch: enter }),
    makeTurn(2, {
      narration: "Fang snarls",
      visiblePatch: {
        ...emptyPatch(),
        activeCharacters: {
          add: [{ ...wolf, id: "wolf-again" }],
          update: [],
          removeIds: [],
        },
      },
    }),
  ]);
  session.currentPlaceId = "place-2";
  session.visibleState.location = enter.location;
  session.visibleState.activeCharacters = [wolf];
  const reveals = computeTurnArtworkReveals({
    session,
    activeVaultId: "vault-1",
    entities: {
      creature: { id: "creature", type: "creature", image: "images/wolf.webp" },
    },
    enabled: true,
    theme: "fantasy",
    catalogue: [],
  });
  expect(reveals.get(0)?.monsters).toBeUndefined();
  expect(reveals.get(1)?.npcs).toEqual([]);
  expect(reveals.get(1)?.monsters).toHaveLength(1);
  expect(reveals.get(1)?.monsters?.[0]?.selection).toMatchObject({
    kind: "vault",
    subjectKey: "entity:creature",
    subjectType: "monster",
  });
  expect(reveals.get(2)?.monsters).toBeUndefined();
});

describe("guard checks and async reveal resolution", () => {
  it("never touches defaultArtworkCatalogue when disabled, empty, or given an explicit catalogue", async () => {
    const peek = vi.spyOn(defaultArtworkCatalogue, "peek");
    const get = vi.spyOn(defaultArtworkCatalogue, "get");
    const onCatalogueReady = vi.fn();

    computeTurnArtworkReveals({
      session: makeSession([makeTurn(0)]),
      activeVaultId: "vault-1",
      entities: {},
      enabled: false,
      theme: "fantasy",
      onCatalogueReady,
    });
    computeTurnArtworkReveals({
      session: makeSession([]),
      activeVaultId: "vault-1",
      entities: {},
      enabled: true,
      theme: "fantasy",
      onCatalogueReady,
    });
    computeTurnArtworkReveals({
      session: makeSession([makeTurn(0)]),
      activeVaultId: "other-vault",
      entities: {},
      enabled: true,
      theme: "fantasy",
      onCatalogueReady,
    });
    computeTurnArtworkReveals({
      session: makeSession([makeTurn(0)]),
      activeVaultId: "vault-1",
      entities: {},
      enabled: true,
      theme: "fantasy",
      catalogue: [],
      onCatalogueReady,
    });

    await resolveTurnArtworkReveals({
      session: makeSession([makeTurn(0)]),
      activeVaultId: "vault-1",
      entities: {},
      enabled: false,
      theme: "fantasy",
    });
    await resolveTurnArtworkReveals({
      session: makeSession([]),
      activeVaultId: "vault-1",
      entities: {},
      enabled: true,
      theme: "fantasy",
    });

    expect(peek).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    expect(onCatalogueReady).not.toHaveBeenCalled();
  });

  it("notifies onCatalogueReady once when peek() is null and resolves async reveals", async () => {
    const peek = vi
      .spyOn(defaultArtworkCatalogue, "peek")
      .mockReturnValue(null);
    const get = vi
      .spyOn(defaultArtworkCatalogue, "get")
      .mockResolvedValue(seedArtwork);
    const onCatalogueReady = vi.fn();

    const syncReveals = computeTurnArtworkReveals({
      session: makeSession([makeTurn(0)]),
      activeVaultId: "vault-1",
      entities: {},
      enabled: true,
      theme: "fantasy",
      onCatalogueReady,
    });
    expect(syncReveals.size).toBe(0);
    await vi.waitFor(() =>
      expect(onCatalogueReady).toHaveBeenCalledWith(seedArtwork),
    );
    expect(peek).toHaveBeenCalledOnce();
    expect(get).toHaveBeenCalledOnce();

    const asyncReveals = await resolveTurnArtworkReveals({
      session: makeSession([makeTurn(0)]),
      activeVaultId: "vault-1",
      entities: {},
      enabled: true,
      theme: "fantasy",
    });
    expect(asyncReveals.get(0)?.location?.name).toBe("Kettleford");

    get.mockRejectedValueOnce(new Error("unavailable"));
    const fallbackReveals = await resolveTurnArtworkReveals({
      session: makeSession([makeTurn(0)]),
      activeVaultId: "vault-1",
      entities: {},
      enabled: true,
      theme: "fantasy",
    });
    expect(fallbackReveals.size).toBe(0);
  });
});
