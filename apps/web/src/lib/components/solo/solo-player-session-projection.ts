import {
  createHiddenTextMatcher,
  type AdventureJsonV1,
  type AdventureSession,
  type CommittedAdventureTurn,
} from "@codex/adventure-engine";
import type { SoloPlayerTurn } from "./solo-player-types.js";
import {
  setBoundedMapEntry,
  createTextGuardFromMatchers,
  type TextGuard,
} from "./solo-player-text.js";
import { getCachedPackageMatcher } from "./solo-player-package-guard.js";
import { projectTranscript } from "./solo-player-conversation.js";

const MAX_SESSION_PROJECTION_CACHE = 8;
const FAIL_CLOSED_GUARD: TextGuard = {
  isSafe: () => false,
  safeText: () => null,
};
interface SessionProjectionCache {
  sourcePackage: AdventureJsonV1 | null;
  packageGuardKey: string;
  revealedIdsKey: string;
  hiddenDigest: string;
  scenarioCollectionRef: AdventureSession["scenarioCollection"];
  historicalAnchorRef: AdventureSession["historicalAnchor"];
  guard: TextGuard;
  turns: readonly CommittedAdventureTurn[];
  projectedTranscript: SoloPlayerTurn[];
  turnCorpusChunks: string[];
  turnCorpusLower: string;
}
const sessionProjectionCaches = new Map<string, SessionProjectionCache>();

function buildHiddenSourcesDigest(session: AdventureSession): string {
  const parts: string[] = [];
  for (const secret of session.hiddenState.secrets) {
    parts.push(`s:${secret.id}:${secret.status}:${secret.text}`);
  }
  for (const thread of session.hiddenState.gmThreads) {
    parts.push(`t:${thread.id}:${thread.status}:${thread.text}`);
  }
  for (const commitment of session.causalCommitments ?? []) {
    parts.push(`c:${commitment.id}:${commitment.summary}`);
  }
  for (const item of session.scenarioCollection?.items ?? []) {
    parts.push(`sc:${item.id}:${item.revealedSecretIds.join(",")}`);
  }
  if (session.historicalAnchor) {
    parts.push(`ha:${session.historicalAnchor.revealedFactIds.join(",")}`);
  }
  return parts.join("\x1e");
}

function requiresSourcePackage(session: AdventureSession): boolean {
  return Boolean(session.sourcePackage || session.packageProgress);
}

function countSharedTurnPrefix(
  prev: readonly CommittedAdventureTurn[],
  next: readonly CommittedAdventureTurn[],
): number {
  const limit = Math.min(prev.length, next.length);
  let i = 0;
  while (i < limit && prev[i] === next[i]) {
    i += 1;
  }
  return i;
}

function buildTurnCorpusChunk(
  turn: CommittedAdventureTurn,
  guard: TextGuard,
): string {
  const parts: string[] = [];
  const safeAction = guard.safeText(turn.playerAction);
  if (safeAction) parts.push(safeAction);
  const safeNarration = guard.safeText(turn.narration);
  if (safeNarration) parts.push(safeNarration);
  return parts.join("\n").toLowerCase();
}

function matchesCachedGuardInputs(
  cached: SessionProjectionCache,
  session: AdventureSession,
  sourcePackage: AdventureJsonV1 | null,
  packageGuardKey: string,
  revealedIdsKey: string,
  hiddenDigest: string,
): boolean {
  return (
    cached.sourcePackage === sourcePackage &&
    cached.packageGuardKey === packageGuardKey &&
    cached.revealedIdsKey === revealedIdsKey &&
    cached.hiddenDigest === hiddenDigest &&
    cached.scenarioCollectionRef === session.scenarioCollection &&
    cached.historicalAnchorRef === session.historicalAnchor
  );
}

