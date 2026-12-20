import { describe, expect, it } from "vitest";
import { LIVE_STRUCTURE_RUNS } from "./adventure-live-skeletons.fixtures";
import { matchesShape, shapeFingerprint } from "./adventure-shape-fingerprint";
import {
  SkeletonSchema,
  locationNodes,
  validateSkeleton,
  type Skeleton,
} from "./adventure-skeleton";
import { repairSkeleton } from "./adventure-skeleton-repair";

type Outcome = "clean" | "repaired" | "built";

/** What the structure stage does with a run's replies, without the model. */
function replay(run: (typeof LIVE_STRUCTURE_RUNS)[number]): {
  outcome: Outcome;
  skeleton?: Skeleton;
} {
  for (const reply of run.replies) {
    const skeleton = SkeletonSchema.parse(reply);
    if (validateSkeleton(skeleton, run.scale).length === 0) {
      return { outcome: "clean", skeleton };
    }
    const repaired = repairSkeleton(skeleton, run.scale);
    if (repaired.ok)
      return { outcome: "repaired", skeleton: repaired.skeleton };
  }
  return { outcome: "built" };
}

describe("live structure replies (#6119)", () => {
  const results = LIVE_STRUCTURE_RUNS.map((run) => ({
    run: run.run,
    ...replay(run),
  }));

  it("covers fifteen runs across the three scales", () => {
    expect(results).toHaveLength(15);
    expect(new Set(LIVE_STRUCTURE_RUNS.map((r) => r.scale)).size).toBe(3);
  });

  it("leaves code to build plans that miss the route minimums", () => {
    const built = results.filter((r) => r.outcome === "built");
    expect(built.map((r) => r.run)).toEqual([
      "one-shot-3-horror-social",
      "short-4-scifi-resource",
      "campaign-1-fantasy-deadline-canon",
      "campaign-2-western-split-assets",
      "campaign-3-horror-social",
      "campaign-4-scifi-resource",
    ]);
  });

  it("accepts the fully two-way clue webs the model draws", () => {
    for (const id of [
      "short-2-western-split-assets",
      "short-3-horror-social",
    ]) {
      const result = results.find((r) => r.run === id);
      expect(result?.outcome).toBe("clean");
      expect(result?.skeleton?.shape).toBe("clue-web");
    }

    const underRouted = results.find(
      (r) => r.run === "campaign-2-western-split-assets",
    );
    expect(underRouted?.outcome).toBe("built");
  });

  it("renames a mislabelled shape to the one its links make", () => {
    const cases = [
      ["one-shot-5-cyberpunk-cover-up", "heist"],
      ["campaign-5-cyberpunk-cover-up", "funnel"],
    ] as const;
    for (const [id, shape] of cases) {
      const result = results.find((r) => r.run === id);
      expect(result?.outcome).toBe("repaired");
      expect(result?.skeleton?.shape).toBe(shape);
    }
  });

  it("only ever accepts a skeleton whose links make its declared shape", () => {
    for (const { skeleton } of results) {
      if (!skeleton) continue;
      const places = locationNodes(skeleton).length;
      expect(
        matchesShape(skeleton.shape, shapeFingerprint(skeleton), places),
      ).toBe(true);
    }
  });
});
