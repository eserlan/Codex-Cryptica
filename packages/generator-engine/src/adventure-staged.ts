/**
 * Staged Adventure Idea generation (#4135 + Phase 1 Graph-First Pipeline).
 *
 * Orchestrates Stages 1–4 in dependency order using `adventure-staged-prompts.ts`,
 * `adventure-staged-checks.ts`, `adventure-scale.ts`, and `adventure-scenario-graph.ts`:
 *
 * 1. Situation: coldOpen, title, throughline, initialSituation, primaryObjective,
 *    hiddenTruth, midpointTurn, and conditional assets (`[]` for non-asset premises).
 * 2. Cast & Graph: scale-matched keyLocations (with connectsTo, isEntry, gatedBy)
 *    and NPCs/factions (with operatesAt, opposes, agenda, tactic).
 * 3. Consequences & Crucible: threats, discoveries (foundAt/opens), escalationBeats,
 *    climaxSetPieces, complications, rewards, outcomes, hooks — verified against
 *    reachability, G \ {L} lock-before-key acyclicity, and Crucible redundancy.
 * 4. Consistency check: refines prose while keeping graph links locked.
 */

import {
  avoidNamesExcludingContext,
  extractProperNouns,
} from "./campaign-context";
import {
  type AdventureGeneratorOptions,
  type AdventurePrompt,
  type AdventureParseResult,
  parseAdventureResponseWithGraph,
  userSuppliedText,
} from "./public-adventure";
import { asArray, asRecord, asString } from "./llm-response-utils";
import {
  type AdventureParts,
  adventureVocabulary,
  applyConsistencyRevisions,
  consistencyTask,
  isConsistencyReviewReply,
  readConsistencyReview,
} from "./adventure-consistency";
import type { PublicGeneratorOutput } from "./public-generator-types";
import { type Rng, defaultRng } from "./random-utils";
import { StagedProgress, type StagedProgressStep } from "./staged-progress";
import {
  type CheckedDraft,
  type DraftCheck,
  askModel,
  readJsonObject,
  runCheckedStage,
  throwIfAborted,
} from "./staged-runtime";
import {
  resolveAdventurePrepMode,
  resolveAdventureScaleProfile,
} from "./adventure/adventure-scale";
import { buildScenarioGraphFromStages } from "./adventure/adventure-scenario-graph";
import { buildScenarioDocumentFromStages } from "./adventure/adventure-scenario-doc";
import { renderAdventureScenarioToOutput } from "./adventure/adventure-local-renderer";
import {
  type CastCounts,
  type ConsequenceCounts,
  castMessage,
  consequencesMessage,
  situationMessage,
} from "./adventure/adventure-staged-prompts";
import {
  assetsOf,
  checkCast,
  checkConsequences,
  checkSituation,
  distinctNames,
} from "./adventure/adventure-staged-checks";

export { sameName } from "./adventure-name";
export {
  checkSituation,
  checkCast,
  checkConsequences,
  type CastCounts,
  type ConsequenceCounts,
};

export type AdventureStageId = "situation" | "cast" | "consequences" | "review";

export interface AdventureStagedDeps {
  complete: (systemInstruction: string, userMessage: string) => Promise<string>;
  signal?: AbortSignal;
  rng?: Rng;
  /** Caller-supplied context (vault, naming, instructions) placed before every stage. */
  contextPrefix?: string;
  /** Live step list for the page, in the same shape as the other staged generators'. */
  onProgress?: (steps: StagedProgressStep[]) => void;
  /**
   * Called once when a run finishes or gives up (not on abort), so a dev build
   * can compare the staged route against the one-pass route.
   */
  onStats?: (stats: AdventureStagedStats) => void;
  /** Clock for `elapsedMs`; injectable for tests. */
  now?: () => number;
}

export interface AdventureStagedStats {
  /** "fell-back" means the caller ran the one-pass route instead. */
  outcome: "staged" | "fell-back";
  /** The step that gave up, when `outcome` is "fell-back". */
  stoppedAt?: AdventureStageId | "assembly";
  aiCalls: number;
  elapsedMs: number;
  repairedStages: AdventureStageId[];
  /** Problems the final document still has, from the one-pass checks. */
  remainingIssues: string[];
  /** What the final consistency check did; absent when it never ran. */
  consistency?: AdventureConsistencyStats;
}

export interface AdventureConsistencyStats {
  result: "revised" | "unchanged" | "kept-original" | "unavailable";
  flaggedChecks: number;
  appliedRevisions: number;
  droppedRevisions: number;
}

