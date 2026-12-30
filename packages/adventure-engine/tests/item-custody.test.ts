import { describe, expect, it } from "vitest";
import {
  applyCompletedTurn,
  applyRollRequest,
  buildAdventureOocPrompt,
  buildAdventurePrompt,
  detectHiddenLeakage,
  extractEstablishedItemCustody,
  normalizeItemKey,
  parseAdventureSession,
  type AdventureSession,
  type AdventureTurnProposal,
} from "../src";
import { session as baseSession } from "./reducer-fixtures";

const now = "2026-12-03T09:00:00.000Z";

function makeProposal(
  narration: string,
  overrides: Partial<Extract<AdventureTurnProposal, { kind: "complete" }>> = {},
): Extract<AdventureTurnProposal, { kind: "complete" }> {
  return {
    kind: "complete",
    narration,
    visiblePatch: {
      knownFacts: { add: [], update: [], removeIds: [] },
      activeCharacters: { add: [], update: [], removeIds: [] },
      objectives: { add: [], update: [], removeIds: [] },
      relationships: { add: [], update: [], removeIds: [] },
    },
    hiddenPatch: {
      secrets: { add: [], update: [], removeIds: [] },
      gmThreads: { add: [], update: [], removeIds: [] },
    },
    provisionalFacts: [],
    revealSecretIds: [],
    sourceRecordIds: [],
    suggestedActions: ["Continue", "Inspect", "Ask"],
    ...overrides,
  };
}

function custodySession(): AdventureSession {
  const s = baseSession();
  return parseAdventureSession({
    ...s,
    playerCharacter: {
      kind: "provisional",
      name: "Kael",
      description: "Scout",
    },
    people: [
      {
        id: "person-mara",
        name: "Envoy Mara",
        aliases: ["Mara", "the envoy"],
        linkedFactIds: [],
      },
    ],
    places: [
      { id: "place-council", name: "Council Chamber" },
      { id: "place-road", name: "North Road" },
    ],
    currentPlaceId: "place-council",
    visibleState: {
      ...s.visibleState,
      location: {
        id: "loc-1",
        text: "Council Chamber",
        source: "provisional",
        placeId: "place-council",
      },
      knownFacts: [
        {
          id: "fact-compact",
          text: "Envoy Mara holds the original signed compact.",
          source: "provisional",
          placeId: "place-council",
        },
        {
          id: "fact-seal",
          text: "Kael holds the brass testimony seal.",
          source: "provisional",
          placeId: "place-council",
        },
      ],
    },
    hiddenState: { secrets: [], gmThreads: [] },
    scenarioCollection: undefined,
  });
}

