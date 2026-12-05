import { describe, expect, it } from "vitest";
import { projectPlayerEmergentThreads } from "../src/emergent-thread-projection";
import { outcome, thread } from "./emergent-thread-fixtures";
import { session } from "./reducer-fixtures";

describe("player emergent thread projection", () => {
  it("strips GM developments and private outcome evidence while retaining the player result", () => {
    const original = thread({
      gmOnlyDevelopments: ["Secret saboteur"],
      linkedCommitmentIds: ["private-commitment"],
      outcome: outcome({ unresolvedConsequences: ["A damaged gate"] }),
    });
    const projected = projectPlayerEmergentThreads({
      ...session(),
      emergentThreads: [original],
    })[0]!;
    expect(projected).not.toHaveProperty("gmOnlyDevelopments");
    expect(projected).not.toHaveProperty("linkedCommitmentIds");
    expect(projected.outcome).toEqual({
      result: "achieved",
      reason: "Water access restored",
      recordedAt: original.outcome!.recordedAt,
      sequence: 2,
      unresolvedConsequences: ["A damaged gate"],
    });
    expect(JSON.stringify(projected)).not.toMatch(
      /Secret saboteur|private-commitment|fact-private|commitment-private|sourceTurnId/,
    );
    expect(original.outcome!.sourceTurnId).toBe("turn-2");
    expect(original.gmOnlyDevelopments).toEqual(["Secret saboteur"]);
  });

  it("handles legacy sessions and threads without outcomes without adding a result", () => {
    expect(projectPlayerEmergentThreads(session())).toEqual([]);
    const projected = projectPlayerEmergentThreads({
      ...session(),
      emergentThreads: [thread()],
    })[0]!;
    expect(projected.id).toBe("thread-water");
    expect(projected).not.toHaveProperty("outcome");
  });
});
