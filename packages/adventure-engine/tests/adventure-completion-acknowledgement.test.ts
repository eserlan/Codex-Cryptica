import { describe, expect, it } from "vitest";
import { acknowledgeAdventureCompletion } from "../src/adventure-completion-acknowledgement";
import { session } from "./reducer-fixtures";
import { pendingRoll } from "./thread-outcome-fixtures";

describe("adventure completion acknowledgement", () => {
  it("records a trimmed ID on a copy, retaining the most recent 32 acknowledgements", () => {
    const s = session();
    s.acknowledgedOutcomeIds = Array.from(
      { length: 32 },
      (_, i) => `event-${i}`,
    );
    const before = structuredClone(s);
    const now = "2026-11-11T12:00:00.000Z";
    const result = acknowledgeAdventureCompletion(
      s,
      " new-event ",
      s.revision,
      now,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.reason);
    expect(result.changed).toBe(true);
    expect(result.session.acknowledgedOutcomeIds).toEqual([
      ...before.acknowledgedOutcomeIds!.slice(1),
      "new-event",
    ]);
    expect(result.session.revision).toBe(s.revision + 1);
    expect(result.session.updatedAt).toBe(now);
    expect(result.session.turns).toEqual(s.turns);
    expect(s).toEqual(before);
    expect(
      acknowledgeAdventureCompletion(
        result.session,
        " new-event ",
        result.session.revision,
      ),
    ).toEqual({ ok: true, session: result.session, changed: false });
  });

  it("defaults the timestamp to the session and keeps repeated acknowledgements on the same object", () => {
    const s = session();
    const first = acknowledgeAdventureCompletion(s, "event", s.revision);
    if (!first.ok) throw new Error(first.reason);
    expect(first.session.updatedAt).toBe(s.updatedAt);
    const repeat = acknowledgeAdventureCompletion(
      first.session,
      "event",
      first.session.revision,
    );
    if (!repeat.ok) throw new Error(repeat.reason);
    expect(repeat.session).toBe(first.session);
    expect(repeat.changed).toBe(false);
  });

  it("rejects stale revisions, archived sessions and pending rolls before recording an event", () => {
    const s = session();
    s.status = "archived";
    s.pendingRoll = pendingRoll();
    expect(acknowledgeAdventureCompletion(s, "event", s.revision + 1)).toEqual({
      ok: false,
      reason: "stale-revision",
    });
    expect(acknowledgeAdventureCompletion(s, "event", s.revision)).toEqual({
      ok: false,
      reason: "read-only-session",
    });
    s.status = "active";
    expect(acknowledgeAdventureCompletion(s, "event", s.revision)).toEqual({
      ok: false,
      reason: "pending-roll",
    });
    expect(s.acknowledgedOutcomeIds ?? []).toEqual([]);
  });

  it.each(["", "   ", "x".repeat(161)])(
    "rejects an empty or oversized event ID (%#)",
    (eventId) => {
      const s = session();
      const before = structuredClone(s);
      expect(acknowledgeAdventureCompletion(s, eventId, s.revision)).toEqual({
        ok: false,
        reason: "invalid-event",
      });
      expect(s).toEqual(before);
    },
  );

  it("leaves the original untouched when the durable state budget is exceeded", () => {
    const s = session();
    s.visibleState.knownFacts = Array.from({ length: 70 }, (_, i) => ({
      id: `fact-${i}`,
      text: "x".repeat(4000),
      source: "provisional",
    }));
    const before = structuredClone(s);
    expect(acknowledgeAdventureCompletion(s, "event", s.revision)).toEqual({
      ok: false,
      reason: "state-budget-exceeded",
    });
    expect(s).toEqual(before);
  });
});
