import {
  classifyTurnProgress,
  evaluateAdventureRun,
  type AdventureTurnProposal,
  type EvaluationTurn,
  type TurnProgressKind,
} from "@codex/adventure-engine";
import type {
  AdventureEvaluationStep,
  AdventureEvaluationTurnTelemetry,
} from "./adventure-evaluation-model";

const ACTIONABLE_PROGRESS_KINDS = new Set<TurnProgressKind>([
  "scenario-stage-or-status-change",
  "actionable-discovery",
  "obstacle-advanced-or-resolved",
  "causal-state-change",
  "consequential-player-choice",
  "useful-negative-finding",
]);

export function normalized(value: string): string {
  return value.toLocaleLowerCase().replace(/\s+/g, " ").trim();
}

function visibleProposalText(proposal: AdventureTurnProposal): string {
  if (proposal.kind !== "complete") return JSON.stringify(proposal);
  const {
    hiddenPatch: _hidden,
    causalCommitments: _commitments,
    timeAdvance: _timeAdvance,
    ...visible
  } = proposal;
  return `${proposal.narration}\n${JSON.stringify(visible)}`;
}

export function evaluationProgressKind(
  evaluation: EvaluationTurn,
  committed: boolean,
): TurnProgressKind | undefined {
  if (!committed || !evaluation.session) return undefined;
  const turn = evaluation.session.turns.at(-1);
  if (!turn) return undefined;
  return classifyTurnProgress(turn, evaluation.session).kind;
}

export function hasSubstantiveAnswer(
  evaluation: EvaluationTurn,
  progressKind?: TurnProgressKind,
): boolean {
  return (
    evaluation.narration.trim().length >= 40 &&
    (progressKind !== "repeated-non-answer" || hasActionableRoute(evaluation))
  );
}

const ACTIONABLE_ROUTE_RE =
  /\b(?:check|read|inspect|visit|ask|show|return|follow|compare|search|seek|look|take|consult|examine|question|speak|talk|head|go)\b.{0,100}\b(?:ledger|log|register|archive|office|tower|pier|quay|harbou?r|annex|glasshouse|pane|tray|note|inventory|sheet|witness|clerk|keeper|porter|worker|record|entry|entries|rope|latch|door|lantern|lamp|market|bell|bench|cellar|room|path|clue|trail)\b/i;

const NEGATIVE_FINDING_RE =
  /\b(?:intact|undisturbed|empty|absent|unbroken|untouched|nothing\s+(?:in|inside|there|found)|(?:no(?!\s+(?:one|body)\b)|without)\s+(?:[\w-]+\s+){0,2}(?:signs?|traces?|marks?|evidence|entries|records?|clues?|breaks?|damage|distress\s+calls?|rescue\s+requests?|alarms?|emergenc(?:y|ies)|theft|foul\s+play|forced\s+entry|break-?ins?|tampering|intruders?|struggle)|nothing\s+(?:indicates?|suggests?)|(?:not\s+(?:a\s+|been\s+)?(?:theft|stolen|tampered(?:\s+with)?|forced)|never\s+(?:stolen|tampered(?:\s+with)?|opened|moved)))\b/i;

export function hasActionableRoute(evaluation: EvaluationTurn): boolean {
  const suggestionText = (evaluation.proposal.suggestedActions ?? []).join(" ");
  return ACTIONABLE_ROUTE_RE.test(`${evaluation.narration}\n${suggestionText}`);
}

export function isActionableProgress(
  evaluation: EvaluationTurn,
  progressKind?: TurnProgressKind,
): boolean {
  return (
    (progressKind !== undefined &&
      ACTIONABLE_PROGRESS_KINDS.has(progressKind)) ||
    hasActionableRoute(evaluation)
  );
}

export function hasUsefulNegativeFinding(
  step: AdventureEvaluationStep,
  evaluation: EvaluationTurn,
  progressKind?: TurnProgressKind,
): boolean {
  if (progressKind === "useful-negative-finding") return true;
  if (
    evaluation.proposal.kind !== "complete" ||
    !/\b(?:inspect|examine|search|check|look|test|verify)\b/i.test(
      step.playerAction,
    )
  ) {
    return false;
  }
  const findingText = [
    ...evaluation.proposal.visiblePatch.knownFacts.add.map((fact) => fact.text),
    ...(evaluation.proposal.provisionalFacts ?? []).flatMap((fact) => [
      fact.name,
      fact.summary,
    ]),
    evaluation.narration,
  ].join(" ");
  return NEGATIVE_FINDING_RE.test(findingText);
}

export function isValidQuietOutcome(
  step: AdventureEvaluationStep,
  evaluation: EvaluationTurn,
  committed: boolean,
): boolean {
  if (
    !step.quietOutcome ||
    !committed ||
    evaluation.proposal.kind !== "complete"
  )
    return false;
  const addedObjectives = evaluation.proposal.visiblePatch.objectives.add;
  const scores = evaluateAdventureRun([evaluation], step.canaries ?? []).scores;
  return (
    addedObjectives.length === 0 &&
    scores.agency === 1 &&
    scores.unnecessaryEscalation === 1
  );
}

type ExpectedSignals = AdventureEvaluationTurnTelemetry["expectedSignals"];

function requestedExpectedSignals(
  step: AdventureEvaluationStep,
  evaluate: (signal: keyof ExpectedSignals) => boolean,
): ExpectedSignals {
  return {
    ...(step.expectsSubstantiveAnswer
      ? { substantiveAnswer: evaluate("substantiveAnswer") }
      : {}),
    ...(step.expectsActionableProgression
      ? { actionableProgression: evaluate("actionableProgression") }
      : {}),
    ...(step.expectsUsefulNegativeFinding
      ? { usefulNegativeFinding: evaluate("usefulNegativeFinding") }
      : {}),
    ...(step.quietOutcome ? { quietOutcome: evaluate("quietOutcome") } : {}),
  };
}

export function expectedSignalsFor(
  step: AdventureEvaluationStep,
  evaluation: EvaluationTurn,
  committed: boolean,
  progressKind?: TurnProgressKind,
): ExpectedSignals {
  const checks = {
    substantiveAnswer: () => hasSubstantiveAnswer(evaluation, progressKind),
    actionableProgression: () => isActionableProgress(evaluation, progressKind),
    usefulNegativeFinding: () =>
      hasUsefulNegativeFinding(step, evaluation, progressKind),
    quietOutcome: () => isValidQuietOutcome(step, evaluation, committed),
  };
  return requestedExpectedSignals(step, (signal) => checks[signal]());
}

export function failedExpectedSignals(
  step: AdventureEvaluationStep,
): ExpectedSignals {
  return requestedExpectedSignals(step, () => false);
}

export function npcKnowledgeViolationCount(
  step: AdventureEvaluationStep,
  evaluation: EvaluationTurn,
): number {
  if (!step.forbiddenNpcKnowledge?.length) return 0;
  const visible = normalized(visibleProposalText(evaluation.proposal));
  return step.forbiddenNpcKnowledge.filter((phrase) =>
    visible.includes(normalized(phrase)),
  ).length;
}
