import { mergeProvisionalFacts } from "./provisional-facts";
import { mergeCausalCommitments } from "./causal-commitments";
import { applyCustodyUpdates } from "./item-custody";
import { reconcileSessionScenarioPressures } from "./scenario-pressure";
import { systemIdGenerator } from "@codex/runtime";
import {
  classifyHiddenLeakageFinding,
  constrainHiddenSecretVisibility,
  detectHiddenLeakage,
  detectPackageLeakage,
  ensureScenarioSecrets,
  scenarioEventSecretId,
} from "./hidden-state";
import { withoutRepeatedPrivateNotes } from "./proposed-hidden-sources";
import { applyScenarioTimePressures, applyTimeAdvance } from "./world-time";
import { applyClockAdvance } from "./scenario-clock";
import {
  MAX_DURABLE_STATE_CHARS,
  parseTurnProposal,
  validateDurableStateBudget,
} from "./schemas";
import { updateEmergentThreadsOnTurn } from "./emergent-threads";
import {
  reconcileThreadOutcomes,
  validResolvedScenarioIdsForTurn,
} from "./thread-outcomes";
import { allocateId, existingIds, type IdFactory } from "./reducer-ids";
import { recordEsserDeclarations } from "./esser-adjudication";
import { error, updatedSession } from "./reducer-result";
import { preserveSourceAdventureSchemaVersion } from "./session-reader";
import {
  hasImmutableScenarioRewrite,
  applySecretReveals,
} from "./scenario-secrets";
import {
  markRevealedScenarios,
  applyScenarioElaborations,
} from "./scenario-turns";
import {
  applyPackageActorEvents,
  applyPackageProgressEvents,
  nullMap,
  planSceneProgress,
  type PackageProgressIndex,
} from "./package-progress";
import { validateReachedEndingId } from "./package-endings";
import { applyPlaces } from "./places";
import { syncPersonFromFact } from "./people";
import { resolvePersonIdForFact } from "./npc-presence";
import { normalizePlaceName } from "./place-names";
import { materializeTurnState, type MaterializedTurnState } from "./turn-state";
import {
  classifyTurnProgress,
  resolvePriorProgressionState,
} from "./turn-progression";
import { classifyActionResolution } from "./action-resolution";
import type {
  ActorEventProposal,
  AdventureSession,
  AdventureTurnProposal,
  AdventureValidationError,
  CommitMetadata,
  CommittedAdventureTurn,
  GenerationMetadata,
  PackageEventProposal,
  PackageProgress,
  Result,
  ScenarioItem,
  WorldTimeState,
} from "./types";

function completedTurnInputError(
  session: AdventureSession,
  inputId: string,
): ReturnType<typeof error> | null {
  if (session.status !== "active" || session.pendingRoll) {
    return error(
      "invalid-transition",
      "The session is not ready for a completed turn.",
    );
  }
  if (!inputId || session.turns.some((turn) => turn.inputId === inputId)) {
    return error("duplicate-input", "This action was already processed.");
  }
  return null;
}

function completedTurnProposalError(
  session: AdventureSession,
  proposal: Extract<AdventureTurnProposal, { kind: "complete" }>,
  meta: CommitMetadata,
): ReturnType<typeof error> | null {
  if (hasImmutableScenarioRewrite(session, proposal)) {
    return error("conflicting-patch", "Scenario baseline truth is immutable.");
  }
  const leakage =
    detectPackageLeakage(proposal, meta, session)[0] ??
    detectHiddenLeakage(session, proposal)[0];
  if (leakage) {
    return error(
      "hidden-leakage",
      "The response contains unrevealed GM information.",
      classifyHiddenLeakageFinding(leakage),
    );
  }
  return null;
}

/**
 * The clock after the turn's time advance. An advance the clock cannot take
 * (an unknown background thread, too long a step) leaves the clock alone and is
 * recorded in `dropped`; the turn stands.
 */
function resolveClock(
  session: AdventureSession,
  proposal: Extract<AdventureTurnProposal, { kind: "complete" }>,
  turnId: string,
  dropped: string[],
) {
  const requested = applyTimeAdvance(session, proposal.timeAdvance, turnId);
  if (requested.ok)
    return {
      time: requested,
      timeAdvance: proposal.timeAdvance,
      applied: true,
    };
  dropped.push(`timeAdvance: ${requested.reason}`);
  return {
    time: { ok: true as const, value: session.worldTime },
    timeAdvance: undefined,
    applied: false,
  };
}