function extendCachedSessionProjection(
  cached: SessionProjectionCache,
  session: AdventureSession,
): {
  guard: TextGuard;
  transcript: SoloPlayerTurn[];
  turnCorpusLower: string;
} {
  const sharedLen = countSharedTurnPrefix(cached.turns, session.turns);
  if (sharedLen === session.turns.length && sharedLen === cached.turns.length) {
    return {
      guard: cached.guard,
      transcript: [...cached.projectedTranscript],
      turnCorpusLower: cached.turnCorpusLower,
    };
  }
  const addedTurns = session.turns.slice(sharedLen);
  const addedTranscript = projectTranscript(addedTurns, cached.guard);
  const addedChunks = addedTurns.map((turn) =>
    buildTurnCorpusChunk(turn, cached.guard),
  );
  const projectedTranscript = [
    ...cached.projectedTranscript.slice(0, sharedLen),
    ...addedTranscript,
  ];
  const turnCorpusChunks = [
    ...cached.turnCorpusChunks.slice(0, sharedLen),
    ...addedChunks,
  ];
  const turnCorpusLower = joinIncrementalTurnCorpus(
    cached.turnCorpusLower,
    cached.turns.length,
    sharedLen,
    addedChunks,
    turnCorpusChunks,
  );
  setBoundedMapEntry(
    sessionProjectionCaches,
    session.id,
    {
      ...cached,
      turns: [...session.turns],
      projectedTranscript,
      turnCorpusChunks,
      turnCorpusLower,
    },
    MAX_SESSION_PROJECTION_CACHE,
  );
  return {
    guard: cached.guard,
    transcript: [...projectedTranscript],
    turnCorpusLower,
  };
}

function joinIncrementalTurnCorpus(
  prevCorpus: string,
  prevTurnCount: number,
  sharedLen: number,
  addedChunks: readonly string[],
  allChunks: readonly string[],
): string {
  if (sharedLen !== prevTurnCount) {
    return allChunks.filter(Boolean).join("\n");
  }
  const addedText = addedChunks.filter(Boolean).join("\n");
  if (prevCorpus && addedText) return `${prevCorpus}\n${addedText}`;
  return prevCorpus || addedText;
}

export function resolveSessionProjection(
  session: AdventureSession,
  sourcePackage: AdventureJsonV1 | null,
): {
  guard: TextGuard;
  transcript: SoloPlayerTurn[];
  turnCorpusLower: string;
} {
  if (requiresSourcePackage(session) && !sourcePackage) {
    return {
      guard: FAIL_CLOSED_GUARD,
      transcript: projectTranscript(session.turns, FAIL_CLOSED_GUARD),
      turnCorpusLower: "",
    };
  }
  const {
    packageMatcher,
    packageSecretTexts,
    revealedIdsKey,
    packageGuardKey,
  } = getCachedPackageMatcher(sourcePackage, session);
  const hiddenDigest = buildHiddenSourcesDigest(session);
  const cached = sessionProjectionCaches.get(session.id);

  if (
    cached &&
    matchesCachedGuardInputs(
      cached,
      session,
      sourcePackage,
      packageGuardKey,
      revealedIdsKey,
      hiddenDigest,
    )
  ) {
    return extendCachedSessionProjection(cached, session);
  }

  const sessionMatcher = createHiddenTextMatcher(session, {
    packageSecretTexts,
  });
  const guard = createTextGuardFromMatchers(packageMatcher, sessionMatcher);
  const projectedTranscript = projectTranscript(session.turns, guard);
  const turnCorpusChunks = session.turns.map((turn) =>
    buildTurnCorpusChunk(turn, guard),
  );
  const turnCorpusLower = turnCorpusChunks.filter(Boolean).join("\n");
  setBoundedMapEntry(
    sessionProjectionCaches,
    session.id,
    {
      sourcePackage,
      packageGuardKey,
      revealedIdsKey,
      hiddenDigest,
      scenarioCollectionRef: session.scenarioCollection,
      historicalAnchorRef: session.historicalAnchor,
      guard,
      turns: [...session.turns],
      projectedTranscript,
      turnCorpusChunks,
      turnCorpusLower,
    },
    MAX_SESSION_PROJECTION_CACHE,
  );
  return {
    guard,
    transcript: [...projectedTranscript],
    turnCorpusLower,
  };
}
