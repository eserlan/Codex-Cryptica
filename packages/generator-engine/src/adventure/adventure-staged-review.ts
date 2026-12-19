/**
 * Staged Adventure Assembly & Consistency Review Runner (Stage 4).
 */

import type { AdventureParseResult } from "../public-adventure";
import {
  type AdventureParts,
  adventureVocabulary,
  applyConsistencyRevisions,
  consistencyTask,
  isConsistencyReviewReply,
  readConsistencyReview,
} from "../adventure-consistency";
import type { PublicGeneratorOutput } from "../public-generator-types";
import type { StagedProgress } from "../staged-progress";
import { askModel, readJsonObject } from "../staged-runtime";
import type {
  AdventureStageId,
  AdventureStagedDeps,
  AdventureStagedStats,
} from "../adventure-staged";

export interface StagedRunState {
  stats: AdventureStagedStats;
  progress: StagedProgress<AdventureStageId>;
  system: string;
}

async function checkAdventureConsistency(
  deps: AdventureStagedDeps,
  run: StagedRunState,
  message: string,
  parts: AdventureParts,
  established: string[],
): Promise<AdventureParts | null> {
  run.progress.set("review", "active");
  const reply = await askModel(
    () => {
      run.stats.aiCalls++;
      return deps.complete(run.system, message);
    },
    (raw) => {
      const parsed = readJsonObject(raw);
      return parsed && isConsistencyReviewReply(parsed) ? parsed : null;
    },
    { signal: deps.signal, attempts: 2 },
  );
  if (!reply) {
    run.stats.consistency = {
      result: "unavailable",
      flaggedChecks: 0,
      appliedRevisions: 0,
      droppedRevisions: 0,
    };
    run.progress.set("review", "skipped", "kept as written");
    return null;
  }
  const review = readConsistencyReview(
    reply,
    parts,
    adventureVocabulary(parts, established),
  );
  const applied = review.revisions.length;
  run.stats.consistency = {
    result: applied > 0 ? "revised" : "unchanged",
    flaggedChecks: review.flagged.length,
    appliedRevisions: applied,
    droppedRevisions: review.dropped.length,
  };
  run.progress.set(
    "review",
    "done",
    applied > 0 ? `${applied} fix${applied === 1 ? "" : "es"}` : undefined,
  );
  return applied > 0
    ? applyConsistencyRevisions(parts, review.revisions)
    : null;
}

/** Assemble Stage 1-3 drafts and run optional Stage 4 consistency review. */
export async function finishStagedAdventure(
  deps: AdventureStagedDeps,
  run: StagedRunState,
  parts: AdventureParts,
  assemble: (parts: AdventureParts) => AdventureParseResult,
  briefing: string,
  established: string[],
  lockNote = "",
): Promise<PublicGeneratorOutput | null> {
  let final = assemble(parts);
  if (final.rejected) {
    run.progress.set("review", "skipped");
    run.stats.stoppedAt = "assembly";
    return null;
  }
  const revised = await checkAdventureConsistency(
    deps,
    run,
    `${briefing}\n\n${consistencyTask(parts)}${lockNote}`,
    parts,
    established,
  );
  if (revised) {
    const candidate = assemble(revised);
    if (
      !candidate.rejected &&
      candidate.problems.every((p) => final.problems.includes(p))
    ) {
      final = candidate;
    } else {
      if (run.stats.consistency) run.stats.consistency.result = "kept-original";
      run.progress.set("review", "done", "kept as written");
    }
  }
  run.stats.remainingIssues = final.problems;
  return final.output;
}