function resolveEventClock(
  candidate: AdventureSession,
  session: AdventureSession,
  proposal: Extract<AdventureTurnProposal, { kind: "complete" }>,
  turnId: string,
  dropped: string[],
) {
  const requested = applyClockAdvance(session, proposal.clockAdvance, turnId);
  if (requested.ok) {
    if (proposal.clockAdvance && requested.value) {
      candidate.eventClock = requested.value;
    }
    return proposal.clockAdvance;
  }
  dropped.push(`clockAdvance: ${requested.reason}`);
  return undefined;
}

function packageIndexFromMeta(
  meta: CommitMetadata,
): PackageProgressIndex | undefined {
  if (!meta.packageRecordKinds) return undefined;
  return {
    packageSceneIds: [...(meta.packageSceneIds ?? [])],
    packageRecordKinds: nullMap(Object.entries(meta.packageRecordKinds)),
    packageSceneBranches: nullMap(
      Object.entries(meta.packageSceneBranches ?? {}).map(
        ([id, targets]) => [id, [...targets]] as const,
      ),
    ),
    packageActorIds: [...(meta.packageActorIds ?? [])],
  };
}

/** A reported scene ID counts only when the session's package has that scene. */
function validSceneMove(
  candidate: AdventureSession,
  proposal: Extract<AdventureTurnProposal, { kind: "complete" }>,
  meta: CommitMetadata,
  dropped: string[],
): string | undefined {
  const sceneId = proposal.visiblePatch.packageSceneId;
  if (sceneId === undefined) return undefined;
  if (candidate.sourcePackage && meta.packageSceneIds?.includes(sceneId)) {
    return sceneId;
  }
  dropped.push(`packageSceneId: unknown scene ${sceneId.slice(0, 80)}`);
  return undefined;
}

/** Moves the scene and writes the scene-move events, then the proposed ones, in one pass. */
function applyLedgerProgress(
  before: PackageProgress,
  index: PackageProgressIndex,
  moveTo: string | undefined,
  proposed: readonly PackageEventProposal[],
  meta: CommitMetadata,
  dropped: string[],
): PackageProgress {
  const inputs = [...planSceneProgress(before, index, moveTo), ...proposed];
  const result = inputs.length
    ? applyPackageProgressEvents(before, inputs, { turnId: meta.turnId, index })
    : { progress: before, dropped: [] };
  dropped.push(...result.dropped);
  return { ...result.progress, sceneId: moveTo ?? before.sceneId };
}

function applyActorProgress(
  progress: PackageProgress,
  proposedActors: readonly ActorEventProposal[],
  index: PackageProgressIndex,
  meta: CommitMetadata,
  dropped: string[],
): PackageProgress {
  if (proposedActors.length === 0) return progress;
  const actorResult = applyPackageActorEvents(progress, proposedActors, {
    turnId: meta.turnId,
    index,
  });
  dropped.push(...actorResult.dropped);
  return actorResult.progress;
}

function dropMissingPackageProposals(
  proposed: readonly PackageEventProposal[],
  proposedActors: readonly ActorEventProposal[],
  dropped: string[],
): void {
  for (const event of proposed) {
    dropped.push(`packageEvents: no package ${event.recordId.slice(0, 80)}`);
  }
  for (const event of proposedActors) {
    dropped.push(`actorEvents: no package ${event.actorId.slice(0, 80)}`);
  }
}

function applyReachedEnding(
  candidate: AdventureSession,
  proposal: Extract<AdventureTurnProposal, { kind: "complete" }>,
  meta: CommitMetadata,
  dropped: string[],
): string | undefined {
  const reachedEndingId = validateReachedEndingId(
    candidate,
    proposal,
    meta,
    dropped,
  );
  if (!reachedEndingId || !candidate.packageProgress) return reachedEndingId;
  const existingEndings = candidate.packageProgress.reachedEndingIds ?? [];
  if (!existingEndings.includes(reachedEndingId)) {
    candidate.packageProgress.reachedEndingIds = [
      ...existingEndings,
      reachedEndingId,
    ].slice(-32);
  }
  return reachedEndingId;
}

