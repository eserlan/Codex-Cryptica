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

import { endingsBlock } from "./adventure/adventure-endings";
import {
  finaleCompanyLine,
  leftBehindProblems,
} from "./adventure/adventure-finale-company";
import {
  farHelpHint,
  farHelpLine,
  farHelpProblems,
} from "./adventure/adventure-finale-far-help";
import { fundingLine, fundingProblems } from "./adventure/adventure-funding";
import {
  retoldTurnLine,
  withRetoldTurn,
} from "./adventure/adventure-midpoint-retold";
import { withFinaleReason } from "./adventure/adventure-finale-reason";
import {
  avoidNamesExcludingContext,
  extractProperNouns,
} from "./campaign-context";
import {
  type AdventureGeneratorOptions,
  type AdventurePrompt,
  parseAdventureResponseWithGraph,
  userSuppliedText,
} from "./public-adventure";
import { asArray, asRecord, asString } from "./llm-response-utils";
import type { PublicGeneratorOutput } from "./public-generator-types";
import { type Rng, defaultRng } from "./random-utils";
import {
  FIXING_DETAIL,
  StagedProgress,
  type StagedProgressStep,
} from "./staged-progress";
import {
  type CheckedDraft,
  type DraftCheck,
  runCheckedStage,
  throwIfAborted,
} from "./staged-runtime";
import {
  type StagedRunState,
  finishStagedAdventure,
} from "./adventure/adventure-staged-review";
import {
  type AdventureScaleProfile,
  resolveAdventurePrepMode,
  resolveAdventureScaleProfile,
} from "./adventure/adventure-scale";
import {
  type StageStructure,
  buildScenarioGraphFromStages,
} from "./adventure/adventure-scenario-graph";
import {
  type StageModelSettings,
  type StructureOutcome,
  runStructureStage,
} from "./adventure/adventure-structure-stage";
import {
  finaleDecidersLine,
  unseenDeciderHint,
  unseenDeciderProblems,
  withBargainerOnTheWay,
  withDeciderDirections,
  withEarlyBargainer,
} from "./adventure/adventure-key-people";
import { misplacedPeopleProblems } from "./adventure/adventure-cast-whereabouts";
import {
  actPeopleLine,
  actPlaceHint,
  actPlaceNames,
  actPlaceProblems,
  actPlacesLine,
  castActsLine,
  midpointFact,
  withActPlaces,
} from "./adventure/adventure-act-places";
import {
  skippablePlacesLine,
  skippedBeatProblems,
} from "./adventure/adventure-skippable-places";
import {
  skippedNeedHint,
  skippedNeedLine,
  skippedNeedProblems,
} from "./adventure/adventure-skipped-need";
import {
  routeAndClockBlock,
  routeClaimHint,
  stage3RouteClaimProblems,
} from "./adventure/adventure-route-claims";
import {
  deliveryOf,
  earlyDeliveryProblems,
} from "./adventure/adventure-delivery";
import {
  withoutStatusLabels,
  withoutTrailingMetaTurnClauses,
} from "./adventure/adventure-status-labels";
import { storyFactsBlock } from "./adventure/adventure-story-facts";
import {
  applyStructureToCast,
  applyStructureToConsequences,
  buildClockSpec,
  buildRouteSummary,
  castStructureBlock,
  nameOf,
  checkCastSlots,
  checkConsequenceSlots,
  consequencesStructureBlock,
  clockLine,
  namesBySlot,
  routesLine,
  slotNames,
  structureOf,
  unfilledSlots,
} from "./adventure/adventure-structure-slots";
import type { AdventurePlan } from "./adventure/adventure-plan";
import type { AdventurePrepMode } from "./adventure/adventure-scenario-types";
import {
  type PlanNames,
  applyPlanToCast,
  assetNames,
  castPeopleBlock,
  checkCastPeople,
  plannedNames,
} from "./adventure/adventure-plan-cast";
import {
  doubledPeopleProblems,
  leftOutPlaceProblems,
  withFixedPlaces,
  withoutExtraPeople,
} from "./adventure/adventure-cast-fit";
import { mergeDuplicateCastEntries } from "./adventure/adventure-cast-repair";
import {
  castRepeatProblems,
  withoutCopiedDilemmas,
} from "./adventure/adventure-cast-repeats";
import { type Skeleton, locationNodes } from "./adventure/adventure-skeleton";
import {
  type SkeletonScore,
  skeletonScore,
} from "./adventure/adventure-skeleton-score";
import { npcHolderName } from "./adventure/adventure-staged-route-hints";
import { buildScenarioDocumentFromStages } from "./adventure/adventure-scenario-doc";
import { renderAdventureScenarioToOutput } from "./adventure/adventure-scenario-renderer";
import { adventureCoverFields } from "./adventure/adventure-cover";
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
  fixedNames,
  missingHolderProblems,
  normalizeAssetHolders,
  withCastHolders,
} from "./adventure/adventure-staged-checks";