/** The counts a dev build logs for a run, never any generated text. */
export function adventureStatsLog(stats: AdventureStagedStats) {
  return {
    outcome: stats.outcome,
    stoppedAt: stats.stoppedAt,
    aiCalls: stats.aiCalls,
    elapsedMs: stats.elapsedMs,
    repairedStageCount: stats.repairedStages.length,
    remainingIssueCount: stats.remainingIssues.length,
    consistency: stats.consistency,
  };
}

export interface AdventureStagedResult {
  output: PublicGeneratorOutput;
  stats: AdventureStagedStats;
}

type Json = Record<string, unknown>;

const text = (v: unknown): string => asString(v).trim();

/** A consequence entry in the one-pass list format: "**Title**: text". */
function entryLines(v: unknown): string[] {
  return asArray(v)
    .map(asRecord)
    .map((e) => {
      const title = text(e.title).replace(/\*\*/g, "");
      const body = text(e.text);
      return title && body ? `**${title}**: ${body}` : title || body;
    })
    .filter(Boolean);
}

/** The three stages as one document in the one-pass response shape. */
export function assembleAdventure(
  situation: Json,
  cast: Json,
  consequences: Json,
): Json {
  return {
    title: text(situation.title),
    summary: text(situation.summary),
    throughline: text(situation.throughline),
    ...(text(situation.coldOpen) ? { coldOpen: text(situation.coldOpen) } : {}),
    initialSituation: text(situation.initialSituation),
    primaryObjective: text(situation.primaryObjective),
    ...(text(situation.hiddenTruth)
      ? { hiddenTruth: text(situation.hiddenTruth) }
      : {}),
    ...(text(situation.midpointTurn)
      ? { midpointTurn: text(situation.midpointTurn) }
      : {}),
    keyLocations: asArray(cast.keyLocations),
    npcs: asArray(cast.npcs),
    threats: entryLines(consequences.threats),
    discoveries: entryLines(consequences.discoveries),
    escalationBeats: asArray(consequences.escalationBeats),
    climaxSetPieces: asArray(consequences.climaxSetPieces),
    complications: entryLines(consequences.complications),
    rewards: entryLines(consequences.rewards),
    outcomes: entryLines(consequences.outcomes),
    hooks: entryLines(consequences.hooks),
  };
}

/** Every name a stage-3 entry may depend on. */
function establishedNames(
  situation: Json,
  cast: Json,
  options: AdventureGeneratorOptions,
): string[] {
  const named = (v: unknown) =>
    asArray(v)
      .map((x) => text(asRecord(x).name))
      .filter(Boolean);
  return distinctNames([
    ...named(cast.keyLocations),
    ...named(cast.npcs),
    ...assetsOf(situation).flatMap((a) => [a.name, a.place, a.heldBy]),
    ...extractProperNouns(userSuppliedText(options)),
  ]);
}

const PROGRESS_STEPS: ReadonlyArray<{ id: AdventureStageId; label: string }> = [
  { id: "situation", label: "Situation, objective and stakes" },
  { id: "cast", label: "Places, people and factions" },
  { id: "consequences", label: "Threats, clues and outcomes" },
  { id: "review", label: "Consistency check" },
];

interface RunState {
  stats: AdventureStagedStats;
  progress: StagedProgress<AdventureStageId>;
  system: string;
}

function runStage(
  deps: AdventureStagedDeps,
  run: RunState,
  id: AdventureStageId,
  system: string,
  message: string,
  check: (data: Json) => DraftCheck,
): Promise<CheckedDraft<Json> | null> {
  return runCheckedStage(
    deps.complete,
    run,
    { id, system, message, check },
    deps.signal,
  );
}

const clampRange = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, n));

/**
 * Run the staged route. Resolves `null` when a stage is unusable or the
 * assembled adventure is rejected, so the caller can run the one-pass route.
 */
export async function generateAdventureStaged(
  prompt: AdventurePrompt,
  options: AdventureGeneratorOptions,
  deps: AdventureStagedDeps,
): Promise<AdventureStagedResult | null> {
  const now = deps.now ?? Date.now;
  const started = now();
  const stats: AdventureStagedStats = {
    outcome: "fell-back",
    aiCalls: 0,
    elapsedMs: 0,
    repairedStages: [],
    remainingIssues: [],
  };
  const result = await runStaged(prompt, options, deps, stats);
  if (result) stats.outcome = "staged";
  stats.elapsedMs = now() - started;
  deps.onStats?.(stats);
  return result ? { output: result, stats } : null;
}

