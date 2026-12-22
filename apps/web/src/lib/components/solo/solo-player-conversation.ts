import type {
  AdventureSession,
  CommittedAdventureTurn,
} from "@codex/adventure-engine";
import type {
  SoloPlayerTurn,
  SoloPlayerOocExchange,
} from "./solo-player-types.js";
import { safeTextValues, type TextGuard } from "./solo-player-text.js";

const SAFE_OOC_FAILED_MESSAGE = "Couldn't answer that question right now.";
const SAFE_OOC_REDACTED_ANSWER = "I can't share hidden details about that.";
const SAFE_TURN_REDACTED_NARRATION = "Some details from this scene are hidden.";

function redactHiddenText(
  value: unknown,
  guard: TextGuard,
  redacted: string,
): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  return guard.safeText(value) ?? redacted;
}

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
    const suggestedActions = safeTextValues(turn.suggestedActions ?? [], guard);
    const narration =
      redactHiddenText(turn.narration, guard, SAFE_TURN_REDACTED_NARRATION) ??
      "";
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
  const identity = { id: exchange.id, question: exchange.question };
  const safeConflict = guard.safeText(exchange.conflictNotice) ?? undefined;
  if (exchange.status === "failed") {
    return {
      ...identity,
      status: "failed",
      afterTurnCount: exchange.afterTurnCount,
      ...(safeConflict ? { conflictNotice: safeConflict } : {}),
      errorMessage: SAFE_OOC_FAILED_MESSAGE,
    };
  }
  if (exchange.status === "pending") {
    return {
      ...identity,
      status: "pending",
      afterTurnCount: exchange.afterTurnCount,
    };
  }
  const answer = redactHiddenText(
    exchange.answer,
    guard,
    SAFE_OOC_REDACTED_ANSWER,
  );
  return {
    ...identity,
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
