import {
  MAGIC_DIMENSION_IDS,
  getMagicDimension,
  type MagicDesignIntent,
  type MagicDimensionAssessment,
  type MagicDimensionId,
  type MagicDimensionStatus,
  type MagicEvaluation,
} from "./model";

export interface MagicStatusCounts {
  fit: number;
  needsRevision: number;
  untested: number;
  na: number;
  total: number;
}

export interface MagicPriorityItem {
  dimensionId: MagicDimensionId;
  title: string;
  status: MagicDimensionStatus;
  revisionAction: string;
  openQuestions: string;
  evidence: string;
  isPinned: boolean;
}

export interface MagicAcceptedQuirkItem {
  dimensionId: MagicDimensionId;
  title: string;
  status: MagicDimensionStatus;
  note: string;
  isIntentAlignedNa: boolean;
}

export type MagicDiagnosticSeverity = "attention" | "note";

export interface MagicDiagnosticHint {
  id: string;
  severity: MagicDiagnosticSeverity;
  title: string;
  detail: string;
  dimensionIds: MagicDimensionId[];
}

export interface MagicDiagnostics {
  intent: MagicDesignIntent;
  statusCounts: MagicStatusCounts;
  revisionPriorities: MagicPriorityItem[];
  untestedDimensions: MagicDimensionId[];
  fitDimensions: MagicDimensionId[];
  acceptedQuirksAndNa: MagicAcceptedQuirkItem[];
  intentHints: MagicDiagnosticHint[];
}

const filled = (value: string) => value.trim().length > 0;

function hasRationale(dim: MagicDimensionAssessment): boolean {
  return filled(dim.acceptedQuirk) || filled(dim.evidence);
}

function buildStatusCounts(evaluation: MagicEvaluation): MagicStatusCounts {
  let fit = 0;
  let needsRevision = 0;
  let untested = 0;
  let na = 0;

  for (const id of MAGIC_DIMENSION_IDS) {
    const status = evaluation.dimensions[id].status;
    if (status === "fit") fit += 1;
    else if (status === "needs-revision") needsRevision += 1;
    else if (status === "untested") untested += 1;
    else if (status === "na") na += 1;
  }

  return {
    fit,
    needsRevision,
    untested,
    na,
    total: MAGIC_DIMENSION_IDS.length,
  };
}

function isUnexplainedHardSkip(
  dim: MagicDimensionAssessment,
  id: MagicDimensionId,
): boolean {
  if (dim.status === "untested") return true;
  if (dim.status === "na" && !hasRationale(dim)) {
    return (
      id === "limits" || id === "exploits" || id === "cost" || id === "clarity"
    );
  }
  return false;
}

function collectHardIntentHints(
  evaluation: MagicEvaluation,
): MagicDiagnosticHint[] {
  const hints: MagicDiagnosticHint[] = [];
  const { dimensions, profile } = evaluation;

  const missingCoreBoundaries = (["limits", "exploits"] as const).filter((id) =>
    isUnexplainedHardSkip(dimensions[id], id),
  );
  if (missingCoreBoundaries.length > 0) {
    const labels = missingCoreBoundaries
      .map((id) => getMagicDimension(id).title)
      .join(" and ");
    hints.push({
      id: "hard-missing-boundaries",
      severity: "attention",
      title: `Hard magic depends on tested ${labels}`,
      detail:
        "You marked Hard magic as your intent, so readers and players expect reliable edges. Test Limits and Exploits, or record why an omission is intentional.",
      dimensionIds: [...missingCoreBoundaries],
    });
  }

  const missingClarityOrCost = (["cost", "clarity"] as const).filter((id) =>
    isUnexplainedHardSkip(dimensions[id], id),
  );
  if (missingClarityOrCost.length > 0) {
    const labels = missingClarityOrCost
      .map((id) => getMagicDimension(id).title)
      .join(" and ");
    hints.push({
      id: "hard-missing-cost-clarity",
      severity: "note",
      title: `Clarify ${labels} for hard-magic bargains`,
      detail:
        "Hard magic stays dramatic when practitioners know both the price of acting and what rules apply before a crisis starts.",
      dimensionIds: [...missingClarityOrCost],
    });
  }

  const anyFit = MAGIC_DIMENSION_IDS.some(
    (id) => dimensions[id].status === "fit",
  );
  if (anyFit && profile.premiseAndRules.trim().length < 25) {
    hints.push({
      id: "hard-thin-premise",
      severity: "note",
      title: "Write down the core rules before marking dimensions Fit",
      detail:
        "Hard-magic claims are easiest to verify when the core premise and working boundaries are written out in plain words.",
      dimensionIds: ["consistency", "clarity"],
    });
  }

  return hints;
}