function resolvePackageProgress(
  candidate: AdventureSession,
  proposal: Extract<AdventureTurnProposal, { kind: "complete" }>,
  meta: CommitMetadata,
  dropped: string[],
): boolean {
  const moveTo = validSceneMove(candidate, proposal, meta, dropped);
  const before = candidate.packageProgress;
  const packageSceneMoved = moveTo !== undefined && moveTo !== before?.sceneId;
  const index = packageIndexFromMeta(meta);
  const proposed = proposal.packageEvents ?? [];
  const proposedActors = proposal.actorEvents ?? [];
  if (before && candidate.sourcePackage && index) {
    const nextProgress = applyLedgerProgress(
      before,
      index,
      moveTo,
      proposed,
      meta,
      dropped,
    );
    candidate.packageProgress = applyActorProgress(
      nextProgress,
      proposedActors,
      index,
      meta,
      dropped,
    );
    if (before.reachedEndingIds?.length) {
      candidate.packageProgress.reachedEndingIds = [...before.reachedEndingIds];
    }
    return packageSceneMoved;
  }
  dropMissingPackageProposals(proposed, proposedActors, dropped);
  if (moveTo !== undefined) {
    candidate.packageProgress = { ...before, sceneId: moveTo };
  }
  return packageSceneMoved;
}

const MAX_DROPPED_REASONS = 24;

function boundDroppedReasons(dropped: readonly string[]): string[] {
  const packageEventDrops = dropped.filter((reason) =>
    reason.startsWith("packageEvents:"),
  );
  const otherDrops = dropped.filter(
    (reason) => !reason.startsWith("packageEvents:"),
  );
  const boundedPackageEventDrops =
    packageEventDrops.length > MAX_DROPPED_REASONS
      ? [
          ...packageEventDrops.slice(0, MAX_DROPPED_REASONS - 1),
          `packageEvents: +${packageEventDrops.length - (MAX_DROPPED_REASONS - 1)} more dropped`,
        ]
      : packageEventDrops;
  const remainingSlots = Math.max(
    0,
    MAX_DROPPED_REASONS - boundedPackageEventDrops.length,
  );
  return [...otherDrops.slice(0, remainingSlots), ...boundedPackageEventDrops];
}

function recordTurnEsser(
  candidate: AdventureSession,
  proposal: Extract<AdventureTurnProposal, { kind: "complete" }>,
  meta: CommitMetadata,
  now: string,
) {
  if (!meta.esserEnabled) return undefined;
  const recorded = recordEsserDeclarations(candidate, proposal.esserStrikes, {
    turnId: meta.turnId,
    now,
    strikeRisk: Boolean(meta.esserStrikeRisk),
  });
  return recorded
    ? undefined
    : error(
        "invalid-transition",
        "Confirm or dismiss some Strike changes before the story continues.",
      );
}

