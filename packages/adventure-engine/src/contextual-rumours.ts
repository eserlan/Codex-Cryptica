import { threadTopicWords } from "./dialogue-pacing";
import type { AdventureSession, ScenarioItem } from "./types";

export const MAX_SCENARIO_COLLECTION_ITEMS = 8;
export const MAX_UNHEARD_SCENARIO_ITEMS = 5;

export interface LocationContext {
  name: string;
  recordId?: string;
}

/**
 * Extracts the current active location context from the adventure session.
 * Prefers visibleState.location (current location in play) over initial worldEntry.
 */
export function currentLocationContext(
  session: AdventureSession,
): LocationContext | null {
  const visible = session.visibleState?.location;
  if (visible && visible.text.trim()) {
    return {
      name: visible.text.trim(),
      ...(visible.sourceRecordId ? { recordId: visible.sourceRecordId } : {}),
    };
  }
  const entry = session.worldEntry?.location;
  if (entry && entry.name.trim()) {
    return {
      name: entry.name.trim(),
      ...(entry.kind === "canonical" ? { recordId: entry.recordId } : {}),
    };
  }
  return null;
}

/**
 * Checks if a scenario item is associated with a given location.
 */
export function matchesScenarioLocation(
  item: ScenarioItem,
  location: LocationContext,
): boolean {
  if (location.recordId) {
    if (item.anchorRefs.includes(location.recordId)) return true;
    if (item.origin.sourceRecordId === location.recordId) return true;
  }
  const locName = location.name.trim().toLowerCase();
  if (!locName) return false;
  if (item.origin.batchTitle?.toLowerCase().includes(locName)) return true;
  if (item.playerVisible.source?.toLowerCase().includes(locName)) return true;
  return false;
}

/**
 * Filters the scenario collection to return candidate opportunities relevant to the current location:
 * - All heard scenarios are always retained (for narrative continuity across visits).
 * - Unheard scenarios that are associated with the current location (or unanchored/general).
 */
export function candidateScenariosForLocation(
  session: AdventureSession,
  location?: LocationContext | null,
): ScenarioItem[] {
  const items = session.scenarioCollection?.items ?? [];
  const loc = location ?? currentLocationContext(session);
  if (!loc) {
    return items;
  }
  return items.filter((item) => {
    // Heard scenarios stay active and visible to the player regardless of current location
    if (item.knowledge === "heard") return true;
    // Unheard scenarios are candidates only if they match the current location or have no specific location tag
    return (
      matchesScenarioLocation(item, loc) ||
      (!item.origin.batchTitle?.startsWith("Rumours in ") &&
        !item.origin.sourceRecordId &&
        item.anchorRefs.length === 0)
    );
  });
}

/**
 * Determines whether the session needs candidate rumours prepared for the current location.
 */
export function needsContextualRumours(
  session: AdventureSession,
  location?: LocationContext | null,
): boolean {
  if (session.status && session.status !== "active") return false;
  if (session.pendingRoll) return false;
  const loc = location ?? currentLocationContext(session);
  if (!loc || !loc.name.trim()) return false;

  const items = session.scenarioCollection?.items ?? [];
  const heardCount = items.filter((item) => item.knowledge === "heard").length;
  if (heardCount >= MAX_SCENARIO_COLLECTION_ITEMS) return false;

  // If there are already open scenarios (unheard or heard) for this location, we don't need another batch
  const hasOpenForLocation = items.some(
    (item) => item.status === "open" && matchesScenarioLocation(item, loc),
  );
  if (hasOpenForLocation) return false;

  // If there are legacy gmThreads/secrets and no collection at all, check if legacy threads exist
  if (
    !session.scenarioCollection &&
    (session.hiddenState.secrets.length > 0 ||
      session.hiddenState.gmThreads.length > 0)
  ) {
    return false;
  }

  return true;
}

export interface RumourAdmissionCandidate {
  playerVisible: {
    lead: string;
    rumour: string;
    source?: string;
  };
  gmOnly?: {
    truth?: string;
    ifInvestigated?: string;
  };
  anchorRefs?: readonly string[];
}

const TRIVIAL_COLOUR_RE =
  /^(?:the\s+)?(?:weather|rain|sunshine|wind|clouds?|breeze|cobbles?|lanterns?|stew|ale|bread|prices?)\b/i;
const NO_OP_INVESTIGATION_RE =
  /\b(?:nothing\s+else|nothing\s+more|no\s+(?:new|further|additional)\s+(?:information|details|evidence|findings))\b[^.!?;]{0,60}\b(?:learned|discovered|found|revealed|uncovered)\b\s*[.!?;]*\s*$/i;

function tokenOverlapCount(
  a: ReadonlySet<string>,
  b: ReadonlySet<string>,
): number {
  let count = 0;
  for (const token of a) {
    if (b.has(token)) count += 1;
  }
  return count;
}

/**
 * Returns `true` when a rumour candidate represents a concrete situation or
 * consequential hook rather than harmless local colour. Deliberate false leads
 * and exaggerations remain eligible when they carry a concrete subject.
 */