export { sameName } from "./adventure-name";
export {
  checkSituation,
  checkCast,
  checkConsequences,
  type CastCounts,
  type ConsequenceCounts,
};

export type AdventureStageId =
  | "situation"
  | "structure"
  | "cast"
  | "consequences"
  | "review";

export interface AdventureStagedDeps {
  /**
   * Ask the model. `settings` is passed only for the structure call, so a
   * caller can pick its model and reasoning effort; the writing stages use
   * the proxy defaults.
   */
  complete: (
    systemInstruction: string,
    userMessage: string,
    settings?: StageModelSettings,
  ) => Promise<string>;
  /** Model settings for the structure call only. Defaults to `STRUCTURE_STAGE_MODEL`. */
  structureModel?: StageModelSettings;
  /** The structure stage; injectable for tests. Defaults to `runStructureStage`. */
  structureStage?: typeof runStructureStage;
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
  /**
   * What the last draft of the step that gave up still got wrong; for
   * evaluations. Kept out of `adventureStatsLog`, which logs no text.
   */
  stopProblems?: string[];
  aiCalls: number;
  elapsedMs: number;
  repairedStages: AdventureStageId[];
  /** Problems the final document still has, from the one-pass checks. */
  remainingIssues: string[];
  /** What the structure stage produced; absent when the run stopped before it. */
  structure?: AdventureStructureStats;
  /** What the final consistency check did; absent when it never ran. */
  consistency?: AdventureConsistencyStats;
}

export interface AdventureStructureStats {
  /** "built" means no reply could be used, so the plan keeps its code wording. */
  source: StructureOutcome["source"];
  shape: string;
  /** The first structure reply picked a plan and gave all its wording. */
  validBeforeRepair: boolean;
  retried: boolean;
  /** The conclusions and objective were written for this premise by the model. */
  premiseText: boolean;
  /** True when the reply stated a clock that could not be fitted, so the code-built clock was kept. */
  clockNotFitted?: boolean;
  /** How much room the final skeleton gives the party; for evaluations. */
  score: SkeletonScore;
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
    structure: stats.structure && {
      source: stats.structure.source,
      shape: stats.structure.shape,
    },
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
  routes = "",
  clock = "",
): Json {
  return {
    title: text(situation.title),
    summary: text(situation.summary),
    throughline: text(situation.throughline),
    ...(text(situation.coldOpen) ? { coldOpen: text(situation.coldOpen) } : {}),
    initialSituation: text(situation.initialSituation),
    primaryObjective: text(situation.primaryObjective),
    ...(routes ? { routes } : {}),
    ...(clock ? { clock } : {}),
    ...(text(situation.hiddenTruth)
      ? { hiddenTruth: text(situation.hiddenTruth) }
      : {}),
    ...(text(situation.villainMotive)
      ? { villainMotive: text(situation.villainMotive) }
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
    ...assetsOf(situation).flatMap((a) => [a.name, a.place]),
    // As the situation wrote them: a machine is no npc, but a threat can name it.
    ...asArray(situation.assets).map((a) =>
      npcHolderName(text(asRecord(a).heldBy)),
    ),
    ...extractProperNouns(userSuppliedText(options)),
  ]);
}

