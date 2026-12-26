import {
  adventureJsonGmOnlyText,
  authorisedPackageRevelationScope,
} from "./adventure-json/retrieval-privacy";
import type { AdventureJsonV1 } from "./adventure-json/schema";
import { completionEventId } from "./adventure-completion-identity";
import type { AdventureCompletionSummary } from "./adventure-completion-summary";
import {
  createHiddenTextMatcher,
  detectHiddenTextLeakage,
} from "./hidden-leakage";
import { normalize } from "./hidden-leakage-fields";
import {
  authorisedRevealedSecretIds,
  collectRevealedSecretTexts,
} from "./package-secret-authorization";
import type {
  AdventureEndingPromptItem,
  AdventureSession,
  AdventureTurnProposal,
  CommitMetadata,
  CommittedAdventureTurn,
  GatedRouteSoftLock,
  PackageProgress,
  ScenarioExtensionData,
} from "./types";

const MAX_PROMPT_ENDINGS = 8;
const MAX_SOFT_LOCKS = 12;
const GATED_TRAVEL_CONDITION_RE = /^(?:Gated by|Locked route|Closed shortcut)/i;
const CONFIRMED_CLUE_STATUSES = new Set(["active", "resolved", "altered"]);

/** Projects up to 8 GM-only ending definitions for prompt state; never player-safe. */
export function projectGmEndings(
  pkg: AdventureJsonV1,
): AdventureEndingPromptItem[] {
  return pkg.endings.slice(0, MAX_PROMPT_ENDINGS).map((ending) => {
    const title = ending.title?.trim();
    const conditions = ending.conditions
      ?.map((condition) => condition.trim())
      .filter(Boolean);
    return {
      id: ending.id,
      ...(title ? { title } : {}),
      description: ending.description.trim(),
      ...(conditions?.length ? { conditions } : {}),
    };
  });
}

function collectUnlockingCluesByLocation(
  pkg: AdventureJsonV1,
  confirmedClueIds: ReadonlySet<string>,
): {
  unlockedLocationIds: Set<string>;
  clueIdsByTargetLocation: Map<string, string[]>;
} {
  const sceneLocationById = new Map<string, string>();
  for (const scene of pkg.scenes) {
    if (scene.locationId) {
      sceneLocationById.set(scene.id, scene.locationId);
    }
  }
  const unlockedLocationIds = new Set<string>();
  const clueIdsByTargetLocation = new Map<string, string[]>();
  for (const clue of pkg.clues) {
    if (!clue.leadTargetId) continue;
    const targetLocationId =
      sceneLocationById.get(clue.leadTargetId) ?? clue.leadTargetId;
    const list = clueIdsByTargetLocation.get(targetLocationId) ?? [];
    list.push(clue.id);
    clueIdsByTargetLocation.set(targetLocationId, list);
    if (confirmedClueIds.has(clue.id)) {
      unlockedLocationIds.add(targetLocationId);
    }
  }
  return { unlockedLocationIds, clueIdsByTargetLocation };
}

function collectConfirmedClueIds(progress?: PackageProgress): Set<string> {
  return new Set(
    (progress?.records ?? [])
      .filter(
        (record) =>
          record.kind === "clue" && CONFIRMED_CLUE_STATUSES.has(record.status),
      )
      .map((record) => record.id),
  );
}

function formatRouteSummaryCondition(
  status: "locked" | "closed-shortcut",
  gatedBy?: string,
): string {
  if (status === "closed-shortcut") {
    return gatedBy ? `Closed shortcut: ${gatedBy}` : "Closed shortcut";
  }
  return gatedBy ? `Locked route: needs ${gatedBy}` : "Locked route";
}

interface SoftLockCollectorContext {
  currentLocationId?: string;
  unlockedLocationIds: ReadonlySet<string>;
  clueIdsByTargetLocation: ReadonlyMap<string, string[]>;
  locationNameById: ReadonlyMap<string, string>;
  seenEdges: Set<string>;
  softLocks: GatedRouteSoftLock[];
}

