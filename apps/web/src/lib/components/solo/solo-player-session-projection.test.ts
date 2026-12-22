import { describe, expect, it } from "vitest";
import { resolveSessionProjection } from "./solo-player-session-projection.js";
import { playerSession, playerTurn } from "./solo-player-test-fixtures.js";

describe("cached session projection", () => {
  it("handles append, replacement and truncation without exposing mutable cache arrays", () => {
    const session = playerSession();
    session.turns = [playerTurn()];
    const first = resolveSessionProjection(session, null);
    first.transcript.length = 0;
    expect(resolveSessionProjection(session, null).transcript).toHaveLength(1);
    session.turns.push({ ...playerTurn(2), narration: "The bell rings." });
    expect(resolveSessionProjection(session, null).turnCorpusLower).toContain(
      "the bell rings.",
    );
    session.turns[1] = { ...playerTurn(2), narration: "The ferry arrives." };
    const replacement = resolveSessionProjection(session, null);
    expect(replacement.turnCorpusLower).toContain("the ferry arrives.");
    expect(replacement.turnCorpusLower).not.toContain("the bell rings.");
    session.turns.length = 1;
    expect(resolveSessionProjection(session, null).transcript).toHaveLength(1);
    expect(
      resolveSessionProjection(session, null).turnCorpusLower,
    ).not.toContain("ferry");
  });
  it("invalidates cached guards when hidden state changes and fails closed without a required package", () => {
    const session = playerSession();
    session.turns = [playerTurn()];
    expect(
      resolveSessionProjection(session, null).guard.safeText("Hidden bell"),
    ).toBe("Hidden bell");
    session.hiddenState.secrets.push({
      id: "hidden",
      text: "Hidden bell",
      status: "hidden",
    });
    expect(
      resolveSessionProjection(session, null).guard.safeText("Hidden bell"),
    ).toBeNull();
    session.sourcePackage = {
      packageId: "pkg",
      version: "1",
      formatVersion: "1",
      hash: "hash",
    };
    const closed = resolveSessionProjection(session, null);
    expect(closed.guard.safeText("Anything")).toBeNull();
    expect(closed.turnCorpusLower).toBe("");
    expect(closed.transcript[0].narration).toBe(
      "Some details from this scene are hidden.",
    );
  });
});
