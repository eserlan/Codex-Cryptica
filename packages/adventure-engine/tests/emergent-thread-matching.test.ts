import { describe, expect, it } from "vitest";
import {
  findBestMatchingThread,
  findContinuationThread,
} from "../src/emergent-thread-matching";
import { thread, turn } from "./emergent-thread-fixtures";
import { session } from "./reducer-fixtures";

describe("emergent thread matching", () => {
  it("weights topic and fact evidence, preserves ties and ignores closed threads", () => {
    const first = thread({ id: "first" });
    const tied = thread({ id: "tied" });
    const evidence = thread({ id: "evidence", linkedFactIds: ["fact"] });
    expect(findBestMatchingThread([first, tied], ["water"], [], [])).toBe(
      first,
    );
    expect(
      findBestMatchingThread([first, evidence], ["water"], [], ["fact"]),
    ).toBe(evidence);
    expect(
      findBestMatchingThread(
        [{ ...evidence, status: "resolved" }, first],
        ["water"],
        [],
        ["fact"],
      ),
    ).toBe(first);
    expect(findBestMatchingThread([evidence], [], [], ["fact"])).toBe(evidence);
  });

  it("requires sufficient topic or fact evidence rather than just a shared person", () => {
    const existing = thread({ linkedPersonIds: ["clerk"] });
    expect(
      findBestMatchingThread([existing], [], ["clerk"], []),
    ).toBeUndefined();
    expect(
      findBestMatchingThread([existing], ["water"], [], [], 4),
    ).toBeUndefined();
    expect(
      findBestMatchingThread([existing], ["water", "compact"], [], [], 4),
    ).toBe(existing);
    expect(findBestMatchingThread([], ["water"], [], [])).toBeUndefined();
  });

  it("matches recent consequences and questions in addition to stored tokens and titles", () => {
    const existing = thread({
      knownConsequences: ["Broken cistern"],
      openQuestions: ["Missing dragon?"],
    });
    expect(findBestMatchingThread([existing], ["cistern"], [], [])).toBe(
      existing,
    );
    expect(findBestMatchingThread([existing], ["dragon"], [], [])).toBe(
      existing,
    );
  });

  it("continues a sole case bridged by an objective but rejects an ambiguous bridge", () => {
    const s = session();
    s.visibleState.objectives = [
      { id: "obj", text: "Water gate", source: "provisional" },
    ];
    const existing = thread();
    expect(
      findContinuationThread([existing], s, turn(), ["gate"], [], []),
    ).toBe(existing);
    expect(
      findContinuationThread(
        [existing, thread({ id: "other" })],
        s,
        turn(),
        ["gate"],
        [],
        [],
      ),
    ).toBeUndefined();
  });

  it("uses contact and report continuity only when clues are compatible", () => {
    const existing = thread({ linkedPersonIds: ["clerk"] });
    expect(
      findContinuationThread([existing], session(), turn(), [], ["clerk"], []),
    ).toBe(existing);
    const report = turn({ playerAction: "Report the findings" });
    expect(
      findContinuationThread([existing], session(), report, [], [], []),
    ).toBe(existing);
    const unrelated = [
      {
        id: "bell",
        kind: "clue" as const,
        name: "Belfry theft",
        summary: "Stolen clapper",
        visibility: "player-visible" as const,
      },
    ];
    expect(
      findContinuationThread(
        [existing],
        session(),
        report,
        [],
        ["clerk"],
        unrelated,
      ),
    ).toBeUndefined();
    expect(
      findContinuationThread(
        [{ ...existing, status: "cold" }],
        session(),
        report,
        [],
        [],
        [],
      ),
    ).toBeUndefined();
  });
});
