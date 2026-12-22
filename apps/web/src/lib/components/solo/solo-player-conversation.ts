import type {
  AdventureSession,
  CommittedAdventureTurn,
} from "@codex/adventure-engine";
import type {
  SoloPlayerTurn,
  SoloPlayerOocExchange,
} from "./solo-player-types.js";
import type { TextGuard } from "./solo-player-text.js";

const SAFE_OOC_FAILED_MESSAGE = "Couldn't answer that question right now.";
const SAFE_OOC_REDACTED_ANSWER = "I can't share hidden details about that.";
const SAFE_TURN_REDACTED_NARRATION = "Some details from this scene are hidden.";

export function projectTranscript(
  turns: readonly CommittedAdventureTurn[],
  guard: TextGuard,
): SoloPlayerTurn[] {
  return turns.map((turn) => {
    const safeCause = guard.safeText(turn.timeAdvance?.cause);
    const timeAdvance =
      turn.timeAdvance && safeCause
        ? { minutes: turn.timeAdvance.minutes, cause: safeCause }
        : undefined;
    const suggestedActions = (turn.suggestedActions ?? [])
      .map((action) => guard.safeText(action))
      .filter((action): action is string => action !== null);
    const hasNarration =
      typeof turn.narration === "string" && Boolean(turn.narration.trim());
    const narration = hasNarration
      ? (guard.safeText(turn.narration) ?? SAFE_TURN_REDACTED_NARRATION)
      : "";
    return {
      sequence: turn.sequence,
      playerAction: turn.playerAction,
      narration,
      committedAt: turn.committedAt,
      ...(timeAdvance ? { timeAdvance } : {}),
      suggestedActions,
    };
  });
}

function projectSingleOocExchange(
  exchange: NonNullable<AdventureSession["oocExchanges"]>[number],
  guard: TextGuard,
): SoloPlayerOocExchange {
  const safeConflict = guard.safeText(exchange.conflictNotice) ?? undefined;
  if (exchange.status === "failed") {
    return {
      id: exchange.id,
      question: exchange.question,
      status: "failed",
      afterTurnCount: exchange.afterTurnCount,
      ...(safeConflict ? { conflictNotice: safeConflict } : {}),
      errorMessage: SAFE_OOC_FAILED_MESSAGE,
    };
  }
  if (exchange.status === "pending") {
    return {
      id: exchange.id,
      question: exchange.question,
      status: "pending",
      afterTurnCount: exchange.afterTurnCount,
    };
  }
  const hasAnswer =
    typeof exchange.answer === "string" && Boolean(exchange.answer.trim());
  const answer = hasAnswer
    ? (guard.safeText(exchange.answer) ?? SAFE_OOC_REDACTED_ANSWER)
    : undefined;
  return {
    id: exchange.id,
    question: exchange.question,
    ...(answer ? { answer } : {}),
    status: "answered",
    afterTurnCount: exchange.afterTurnCount,
    ...(safeConflict ? { conflictNotice: safeConflict } : {}),
  };
}

export function projectOocExchanges(
  session: AdventureSession,
  guard: TextGuard,
): SoloPlayerOocExchange[] {
  return (session.oocExchanges ?? []).map((exchange) =>
    projectSingleOocExchange(exchange, guard),
  );
}