export function isActionableRumourCandidate(
  candidate: RumourAdmissionCandidate,
): boolean {
  const lead = candidate.playerVisible.lead.trim();
  const rumour = candidate.playerVisible.rumour.trim();
  if (lead.length < 4 || rumour.length < 8) return false;
  const investigation = candidate.gmOnly?.ifInvestigated?.trim() ?? "";
  const hasInvestigableAngle =
    investigation.length > 0 && !NO_OP_INVESTIGATION_RE.test(investigation);
  const hasTruth = Boolean(candidate.gmOnly?.truth?.trim());
  if (candidate.gmOnly && !hasTruth && !hasInvestigableAngle) return false;
  if (!hasInvestigableAngle && TRIVIAL_COLOUR_RE.test(rumour)) return false;
  return true;
}

/**
 * Checks whether a rumour candidate duplicates or paraphrases an existing
 * scenario across nearby locations using normalised lead equality, subject
 * anchor overlap, or bounded semantic token overlap.
 */
export function isSemanticallyDuplicateRumour(
  candidate: RumourAdmissionCandidate,
  existingItems: readonly ScenarioItem[],
): boolean {
  const candLeadNorm = candidate.playerVisible.lead.trim().toLowerCase();
  const candLeadTokens = threadTopicWords(candidate.playerVisible.lead);
  const candBodyTokens = threadTopicWords(
    `${candidate.playerVisible.lead} ${candidate.playerVisible.rumour}`,
  );
  const candTruthTokens = candidate.gmOnly?.truth
    ? threadTopicWords(candidate.gmOnly.truth)
    : new Set<string>();

  for (const existing of existingItems) {
    if (existing.playerVisible.lead.trim().toLowerCase() === candLeadNorm) {
      return true;
    }
    const existingBodyTokens = threadTopicWords(
      `${existing.playerVisible.lead} ${existing.playerVisible.rumour}`,
    );
    const bodyOverlap = tokenOverlapCount(candBodyTokens, existingBodyTokens);
    const leadOverlap = tokenOverlapCount(
      candLeadTokens,
      threadTopicWords(existing.playerVisible.lead),
    );
    const minBodySize = Math.min(candBodyTokens.size, existingBodyTokens.size);
    if (bodyOverlap >= 3) return true;
    if (
      minBodySize > 0 &&
      bodyOverlap >= 2 &&
      leadOverlap >= 1 &&
      bodyOverlap / minBodySize >= 0.5
    ) {
      return true;
    }
    if (candTruthTokens.size > 0) {
      const truthOverlap = tokenOverlapCount(
        candTruthTokens,
        threadTopicWords(existing.gmOnly.truth),
      );
      if (truthOverlap >= 4) return true;
    }
  }
  return false;
}

function pruneUnheardPass(
  result: ScenarioItem[],
  neededRemovals: number,
  predicate: (item: ScenarioItem) => boolean,
): number {
  let removed = 0;
  for (let i = 0; i < result.length && removed < neededRemovals;) {
    const item = result[i]!;
    if (predicate(item)) {
      result.splice(i, 1);
      removed += 1;
    } else {
      i += 1;
    }
  }
  return removed;
}

/**
 * Prunes older unheard scenarios from other locations if adding new scenarios
 * would exceed MAX_SCENARIO_COLLECTION_ITEMS (8) or MAX_UNHEARD_SCENARIO_ITEMS (4).
 * Never prunes heard or manual/authored scenarios.
 */
export function pruneUnheardScenariosForNewBatch(
  items: ScenarioItem[],
  newCount: number,
  currentLocation?: LocationContext | null,
): ScenarioItem[] {
  const totalExcess = Math.max(
    0,
    items.length + newCount - MAX_SCENARIO_COLLECTION_ITEMS,
  );
  const currentUnheard = items.filter(
    (item) => item.knowledge === "unheard",
  ).length;
  const unheardExcess = Math.max(
    0,
    currentUnheard + newCount - MAX_UNHEARD_SCENARIO_ITEMS,
  );
  const excess = Math.max(totalExcess, unheardExcess);
  if (excess <= 0) return items;

  const result = [...items];
  const canPruneOtherLocation = (item: ScenarioItem) =>
    item.knowledge === "unheard" &&
    item.origin.kind !== "manual" &&
    (!currentLocation || !matchesScenarioLocation(item, currentLocation));
  const canPruneAnyUnheard = (item: ScenarioItem) =>
    item.knowledge === "unheard" && item.origin.kind !== "manual";

  const removedFirst = pruneUnheardPass(result, excess, canPruneOtherLocation);
  if (removedFirst < excess) {
    pruneUnheardPass(result, excess - removedFirst, canPruneAnyUnheard);
  }
  return result;
}

/**
 * Validates that a scenario being revealed belongs to the session's current location,
 * if the scenario is bound to a specific location.
 * Returns an error string if mismatched, or null if valid.
 */
export function validateRevealedScenarioLocation(
  candidate: AdventureSession,
  scenario: ScenarioItem,
): string | null {
  const loc = currentLocationContext(candidate);
  const isBound =
    Boolean(scenario.origin.batchTitle?.startsWith("Rumours in ")) ||
    Boolean(scenario.origin.sourceRecordId) ||
    scenario.anchorRefs.length > 0;

  if (loc && isBound && !matchesScenarioLocation(scenario, loc)) {
    return `Scenario ${scenario.id} does not match active location ${loc.name}`;
  }
  return null;
}
