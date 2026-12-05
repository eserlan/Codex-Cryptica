import { threadTopicWords } from "./dialogue-pacing";
import { countOverlap } from "./emergent-thread-collections";
import { collectTurnFacts } from "./emergent-thread-evidence";
import type {
  AdventureSession,
  CommittedAdventureTurn,
  EmergentThread,
  ProvisionalFact,
} from "./types";

const IMPERATIVE_ACTION_PREFIX_RE =
  /^(?:i\s+)?(?:inspect|examine|check|search|look\s+(?:at|around|for)|ask|question|inquire|investigate|probe|read|open|follow|talk|speak|go|head|walk|return|report)\b\s*(?:the\s+)?/i;

const NARRATION_FRAGMENT_RE =
  /^(?:you\s+|standing\s+(?:near|by|at|in)\b|the\s+(?:air|rain|wind|lanterns?|cobbles?)\b)/i;

const DANGLING_CLAUSE_RE =
  /\b(?:the|a|an|to|of|for|with|and|or|in|on|at)\s*\.{0,3}$/i;

function clipThreadTitleAtBoundary(text: string, maxLen = 120): string {
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (trimmed.length <= maxLen) return trimmed;
  const slice = trimmed.slice(0, maxLen - 1);
  const lastSpace = slice.lastIndexOf(" ");
  const bounded =
    lastSpace > Math.floor(maxLen * 0.5) ? slice.slice(0, lastSpace) : slice;
  return `${bounded.trimEnd()}…`;
}

export function isLowSignalThreadTitle(title: string): boolean {
  const trimmed = title.trim();
  if (!trimmed || trimmed === "Improvised investigation") return true;
  if (IMPERATIVE_ACTION_PREFIX_RE.test(trimmed)) return true;
  if (NARRATION_FRAGMENT_RE.test(trimmed)) return true;
  if (/\.{3}$|…$/.test(trimmed)) return true;
  return DANGLING_CLAUSE_RE.test(trimmed);
}

function matchingObjectiveOrSituation(
  session: AdventureSession,
  tokens: readonly string[],
): string | undefined {
  for (const obj of session.visibleState.objectives) {
    const candTokens = [...threadTopicWords(obj.text)];
    if (countOverlap(candTokens, tokens) >= 1) {
      return clipThreadTitleAtBoundary(obj.text, 120);
    }
  }
  const sitText = session.visibleState.situation?.text?.trim();
  if (sitText && sitText.length <= 80 && !NARRATION_FRAGMENT_RE.test(sitText)) {
    const sitTokens = [...threadTopicWords(sitText)];
    if (countOverlap(sitTokens, tokens) >= 1) {
      return clipThreadTitleAtBoundary(sitText, 120);
    }
  }
  return undefined;
}

function deriveSemanticCaseTitle(
  session: AdventureSession,
  tokens: readonly string[],
  facts: readonly ProvisionalFact[],
  thread?: Pick<EmergentThread, "goal" | "linkedScenarioId" | "linkedFactIds">,
): string | undefined {
  if (thread?.goal?.trim()) {
    return clipThreadTitleAtBoundary(thread.goal, 120);
  }
  if (thread?.linkedScenarioId) {
    const scenario = session.scenarioCollection?.items.find(
      (item) =>
        item.id === thread.linkedScenarioId && item.knowledge === "heard",
    );
    if (scenario?.playerVisible.lead?.trim()) {
      return clipThreadTitleAtBoundary(scenario.playerVisible.lead, 120);
    }
  }
  const candidateFacts =
    facts.length > 0
      ? facts
      : session.provisionalFacts.filter((f) =>
          thread?.linkedFactIds.includes(f.id),
        );
  const firstFact = candidateFacts.find(
    (f) => f.visibility === "player-visible",
  );
  if (firstFact) {
    return clipThreadTitleAtBoundary(
      `${firstFact.name}: ${firstFact.summary}`,
      120,
    );
  }
  const caseSubject = matchingObjectiveOrSituation(session, tokens);
  if (caseSubject) return caseSubject;

  const recurringFact = session.visibleState.knownFacts.find(
    (f) =>
      !NARRATION_FRAGMENT_RE.test(f.text.trim()) &&
      countOverlap([...threadTopicWords(f.text)], tokens) >= 2,
  );
  if (recurringFact) {
    return clipThreadTitleAtBoundary(recurringFact.text, 120);
  }
  return undefined;
}

export function deriveThreadTitle(
  session: AdventureSession,
  turn: CommittedAdventureTurn,
  facts: readonly ProvisionalFact[],
  tokens: readonly string[],
): string {
  const semantic = deriveSemanticCaseTitle(session, tokens, facts);
  if (semantic) return semantic;

  const cleanedAction = turn.playerAction
    .trim()
    .replace(IMPERATIVE_ACTION_PREFIX_RE, "");
  return (
    clipThreadTitleAtBoundary(cleanedAction, 120) ||
    clipThreadTitleAtBoundary(turn.playerAction, 120) ||
    "Improvised investigation"
  );
}

export function refineThreadTitle(
  thread: EmergentThread,
  session: AdventureSession,
  turn: CommittedAdventureTurn,
  tokens: readonly string[],
): string {
  if (thread.userEditedTitle) return thread.title;
  if (!isLowSignalThreadTitle(thread.title)) return thread.title;
  const turnFacts = collectTurnFacts(turn, session);
  const mergedTokens = [...new Set([...thread.topicTokens, ...tokens])];
  const candidate = deriveSemanticCaseTitle(
    session,
    mergedTokens,
    turnFacts,
    thread,
  );
  if (candidate && !isLowSignalThreadTitle(candidate)) {
    return candidate;
  }
  return thread.title;
}