function collectSoftIntentHints(
  evaluation: MagicEvaluation,
): MagicDiagnosticHint[] {
  const hints: MagicDiagnosticHint[] = [];
  const { dimensions } = evaluation;

  const mechanicsLocked = (
    ["limits", "cost", "exploits", "progression"] as const
  ).every((id) => dimensions[id].status === "fit");
  const soulOpen =
    dimensions["narrative-purpose"].status !== "fit" ||
    dimensions.identity.status !== "fit";

  if (mechanicsLocked && soulOpen) {
    hints.push({
      id: "soft-overconstrained",
      severity: "attention",
      title:
        "Check that strict mechanics are not crowding out soft-magic mystery",
      detail:
        "Your design intent is Soft magic, yet Limits, Cost, Exploits, and Progression are all pinned down while Identity or Narrative purpose remains unfinished.",
      dimensionIds: ["identity", "narrative-purpose"],
    });
  }

  const softPillarsOpen = (
    ["identity", "narrative-purpose", "world-consequences", "clarity"] as const
  ).filter((id) => dimensions[id].status === "untested");
  if (softPillarsOpen.length > 0) {
    hints.push({
      id: "soft-pillars-untested",
      severity: "note",
      title: "Soft magic still relies on clear mood, stakes, and consequences",
      detail:
        "Even when mechanics stay hidden, readers and players need to feel what magic costs the world and why it deepens dramatic tension.",
      dimensionIds: softPillarsOpen,
    });
  }

  const naturalNaCount = MAGIC_DIMENSION_IDS.filter((id) => {
    const def = getMagicDimension(id);
    return def.softNaNatural && dimensions[id].status === "na";
  }).length;
  if (naturalNaCount > 0) {
    hints.push({
      id: "soft-na-aligned",
      severity: "note",
      title: "Intentional N/A choices match soft-magic goals",
      detail:
        "Leaving strict exploit-proofing, resource accounting, or progression ladders as N/A preserves mystery when magic is not meant to be a player toolkit.",
      dimensionIds: MAGIC_DIMENSION_IDS.filter(
        (id) =>
          getMagicDimension(id).softNaNatural && dimensions[id].status === "na",
      ),
    });
  }

  return hints;
}

function collectHybridIntentHints(
  evaluation: MagicEvaluation,
): MagicDiagnosticHint[] {
  const hints: MagicDiagnosticHint[] = [];
  const { dimensions } = evaluation;

  const seamDims = (["consistency", "clarity"] as const).filter(
    (id) => dimensions[id].status !== "fit",
  );
  if (seamDims.length > 0) {
    hints.push({
      id: "hybrid-seam-clarity",
      severity: "attention",
      title:
        "Keep the boundary between reliable rules and deep mystery legible",
      detail:
        "Hybrid systems shine when players and readers know which practices are predictable craft and which frontier remains dangerous and unknown.",
      dimensionIds: seamDims,
    });
  }

  if (dimensions.limits.status === "na" && !hasRationale(dimensions.limits)) {
    hints.push({
      id: "hybrid-missing-limits",
      severity: "attention",
      title: "Hybrid systems need a clear frontier in Limits",
      detail:
        "If Limits is marked N/A without explanation, players may assume the reliable half can stretch indefinitely.",
      dimensionIds: ["limits"],
    });
  }

  return hints;
}