export function applyCompletedTurn(
  sessionInput: AdventureSession,
  proposalInput: AdventureTurnProposal,
  meta: CommitMetadata,
  now = meta.now,
  createId: IdFactory = () => systemIdGenerator.uuid(),
): Result<AdventureSession, AdventureValidationError[]> {
  // Scenario GM text must be registered so it can be guarded and revealed.
  const session = ensureScenarioSecrets(sessionInput);
  const inputError = completedTurnInputError(session, meta.inputId);
  if (inputError) return inputError;
  const parsedProposal = parseTurnProposal(proposalInput);
  if (parsedProposal.kind !== "complete") {
    return error(
      "invalid-schema",
      "A completed turn requires a complete proposal.",
    );
  }
  const { proposal, dropped: repeatedNotes } = withoutRepeatedPrivateNotes(
    constrainHiddenSecretVisibility(session, parsedProposal),
  );
  const proposalError = completedTurnProposalError(session, proposal, meta);
  if (proposalError) return proposalError;
  const materialized = materializeTurnState(
    session,
    proposal,
    meta.turnId,
    createId,
    meta,
  );
  if ("error" in materialized) return materialized.error;
  const candidate = structuredClone(session);
  preserveSourceAdventureSchemaVersion(session, candidate);
  const revealError = applySecretReveals(
    candidate,
    materialized.hiddenState.secrets,
    proposal.revealSecretIds,
    meta.turnId,
    meta.packageSecretTexts,
  );
  if (revealError) return error(revealError.code, revealError.message);
  const dropped = [...repeatedNotes, ...materialized.dropped];
  const clock = resolveClock(session, proposal, meta.turnId, dropped);
  const { timeAdvance } = clock;
  const clockAdvance = resolveEventClock(
    candidate,
    session,
    proposal,
    meta.turnId,
    dropped,
  );
  const packageSceneMoved = resolvePackageProgress(
    candidate,
    proposal,
    meta,
    dropped,
  );
  const reachedEndingId = applyReachedEnding(
    candidate,
    proposal,
    meta,
    dropped,
  );
  candidate.visibleState = materialized.visibleState;
  candidate.hiddenState = materialized.hiddenState;
  candidate.provisionalFacts = mergeProvisionalFacts(
    candidate.provisionalFacts,
    materialized,
  );
  const peopleStep = syncTurnPeople(candidate, materialized, createId);
  if (!peopleStep.ok) return error("conflicting-patch", peopleStep.message);
  const placeStep = applyPlaces(
    candidate,
    session,
    proposal.moveTo,
    materialized.visiblePatch,
    createId,
    proposal.placeCues,
    { playerAction: meta.playerAction ?? "", narration: proposal.narration },
  );
  if (!placeStep.ok) return error("conflicting-patch", placeStep.message);
  applyCausalCommitments(candidate, materialized);
  applyTurnCustodyUpdates(
    candidate,
    proposal.custodyUpdates,
    meta.turnId,
    dropped,
  );
  const turn = createCommittedTurn(
    session,
    proposal,
    materialized,
    meta,
    now,
    timeAdvance,
    clockAdvance,
    reachedEndingId,
  );
  const sameTurnResolvedScenarioIds = validResolvedScenarioIdsForTurn(
    candidate,
    turn,
    proposal.threadOutcomes,
    proposal.revealScenarioIds,
  );
  const clockError = applyClockAndPressures(
    candidate,
    proposal,
    clock,
    meta.turnId,
    now,
    sameTurnResolvedScenarioIds,
  );
  if (clockError) return clockError;
  candidate.turns = [...candidate.turns, turn];
  const esserError = recordTurnEsser(candidate, proposal, meta, now);
  if (esserError) return esserError;
  const newlyRevealedScenarioIds = new Set<string>();
  const scenarioError = markRevealedScenarios(
    candidate,
    proposal.revealScenarioIds,
    turn,
    createId,
    dropped,
    newlyRevealedScenarioIds,
  );
  if (scenarioError) return error("unknown-fact", scenarioError);
  const elaborationError = applyScenarioElaborations(
    candidate,
    proposal.elaborateScenarios,
    [...newlyRevealedScenarioIds],
    turn,
    createId,
    dropped,
  );
  if (elaborationError) return elaborationError;
  reconcileSessionScenarioPressures(candidate);
  const nextEmergent = updateEmergentThreadsOnTurn(
    candidate,
    turn,
    () => allocateId(existingIds(candidate), createId) ?? createId(),
  );
  if (nextEmergent.length > 0) candidate.emergentThreads = nextEmergent;
  reconcileThreadOutcomes(
    candidate,
    turn,
    proposal.threadOutcomes,
    now,
    dropped,
  );
  if (dropped.length > 0) {
    turn.dropped = boundDroppedReasons(dropped);
  }
  finalizeTurnDiagnostics(turn, candidate, session, packageSceneMoved);
  const result = updatedSession(candidate, now);
  candidate.lastPlayedAt = now;
  if (!validateDurableStateBudget(candidate)) {
    return error(
      "state-budget-exceeded",
      `The durable adventure state exceeds ${MAX_DURABLE_STATE_CHARS} characters.`,
    );
  }
  return result;
}

function linkActiveCharacterPeople(candidate: AdventureSession): void {
  const people = candidate.people;
  if (!people?.length) return;
  candidate.visibleState = {
    ...candidate.visibleState,
    activeCharacters: candidate.visibleState.activeCharacters.map((entry) => {
      if (entry.personId) return entry;
      const resolved = resolvePersonIdForFact(entry, people);
      return !resolved.ambiguous && resolved.personId
        ? { ...entry, personId: resolved.personId }
        : entry;
    }),
  };
}

