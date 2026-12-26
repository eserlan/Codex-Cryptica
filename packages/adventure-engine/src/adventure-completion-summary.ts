import { completionEventId } from "./adventure-completion-identity";
import { detectHiddenTextLeakage } from "./hidden-state";
import type { AdventureSession, ThreadOutcome } from "./types";

export interface AdventureCompletionSummary {
  eventId: string;
  source: "emergent" | "scenario" | "ending";
  targetId: string;
  result: "achieved" | "failed";
  heading: string;
  epilogue: string;
  worldImpacts: string[];
  unresolvedConsequences: string[];
}

function resolveCommittedWorldImpacts(
  session: AdventureSession,
  factIds: readonly string[],
): string[] {
  const impacts: string[] = [];
  for (const id of factIds) {
    if (impacts.length >= 3) break;
    const known = session.visibleState.knownFacts.find((f) => f.id === id);
    if (known?.text.trim()) {
      impacts.push(known.text.trim());
      continue;
    }
    const prov = session.provisionalFacts.find(
      (f) => f.id === id && f.visibility === "player-visible",
    );
    if (prov?.summary.trim()) {
      impacts.push(`${prov.name}: ${prov.summary}`.trim());
    }
  }
  return impacts;
}

export function buildCompletionCandidate(
  session: AdventureSession,
  source: "emergent" | "scenario" | "ending",
  targetId: string,
  heading: string,
  outcome: ThreadOutcome,
): AdventureCompletionSummary | null {
  if (outcome.result !== "achieved" && outcome.result !== "failed") {
    return null;
  }
  const worldImpacts = resolveCommittedWorldImpacts(
    session,
    outcome.supportingFactIds,
  );
  if (worldImpacts.length === 0) {
    return null;
  }
  const eventId = completionEventId(source, targetId, outcome);
  if ((session.acknowledgedOutcomeIds ?? []).includes(eventId)) {
    return null;
  }
  const safeHeading = heading.trim().slice(0, 160);
  const safeEpilogue = outcome.reason.trim().slice(0, 400);
  if (
    detectHiddenTextLeakage(session, safeHeading).length > 0 ||
    detectHiddenTextLeakage(session, safeEpilogue).length > 0
  ) {
    return null;
  }
  const unresolvedConsequences = (outcome.unresolvedConsequences ?? [])
    .filter((note) => detectHiddenTextLeakage(session, note).length === 0)
    .slice(0, 3);
  return {
    eventId,
    source,
    targetId,
    result: outcome.result,
    heading: safeHeading,
    epilogue: safeEpilogue,
    worldImpacts,
    unresolvedConsequences,
  };
}
