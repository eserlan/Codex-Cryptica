import type {
  AdventureSession,
  EmergentThread,
  Place,
  ProvisionalFact,
  ScenarioItem,
} from "./types";

export type { AdventureSession } from "./types";

export const DEFAULT_ORACLE_ADVENTURE_CONTEXT_CHARS = 3500;
export const MAX_ORACLE_ADVENTURE_CONTEXT_CHARS = 6000;

export interface ProjectAdventurePlayContextOptions {
  maxChars?: number;
}

function truncateText(text: string, maxChars: number): string {
  if (maxChars <= 0) return "";
  if (text.length <= maxChars) return text;
  if (maxChars === 1) return "…";
  return `${text.slice(0, maxChars - 1).trimEnd()}…`;
}

function formatScenarioEvents(events: ScenarioItem["events"]): string[] {
  return events.slice(-3).map((ev) => {
    const vis = ev.visibility === "gm" ? "[GM Only] " : "";
    return `  Event (${ev.kind}): ${vis}${ev.text}`;
  });
}

function formatScenarioSummary(item: ScenarioItem): string {
  const title =
    item.goal || item.playerVisible.lead || item.playerVisible.rumour;
  const parts: string[] = [`- [${item.status}/${item.stage}] ${title}`];
  if (item.playerVisible.rumour) {
    parts.push(`  Rumour: ${item.playerVisible.rumour}`);
  }
  if (item.playerVisible.lead && item.playerVisible.lead !== item.goal) {
    parts.push(`  Lead: ${item.playerVisible.lead}`);
  }
  if (item.gmOnly?.truth) {
    parts.push(`  [GM Only] Truth: ${item.gmOnly.truth}`);
  }
  if (item.gmOnly?.ifInvestigated) {
    parts.push(`  [GM Only] If investigated: ${item.gmOnly.ifInvestigated}`);
  }
  if (item.events.length > 0) {
    parts.push(...formatScenarioEvents(item.events));
  }
  return parts.join("\n");
}

function formatEmergentThread(thread: EmergentThread): string {
  const parts: string[] = [`- [${thread.status}] ${thread.title}`];
  if (thread.goal) parts.push(`  Goal: ${thread.goal}`);
  if (thread.openQuestions.length > 0) {
    parts.push(`  Open questions: ${thread.openQuestions.join("; ")}`);
  }
  if (thread.knownConsequences.length > 0) {
    parts.push(`  Consequences: ${thread.knownConsequences.join("; ")}`);
  }
  if (thread.gmOnlyDevelopments.length > 0) {
    parts.push(
      `  [GM Only] Developments: ${thread.gmOnlyDevelopments.join("; ")}`,
    );
  }
  if (thread.outcome) {
    parts.push(
      `  Outcome (${thread.outcome.result}): ${thread.outcome.reason}`,
    );
  }
  return parts.join("\n");
}

function formatProvisionalFact(fact: ProvisionalFact): string {
  const vis = fact.visibility === "gm-only" ? " [GM Only]" : "";
  return `- (${fact.kind}${vis}) ${fact.name}: ${fact.summary}`;
}

function formatPlace(place: Place, isCurrent: boolean): string {
  const currentTag = isCurrent ? " (current)" : "";
  const relation = place.relation ? ` — ${place.relation}` : "";
  const aliases =
    place.aliases && place.aliases.length > 0
      ? ` [aliases: ${place.aliases.join(", ")}]`
      : "";
  return `- ${place.name}${currentTag}${relation}${aliases}`;
}

function buildNarrativeSection(session: AdventureSession): string | null {
  const story = session.storySoFar?.text?.trim();
  if (story) return `Story So Far:\n${story}`;
  const premise = session.premise?.trim();
  return premise ? `Premise:\n${premise}` : null;
}

function buildKnownFactsSection(session: AdventureSession): string | null {
  const knownFacts = session.visibleState?.knownFacts ?? [];
  if (knownFacts.length === 0) return null;
  return `Known Facts:\n${knownFacts.map((f) => `- ${f.text}`).join("\n")}`;
}

function formatHiddenEntry(
  label: string,
  entry: { status: string; text: string; revealCondition?: string },
): string {
  const cond = entry.revealCondition
    ? ` (reveal: ${entry.revealCondition})`
    : "";
  return `- ${label} [${entry.status}]: ${entry.text}${cond}`;
}