function pushSoftLockEdge(
  ctx: SoftLockCollectorContext,
  fromLocationId: string,
  toLocationId: string,
  condition: string,
): void {
  if (ctx.softLocks.length >= MAX_SOFT_LOCKS) return;
  if (ctx.currentLocationId && fromLocationId !== ctx.currentLocationId) return;
  if (ctx.unlockedLocationIds.has(toLocationId)) return;
  const key = `${fromLocationId}\0${toLocationId}`;
  if (ctx.seenEdges.has(key)) return;
  ctx.seenEdges.add(key);
  const unlockingClueIds = ctx.clueIdsByTargetLocation.get(toLocationId);
  ctx.softLocks.push({
    fromLocationId,
    toLocationId,
    toLocationName: ctx.locationNameById.get(toLocationId) ?? toLocationId,
    condition,
    ...(unlockingClueIds?.length
      ? { unlockedByClueIds: unlockingClueIds }
      : {}),
  });
}

function collectLocationConnectionLocks(
  pkg: AdventureJsonV1,
  ctx: SoftLockCollectorContext,
): void {
  for (const location of pkg.locations) {
    for (const connection of location.connections ?? []) {
      const gatedCondition = (connection.travelConditions ?? [])
        .map((cond) => cond.trim())
        .find((cond) => GATED_TRAVEL_CONDITION_RE.test(cond));
      if (gatedCondition) {
        pushSoftLockEdge(
          ctx,
          location.id,
          connection.targetLocationId,
          gatedCondition,
        );
      }
    }
  }
}

function collectRouteSummaryLocks(
  pkg: AdventureJsonV1,
  ctx: SoftLockCollectorContext,
): void {
  const scenarioExt = pkg.extensions?.["com.codexcryptica.scenario"] as
    | ScenarioExtensionData
    | undefined;
  for (const entry of scenarioExt?.routeSummary?.entries ?? []) {
    if (entry.status !== "locked" && entry.status !== "closed-shortcut") {
      continue;
    }
    if (!entry.fromLocationId || !entry.toLocationId) continue;
    const condition = formatRouteSummaryCondition(entry.status, entry.gatedBy);
    pushSoftLockEdge(ctx, entry.fromLocationId, entry.toLocationId, condition);
    if (entry.twoWay) {
      pushSoftLockEdge(
        ctx,
        entry.toLocationId,
        entry.fromLocationId,
        condition,
      );
    }
  }
}

/**
 * Derives spoiler-safe soft-lock guidance for gated routes adjacent to the
 * current scene's location (or all gated routes when the scene has no location).
 * Never emits unfound `clue.text` or `clue.reveals`.
 */
export function deriveGatedRouteSoftLocks(
  pkg: AdventureJsonV1,
  progress?: PackageProgress,
): GatedRouteSoftLock[] {
  const currentScene = progress?.sceneId
    ? pkg.scenes.find((scene) => scene.id === progress.sceneId)
    : undefined;
  const confirmedClueIds = collectConfirmedClueIds(progress);
  const { unlockedLocationIds, clueIdsByTargetLocation } =
    collectUnlockingCluesByLocation(pkg, confirmedClueIds);

  const ctx: SoftLockCollectorContext = {
    currentLocationId: currentScene?.locationId,
    unlockedLocationIds,
    clueIdsByTargetLocation,
    locationNameById: new Map(pkg.locations.map((loc) => [loc.id, loc.name])),
    seenEdges: new Set<string>(),
    softLocks: [],
  };

  collectLocationConnectionLocks(pkg, ctx);
  collectRouteSummaryLocks(pkg, ctx);
  return ctx.softLocks;
}

/** Validates a proposed `reachedEndingId` against compiled `meta.packageEndingIds`. */
export function validateReachedEndingId(
  candidate: AdventureSession,
  proposal: Extract<AdventureTurnProposal, { kind: "complete" }>,
  meta: CommitMetadata,
  dropped: string[],
): string | undefined {
  const endingId = proposal.reachedEndingId;
  if (endingId === undefined) return undefined;
  if (!candidate.sourcePackage) {
    dropped.push(`reachedEndingId: no package ${endingId.slice(0, 80)}`);
    return undefined;
  }
  if (meta.packageEndingIds?.includes(endingId)) {
    return endingId;
  }
  dropped.push(`reachedEndingId: unknown ending ${endingId.slice(0, 80)}`);
  return undefined;
}

