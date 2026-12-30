import { describe, expect, it, vi } from "vitest";
import {
  applyCompletedTurn,
  buildAdventureOocPrompt,
  buildAdventurePrompt,
  extractEstablishedItemCustody,
  parseAdventureSession,
} from "@codex/adventure-engine";
import { parseAdventureResponse } from "../../../../../../../packages/ai-engine/src/adventure-response-schema";
import { deriveSoloPlayerView } from "#lib/components/solo/solo-player-view.js";
import { deriveSoloPlayerJournal } from "#lib/components/solo/solo-player-journal.js";
import {
  AdventureTurnRejectedError,
  TURN_REJECTED_COPY,
  turnErrorCopy,
} from "../adventure-turn-retry";

const now = "2026-12-03T09:00:00.000Z";

describe("structured item custody cross-layer contract (#6449)", () => {
  it("flows custodyUpdates from parseAdventureResponse through prompts, Solo View/Journal, and keeps gm-only custody private", () => {
    let session = parseAdventureSession({
      schemaVersion: 3,
      id: "adv-custody-1",
      vaultId: "vault-1",
      title: "Border Envoy",
      status: "active",
      createdAt: now,
      updatedAt: now,
      lastPlayedAt: now,
      revision: 0,
      playerCharacter: {
        kind: "provisional",
        name: "Kael",
        description: "Scout",
      },
      premise: "Escort the envoy north.",
      sourceRecords: [],
      people: [
        {
          id: "person-mara",
          name: "Envoy Mara",
          aliases: ["Mara"],
          linkedFactIds: [],
        },
      ],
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
    });

    const emptyPatch = { add: [], update: [], removeIds: [] };
    const turn1Proposal = parseAdventureResponse(
      JSON.stringify({
        kind: "complete",
        narration:
          "You pocket the brass testimony seal while Envoy Mara tucks the original signed compact into her satchel.",
        visiblePatch: {
          objectives: emptyPatch,
          activeCharacters: emptyPatch,
          knownFacts: emptyPatch,
          relationships: emptyPatch,
        },
        hiddenPatch: {
          secrets: emptyPatch,
          gmThreads: emptyPatch,
        },
        revealSecretIds: [],
        provisionalFacts: [],
        custodyUpdates: [
          {
            item: "brass testimony seal",
            action: "set",
            custodian: "Kael",
            visibility: "player-visible",
          },
          {
            item: "original signed compact",
            action: "set",
            custodian: "Envoy Mara",
            visibility: "player-visible",
          },
          {
            item: "obsidian crown",
            action: "set",
            custodian: "Duke Vane",
            visibility: "gm-only",
          },
        ],
        sourceRecordIds: [],
        suggestedActions: ["Continue", "Inspect", "Ask"],
      }),
    );

    const committed1 = applyCompletedTurn(session, turn1Proposal, {
      turnId: "turn-1",
      inputId: "input-1",
      now,
      playerAction: "Take the seal and prepare to depart.",
    });
    expect(committed1.ok).toBe(true);
    if (!committed1.ok) return;
    session = committed1.value;

    const prompt1 = buildAdventurePrompt({
      session,
      phase: "action",
      playerAction: "Check our gear.",
      anchors: [],
      relevant: [],
    });
    const prompt1State = JSON.parse(prompt1.state) as Record<string, unknown>;
    const playerState1 = prompt1State.playerVisibleState as {
      establishedCustody?: Array<{ item: string; custodian: string }>;
    };
    expect(playerState1.establishedCustody).toEqual([
      { item: "brass testimony seal", custodian: "Kael" },
      { item: "original signed compact", custodian: "Envoy Mara" },
    ]);
    expect(prompt1State["GM-ONLY custody continuity"]).toEqual([
      { item: "obsidian crown", custodian: "Duke Vane" },
    ]);

    const ooc1 = JSON.stringify(
      buildAdventureOocPrompt({
        session,
        question: "Who holds what?",
        anchors: [],
        relevant: [],
      }),
    );
    expect(ooc1).toContain("brass testimony seal");
    expect(ooc1).toContain("Kael");
    expect(ooc1).not.toContain("obsidian crown");
    expect(ooc1).not.toContain("Duke Vane");

    const view1 = deriveSoloPlayerView({ session });
    const journal1 = deriveSoloPlayerJournal({ session, view: view1 });
    expect(journal1.character.inventory).toEqual([
      {
        id: "play-item:brass testimony seal",
        name: "brass testimony seal",
        source: "play",
      },
    ]);
    expect(JSON.stringify(view1)).not.toContain("obsidian crown");
    expect(JSON.stringify(journal1)).not.toContain("obsidian crown");
    expect(JSON.stringify(journal1)).not.toContain("Duke Vane");

    // Turn 2: transfer brass testimony seal to Mara and clear original signed compact.
    const turn2Proposal = parseAdventureResponse(
      JSON.stringify({
        kind: "complete",
        narration:
          "You hand the brass testimony seal to Mara as the original signed compact burns to ash in the brazier.",
        visiblePatch: {
          objectives: emptyPatch,
          activeCharacters: emptyPatch,
          knownFacts: emptyPatch,
          relationships: emptyPatch,
        },
        custodyUpdates: [
          {
            item: "brass testimony seal",
            action: "set",
            custodian: "Mara",
            visibility: "player-visible",
          },
          {
            item: "original signed compact",
            action: "clear",
            visibility: "player-visible",
          },
        ],
        sourceRecordIds: [],
      }),
    );
    const committed2 = applyCompletedTurn(session, turn2Proposal, {
      turnId: "turn-2",
      inputId: "input-2",
      now,
      playerAction: "Give Mara the seal and burn the compact.",
    });
    expect(committed2.ok).toBe(true);
    if (!committed2.ok) return;
    session = committed2.value;

    expect(
      extractEstablishedItemCustody(session, { visibility: "player-visible" }),
    ).toEqual([
      expect.objectContaining({
        item: "brass testimony seal",
        custodian: "Envoy Mara",
        custodianKey: "person:person-mara",
      }),
    ]);
    expect(
      extractEstablishedItemCustody(session, { visibility: "gm-only" }),
    ).toEqual([
      expect.objectContaining({
        item: "obsidian crown",
        custodian: "Duke Vane",
      }),
    ]);

    const view2 = deriveSoloPlayerView({ session });
    const journal2 = deriveSoloPlayerJournal({ session, view: view2 });
    expect(journal2.character.inventory).toEqual([]);

    // Refusal logging never leaks raw cause.reason.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const copy = turnErrorCopy(
      new AdventureTurnRejectedError("obsidian crown held by Duke Vane", {
        guard: "scenario-secret",
        field: "root.narration",
        sourceRef: "session-secret",
      }),
      "fallback",
    );
    expect(copy).toBe(TURN_REJECTED_COPY);
    expect(warn).toHaveBeenCalledOnce();
    expect(JSON.stringify(warn.mock.calls[0])).not.toContain("obsidian crown");
    expect(JSON.stringify(warn.mock.calls[0])).not.toContain("Duke Vane");
    warn.mockRestore();
  });
});
