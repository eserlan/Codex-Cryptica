import type { AdventureSession, ScenarioItem, ScenarioPressure } from "./types";

const DEAD_DESCRIPTOR_RE =
  /\b(?:murdered|slain|killed|dead|deceased|corpse|victim|body\s+of)\b/i;

const SUPERNATURAL_AGENCY_RE =
  /\b(?:ghost|specter|spectre|wraith|spirit|lich|undead|reanimated|risen|revenant|haunting|haunts|curse|cursed|supernatural|posthumous)\b/i;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function actorNameRegex(actorName: string): RegExp | null {
  const trimmed = actorName.trim();
  if (!trimmed || trimmed.toLowerCase() === "unknown") return null;
  const escaped = escapeRegex(trimmed);
  return new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, "iu");
}

function actorNameMatchesContext(actorName: string, text: string): boolean {
  const re = actorNameRegex(actorName);
  return re ? re.test(text) : false;
}

function hasSupernaturalException(
  actorName: string,
  contextTexts: readonly string[],
  explicitFlag?: boolean,
): boolean {
  if (explicitFlag) return true;
  if (SUPERNATURAL_AGENCY_RE.test(actorName)) return true;
  return contextTexts.some(
    (text) =>
      SUPERNATURAL_AGENCY_RE.test(text) &&
      actorNameMatchesContext(actorName, text),
  );
}

function isActorMarkedDeadInText(
  actorName: string,
  contextTexts: readonly string[],
): boolean {
  if (DEAD_DESCRIPTOR_RE.test(actorName)) return true;
  const trimmed = actorName.trim();
  if (!trimmed) return false;
  const escaped = escapeRegex(trimmed);
  const deadPhraseRe = new RegExp(
    `(?:\\b(?:murdered|slain|killed|dead|deceased)\\s+(?:body\\s+of\\s+)?(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])|(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])[^.;\\n]{0,40}\\b(?:is|was|found|lies|remained)\\s+(?:dead|murdered|slain|killed|deceased)\\b)`,
    "iu",
  );
  return contextTexts.some((text) => deadPhraseRe.test(text));
}

function deadPackageActorMatches(
  actorName: string,
  actorId: string | undefined,
  deadActor: NonNullable<
    NonNullable<AdventureSession["packageProgress"]>["actors"]
  >[number],
  session: AdventureSession,
): boolean {
  if (actorId && deadActor.actorId === actorId) return true;
  const normalized = actorName.trim().toLowerCase();
  if (deadActor.actorId.toLowerCase() === normalized) return true;

  const linkedPerson = (session.people ?? []).find(
    (person) =>
      person.id === deadActor.actorId ||
      person.sourceRecordId === deadActor.actorId,
  );
  if (
    linkedPerson &&
    [linkedPerson.name, ...(linkedPerson.aliases ?? [])].some(
      (alias) => alias.trim().toLowerCase() === normalized,
    )
  ) {
    return true;
  }

  const linkedSource = (session.sourceRecords ?? []).find(
    (record) => record.recordId === deadActor.actorId,
  );
  if (linkedSource?.displayName.trim().toLowerCase() === normalized) {
    return true;
  }

  return deadActor.facts.some((fact) =>
    actorNameMatchesContext(actorName, fact),
  );
}

function isActorDeadInPackageProgress(
  actorName: string,
  actorId: string | undefined,
  session: AdventureSession | undefined,
): boolean {
  if (!session?.packageProgress?.actors?.length) return false;
  return session.packageProgress.actors.some(
    (actor) =>
      actor.status === "dead" &&
      deadPackageActorMatches(actorName, actorId, actor, session),
  );
}

/**
 * Selects the first living/eligible pressure actor from candidate names/factions.
 * Skips dead/murdered/victim actors unless supernatural agency is established.
 * Returns "Unknown" rather than inventing an antagonist when none is eligible.
 */
export function selectEligiblePressureActor(
  candidates: readonly string[],
  contextTexts: readonly string[] = [],
  supernaturalAgency = false,
): string {
  for (const candidate of candidates) {
    const trimmed = candidate.trim();
    if (!trimmed) continue;
    const isDead = isActorMarkedDeadInText(trimmed, contextTexts);
    if (
      !isDead ||
      hasSupernaturalException(trimmed, contextTexts, supernaturalAgency)
    ) {
      return trimmed;
    }
  }
  return "Unknown";
}

function collectSessionContextTexts(
  scenario: ScenarioItem,
  session: AdventureSession | undefined,
): string[] {
  const texts: string[] = [
    scenario.playerVisible.rumour,
    scenario.gmOnly.truth,
    ...(scenario.gmOnly.ifInvestigated ? [scenario.gmOnly.ifInvestigated] : []),
    ...(scenario.pressure
      ? [scenario.pressure.progression, scenario.pressure.expectedConsequence]
      : []),
    ...scenario.events.map((e) => e.text),
  ];
  if (session) {
    for (const fact of session.visibleState?.knownFacts ?? []) {
      texts.push(fact.text);
    }
    for (const fact of session.provisionalFacts ?? []) {
      texts.push(`${fact.name}: ${fact.summary}`);
    }
  }
  return texts;
}

function deactivatePressure(
  pressure: ScenarioPressure,
  stance: string,
  reason: string,
): ScenarioPressure {
  return {
    ...pressure,
    status: "inactive",
    historicalStance: pressure.historicalStance ?? pressure.currentStance,
    historicalActor: pressure.historicalActor ?? pressure.actor,
    currentStance: stance,
    deactivatedReason: reason,
  };
}

/**
 * Reconciles a scenario's operational pressure against its outcome status and
 * actor liveness while preserving historical stance/actor provenance.
 */
export function reconcileScenarioPressure(
  scenario: ScenarioItem,
  session?: AdventureSession,
): ScenarioPressure | undefined {
  const pressure = scenario.pressure;
  if (!pressure) return undefined;

  if (scenario.status !== "open") {
    const outcomeLabel = scenario.outcome?.result ?? scenario.status;
    return deactivatePressure(
      pressure,
      `Inactive (${outcomeLabel})`,
      `outcome:${outcomeLabel}`,
    );
  }

  if (pressure.status === "inactive") return pressure;

  const contextTexts = collectSessionContextTexts(scenario, session);
  const dead =
    isActorDeadInPackageProgress(pressure.actor, pressure.actorId, session) ||
    isActorMarkedDeadInText(pressure.actor, contextTexts);

  if (
    dead &&
    !hasSupernaturalException(
      pressure.actor,
      contextTexts,
      pressure.supernaturalAgency,
    )
  ) {
    return deactivatePressure(
      pressure,
      "Inactive (actor dead/unavailable)",
      "actor-dead-or-inactive",
    );
  }

  return pressure;
}

/** Returns true only if the scenario has live, active operational pressure. */
export function isScenarioPressureActive(
  scenario: ScenarioItem,
  session?: AdventureSession,
): boolean {
  if (scenario.status !== "open" || !scenario.pressure) return false;
  const reconciled = reconcileScenarioPressure(scenario, session);
  return reconciled?.status !== "inactive";
}

/** Reconciles all scenario pressures in `session` in place after state updates. */
export function reconcileSessionScenarioPressures(
  session: AdventureSession,
): void {
  for (const scenario of session.scenarioCollection?.items ?? []) {
    if (!scenario.pressure) continue;
    scenario.pressure = reconcileScenarioPressure(scenario, session);
  }
}
