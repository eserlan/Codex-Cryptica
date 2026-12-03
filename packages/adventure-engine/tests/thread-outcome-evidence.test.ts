import { describe, expect, it } from "vitest";
import {
  buildOutcomeRecord,
  collectEvidenceSets,
  hasSufficientEvidence,
  resolveSupportingEvidence,
} from "../src/thread-outcome-evidence";
import type { ThreadOutcomeProposal } from "../src/types";
import { now, session } from "./reducer-fixtures";
import { committedTurn } from "./thread-outcome-fixtures";

const proposal: ThreadOutcomeProposal = {
  result: "achieved",
  reason: "The compact is sealed.",
};

describe("thread outcome evidence", () => {
  it("collects visible facts and existing commitments, excluding private and unknown turn references", () => {
    const s = session();
    s.visibleState.knownFacts = [
      { id: "known", text: "The compact is sealed.", source: "provisional" },
    ];
    s.provisionalFacts = [
      {
        id: "visible",
        kind: "clue",
        name: "Seal",
        summary: "A stamped seal.",
        visibility: "player-visible",
      },
      {
        id: "private",
        kind: "clue",
        name: "Culprit",
        summary: "The mayor forged it.",
        visibility: "gm-only",
      },
    ];
    s.causalCommitments = [
      {
        id: "pledge",
        kind: "action",
        commitmentClass: "supporting-explanation",
        subject: "Council",
        summary: "Ratified the compact.",
        status: "committed",
        sourceTurnId: "turn-1",
        sourceRevision: 1,
      },
    ];
    const turn = committedTurn({
      provisionalFactIds: ["visible", "private", "missing"],
      causalCommitmentIds: ["pledge", "missing"],
    });
    turn.visiblePatch.knownFacts.add = [...s.visibleState.knownFacts];
    const evidence = collectEvidenceSets(s, turn);

    expect([...evidence.playerVisibleFactIds]).toEqual(["known", "visible"]);
    expect(evidence.sameTurnVisibleFactIds).toEqual(["known", "visible"]);
    expect([...evidence.validCommitmentIds]).toEqual(["pledge"]);
    expect(evidence.sameTurnCommitmentIds).toEqual(["pledge"]);
    expect(
      resolveSupportingEvidence(
        { ...proposal, supportingFactIds: ["private"] },
        evidence,
      ),
    ).toEqual({
      supportingFactIds: ["known", "visible"],
      supportingCommitmentIds: ["pledge"],
    });
    expect(
      resolveSupportingEvidence(
        { ...proposal, supportingCommitmentIds: ["pledge", "pledge"] },
        evidence,
      ),
    ).toEqual({ supportingFactIds: [], supportingCommitmentIds: ["pledge"] });
  });

  it("deduplicates and caps requested evidence without mixing in fallback evidence", () => {
    const ids = Array.from({ length: 20 }, (_, i) => `fact-${i}`);
    const evidence = {
      playerVisibleFactIds: new Set(ids),
      validCommitmentIds: new Set(ids),
      sameTurnVisibleFactIds: ["fallback"],
      sameTurnCommitmentIds: ["fallback"],
    };
    const result = resolveSupportingEvidence(
      {
        ...proposal,
        supportingFactIds: [ids[0]!, ...ids, "missing"],
        supportingCommitmentIds: [...ids],
      },
      evidence,
    );
    expect(result.supportingFactIds).toEqual(ids.slice(0, 16));
    expect(result.supportingCommitmentIds).toEqual(ids.slice(0, 16));
    expect(
      resolveSupportingEvidence(
        proposal,
        collectEvidenceSets(session(), committedTurn()),
      ),
    ).toEqual({ supportingFactIds: [], supportingCommitmentIds: [] });
  });

  it.each(["achieved", "failed"] as const)(
    "requires committed evidence for %s",
    (result) => {
      expect(hasSufficientEvidence({ ...proposal, result }, [], [])).toBe(
        false,
      );
      expect(hasSufficientEvidence({ ...proposal, result }, ["fact"], [])).toBe(
        true,
      );
      expect(
        hasSufficientEvidence({ ...proposal, result }, [], ["pledge"]),
      ).toBe(true);
    },
  );

  it.each(["cold", "abandoned"] as const)(
    "allows %s without completion evidence",
    (result) => {
      expect(hasSufficientEvidence({ ...proposal, result }, [], [])).toBe(true);
    },
  );

  it("records bounded, trimmed text and turn provenance, omitting empty consequences", () => {
    const turn = committedTurn({ id: "turn-8", sequence: 8 });
    const outcome = buildOutcomeRecord(
      {
        ...proposal,
        reason: `  ${"r".repeat(620)}  `,
        unresolvedConsequences: [
          " ",
          `  ${"u".repeat(620)}  `,
          ...Array.from({ length: 8 }, (_, i) => ` consequence-${i} `),
        ],
      },
      turn,
      now,
      ["fact"],
      ["pledge"],
    );
    expect(outcome).toMatchObject({
      sourceTurnId: "turn-8",
      sequence: 8,
      recordedAt: now,
      supportingFactIds: ["fact"],
      supportingCommitmentIds: ["pledge"],
      reason: "r".repeat(600),
    });
    expect(outcome.unresolvedConsequences).toHaveLength(6);
    expect(outcome.unresolvedConsequences?.[0]).toBe("u".repeat(600));
    expect(outcome.unresolvedConsequences?.[1]).toBe("consequence-0");
    expect(
      buildOutcomeRecord(
        { ...proposal, unresolvedConsequences: [" "] },
        turn,
        now,
        [],
        [],
      ),
    ).not.toHaveProperty("unresolvedConsequences");
    expect(buildOutcomeRecord(proposal, turn, now, [], [])).not.toHaveProperty(
      "unresolvedConsequences",
    );
  });
});