async function runStaged(
  prompt: AdventurePrompt,
  options: AdventureGeneratorOptions,
  deps: AdventureStagedDeps,
  stats: AdventureStagedStats,
): Promise<PublicGeneratorOutput | null> {
  const rng = deps.rng ?? defaultRng;
  const prefix = deps.contextPrefix ? `${deps.contextPrefix}\n\n` : "";
  const resolved = prompt.resolved;
  const scaleProfile = resolveAdventureScaleProfile(
    options.scale ?? resolved.scale,
  );
  const prepMode = resolveAdventurePrepMode(
    scaleProfile.label,
    options.prepMode,
  );
  const run: RunState = {
    stats,
    progress: new StagedProgress(PROGRESS_STEPS, deps.onProgress),
    system: prompt.systemInstruction,
  };
  const avoid = avoidNamesExcludingContext(
    options.avoidNames ?? [],
    userSuppliedText(options),
  );
  const stop = (at: AdventureStagedStats["stoppedAt"]) => {
    stats.stoppedAt = at;
    return null;
  };
  const system = prompt.systemInstruction;

  throwIfAborted(deps.signal);
  const situation = await runStage(
    deps,
    run,
    "situation",
    system,
    situationMessage(prompt, prefix, options, scaleProfile),
    (d) => checkSituation(d, options, avoid, scaleProfile),
  );
  if (!situation) return stop("situation");
  const contract = situation.data;

  const assets = assetsOf(contract);
  const counts: CastCounts = {
    locations: clampRange(
      Math.max(
        scaleProfile.keyLocations.target,
        distinctNames(assets.map((a) => a.place)).length,
      ),
      scaleProfile.keyLocations.min,
      scaleProfile.keyLocations.max,
    ),
    npcs: clampRange(
      scaleProfile.npcs.target,
      scaleProfile.npcs.min,
      scaleProfile.npcs.max,
    ),
  };
  const cast = await runStage(
    deps,
    run,
    "cast",
    system,
    castMessage(prompt, prefix, contract, counts, scaleProfile, prepMode),
    (d) => checkCast(d, contract, avoid, scaleProfile, prepMode),
  );
  if (!cast) return stop("cast");

  const established = establishedNames(contract, cast.data, options);
  const consequenceCounts: ConsequenceCounts = {
    threats: scaleProfile.threats.target,
    discoveries: scaleProfile.discoveries.target,
    complications: scaleProfile.complications.target,
    rewards: scaleProfile.rewards.target,
    outcomes: scaleProfile.outcomes.target,
    hooks: scaleProfile.hooks.target,
    escalationBeats: scaleProfile.escalationBeats.target,
    climaxSetPieces: scaleProfile.climaxSetPieces.target,
  };
  const consequences = await runStage(
    deps,
    run,
    "consequences",
    system,
    consequencesMessage(
      prompt,
      prefix,
      { ...contract, ...cast.data },
      consequenceCounts,
      scaleProfile,
      prepMode,
    ),
    (d) =>
      checkConsequences(
        d,
        established,
        () =>
          parseAdventureResponseWithGraph(
            JSON.stringify(assembleAdventure(contract, cast.data, d)),
            options,
            rng,
            resolved,
            buildScenarioGraphFromStages(contract, cast.data, d, scaleProfile),
          ).problems,
        scaleProfile,
        { situation: contract, cast: cast.data },
      ),
  );
  if (!consequences) return stop("consequences");

  return finishAdventure(
    deps,
    run,
    {
      situation: contract,
      cast: cast.data,
      consequences: consequences.data,
    },
    (parts) => {
      const graph = buildScenarioGraphFromStages(
        parts.situation,
        parts.cast,
        parts.consequences,
        scaleProfile,
      );
      const parsed = parseAdventureResponseWithGraph(
        JSON.stringify(
          assembleAdventure(parts.situation, parts.cast, parts.consequences),
        ),
        options,
        rng,
        resolved,
        graph,
      );
      if (!parsed.rejected) {
        const doc = buildScenarioDocumentFromStages({
          situation: parts.situation,
          cast: parts.cast,
          consequences: parts.consequences,
          options,
          graph,
          scaleProfile,
        });
        const rendered = renderAdventureScenarioToOutput(doc);
        parsed.output =
          prepMode === "horizon"
            ? rendered
            : {
                ...parsed.output,
                adventureGraph: doc.graph,
                adventureScenario: doc,
              };
      }
      return parsed;
    },
    `${prefix}${prompt.briefing}`,
    established,
  );
}

async function finishAdventure(
  deps: AdventureStagedDeps,
  run: RunState,
  parts: AdventureParts,
  assemble: (parts: AdventureParts) => AdventureParseResult,
  briefing: string,
  established: string[],
): Promise<PublicGeneratorOutput | null> {
  let final = assemble(parts);
  if (final.rejected) {
    run.progress.set("review", "skipped");
    run.stats.stoppedAt = "assembly";
    return null;
  }
  const revised = await checkConsistency(
    deps,
    run,
    `${briefing}\n\n${consistencyTask(parts)}`,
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

async function checkConsistency(
  deps: AdventureStagedDeps,
  run: RunState,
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