function buildHiddenStateSection(session: AdventureSession): string | null {
  const secrets = session.hiddenState?.secrets ?? [];
  const gmThreads = session.hiddenState?.gmThreads ?? [];
  if (secrets.length === 0 && gmThreads.length === 0) return null;

  const lines = [
    ...secrets.map((s) => formatHiddenEntry("Secret", s)),
    ...gmThreads.map((t) => formatHiddenEntry("GM Thread", t)),
  ];
  return `GM-Only Hidden State:\n${lines.join("\n")}`;
}

function buildScenariosSection(session: AdventureSession): string | null {
  const scenarios = session.scenarioCollection?.items ?? [];
  if (scenarios.length === 0) return null;
  return `Scenarios:\n${scenarios.map(formatScenarioSummary).join("\n")}`;
}

function buildEmergentSection(session: AdventureSession): string | null {
  const emergent = session.emergentThreads ?? [];
  if (emergent.length === 0) return null;
  return `Emergent Threads:\n${emergent.map(formatEmergentThread).join("\n")}`;
}

function buildProvisionalSection(session: AdventureSession): string | null {
  const dismissed = new Set(session.dismissedProvisionalFactIds ?? []);
  const provisional = (session.provisionalFacts ?? []).filter(
    (f) => !f.supersededById && !dismissed.has(f.id),
  );
  if (provisional.length === 0) return null;
  return `Provisional Facts:\n${provisional.map(formatProvisionalFact).join("\n")}`;
}

function buildPlacesSection(session: AdventureSession): string | null {
  const places = session.places ?? [];
  if (places.length === 0) return null;
  const lines = places.map((p) =>
    formatPlace(p, p.id === session.currentPlaceId),
  );
  return `Places:\n${lines.join("\n")}`;
}

function buildSections(session: AdventureSession): string[] {
  const candidates = [
    buildNarrativeSection(session),
    buildKnownFactsSection(session),
    buildHiddenStateSection(session),
    buildScenariosSection(session),
    buildEmergentSection(session),
    buildProvisionalSection(session),
    buildPlacesSection(session),
  ];
  return candidates.filter((s): s is string => s !== null);
}

/**
 * Projects a single committed AdventureSession into a read-only, bounded
 * `[Adventure Play — provisional]` text block for the Lore Oracle.
 */
export function projectAdventurePlayContext(
  session: AdventureSession,
  options: ProjectAdventurePlayContextOptions = {},
): string {
  const maxChars = Math.max(
    0,
    options.maxChars ?? DEFAULT_ORACLE_ADVENTURE_CONTEXT_CHARS,
  );
  if (maxChars === 0) return "";

  const header = `[Adventure Play — provisional]\nAdventure: ${session.title} (${session.status})`;
  if (header.length >= maxChars) {
    return truncateText(header, maxChars);
  }

  const sections = buildSections(session);
  if (sections.length === 0) {
    return header;
  }

  let output = header;
  for (const section of sections) {
    const separator = "\n\n";
    const remaining = maxChars - output.length - separator.length;
    if (remaining <= 0) break;

    if (section.length <= remaining) {
      output += separator + section;
    } else {
      const truncated = truncateText(section, remaining);
      if (truncated) {
        output += separator + truncated;
      }
      break;
    }
  }

  return output;
}

/**
 * Projects one or more AdventureSessions into a single bounded
 * `[Adventure Play — provisional]` context block. Returns `undefined` if no
 * sessions are provided.
 */
export function projectAdventurePlayContexts(
  sessions: readonly AdventureSession[],
  options: ProjectAdventurePlayContextOptions = {},
): string | undefined {
  if (sessions.length === 0) return undefined;
  if (sessions.length === 1) {
    const projected = projectAdventurePlayContext(sessions[0], {
      maxChars: options.maxChars ?? DEFAULT_ORACLE_ADVENTURE_CONTEXT_CHARS,
    });
    return projected || undefined;
  }

  const totalBudget = Math.max(
    0,
    options.maxChars ?? MAX_ORACLE_ADVENTURE_CONTEXT_CHARS,
  );
  if (totalBudget === 0) return undefined;

  const separator = "\n\n";
  const blocks: string[] = [];
  let usedChars = 0;

  for (let i = 0; i < sessions.length; i++) {
    const remainingSessions = sessions.length - i;
    const separatorOverhead = i > 0 ? separator.length : 0;
    const remainingBudget = totalBudget - usedChars - separatorOverhead;
    if (remainingBudget <= 0) break;

    const perSessionBudget = Math.floor(remainingBudget / remainingSessions);
    const projected = projectAdventurePlayContext(sessions[i], {
      maxChars: perSessionBudget,
    });
    if (!projected) continue;

    blocks.push(projected);
    usedChars += separatorOverhead + projected.length;
  }

  return blocks.length > 0 ? blocks.join(separator) : undefined;
}