function buildEndingLeakChecker(
  session: AdventureSession,
  sourcePackage: AdventureJsonV1,
): (value: string) => boolean {
  const scope = authorisedPackageRevelationScope(session.packageProgress);
  const packageSecretTexts = Object.fromEntries(
    sourcePackage.secrets.map((secret) => [secret.id, secret.text]),
  );
  const revealedIds = authorisedRevealedSecretIds(
    session,
    undefined,
    packageSecretTexts,
  );
  const revealedTexts = collectRevealedSecretTexts(
    revealedIds,
    session,
    packageSecretTexts,
  );
  const gmOnlyTexts = adventureJsonGmOnlyText(sourcePackage, scope).filter(
    (entry) => !revealedTexts.has(normalize(entry)),
  );
  const matchesPackageOrSession = createHiddenTextMatcher(session, {
    extraHiddenTexts: gmOnlyTexts,
    packageSecretTexts,
  });
  return (value: string) =>
    matchesPackageOrSession(value) ||
    detectHiddenTextLeakage(session, value).length > 0;
}

function collectEndingWorldImpacts(
  session: AdventureSession,
  isUnsafe: (value: string) => boolean,
): string[] {
  const impacts: string[] = [];
  const seen = new Set<string>();
  const pushImpact = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed) || isUnsafe(trimmed)) return;
    seen.add(trimmed);
    impacts.push(trimmed);
  };

  for (const fact of [...session.visibleState.knownFacts].reverse()) {
    if (impacts.length >= 3) break;
    pushImpact(fact.text);
  }
  for (const fact of [...session.provisionalFacts].reverse()) {
    if (impacts.length >= 3) break;
    if (fact.visibility !== "player-visible" || fact.supersededById) continue;
    if (!fact.summary.trim()) continue;
    pushImpact(`${fact.name}: ${fact.summary}`.trim());
  }
  return impacts;
}

function resolveSafeEpilogue(
  rawDescription: string,
  fallbackNarration: string,
  isUnsafe: (value: string) => boolean,
): string {
  const trimmedDesc = rawDescription.trim().slice(0, 400);
  if (trimmedDesc && !isUnsafe(trimmedDesc)) return trimmedDesc;
  const trimmedNarration = fallbackNarration.trim().slice(0, 400);
  return trimmedNarration && !isUnsafe(trimmedNarration)
    ? trimmedNarration
    : "";
}

function buildCandidateForTurn(
  session: AdventureSession,
  sourcePackage: AdventureJsonV1,
  turn: CommittedAdventureTurn,
  isUnsafe: (value: string) => boolean,
): AdventureCompletionSummary | null {
  const endingId = turn.reachedEndingId;
  if (!endingId) return null;
  const ending = sourcePackage.endings.find((item) => item.id === endingId);
  if (!ending) return null;

  const eventId = completionEventId("ending", ending.id, {
    sourceTurnId: turn.id,
  });
  if ((session.acknowledgedOutcomeIds ?? []).includes(eventId)) return null;

  const rawHeading = ending.title?.trim().slice(0, 160) || "Ending reached";
  const heading = isUnsafe(rawHeading) ? "Ending reached" : rawHeading;
  if (isUnsafe(heading)) return null;

  const epilogue = resolveSafeEpilogue(
    ending.description,
    turn.narration,
    isUnsafe,
  );
  if (!epilogue) return null;

  return {
    eventId,
    source: "ending",
    targetId: ending.id,
    result: "achieved",
    heading,
    epilogue,
    worldImpacts: collectEndingWorldImpacts(session, isUnsafe),
    unresolvedConsequences: [],
  };
}

/**
 * Builds a spoiler-safe `source: "ending"` completion candidate for a reached
 * package ending on the latest turn (or latest unacknowledged ending turn when
 * `includeUnacknowledged: true`).
 */
export function buildEndingCompletionCandidate(
  session: AdventureSession,
  sourcePackage: AdventureJsonV1,
  options: { includeUnacknowledged?: boolean } = {},
): AdventureCompletionSummary | null {
  if (session.turns.length === 0) return null;
  if (!options.includeUnacknowledged) {
    const lastTurn = session.turns.at(-1);
    if (!lastTurn?.reachedEndingId) return null;
    const isUnsafe = buildEndingLeakChecker(session, sourcePackage);
    return buildCandidateForTurn(session, sourcePackage, lastTurn, isUnsafe);
  }

  let isUnsafe: ((value: string) => boolean) | undefined;
  for (let i = session.turns.length - 1; i >= 0; i -= 1) {
    const turn = session.turns[i]!;
    if (!turn.reachedEndingId) continue;
    isUnsafe ??= buildEndingLeakChecker(session, sourcePackage);
    const candidate = buildCandidateForTurn(
      session,
      sourcePackage,
      turn,
      isUnsafe,
    );
    if (candidate) return candidate;
  }
  return null;
}
