import { validateDurableStateBudget } from "./schemas";
import type { AdventureSession } from "./types";

export type AcknowledgeCompletionResult =
  | { ok: true; session: AdventureSession; changed: boolean }
  | {
      ok: false;
      reason:
        | "stale-revision"
        | "read-only-session"
        | "pending-roll"
        | "invalid-event"
        | "state-budget-exceeded";
    };

/**
 * Non-destructively records that the player has seen/dismissed a completion
 * epilogue so reload, retry, or mode switches never repeat it.
 */
export function acknowledgeAdventureCompletion(
  session: AdventureSession,
  eventId: string,
  expectedRevision: number,
  now = session.updatedAt,
): AcknowledgeCompletionResult {
  if (session.revision !== expectedRevision) {
    return { ok: false, reason: "stale-revision" };
  }
  if (session.status !== "active") {
    return { ok: false, reason: "read-only-session" };
  }
  if (session.pendingRoll) {
    return { ok: false, reason: "pending-roll" };
  }
  const trimmed = eventId.trim();
  if (!trimmed || trimmed.length > 160) {
    return { ok: false, reason: "invalid-event" };
  }
  const existing = session.acknowledgedOutcomeIds ?? [];
  if (existing.includes(trimmed)) {
    return { ok: true, session, changed: false };
  }
  const copy = structuredClone(session);
  copy.acknowledgedOutcomeIds = [...existing, trimmed].slice(-32);
  copy.revision += 1;
  copy.updatedAt = now;
  if (!validateDurableStateBudget(copy)) {
    return { ok: false, reason: "state-budget-exceeded" };
  }
  return { ok: true, session: copy, changed: true };
}