const PROGRESS_STEPS: ReadonlyArray<{ id: AdventureStageId; label: string }> = [
  { id: "situation", label: "Situation, objective and stakes" },
  { id: "structure", label: "Places, routes and clues" },
  { id: "cast", label: "Places, people and factions" },
  { id: "consequences", label: "Threats, clues and outcomes" },
  { id: "review", label: "Consistency check" },
];

async function runStage(
  deps: AdventureStagedDeps,
  run: StagedRunState,
  id: AdventureStageId,
  system: string,
  message: string,
  check: (data: Json) => DraftCheck,
  repair?: (data: Json) => Json,
): Promise<CheckedDraft<Json> | null> {
  // The last draft's hard problems, recorded when the stage gives up.
  let last: string[] = ["no reply could be read"];
  const outcome = await runCheckedStage(
    deps.complete,
    run,
    {
      id,
      system,
      message,
      check: (data) => {
        const found = check(data);
        last = found.hard;
        return found;
      },
      repair,
    },
    deps.signal,
  );
  if (!outcome) run.stats.stopProblems = last;
  return outcome;
}

/** Told to the consistency review: the skeleton is not up for revision. */
const STRUCTURE_LOCK_NOTE = `

The structure is locked: which places exist, how they link, what each link costs, which people hold which clues, and where the climax happens. Do not revise any of that; fix only wording and contradictions inside the text.`;

/** The locked facts the text must agree with; a section that breaks one fails "continuity". */
const structureNote = (facts: string, routes: string, clock: string): string =>
  `${STRUCTURE_LOCK_NOTE} Under "continuity", also fail any section that contradicts these facts, and reword it to fit. The travel times are fixed too: if a description puts two places too close together for the time between them, such as a two-hour trip across one small town or a vault under a shrine that is days away, reword it to say what makes the way slow, without stating a time:\n${facts}${[routes && `- Routes: ${routes}`, clock && `- Clock: ${clock}`].filter(Boolean).join("\n")}`;

const clampRange = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, n));

interface StructureInput {
  prompt: AdventurePrompt;
  prefix: string;
  situation: Json;
  profile: AdventureScaleProfile;
  /** Places the situation's assets are at; a filled plan has at least this many. */
  assetPlaces: number;
  rng: Rng;
}

interface CastInput {
  prompt: AdventurePrompt;
  prefix: string;
  contract: Json;
  profile: AdventureScaleProfile;
  prepMode: AdventurePrepMode;
  avoid: string[];
  /** What the user wrote; names in it are never reported. */
  userText: string;
  skeleton: Skeleton;
  plan: AdventurePlan | undefined;
}

/**
 * The cast stage: one place per slot, and one person per plan slot when
 * there is a plan. Null when the stage is unusable or a place slot is unnamed.
 */
