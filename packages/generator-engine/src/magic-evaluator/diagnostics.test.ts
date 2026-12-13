import { describe, expect, it } from "vitest";
import { diagnoseMagicSystem } from "./diagnostics";
import { createEmptyMagicEvaluation } from "./model";

describe("magic-evaluator diagnostics", () => {
  it("reports factual status counts without any numeric pass score or percentage", () => {
    const evalDraft = createEmptyMagicEvaluation();
    evalDraft.profile.intent = "hybrid";
    evalDraft.profile.storyOrTableGoal =
      "Keep street magic practical and eerie.";
    evalDraft.dimensions.identity.status = "fit";
    evalDraft.dimensions.identity.evidence = "Tactile copper pins.";
    evalDraft.dimensions.limits.status = "needs-revision";
    evalDraft.dimensions.limits.revisionAction = "Cap active pairs at 3.";
    evalDraft.dimensions.progression.status = "na";
    evalDraft.dimensions.progression.acceptedQuirk = "Flat power curve.";

    const diag = diagnoseMagicSystem(evalDraft);
    expect(diag.statusCounts).toEqual({
      fit: 1,
      needsRevision: 1,
      untested: 7,
      na: 1,
      total: 10,
    });
    expect("score" in diag).toBe(false);
    expect("percentage" in diag).toBe(false);
    expect("grade" in diag).toBe(false);
  });

  it("surfaces hard-magic boundary warnings when Limits or Exploits are untested or N/A without rationale", () => {
    const evalDraft = createEmptyMagicEvaluation();
    evalDraft.profile.intent = "hard";
    evalDraft.profile.storyOrTableGoal = "Tactical heist puzzle-solving.";
    evalDraft.dimensions.limits.status = "untested";
    evalDraft.dimensions.exploits.status = "na";

    const diag = diagnoseMagicSystem(evalDraft);
    const ids = diag.intentHints.map((h) => h.id);
    expect(ids).toContain("hard-missing-boundaries");
    expect(ids).toContain("hard-missing-cost-clarity");
  });

  it("flags over-constrained soft magic and affirms deliberate soft-magic N/A", () => {
    const evalDraft = createEmptyMagicEvaluation();
    evalDraft.profile.intent = "soft";
    evalDraft.profile.storyOrTableGoal =
      "Preserve eerie dread in a haunted bog.";
    evalDraft.dimensions.limits.status = "fit";
    evalDraft.dimensions.limits.evidence = "Exact distance cap.";
    evalDraft.dimensions.cost.status = "fit";
    evalDraft.dimensions.cost.evidence = "Costs 3 silver.";
    evalDraft.dimensions.exploits.status = "fit";
    evalDraft.dimensions.exploits.evidence = "No relays.";
    evalDraft.dimensions.progression.status = "fit";
    evalDraft.dimensions.progression.evidence = "Levels 1-5.";
    evalDraft.dimensions.identity.status = "untested";

    const diag = diagnoseMagicSystem(evalDraft);
    expect(diag.intentHints.map((h) => h.id)).toContain("soft-overconstrained");

    // Deliberate soft-magic N/A alignment
    evalDraft.dimensions.exploits.status = "na";
    evalDraft.dimensions.progression.status = "na";
    const aligned = diagnoseMagicSystem(evalDraft);
    expect(aligned.intentHints.map((h) => h.id)).toContain("soft-na-aligned");
    expect(
      aligned.acceptedQuirksAndNa.find((q) => q.dimensionId === "exploits")
        ?.isIntentAlignedNa,
    ).toBe(true);
  });

  it("surfaces hybrid seam clarity and missing limits warnings", () => {
    const evalDraft = createEmptyMagicEvaluation();
    evalDraft.profile.intent = "hybrid";
    evalDraft.profile.storyOrTableGoal = "Clear craft beside dangerous omens.";
    evalDraft.dimensions.limits.status = "na";
    evalDraft.dimensions.consistency.status = "needs-revision";

    const diag = diagnoseMagicSystem(evalDraft);
    const ids = diag.intentHints.map((h) => h.id);
    expect(ids).toContain("hybrid-seam-clarity");
    expect(ids).toContain("hybrid-missing-limits");
    expect(ids).toContain("revision-without-action");
    expect(ids).toContain("na-without-rationale");
  });

  it("respects priorityOrder and pinnedPriorities", () => {
    const evalDraft = createEmptyMagicEvaluation();
    evalDraft.dimensions.cost.status = "needs-revision";
    evalDraft.dimensions.clarity.status = "needs-revision";
    evalDraft.pinnedPriorities = ["identity"];
    evalDraft.priorityOrder = [
      "clarity",
      "identity",
      "cost",
      "consistency",
      "limits",
      "exploits",
      "access",
      "progression",
      "world-consequences",
      "narrative-purpose",
    ];

    const diag = diagnoseMagicSystem(evalDraft);
    expect(diag.revisionPriorities.map((p) => p.dimensionId)).toEqual([
      "clarity",
      "identity",
      "cost",
    ]);
    expect(diag.untestedDimensions).not.toContain("identity");
  });
});