describe("structured item custody (#6449)", () => {
  it("applies acquisition, transfer, and clear tombstones over legacy knownFacts", () => {
    let s = custodySession();

    const acquired = applyCompletedTurn(
      s,
      makeProposal("You pocket the silver whistle and pass the seal to Mara.", {
        custodyUpdates: [
          {
            item: "silver whistle",
            action: "set",
            custodian: "me",
            visibility: "player-visible",
          },
          {
            item: "brass testimony seal",
            action: "set",
            custodian: "Mara",
            visibility: "player-visible",
          },
          {
            item: "original signed compact",
            action: "clear",
            custodian: "ignored-stray",
            visibility: "player-visible",
          },
        ],
      }),
      {
        turnId: "turn-1",
        inputId: "input-1",
        now,
        playerAction: "Take the whistle and hand Mara the seal.",
      },
    );
    expect(acquired.ok).toBe(true);
    if (!acquired.ok) return;
    s = acquired.value;

    const custody = extractEstablishedItemCustody(s, {
      visibility: "player-visible",
    });
    expect(custody.find((c) => c.itemKey === "silver whistle")).toMatchObject({
      custodian: "Kael",
      custodianKey: "hero:kael",
      source: "structured",
    });
    expect(
      custody.find((c) => c.itemKey === "brass testimony seal"),
    ).toMatchObject({
      custodian: "Envoy Mara",
      custodianKey: "person:person-mara",
      source: "structured",
    });
    // Tombstone suppresses legacy knownFacts entry even though fact-compact remains in knownFacts.
    expect(
      custody.find((c) => c.itemKey === "original signed compact"),
    ).toBeUndefined();
    expect(
      s.itemCustody?.find((r) => r.itemKey === "original signed compact"),
    ).toEqual({
      item: "original signed compact",
      itemKey: "original signed compact",
      status: "cleared",
      visibility: "player-visible",
      updatedOnTurnId: "turn-1",
    });
  });

  it("never hard-rejects complete or roll-required turns on prose mentions", () => {
    const s = custodySession();
    const complete = applyCompletedTurn(
      s,
      makeProposal(
        "Envoy Mara taps her satchel while you trace the map. Both the original signed compact and the brass testimony seal remain with her for the journey.",
      ),
      {
        turnId: "turn-1",
        inputId: "input-1",
        now,
        playerAction: "Let's plan our route north.",
      },
    );
    expect(complete.ok).toBe(true);

    const roll = applyRollRequest(
      s,
      {
        kind: "roll-required",
        setupNarration: "The brass testimony seal remains with Envoy Mara.",
        uncertainty: "Will she keep the brass testimony seal?",
        stakes: "Mara may lose the brass testimony seal.",
        sourceRecordIds: [],
      },
      {
        turnId: "turn-roll-custody",
        inputId: "input-roll-custody",
        now,
        playerAction: "Try to distract Mara.",
      },
    );
    expect(roll.ok).toBe(true);
  });

  it("uses word-boundary clearing so monkey prose never wipes key custody, and resolves first-person pronouns to hero", () => {
    const s = parseAdventureSession({
      ...custodySession(),
      visibleState: {
        ...custodySession().visibleState,
        knownFacts: [
          {
            id: "f-key",
            text: "Kael holds the key.",
            source: "provisional",
          },
          {
            id: "f-monkey",
            text: "Envoy Mara says a monkey startled the guard and is missing.",
            source: "provisional",
          },
          {
            id: "f-token",
            text: "Envoy Mara carries the brass ferry token.",
            source: "provisional",
          },
          {
            id: "f-token-lost",
            text: "Mara no longer has the brass ferry token.",
            source: "provisional",
          },
          {
            id: "f-coin",
            text: "The copper coin is held by me.",
            source: "provisional",
          },
        ],
      },
    });

    const custody = extractEstablishedItemCustody(s, {
      visibility: "player-visible",
    });
    expect(custody.find((c) => c.itemKey === "key")?.custodian).toBe("Kael");
    expect(
      custody.find((c) => c.itemKey === "brass ferry token"),
    ).toBeUndefined();
    expect(custody.find((c) => c.itemKey === "copper coin")).toMatchObject({
      custodian: "Kael",
      custodianKey: "hero:kael",
    });

    const myTurn = applyCompletedTurn(
      s,
      makeProposal("You tuck the lantern into your pack.", {
        custodyUpdates: [
          {
            item: "storm lantern",
            action: "set",
            custodian: "my",
            visibility: "player-visible",
          },
        ],
      }),
      {
        turnId: "turn-my",
        inputId: "input-my",
        now,
        playerAction: "Pack the lantern.",
      },
    );
    expect(myTurn.ok).toBe(true);
    if (!myTurn.ok) return;
    expect(
      extractEstablishedItemCustody(myTurn.value, {
        visibility: "player-visible",
      }).find((c) => c.itemKey === "storm lantern"),
    ).toMatchObject({
      custodian: "Kael",
      custodianKey: "hero:kael",
    });
  });

  it("isolates player-visible and gm-only channels, never self-rejects gm-only updates, and still rejects player-visible leaks", () => {
    const base = parseAdventureSession({
      ...custodySession(),
      visibleState: {
        ...custodySession().visibleState,
        knownFacts: [],
      },
      hiddenState: {
        secrets: [
          {
            id: "sec-1",
            text: "Duke Vane forged the obsidian crown",
            status: "hidden",
          },
        ],
        gmThreads: [],
      },
      provisionalFacts: [
        {
          id: "gm-item",
          kind: "item",
          name: "iron key",
          summary: "Envoy Mara holds the iron key.",
          visibility: "gm-only",
        },
      ],
    });

    // Proposing gm-only custody does not self-reject in detectHiddenLeakage.
    const gmProposal = makeProposal("The duke greets you politely.", {
      custodyUpdates: [
        {
          item: "obsidian crown",
          action: "set",
          custodian: "Duke Vane",
          visibility: "gm-only",
        },
        {
          item: "iron key",
          action: "set",
          custodian: "Envoy Mara",
          visibility: "gm-only",
        },
      ],
    });
    expect(detectHiddenLeakage(base, gmProposal)).toEqual([]);

    const committed = applyCompletedTurn(base, gmProposal, {
      turnId: "turn-gm",
      inputId: "input-gm",
      now,
      playerAction: "Bow to the duke.",
    });
    expect(committed.ok).toBe(true);
    if (!committed.ok) return;

    // Player-visible update on same item key does not overwrite/clear gm-only channel.
    const playerOverlay = applyCompletedTurn(
      committed.value,
      makeProposal("You spot a brass replica on display.", {
        custodyUpdates: [
          {
            item: "obsidian crown",
            action: "clear",
            visibility: "player-visible",
          },
        ],
      }),
      {
        turnId: "turn-player",
        inputId: "input-player",
        now,
        playerAction: "Inspect the pedestal.",
      },
    );
    expect(playerOverlay.ok).toBe(true);
    if (!playerOverlay.ok) return;

    expect(
      extractEstablishedItemCustody(playerOverlay.value, {
        visibility: "player-visible",
      }),
    ).toEqual([]);
    expect(
      extractEstablishedItemCustody(playerOverlay.value, {
        visibility: "gm-only",
      }),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          itemKey: "obsidian crown",
          custodian: "Duke Vane",
          visibility: "gm-only",
          source: "structured",
        }),
      ]),
    );

    const prompt = buildAdventurePrompt({
      session: playerOverlay.value,
      phase: "action",
      playerAction: "Look around.",
      anchors: [],
      relevant: [],
    });
    const state = JSON.parse(prompt.state) as Record<string, unknown>;
    const playerState = state.playerVisibleState as Record<string, unknown>;
    expect(playerState.establishedCustody).toBeUndefined();
    expect(state["GM-ONLY custody continuity"]).toEqual(
      expect.arrayContaining([
        { item: "obsidian crown", custodian: "Duke Vane" },
      ]),
    );
    expect(prompt.behavior).not.toContain("Preserve establishedCustody");
    expect(prompt.behavior).toContain("GM-ONLY custody continuity is private");

    const ooc = JSON.stringify(
      buildAdventureOocPrompt({
        session: playerOverlay.value,
        question: "Who holds the crown?",
        anchors: [],
        relevant: [],
      }),
    );
    expect(ooc).not.toContain("obsidian crown");
    expect(ooc).not.toContain("Duke Vane");

    // Player-visible custody update leaking an unrevealed secret is still rejected.
    const leakingProposal = makeProposal("Nothing unusual happens.", {
      custodyUpdates: [
        {
          item: "Duke Vane forged the obsidian crown",
          action: "set",
          custodian: "Kael",
          visibility: "player-visible",
        },
      ],
    });
    const leaked = applyCompletedTurn(playerOverlay.value, leakingProposal, {
      turnId: "turn-leak",
      inputId: "input-leak",
      now,
      playerAction: "Check pockets.",
    });
    expect(leaked.ok).toBe(false);
    if (!leaked.ok) {
      expect(leaked.errors[0]?.code).toBe("hidden-leakage");
    }
  });

  it("soft-drops malformed set entries lacking custodian and clears unknown custodians", () => {
    const s = custodySession();
    const res = applyCompletedTurn(
      s,
      makeProposal("You check the table and drop the compact.", {
        custodyUpdates: [
          {
            item: "missing-owner-ring",
            action: "set",
            visibility: "player-visible",
          },
          {
            item: "original signed compact",
            action: "set",
            custodian: "unknown",
            visibility: "player-visible",
          },
        ],
      }),
      {
        turnId: "turn-drop",
        inputId: "input-drop",
        now,
        playerAction: "Check the table.",
      },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const lastTurn = res.value.turns[res.value.turns.length - 1];
    expect(lastTurn?.dropped).toEqual([
      "custodyUpdates: missing custodian for missing-owner-ring",
    ]);
    expect(
      extractEstablishedItemCustody(res.value, {
        visibility: "player-visible",
      }).find((c) => c.itemKey === "original signed compact"),
    ).toBeUndefined();
    expect(
      res.value.itemCustody?.find(
        (r) => r.itemKey === "original signed compact",
      )?.status,
    ).toBe("cleared");
  });

  it("caps itemCustody at 60 records, evicting oldest cleared tombstones before oldest held items", () => {
    let s = custodySession();
    const initialUpdates = [
      ...Array.from({ length: 4 }, (_, i) => ({
        item: `cleared-item-${i}`,
        action: "clear" as const,
        visibility: "player-visible" as const,
      })),
      ...Array.from({ length: 58 }, (_, i) => ({
        item: `held-item-${i}`,
        action: "set" as const,
        custodian: "Kael",
        visibility: "player-visible" as const,
      })),
    ];
    // Apply in chunks of 8 (schema maxItems = 8)
    for (let i = 0; i < initialUpdates.length; i += 8) {
      const res = applyCompletedTurn(
        s,
        makeProposal("Inventory update.", {
          custodyUpdates: initialUpdates.slice(i, i + 8),
        }),
        {
          turnId: `turn-cap-${i}`,
          inputId: `input-cap-${i}`,
          now,
          playerAction: "Sort gear.",
        },
      );
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      s = res.value;
    }

    expect(s.itemCustody).toHaveLength(60);
    // Oldest 2 cleared tombstones evicted first, newer 2 cleared tombstones and all 58 held items kept.
    expect(s.itemCustody?.some((r) => r.itemKey === "cleared-item-0")).toBe(
      false,
    );
    expect(s.itemCustody?.some((r) => r.itemKey === "cleared-item-1")).toBe(
      false,
    );
    expect(s.itemCustody?.some((r) => r.itemKey === "cleared-item-2")).toBe(
      true,
    );
    expect(s.itemCustody?.filter((r) => r.status === "held")).toHaveLength(58);
    expect(() =>
      parseAdventureSession(JSON.parse(JSON.stringify(s))),
    ).not.toThrow();
  });

  it("preserves legacy v2/v3 compatibility, normalizeItemKey, and ignores unverified commitments", () => {
    expect(normalizeItemKey("  The Brass Testimony Seal! ")).toBe(
      "brass testimony seal",
    );

    const legacy = parseAdventureSession({
      ...baseSession(),
      schemaVersion: 2,
      places: undefined,
      people: undefined,
      itemCustody: undefined,
      visibleState: {
        ...baseSession().visibleState,
        knownFacts: [
          {
            id: "f1",
            text: "Kael holds the brass testimony seal.",
            source: "provisional",
          },
          {
            id: "f2",
            text: "Clerk Orin holds the wax testimony seal.",
            source: "provisional",
          },
          {
            id: "f3",
            text: "The custodian of the iron key is unknown.",
            source: "provisional",
          },
        ],
      },
      causalCommitments: [
        {
          id: "cc-testimony",
          kind: "action",
          commitmentClass: "belief-testimony",
          subject: "brass testimony seal",
          summary: "Envoy Mara insists she holds the brass testimony seal.",
          status: "committed",
          sourceTurnId: "turn-0",
          sourceRevision: 0,
        },
        {
          id: "cc-plan",
          kind: "action",
          commitmentClass: "speculative-plan",
          subject: "brass testimony seal",
          summary: "Kael plans to hand the brass testimony seal to Envoy Mara.",
          status: "committed",
          sourceTurnId: "turn-0",
          sourceRevision: 0,
        },
      ],
    });

    const custody = extractEstablishedItemCustody(legacy);
    expect(
      custody.find((c) => c.itemKey === "brass testimony seal")?.custodian,
    ).toBe("Kael");
    expect(
      custody.find((c) => c.itemKey === "wax testimony seal")?.custodian,
    ).toBe("Clerk Orin");
    expect(custody.find((c) => c.itemKey === "iron key")).toBeUndefined();
  });
});