async function runCast(
  deps: AdventureStagedDeps,
  run: StagedRunState,
  input: CastInput,
): Promise<Json | null> {
  const { prompt, prefix, contract, profile, prepMode, avoid, skeleton } =
    input;
  const { plan } = input;
  // Where the situation's items are and who holds them, given to slots.
  const names = plan ? assetNames(plan, assetsOf(contract)) : undefined;
  const counts: CastCounts = {
    locations: locationNodes(skeleton).length,
    // A plan fixes its people; otherwise the scale's target.
    npcs:
      plan?.npcs.length ??
      clampRange(
        Math.max(
          profile.npcs.target,
          skeleton.nodes.length - locationNodes(skeleton).length,
        ),
        profile.npcs.min,
        profile.npcs.max,
      ),
  };
  const trimmed = (reply: Json) =>
    plan ? withoutExtraPeople(reply, plan, profile.npcs.max) : reply;
  const cast = await runStage(
    deps,
    run,
    "cast",
    run.system,
    castMessage(
      prompt,
      prefix,
      contract,
      counts,
      profile,
      prepMode,
      castStructureBlock(skeleton) +
        castActsLine(skeleton, profile.escalationBeats.target) +
        (plan
          ? castPeopleBlock(
              plan,
              names,
              asString(contract.villain).trim().length > 0,
            )
          : "") +
        fundingLine(contract) +
        endingsBlock(contract),
    ),
    (reply) => {
      const raw = trimmed(reply);
      const d = withPlanPeople(raw, plan, names, profile);
      const found = checkCast(
        applyStructureToCast(d, skeleton),
        plan ? withCastHolders(contract, d) : contract,
        avoid,
        profile,
        prepMode,
        input.userText,
      );
      return {
        hard: found.hard,
        soft: [
          ...found.soft,
          ...checkCastSlots(d, skeleton),
          ...castRepeatProblems(d),
          ...fundingProblems(contract, d),
          ...misplacedPeopleProblems(
            applyStructureToCast(d, skeleton),
            asString(contract.coldOpen),
          ),
          ...(plan
            ? [
                ...checkCastPeople(raw, plan),
                // An untrimmed cast has these reported by the line above.
                ...(raw === reply ? [] : doubledPeopleProblems(reply, plan)),
                ...leftOutPlaceProblems(raw, names?.places ?? new Map()),
                ...missingHolderProblems(contract, d),
              ]
            : []),
        ],
      };
    },
    (reply) =>
      mergeDuplicateCastEntries(trimmed(reply), contract, skeleton, plan),
  );
  if (!cast) return null;
  // A slot with no name cannot carry the structure; use the one-pass route.
  if (unfilledSlots(cast.data, skeleton).length > 0) return null;
  return applyStructureToCast(
    withoutCopiedDilemmas(
      withPlanPeople(trimmed(cast.data), plan, names, profile),
    ),
    skeleton,
  );
}

/**
 * The cast with the plan's people placed and opposed, and the names of its
 * places, villain and key people on their slots, when there is a plan. An
 * item's holder is not: their slot is a guess, and may be written as someone
 * else (#6240).
 */
function withPlanPeople(
  cast: Json,
  plan: AdventurePlan | undefined,
  names: PlanNames | undefined,
  profile: AdventureScaleProfile,
): Json {
  if (!plan || !names) return cast;
  const placed = withFixedPlaces(cast, names.places);
  return applyPlanToCast(
    placed,
    plan,
    slotNames(placed),
    plannedNames(plan),
    profile.id === "one-shot" ? 2 : 3,
  );
}

/** The structure stage: code builds the plan, the model words it; record what happened. */
async function runStructure(
  deps: AdventureStagedDeps,
  run: StagedRunState,
  input: StructureInput,
): Promise<StructureOutcome> {
  const { stats, progress } = run;
  const outcome = await (deps.structureStage ?? runStructureStage)({
    complete: deps.complete,
    system: input.prompt.systemInstruction,
    briefing: input.prompt.briefing,
    contextPrefix: input.prefix,
    situation: input.situation,
    profile: input.profile,
    rng: input.rng,
    settings: deps.structureModel,
    minPlaces: input.assetPlaces,
    signal: deps.signal,
    onCall: (attempt) => {
      stats.aiCalls++;
      progress.set(
        "structure",
        "active",
        attempt > 0 ? FIXING_DETAIL : undefined,
      );
    },
  });
  stats.structure = {
    source: outcome.source,
    shape: outcome.skeleton.shape,
    validBeforeRepair: outcome.validBeforeRepair,
    retried: outcome.retried,
    premiseText: outcome.premiseText,
    ...(outcome.clockNotFitted ? { clockNotFitted: true } : {}),
    score: skeletonScore(outcome.skeleton),
  };
  if (outcome.retried) stats.repairedStages.push("structure");
  progress.set("structure", "done");
  return outcome;
}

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

