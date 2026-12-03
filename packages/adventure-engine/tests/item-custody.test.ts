import { describe, expect, it } from "vitest";
import {
  applyCompletedTurn,
  applyRollRequest,
  buildAdventureOocPrompt,
  buildAdventurePrompt,
  detectItemCustodyContradiction,
  extractEstablishedItemCustody,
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

describe("item custody preservation (#5438)", () => {
  it("extracts established custody and rejects contradicting narration on route-planning turn", () => {
    const s = custodySession();
    const custody = extractEstablishedItemCustody(s);
    expect(custody).toHaveLength(2);
    expect(
      custody.find((c) => c.itemKey === "original signed compact")?.custodian,
    ).toBe("Envoy Mara");
    expect(
      custody.find((c) => c.itemKey === "brass testimony seal")?.custodian,
    ).toBe("Kael");

    const contradicting = makeProposal(
      "Envoy Mara taps her satchel while you trace the map. Both the original signed compact and the brass testimony seal remain with her for the journey.",
    );
    const contradiction = detectItemCustodyContradiction(
      s,
      contradicting,
      "Let's plan our route north.",
    );
    expect(contradiction).not.toBeNull();
    expect(contradiction?.item).toBe("brass testimony seal");
    expect(contradiction?.expectedCustodian).toBe("Kael");
    expect(contradiction?.claimedCustodian).toBe("Envoy Mara");

    const rejected = applyCompletedTurn(s, contradicting, {
      turnId: "turn-1",
      inputId: "input-1",
      now,
      playerAction: "Let's plan our route north.",
    });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.errors[0]?.code).toBe("conflicting-patch");
      expect(rejected.errors[0]?.message).toContain("brass testimony seal");
    }
  });

  it("keeps GM-only commitment custody out of player-visible and OOC projections", () => {
    const s = parseAdventureSession({
      ...custodySession(),
      visibleState: {
        ...custodySession().visibleState,
        knownFacts: [],
      },
      causalCommitments: [
        {
          id: "cc-hidden-custody",
          kind: "action",
          commitmentClass: "supporting-explanation",
          subject: "brass testimony seal",
          summary: "Envoy Mara holds the brass testimony seal.",
          status: "committed",
          sourceTurnId: "turn-0",
          sourceRevision: 0,
        },
      ],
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
    const prompt = JSON.parse(
      buildAdventurePrompt({
        session: s,
        phase: "action",
        playerAction: "Look around.",
        anchors: [],
        relevant: [],
      }).state,
    ) as Record<string, unknown>;
    const playerState = prompt.playerVisibleState as Record<string, unknown>;
    expect(playerState.establishedCustody).toBeUndefined();
    expect(prompt["GM-ONLY custody continuity"]).toEqual([
      { item: "brass testimony seal", custodian: "Envoy Mara" },
    ]);

    const ooc = JSON.stringify(
      buildAdventureOocPrompt({
        session: s,
        question: "Who holds the seal?",
        anchors: [],
        relevant: [],
      }),
    );
    expect(ooc).not.toContain("brass testimony seal");
    expect(ooc).not.toContain("iron key");
  });

  it("rejects structured item and commitment custody changes without a matching transfer", () => {
    const s = custodySession();
    const itemUpdate = makeProposal("You continue planning the route.", {
      provisionalFacts: [
        {
          kind: "item",
          name: "brass testimony seal",
          summary: "Envoy Mara holds the brass testimony seal.",
          visibility: "player-visible",
        },
      ],
    });
    const commitmentUpdate = makeProposal("You continue planning the route.", {
      causalCommitments: [
        {
          kind: "action",
          commitmentClass: "supporting-explanation",
          subject: "brass testimony seal",
          summary: "Envoy Mara holds the brass testimony seal.",
        },
      ],
    });

    for (const proposal of [itemUpdate, commitmentUpdate]) {
      const result = applyCompletedTurn(s, proposal, {
        turnId: "turn-structured",
        inputId: `input-${proposal.provisionalFacts.length}`,
        now,
        playerAction: "Let's plan our route north.",
      });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.errors[0]?.code).toBe("conflicting-patch");
    }
  });

  it("checks item names when custody is stated separately in the summary", () => {
    const proposal = makeProposal("You continue planning the route.", {
      provisionalFacts: [
        {
          kind: "item",
          name: "brass testimony seal",
          summary: "Held by Envoy Mara",
          visibility: "player-visible",
        },
      ],
    });

    const contradiction = detectItemCustodyContradiction(
      custodySession(),
      proposal,
      "Let's plan our route north.",
    );
    expect(contradiction?.item).toBe("brass testimony seal");
    expect(contradiction?.claimedCustodian).toBe("Envoy Mara");

    const result = applyCompletedTurn(custodySession(), proposal, {
      turnId: "turn-split-custody",
      inputId: "input-split-custody",
      now,
      playerAction: "Let's plan our route north.",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]?.code).toBe("conflicting-patch");
  });

  it("does not let a transfer of another item authorize a custody contradiction", () => {
    const result = applyCompletedTurn(
      custodySession(),
      makeProposal(
        "You hand Mara the map. She now keeps the brass testimony seal.",
      ),
      {
        turnId: "turn-unrelated-transfer",
        inputId: "input-unrelated-transfer",
        now,
        playerAction: "I hand Mara the map.",
      },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]?.code).toBe("conflicting-patch");
  });

  it("does not associate a transfer with a different item across a clause", () => {
    const result = applyCompletedTurn(
      custodySession(),
      makeProposal(
        "You give Mara the map while the brass testimony seal stays with her.",
      ),
      {
        turnId: "turn-unrelated-clause",
        inputId: "input-unrelated-clause",
        now,
        playerAction: "I give Mara the map.",
      },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]?.code).toBe("conflicting-patch");
  });

  it("rejects roll-required copy that contradicts established custody", () => {
    const result = applyRollRequest(
      custodySession(),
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
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]?.code).toBe("conflicting-patch");
  });

  it("preserves established custody across conversation, rest, scene movement, OOC, and reload", () => {
    let s = custodySession();

    // 1. Conversation turn
    const conv = applyCompletedTurn(
      s,
      makeProposal(
        "Envoy Mara adjusts her cloak. 'We leave at dawn,' she says, patting the satchel where she keeps the original signed compact.",
      ),
      {
        turnId: "turn-1",
        inputId: "input-1",
        now,
        playerAction: "Ask Mara when we depart.",
      },
    );
    expect(conv.ok).toBe(true);
    if (!conv.ok) return;
    s = conv.value;

    // 2. Rest / time advance turn
    const rest = applyCompletedTurn(
      s,
      makeProposal(
        "You rest until first light. Your pack and the brass testimony seal stay beside you.",
        {
          timeAdvance: {
            minutes: 480,
            cause: "Overnight rest",
            developments: [],
          },
        },
      ),
      {
        turnId: "turn-2",
        inputId: "input-2",
        now,
        playerAction: "Rest until dawn.",
      },
    );
    expect(rest.ok).toBe(true);
    if (!rest.ok) return;
    s = rest.value;

    // 3. Scene movement to North Road (place-council facts move to `elsewhere`)
    const moved = applyCompletedTurn(
      s,
      makeProposal("You and Mara set out onto the North Road.", {
        moveTo: { placeId: "place-road" },
      }),
      {
        turnId: "turn-3",
        inputId: "input-3",
        now,
        playerAction: "Travel to the North Road.",
      },
    );
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    s = moved.value;

    // Prompt state still surfaces establishedCustody even after moving away from place-council
    const turnPrompt = buildAdventurePrompt({
      session: s,
      phase: "action",
      playerAction: "Check our supplies.",
      anchors: [],
      relevant: [],
    });
    const state = JSON.parse(turnPrompt.state) as {
      playerVisibleState: {
        establishedCustody?: Array<{ item: string; custodian: string }>;
      };
    };
    expect(state.playerVisibleState.establishedCustody).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          item: "original signed compact",
          custodian: "Envoy Mara",
        }),
        expect.objectContaining({
          item: "brass testimony seal",
          custodian: "Kael",
        }),
      ]),
    );

    // 4. OOC prompt also preserves establishedCustody
    const oocPrompt = buildAdventureOocPrompt({
      session: s,
      question: "Who has the brass testimony seal?",
      anchors: [],
      relevant: [],
    });
    const oocSerialized = JSON.stringify(oocPrompt);
    expect(oocSerialized).toContain("brass testimony seal");
    expect(oocSerialized).toContain("Kael");

    // 5. Reset / reload round-trip
    const reloaded = parseAdventureSession(JSON.parse(JSON.stringify(s)));
    expect(extractEstablishedItemCustody(reloaded)).toHaveLength(2);
  });

  it("reflects explicit transfer and ignores unreliable testimony or intentions", () => {
    const s = parseAdventureSession({
      ...custodySession(),
      causalCommitments: [
        {
          id: "cc-testimony",
          kind: "action",
          commitmentClass: "belief-testimony",
          subject: "brass testimony seal",
          summary:
            "Envoy Mara insists she kept the brass testimony seal in her satchel.",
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

    // Unreliable belief-testimony and speculative-plan do NOT overwrite Kael's custody
    const before = extractEstablishedItemCustody(s);
    expect(
      before.find((c) => c.itemKey === "brass testimony seal")?.custodian,
    ).toBe("Kael");

    // Disputed claim in narration is allowed without rejecting the turn
    const disputed = applyCompletedTurn(
      s,
      makeProposal(
        "Mara falsely claims she holds the brass testimony seal, though you feel its weight in your own pocket.",
      ),
      {
        turnId: "turn-1",
        inputId: "input-1",
        now,
        playerAction: "Ask about the seal.",
      },
    );
    expect(disputed.ok).toBe(true);

    // Intention in narration is allowed without rejecting the turn
    const intention = applyCompletedTurn(
      s,
      makeProposal(
        "Mara plans to hold the brass testimony seal once you reach the border.",
      ),
      {
        turnId: "turn-2",
        inputId: "input-2",
        now,
        playerAction: "Discuss the border handoff.",
      },
    );
    expect(intention.ok).toBe(true);

    // Explicit transfer updates custody cleanly
    const transfer = applyCompletedTurn(
      s,
      makeProposal(
        "You hand the brass testimony seal and original signed compact to Envoy Mara: she's tucking both beside her map.",
        {
          visiblePatch: {
            knownFacts: {
              add: [],
              update: [
                {
                  id: "fact-seal",
                  text: "Envoy Mara holds the brass testimony seal.",
                  source: "provisional",
                },
              ],
              removeIds: [],
            },
            activeCharacters: { add: [], update: [], removeIds: [] },
            objectives: { add: [], update: [], removeIds: [] },
            relationships: { add: [], update: [], removeIds: [] },
          },
        },
      ),
      {
        turnId: "turn-3",
        inputId: "input-3",
        now,
        playerAction: "I hand the brass testimony seal to Mara.",
      },
    );
    if (!transfer.ok) {
      throw new Error(JSON.stringify(transfer.errors));
    }
    expect(transfer.ok).toBe(true);
    const after = extractEstablishedItemCustody(transfer.value);
    expect(
      after.find((c) => c.itemKey === "brass testimony seal")?.custodian,
    ).toBe("Envoy Mara");
  });

  it("handles duplicate/similar item names, legacy sessions, and unknown custodians", () => {
    const legacy = parseAdventureSession({
      ...baseSession(),
      schemaVersion: 2,
      places: undefined,
      people: undefined,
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
    });

    const custody = extractEstablishedItemCustody(legacy);
    expect(
      custody.find((c) => c.itemKey === "brass testimony seal")?.custodian,
    ).toBe("Kael");
    expect(
      custody.find((c) => c.itemKey === "wax testimony seal")?.custodian,
    ).toBe("Clerk Orin");
    expect(custody.find((c) => c.itemKey === "iron key")).toBeUndefined();

    // Mentioning Clerk Orin holding the wax testimony seal does NOT collide with brass testimony seal
    const okTurn = applyCompletedTurn(
      legacy,
      makeProposal(
        "Clerk Orin still holds the wax testimony seal at his desk.",
      ),
      {
        turnId: "turn-1",
        inputId: "input-1",
        now,
        playerAction: "Check with Clerk Orin.",
      },
    );
    expect(okTurn.ok).toBe(true);
  });
});