function collectHygieneHints(
  evaluation: MagicEvaluation,
): MagicDiagnosticHint[] {
  const hints: MagicDiagnosticHint[] = [];
  const { profile, dimensions } = evaluation;

  const assessedCount = MAGIC_DIMENSION_IDS.filter(
    (id) => dimensions[id].status !== "untested",
  ).length;

  if (assessedCount > 0 && !filled(profile.storyOrTableGoal)) {
    hints.push({
      id: "missing-story-goal",
      severity: "attention",
      title: "State what this magic is meant to do for the story or table",
      detail:
        "There is no universal pass grade for magic. Recording your story or table goal lets you judge every rule against what you actually want it to achieve.",
      dimensionIds: ["narrative-purpose"],
    });
  }

  const fitWithoutEvidence = MAGIC_DIMENSION_IDS.filter(
    (id) => dimensions[id].status === "fit" && !filled(dimensions[id].evidence),
  );
  if (fitWithoutEvidence.length > 0) {
    hints.push({
      id: "fit-without-evidence",
      severity: "note",
      title: "Add brief rule evidence for Fit dimensions",
      detail: `Note what in your premise proves these hold: ${fitWithoutEvidence.map((id) => getMagicDimension(id).title).join(", ")}.`,
      dimensionIds: fitWithoutEvidence,
    });
  }

  const needsRevisionWithoutAction = MAGIC_DIMENSION_IDS.filter(
    (id) =>
      dimensions[id].status === "needs-revision" &&
      !filled(dimensions[id].revisionAction),
  );
  if (needsRevisionWithoutAction.length > 0) {
    hints.push({
      id: "revision-without-action",
      severity: "attention",
      title: "Turn flagged weaknesses into concrete revision actions",
      detail: `Add one next edit or playtest step for: ${needsRevisionWithoutAction.map((id) => getMagicDimension(id).title).join(", ")}.`,
      dimensionIds: needsRevisionWithoutAction,
    });
  }

  const unexplainedNa = MAGIC_DIMENSION_IDS.filter(
    (id) => dimensions[id].status === "na" && !hasRationale(dimensions[id]),
  );
  if (unexplainedNa.length > 0) {
    hints.push({
      id: "na-without-rationale",
      severity: "note",
      title: "Record why N/A choices fit your design intent",
      detail: `A short note on why these are deliberately out of scope keeps future edits honest: ${unexplainedNa.map((id) => getMagicDimension(id).title).join(", ")}.`,
      dimensionIds: unexplainedNa,
    });
  }

  return hints;
}

function collectRevisionPriorities(
  evaluation: MagicEvaluation,
  pinnedSet: ReadonlySet<MagicDimensionId>,
): MagicPriorityItem[] {
  const items: MagicPriorityItem[] = [];
  for (const id of evaluation.priorityOrder) {
    const dim = evaluation.dimensions[id];
    const isPinned = pinnedSet.has(id);
    if (dim.status !== "needs-revision" && !isPinned) continue;
    items.push({
      dimensionId: id,
      title: getMagicDimension(id).title,
      status: dim.status,
      revisionAction: dim.revisionAction.trim(),
      openQuestions: dim.openQuestions.trim(),
      evidence: dim.evidence.trim(),
      isPinned,
    });
  }
  return items;
}

function collectAcceptedQuirksAndNa(
  evaluation: MagicEvaluation,
): MagicAcceptedQuirkItem[] {
  const items: MagicAcceptedQuirkItem[] = [];
  for (const id of MAGIC_DIMENSION_IDS) {
    const dim = evaluation.dimensions[id];
    if (dim.status !== "na" && !filled(dim.acceptedQuirk)) continue;
    const def = getMagicDimension(id);
    const isIntentAlignedNa =
      dim.status === "na" &&
      (evaluation.profile.intent === "soft"
        ? def.softNaNatural || hasRationale(dim)
        : hasRationale(dim));
    items.push({
      dimensionId: id,
      title: def.title,
      status: dim.status,
      note:
        dim.acceptedQuirk.trim() ||
        dim.evidence.trim() ||
        "No rationale recorded yet.",
      isIntentAlignedNa,
    });
  }
  return items;
}

function collectHintsByIntent(
  evaluation: MagicEvaluation,
): MagicDiagnosticHint[] {
  if (evaluation.profile.intent === "hard") {
    return collectHardIntentHints(evaluation);
  }
  if (evaluation.profile.intent === "soft") {
    return collectSoftIntentHints(evaluation);
  }
  return collectHybridIntentHints(evaluation);
}

/**
 * Deterministic, intent-aware synthesis across all ten dimensions.
 * Never produces a universal numeric score or pass/fail percentage; every
 * observation is anchored to the author's chosen intent and stated goals.
 */
export function diagnoseMagicSystem(
  evaluation: MagicEvaluation,
): MagicDiagnostics {
  const pinnedSet = new Set(evaluation.pinnedPriorities);
  const untestedDimensions = MAGIC_DIMENSION_IDS.filter(
    (id) =>
      evaluation.dimensions[id].status === "untested" && !pinnedSet.has(id),
  );
  const fitDimensions = MAGIC_DIMENSION_IDS.filter(
    (id) => evaluation.dimensions[id].status === "fit",
  );

  return {
    intent: evaluation.profile.intent,
    statusCounts: buildStatusCounts(evaluation),
    revisionPriorities: collectRevisionPriorities(evaluation, pinnedSet),
    untestedDimensions,
    fitDimensions,
    acceptedQuirksAndNa: collectAcceptedQuirksAndNa(evaluation),
    intentHints: [
      ...collectHintsByIntent(evaluation),
      ...collectHygieneHints(evaluation),
    ],
  };
}
