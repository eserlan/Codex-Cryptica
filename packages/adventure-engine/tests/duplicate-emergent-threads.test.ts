import { describe, expect, it } from "vitest";
import { reconcileDuplicateEmergentThreads } from "../src/duplicate-emergent-threads";
import { emergentThread } from "./thread-outcome-fixtures";

describe("duplicate emergent threads", () => {
  it("keeps the earliest identity and the player's title while merging bounded evidence", () => {
    const primary = emergentThread({
      linkedScenarioId: "scenario-1",
      linkedFactIds: Array.from({ length: 31 }, (_, i) => `fact-${i}`),
      openQuestions: ["Who signed?"],
    });
    const duplicate = emergentThread({
      id: "thread-2",
      title: "Our water agreement",
      userEditedTitle: true,
      provenance: "ooc",
      linkedScenarioId: "scenario-1",
      linkedFactIds: ["fact-0", "fact-31", "fact-32"],
      openQuestions: ["Who signed?", "Will it hold?"],
      updatedAtTurnId: "turn-3",
      turnCount: 2,
    });
    const before = structuredClone([primary, duplicate]);
    const result = reconcileDuplicateEmergentThreads([primary, duplicate]);

    expect(result.idRemap).toEqual({ "thread-2": "thread-1" });
    expect(result.threads).toHaveLength(1);
    expect(result.threads[0]).toMatchObject({
      id: "thread-1",
      title: "Our water agreement",
      userEditedTitle: true,
      provenance: "mixed",
      updatedAtTurnId: "turn-3",
      turnCount: 3,
      openQuestions: ["Who signed?", "Will it hold?"],
    });
    expect(result.threads[0]!.linkedFactIds).toHaveLength(32);
    expect(result.threads[0]!.linkedFactIds.at(-1)).toBe("fact-31");
    expect([primary, duplicate]).toEqual(before);
  });

  it("matches Unicode titles but leaves incompatible goals and closed threads separate", () => {
    const first = emergentThread({
      title: "王位を守る！",
      goal: "Protect the crown",
    });
    const duplicate = emergentThread({ id: "duplicate", title: "王位を守る" });
    const conflicting = emergentThread({
      id: "conflict",
      title: first.title,
      goal: "Find the mill",
    });
    const closed = emergentThread({
      id: "closed",
      title: first.title,
      status: "resolved",
    });
    const result = reconcileDuplicateEmergentThreads([
      first,
      duplicate,
      conflicting,
      closed,
    ]);

    expect(result.idRemap).toEqual({ duplicate: "thread-1" });
    expect(result.threads.map((thread) => thread.id)).toEqual([
      "thread-1",
      "conflict",
      "closed",
    ]);
  });

  it("requires distinct shared evidence when titles and scenarios differ", () => {
    const first = emergentThread({ linkedFactIds: ["fact-1"] });
    const repeated = emergentThread({
      id: "repeated",
      title: "The missing seal",
      linkedFactIds: ["fact-1", "fact-1"],
    });
    expect(
      reconcileDuplicateEmergentThreads([first, repeated]).idRemap,
    ).toEqual({});

    first.linkedCommitmentIds = ["commitment-1"];
    repeated.linkedCommitmentIds = ["commitment-1"];
    expect(
      reconcileDuplicateEmergentThreads([first, repeated]).idRemap,
    ).toEqual({ repeated: "thread-1" });
  });
});