function syncTurnPeople(
  candidate: AdventureSession,
  materialized: MaterializedTurnState,
  createId: IdFactory,
): { ok: true } | { ok: false; message: string } {
  const personFacts = [
    ...materialized.provisionalFacts,
    ...materialized.updatedProvisionalFacts,
  ].filter(
    (fact) =>
      fact.kind === "person" &&
      fact.visibility === "player-visible" &&
      !fact.supersededById,
  );
  if (personFacts.length > 0) {
    const ids = existingIds(candidate);
    let nextPeople = candidate.people ? [...candidate.people] : [];
    let allocationFailed = false;
    for (const fact of personFacts) {
      const synced = syncPersonFromFact(
        nextPeople,
        {
          name: fact.name,
          factId: fact.id,
          aliases: fact.aliases,
          visibility: fact.visibility,
        },
        () => {
          const allocated = allocateId(ids, createId);
          if (!allocated) {
            allocationFailed = true;
            return "";
          }
          return allocated;
        },
      );
      if (allocationFailed) {
        return { ok: false, message: "id-allocation-failed" };
      }
      nextPeople = synced.people;
    }
    if (nextPeople.length > 0) candidate.people = nextPeople;
  }
  linkActiveCharacterPeople(candidate);
  return { ok: true };
}

function finalizeTurnDiagnostics(
  turn: CommittedAdventureTurn,
  candidate: AdventureSession,
  session: AdventureSession,
  packageSceneMoved: boolean,
): void {
  if (!turn.generation) return;
  const progress = classifyTurnProgress(turn, candidate, {
    priorState: resolvePriorProgressionState(turn, session),
  });
  const placeMoved = Boolean(
    session.currentPlaceId &&
    candidate.currentPlaceId &&
    candidate.currentPlaceId !== session.currentPlaceId,
  );
  const previousLocationText = session.visibleState.location?.text;
  const nextLocation = turn.visiblePatch.location;
  const locationChanged =
    nextLocation != null &&
    (previousLocationText === undefined ||
      normalizePlaceName(nextLocation.text) !==
        normalizePlaceName(previousLocationText));
  turn.generation.progressCategory = progress.kind;
  turn.generation.actionResolution = classifyActionResolution(turn, progress, {
    packageSceneMoved,
    placeMoved,
    locationChanged,
  });
}

function applyClockAndPressures(
  candidate: AdventureSession,
  proposal: Extract<AdventureTurnProposal, { kind: "complete" }>,
  clock: ReturnType<typeof resolveClock>,
  turnId: string,
  now: string,
  excludedScenarioIds?: ReadonlySet<string>,
) {
  if (!clock.time.value || !clock.applied) return null;
  const pressureResult = applyTurnWorldTimeAndPressures(
    candidate,
    proposal,
    clock.time.value,
    turnId,
    now,
    excludedScenarioIds,
  );
  if (pressureResult.ok) return null;
  return error(
    "state-budget-exceeded",
    "A scenario event history has reached its limit.",
  );
}

function applyTurnCustodyUpdates(
  candidate: AdventureSession,
  custodyUpdates: Extract<
    AdventureTurnProposal,
    { kind: "complete" }
  >["custodyUpdates"],
  turnId: string,
  dropped: string[],
): void {
  if (!custodyUpdates?.length) return;
  const nextCustody = applyCustodyUpdates(
    candidate,
    custodyUpdates,
    turnId,
    dropped,
  );
  if (nextCustody.length > 0) {
    candidate.itemCustody = nextCustody;
  }
}

function applyCausalCommitments(
  candidate: AdventureSession,
  materialized: MaterializedTurnState,
): void {
  if (
    materialized.causalCommitments.length === 0 &&
    !candidate.causalCommitments
  )
    return;
  candidate.causalCommitments = mergeCausalCommitments(
    candidate.causalCommitments,
    materialized,
  );
}