/** How many places the situation names: its items' and where one is delivered. */
const placesNeeded = (situation: Json): number =>
  distinctNames([
    ...assetsOf(situation).map((a) => a.place),
    deliveryOf(situation)?.to ?? "",
  ]).length;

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
  const run: StagedRunState = {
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
  const stated = withEarlyBargainer(normalizeAssetHolders(situation.data));

  const assetPlaces = placesNeeded(stated);
  // Structure before prose: places, links, clues and climax are fixed here.
  const structured = await runStructure(deps, run, {
    prompt,
    prefix,
    situation: stated,
    profile: scaleProfile,
    assetPlaces,
    rng,
  });
  const { skeleton } = structured;
  const plan = withBargainerOnTheWay(
    structured.plan,
    scaleProfile.escalationBeats.target,
  );

  const castData = await runCast(deps, run, {
    prompt,
    prefix,
    contract: stated,
    profile: scaleProfile,
    prepMode,
    avoid,
    userText: userSuppliedText(options),
    skeleton,
    plan,
  });
  if (!castData) return stop("cast");
  const names = slotNames(castData);
  const finalePlace = nameOf(names, skeleton.climax.at);
  const contract = withFinaleReason(
    withCastHolders(stated, castData),
    skeleton,
    finalePlace,
  );
  const structure: StageStructure = structureOf(skeleton, names);
  const routes = routesLine(skeleton, names);
  const clock = clockLine(skeleton, names, asString(contract.midpointTurn));
  const facts =
    endingsBlock(contract) +
    (plan
      ? storyFactsBlock(
          plan,
          names,
          namesBySlot(castData.npcs),
          midpointFact(skeleton, names, scaleProfile.escalationBeats.target),
        )
      : "");

  const established = establishedNames(situation.data, castData, options);
  const conclusions = skeleton.conclusions.length;
  const consequenceCounts: ConsequenceCounts = {
    threats: scaleProfile.threats.target,
    discoveries: conclusions,
    complications: scaleProfile.complications.target,
    rewards: scaleProfile.rewards.target,
    outcomes: scaleProfile.outcomes.target,
    hooks: scaleProfile.hooks.target,
    escalationBeats: scaleProfile.escalationBeats.target,
    climaxSetPieces: scaleProfile.climaxSetPieces.target,
  };
  // One discovery per conclusion, so the list length is the skeleton's.
  const consequenceProfile = {
    ...scaleProfile,
    discoveries: { target: conclusions, min: conclusions, max: conclusions },
  };
  const actPlaces = actPlaceNames(
    skeleton,
    names,
    scaleProfile.escalationBeats.target,
  );
  const withStructure = (d: Json) =>
    withActPlaces(
      applyStructureToConsequences(d, skeleton, names),
      actPlaces,
      names,
    );
  const retoldTurn = retoldTurnLine(
    skeleton,
    names,
    scaleProfile.escalationBeats.target,
  );
  const consequences = await runStage(
    deps,
    run,
    "consequences",
    system,
    consequencesMessage(
      prompt,
      prefix,
      { ...contract, ...castData },
      consequenceCounts,
      scaleProfile,
      prepMode,
      consequencesStructureBlock(skeleton, names) +
        routeAndClockBlock(routes, clock) +
        skippablePlacesLine(skeleton, names) +
        skippedNeedLine(skeleton, names) +
        actPlacesLine(actPlaces) +
        actPeopleLine(castData, actPlaces) +
        finaleDecidersLine(contract, plan, finalePlace) +
        finaleCompanyLine(plan, finalePlace) +
        farHelpLine(castData, actPlaces) +
        retoldTurn +
        facts,
      retoldTurn !== "",
    ),
    (d) => {
      const fixed = withStructure(d);
      const found = checkConsequences(
        fixed,
        established,
        () =>
          parseAdventureResponseWithGraph(
            JSON.stringify(assembleAdventure(contract, castData, fixed)),
            options,
            rng,
            resolved,
            buildScenarioGraphFromStages(
              contract,
              castData,
              fixed,
              scaleProfile,
              structure,
            ),
            fixedNames(contract),
          ).problems,
        consequenceProfile,
        { situation: contract, cast: castData, structure },
      );
      return {
        hard: found.hard,
        soft: [
          ...found.soft,
          ...checkConsequenceSlots(d, skeleton, names),
          ...skippedBeatProblems(fixed, skeleton, names),
          ...skippedNeedProblems(fixed, skeleton, names),
          ...stage3RouteClaimProblems(d, skeleton, names),
          ...actPlaceProblems(fixed, actPlaces, names),
          ...earlyDeliveryProblems(fixed, plan?.delivery, skeleton, names),
          ...unseenDeciderProblems(contract, d, castData, finalePlace, plan),
          ...leftBehindProblems(fixed, plan, finalePlace),
          ...farHelpProblems(fixed, castData, actPlaces),
        ],
      };
    },
  );
  if (!consequences) return stop("consequences");
  const withDirections = (d: Json) =>
    withDeciderDirections(contract, d, castData, finalePlace, plan);
  const { midpointTurn: retold, ...consequenceData } = withDirections(
    withStructure(consequences.data),
  );

  return finishStagedAdventure(
    deps,
    run,
    {
      situation: withRetoldTurn(
        contract,
        { midpointTurn: retold },
        skeleton,
        names,
        scaleProfile.escalationBeats.target,
      ),
      cast: castData,
      consequences: consequenceData,
    },
    (draft) => {
      const parts = {
        situation: withoutStatusLabels(draft.situation, contract),
        cast: withoutTrailingMetaTurnClauses(
          withoutStatusLabels(draft.cast, contract),
        ),
        // Again here, because the final check may reword a scene's place, or
        // the way to the ending, away.
        consequences: withoutTrailingMetaTurnClauses(
          withDirections(
            withActPlaces(
              withoutStatusLabels(draft.consequences, contract),
              actPlaces,
              names,
            ),
          ),
        ),
      };
      const graph = buildScenarioGraphFromStages(
        parts.situation,
        parts.cast,
        parts.consequences,
        scaleProfile,
        structure,
      );
      const parsed = parseAdventureResponseWithGraph(
        JSON.stringify(
          assembleAdventure(
            parts.situation,
            parts.cast,
            parts.consequences,
            routes,
            clock,
          ),
        ),
        options,
        rng,
        resolved,
        graph,
        fixedNames(contract),
      );
      if (!parsed.rejected) {
        const doc = buildScenarioDocumentFromStages({
          situation: parts.situation,
          cast: parts.cast,
          consequences: parts.consequences,
          options: {
            ...options,
            genre: options.genre || resolved.genre,
            archetype: options.archetype || resolved.archetype,
          },
          graph,
          scaleProfile,
          routes,
          clock,
          clockSpec: buildClockSpec(
            skeleton,
            names,
            asString(parts.situation.midpointTurn),
          ),
          routeSummary: buildRouteSummary(skeleton, names),
        });
        const rendered = renderAdventureScenarioToOutput(doc);
        parsed.output = {
          ...rendered,
          ...adventureCoverFields(parts.cast, parts.consequences, established),
        };
      }
      return parsed;
    },
    `${prefix}${prompt.briefing}`,
    established,
    structureNote(facts, routes, clock),
    routeClaimHint(
      { situation: contract, consequences: consequenceData },
      skeleton,
      names,
    ) +
      actPlaceHint(consequenceData, actPlaces, names) +
      skippedNeedHint(consequenceData, skeleton, names) +
      farHelpHint(consequenceData, castData, actPlaces) +
      unseenDeciderHint(contract, consequenceData, castData, finalePlace, plan),
  );
}
