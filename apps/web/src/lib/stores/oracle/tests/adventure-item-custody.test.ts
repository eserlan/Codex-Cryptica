import { describe, expect, it } from "vitest";
import {
  applyCompletedTurn,
  extractEstablishedItemCustody,
  parseAdventureSession,
  type AdventureTurnProposal,
} from "@codex/adventure-engine";
import { generateAcceptedTurn } from "../adventure-turn-retry";
import { acceptedSession } from "../adventure-session";

const now = "2026-12-03T09:00:00.000Z";

function makeTurn(
  narration: string,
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
  };
}

describe("adventure item custody replay (#5438)", () => {
  it("retries with correction when model narration contradicts established item custody", async () => {
    const session = parseAdventureSession({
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
        knownFacts: [
          {
            id: "fact-compact",
            text: "Envoy Mara holds the original signed compact.",
            source: "provisional",
          },
          {
            id: "fact-seal",
            text: "Kael holds the brass testimony seal.",
            source: "provisional",
          },
        ],
        relationships: [],
      },
      hiddenState: { secrets: [], gmThreads: [] },
      provisionalFacts: [],
      turns: [],
      pendingRoll: null,
      dicePresets: [],
      resourceCounters: [],
    });

    const corrections: Array<string | undefined> = [];
    let resetCount = 0;

    const committed = await generateAcceptedTurn({
      signal: new AbortController().signal,
      resetProviderContext: () => {
        resetCount += 1;
      },
      generate: async (correction) => {
        corrections.push(correction);
        if (!correction) {
          return makeTurn(
            "Envoy Mara spreads the map. Both the original signed compact and the brass testimony seal remain with her for safekeeping.",
          );
        }
        return makeTurn(
          "Envoy Mara checks that the original signed compact is secure in her satchel while you confirm the brass testimony seal is in your pocket.",
        );
      },
      apply: (proposal) =>
        acceptedSession(
          applyCompletedTurn(session, proposal, {
            turnId: "turn-1",
            inputId: "input-1",
            now,
            playerAction: "Let's plan our route north.",
          }),
          "turn-rejected",
        ),
    });

    expect(resetCount).toBe(1);
    expect(corrections[0]).toBeUndefined();
    expect(corrections[1]).toContain("brass testimony seal");
    expect(committed.turns).toHaveLength(1);
    expect(committed.turns[0]?.narration).toContain("in your pocket");
    const custody = extractEstablishedItemCustody(committed);
    expect(
      custody.find((c) => c.itemKey === "brass testimony seal")?.custodian,
    ).toBe("Kael");
    expect(
      custody.find((c) => c.itemKey === "original signed compact")?.custodian,
    ).toBe("Envoy Mara");
  });
});
