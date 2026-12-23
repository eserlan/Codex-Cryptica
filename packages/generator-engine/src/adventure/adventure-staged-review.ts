/**
 * Staged Adventure Assembly & Consistency Review Runner (Stage 4).
 */

import type { AdventureParseResult } from "../public-adventure";
import {
  type AdventureParts,
  type ConsistencyRevision,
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
): Promise<ConsistencyRevision[]> {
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
    return [];
  }
  const review = readConsistencyReview(
    reply,
    parts,
    adventureVocabulary(parts, established),
  );
  run.stats.consistency = {
    result: "unchanged",
    flaggedChecks: review.flagged.length,
    appliedRevisions: 0,
    droppedRevisions: review.dropped.length,
  };
  return review.revisions;
}

/**
 * The adventure with every revision that leaves it sound. They are tried
 * together first, since two may depend on each other. If that adds a problem,
 * each is tried in turn and only those that add one are left out.
 */
function applySoundRevisions(
  parts: AdventureParts,
  original: AdventureParseResult,
  revisions: readonly ConsistencyRevision[],
  assemble: (parts: AdventureParts) => AdventureParseResult,
): { final: AdventureParseResult; applied: number } {
  const attempt = (from: AdventureParts, batch: ConsistencyRevision[]) => {
    const next = applyConsistencyRevisions(from, batch);
    const result = assemble(next);
    const sound =
      !result.rejected &&
      result.problems.every((p) => original.problems.includes(p));
    return sound ? { next, result } : null;
  };
  if (revisions.length === 0) return { final: original, applied: 0 };
  const together = attempt(parts, [...revisions]);
  if (together) return { final: together.result, applied: revisions.length };

  let current = parts;
  let final = original;
  let applied = 0;
  for (const revision of revisions) {
    const step = attempt(current, [revision]);
    if (!step) continue;
    current = step.next;
    final = step.result;
    applied++;
  }
  return { final, applied };
}

/** Record how many of the kept revisions made it into the adventure. */
function recordApplied(run: StagedRunState, kept: number, applied: number) {
  const { consistency } = run.stats;
  if (!consistency || consistency.result === "unavailable") return;
  consistency.appliedRevisions = applied;
  consistency.droppedRevisions += kept - applied;
  if (applied > 0) consistency.result = "revised";
  else if (kept > 0) consistency.result = "kept-original";
  const fixes = applied > 0 ? `${applied} fix${applied === 1 ? "" : "es"}` : "";
  run.progress.set(
    "review",
    "done",
    fixes || (kept > 0 ? "kept as written" : undefined),
  );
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
  routeHint = "",
): Promise<PublicGeneratorOutput | null> {
  const original = assemble(parts);
  if (original.rejected) {
    run.progress.set("review", "skipped");
    run.stats.stoppedAt = "assembly";
    return null;
  }
  const revisions = await checkAdventureConsistency(
    deps,
    run,
    `${briefing}\n\n${consistencyTask(parts, routeHint)}${lockNote}`,
    parts,
    established,
  );
  const { final, applied } = applySoundRevisions(
    parts,
    original,
    revisions,
    assemble,
  );
  recordApplied(run, revisions.length, applied);
  run.stats.remainingIssues = final.problems;
  return final.output;
}
