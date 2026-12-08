import { describe, expect, it } from "vitest";
import { RetrievalDiagnostics } from "./context-retrieval-diagnostics";

describe("retrieval diagnostics", () => {
  it("uses search metadata ahead of fallback match types and retains delivered statuses", () => {
    const diagnostics = new RetrievalDiagnostics(false, [
      { id: "a", score: 0.8, matchType: "title" },
    ]);
    diagnostics.record("a", "omitted", "focus", "empty");
    diagnostics.record("a", "delivered", "focus");
    diagnostics.record("a", "omitted", undefined, "budget");
    diagnostics.record("b", "truncated", "pinned", "budget");
    diagnostics.record("b", "delivered");
    expect(diagnostics.candidates).toEqual([
      { id: "a", score: 0.8, matchType: "title", status: "delivered" },
      {
        id: "b",
        score: undefined,
        matchType: "pinned",
        status: "truncated",
        reason: "budget",
      },
    ]);
  });

  it("records rejected suggestions in order and never exposes guest diagnostics", () => {
    const results = [
      { id: "a", score: 1 },
      { id: "b", score: 0.8 },
    ];
    const diagnostics = new RetrievalDiagnostics(false, results);
    diagnostics.rejectSuggested(results);
    expect(diagnostics.candidates).toEqual(
      results.map((hit) => ({
        ...hit,
        matchType: undefined,
        status: "omitted",
        reason: "rejected-suggested",
      })),
    );
    const guest = new RetrievalDiagnostics(true, results);
    guest.rejectSuggested(results);
    guest.record("a", "delivered");
    expect(guest.candidates).toEqual([]);
  });
});
