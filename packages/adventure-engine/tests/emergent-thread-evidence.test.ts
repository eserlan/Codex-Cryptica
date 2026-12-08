import { describe, expect, it } from "vitest";
import {
  collectTurnCommitmentIds,
  collectTurnFactIds,
  collectTurnFacts,
  collectTurnPersonIds,
  collectTurnTopicTokens,
  hasEmergenceThreshold,
  hasEstablishedOocTopicOverlap,
  isSubstantiveTurn,
} from "../src/emergent-thread-evidence";
import { commitment, exchange, fact, turn } from "./emergent-thread-fixtures";
import { session } from "./reducer-fixtures";

describe("emergent thread evidence", () => {
  it("collects ordered topic evidence up to the token limit", () => {
    const t = turn({ playerAction: "Water compact" });
    t.visiblePatch.knownFacts.add = [
      { id: "known", text: "Cistern", source: "provisional" },
    ];
    expect(
      collectTurnTopicTokens(t, [fact({ name: "Dragon", summary: "" })]),
    ).toEqual(["water", "compact", "dragon", "cistern"]);
    expect(
      collectTurnTopicTokens(
        turn({
          playerAction: Array.from({ length: 25 }, (_, i) => `topic${i}`).join(
            " ",
          ),
        }),
        [],
      ),
    ).toHaveLength(16);
  });

  it("collects provisional, added and updated fact IDs without inventing removed facts", () => {
    const t = turn({ provisionalFactIds: ["fact-water"] });
    t.visiblePatch.knownFacts = {
      add: [{ id: "added", text: "Water", source: "provisional" }],
      update: [{ id: "updated", text: "Seal", source: "provisional" }],
      removeIds: ["removed"],
    };
    const s = {
      ...session(),
      provisionalFacts: [fact(), fact({ id: "unrelated" })],
    };
    expect(collectTurnFactIds(t)).toEqual(["fact-water", "added", "updated"]);
    expect(collectTurnFacts(t, s)).toEqual([s.provisionalFacts[0]!]);
  });

  it("collects patch contacts, fact owners and literal mentions once in their original order", () => {
    const s = session();
    s.people = [
      {
        id: "clerk",
        name: "Clerk Tomas",
        aliases: ["Tomas"],
        linkedFactIds: ["fact-water"],
      },
      {
        id: "envoy",
        name: "Envoy Ilona",
        aliases: ["Ilona"],
        linkedFactIds: [],
      },
      { id: "doctor", name: "Dr. Voss", aliases: [], linkedFactIds: [] },
      { id: "short", name: "Al", aliases: [], linkedFactIds: [] },
    ];
    const t = turn({
      playerAction: "Ask Ilona about the seal",
      narration: "Dr. Voss and Al listen.",
      provisionalFactIds: ["fact-water"],
    });
    t.visiblePatch.activeCharacters.add = [
      {
        id: "active-clerk",
        text: "Clerk Tomas, keeper",
        source: "provisional",
      },
    ];
    t.visiblePatch.activeCharacters.update = [
      {
        id: "active-envoy",
        text: "Envoy Ilona (witness)",
        source: "provisional",
      },
      { id: "blank", text: " ", source: "provisional" },
    ];
    expect(collectTurnPersonIds(t, s)).toEqual(["clerk", "envoy", "doctor"]);
    expect(
      collectTurnPersonIds(
        turn({
          playerAction: "Drx Voss greets Tomasito and Al",
          narration: "",
        }),
        s,
      ),
    ).toEqual([]);
    expect(collectTurnPersonIds(t, session())).toEqual([]);
  });

  it("combines turn and session commitments, ignoring other turns and removing duplicates", () => {
    const t = turn({ causalCommitmentIds: ["direct", "commitment-water"] });
    const s = {
      ...session(),
      causalCommitments: [
        commitment(),
        commitment({ id: "other", sourceTurnId: "turn-2" }),
      ],
    };
    expect(collectTurnCommitmentIds(t, s)).toEqual([
      "direct",
      "commitment-water",
    ]);
    expect(collectTurnCommitmentIds(turn(), session())).toEqual([]);
  });

  it("requires substantive investigation and discounts casual chatter without clues or commitments", () => {
    const chatter = turn({ playerAction: "Ask the price of bread" });
    chatter.visiblePatch.knownFacts.add = [
      { id: "price", text: "Two coppers", source: "provisional" },
    ];
    expect(isSubstantiveTurn(chatter, [], [])).toBe(false);
    expect(isSubstantiveTurn(chatter, [fact()], [])).toBe(true);
    expect(isSubstantiveTurn(chatter, [], ["commitment"])).toBe(true);
    expect(
      isSubstantiveTurn(
        turn({ playerAction: "Ask about the water compact" }),
        [],
        [],
      ),
    ).toBe(true);
    expect(
      isSubstantiveTurn(turn({ playerAction: "Rest quietly" }), [], []),
    ).toBe(false);
  });

  it("promotes two strong signals immediately but requires recurrence for a lone inquiry", () => {
    expect(
      hasEmergenceThreshold(
        session(),
        turn({ playerAction: "Ask about the water compact" }),
        ["water"],
        [fact()],
        [],
      ),
    ).toBe(true);
    expect(hasEmergenceThreshold(session(), turn(), ["water"], [], [])).toBe(
      false,
    );
    const s = { ...session(), turns: [turn({ id: "previous" })] };
    expect(hasEmergenceThreshold(s, turn(), ["water"], [], [])).toBe(true);
    s.turns = [turn()];
    expect(hasEmergenceThreshold(s, turn(), ["water"], [], [])).toBe(false);
    s.turns = [
      turn({ id: "old" }),
      ...Array.from({ length: 8 }, (_, i) =>
        turn({ id: `recent-${i}`, playerAction: "Rest quietly" }),
      ),
    ];
    expect(hasEmergenceThreshold(s, turn(), ["water"], [], [])).toBe(false);
  });

  it("uses only answered established OOC questions as recurrence evidence", () => {
    const s = { ...session(), oocExchanges: [exchange()] };
    expect(hasEstablishedOocTopicOverlap(s, ["water"])).toBe(true);
    expect(hasEmergenceThreshold(s, turn(), ["water"], [], [])).toBe(true);
    s.oocExchanges = [exchange({ status: "pending" })];
    expect(hasEstablishedOocTopicOverlap(s, ["water"])).toBe(false);
    s.oocExchanges = [exchange({ classification: undefined })];
    expect(hasEstablishedOocTopicOverlap(s, ["water"])).toBe(false);
    s.oocExchanges = [
      exchange({ question: "Unrelated", answer: "Water compact" }),
    ];
    expect(hasEstablishedOocTopicOverlap(s, ["water"])).toBe(false);
    expect(hasEstablishedOocTopicOverlap(session(), ["water"])).toBe(false);
  });
});