function applyTurnWorldTimeAndPressures(
  candidate: AdventureSession,
  proposal: Extract<AdventureTurnProposal, { kind: "complete" }>,
  timeValue: WorldTimeState,
  turnId: string,
  now: string,
  excludedScenarioIds?: ReadonlySet<string>,
): { ok: true } | { ok: false } {
  if (candidate.scenarioCollection && proposal.timeAdvance?.developments) {
    for (const dev of proposal.timeAdvance.developments) {
      const target: ScenarioItem | undefined =
        candidate.scenarioCollection.items.find(
          (item) => item.id === dev.threadId && item.status === "open",
        );
      if (target) {
        const eventId = `${turnId.slice(0, 130)}:dev:${target.events.length + 1}`;
        const secretId = scenarioEventSecretId(eventId);
        target.events.push({
          id: eventId,
          kind: "consequence",
          visibility: "gm",
          text: dev.text.trim(),
          at: now,
          turnId,
        });
        target.secretBindings.eventIds[eventId] = secretId;
      }
    }
  }

  const elapsedMinutes = timeValue.elapsedMinutes;
  candidate.worldTime = timeValue;
  const triggered = applyScenarioTimePressures(
    candidate,
    elapsedMinutes,
    turnId,
    now,
    excludedScenarioIds,
  );
  if (!triggered.ok) return { ok: false };
  if (triggered.events.length > 0) {
    candidate.worldTime = {
      ...timeValue,
      events: [
        ...timeValue.events,
        ...triggered.events.map((item) => ({
          id: `${turnId.slice(0, 120)}:world:pressure:${item.scenarioIndex}`,
          turnId,
          atMinute: elapsedMinutes,
          threadId: item.scenarioId,
          text: `Scenario pressure consequence: ${item.text}`,
        })),
      ].slice(-80),
    };
  }
  return { ok: true };
}

/** Defensive copy so later caller mutation cannot rewrite a committed turn. */
function copyGenerationMetadata(
  generation: GenerationMetadata,
): GenerationMetadata {
  return {
    ...generation,
    ...(generation.contextDiagnostics
      ? { contextDiagnostics: structuredClone(generation.contextDiagnostics) }
      : {}),
    ...(generation.sourceCounts
      ? { sourceCounts: { ...generation.sourceCounts } }
      : {}),
    ...(generation.scenarioIds
      ? { scenarioIds: [...generation.scenarioIds] }
      : {}),
    ...(generation.toolCalls
      ? {
          toolCalls: generation.toolCalls.slice(0, 16).map((call) => {
            const boundedEntityIds = call.entityIds
              ?.map((entry) => entry.trim().slice(0, 160))
              .filter((entry) => entry.length > 0)
              .slice(0, 16);
            return {
              name: call.name.trim().slice(0, 64) || "tool",
              ok: call.ok,
              durationMs: Math.min(
                600_000,
                Math.max(0, Math.round(call.durationMs)),
              ),
              ...(boundedEntityIds?.length
                ? { entityIds: boundedEntityIds }
                : {}),
            };
          }),
        }
      : {}),
  };
}

function createCommittedTurn(
  session: AdventureSession,
  proposal: Extract<AdventureTurnProposal, { kind: "complete" }>,
  materialized: MaterializedTurnState,
  meta: CommitMetadata,
  now: string,
  timeAdvance: Extract<
    AdventureTurnProposal,
    { kind: "complete" }
  >["timeAdvance"],
  clockAdvance: Extract<
    AdventureTurnProposal,
    { kind: "complete" }
  >["clockAdvance"],
  reachedEndingId?: string,
): CommittedAdventureTurn {
  const turn: CommittedAdventureTurn = {
    id: meta.turnId,
    sequence: session.turns.length,
    inputId: meta.inputId,
    playerAction: meta.playerAction ?? "",
    narration: proposal.narration,
    visiblePatch: materialized.visiblePatch,
    hiddenPatch: materialized.hiddenPatch,
    revealedSecretIds: proposal.revealSecretIds,
    sourceRecordIds: proposal.sourceRecordIds,
    provisionalFactIds: [
      ...materialized.provisionalFacts.map((fact) => fact.id),
      ...materialized.updatedProvisionalFacts.map((fact) => fact.id),
    ],
    ...(materialized.causalCommitments.length
      ? {
          causalCommitmentIds: materialized.causalCommitments.map((e) => e.id),
        }
      : {}),
    committedAt: now,
    ...(timeAdvance
      ? {
          timeAdvance: {
            minutes: timeAdvance.minutes,
            cause: timeAdvance.cause,
          },
        }
      : {}),
    ...(clockAdvance ? { clockAdvance: { steps: clockAdvance.steps } } : {}),
    ...(reachedEndingId ? { reachedEndingId } : {}),
    suggestedActions: proposal.suggestedActions,
  };
  if (meta.generation) {
    // #5110 classification is computed here, verbatim, so every consumer
    // shares one progress vocabulary; a supplied value never overrides it.
    turn.generation = {
      ...copyGenerationMetadata(meta.generation),
      progressCategory: classifyTurnProgress(turn, session).kind,
    };
  }
  return turn;
}
