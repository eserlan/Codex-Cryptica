import type { OracleRetrievedCandidateDiagnostic } from "@codex/oracle-engine";
import type { RetrievalSearchResults } from "./context-retrieval-search";

export class RetrievalDiagnostics {
  private readonly searchMetaById = new Map<
    string,
    RetrievalSearchResults[number]
  >();
  private readonly byId = new Map<string, OracleRetrievedCandidateDiagnostic>();

  constructor(
    private readonly isGuest: boolean,
    results: RetrievalSearchResults,
  ) {
    for (const result of results) this.searchMetaById.set(result.id, result);
  }

  recordCandidate(entry: OracleRetrievedCandidateDiagnostic) {
    if (this.isGuest) return;
    const existing = this.byId.get(entry.id);
    if (
      existing &&
      (existing.status === "delivered" || existing.status === "truncated")
    )
      return;
    this.byId.set(entry.id, entry);
  }

  record(
    id: string,
    status: OracleRetrievedCandidateDiagnostic["status"],
    fallbackMatchType?: string,
    reason?: string,
  ) {
    const meta = this.searchMetaById.get(id);
    this.recordCandidate({
      id,
      matchType: meta?.matchType ?? fallbackMatchType,
      score: meta?.score,
      status,
      ...(reason ? { reason } : {}),
    });
  }

  rejectSuggested(results: RetrievalSearchResults) {
    for (const result of results) {
      this.recordCandidate({
        id: result.id,
        matchType: result.matchType,
        score: result.score,
        status: "omitted",
        reason: "rejected-suggested",
      });
    }
  }

  get candidates() {
    return Array.from(this.byId.values());
  }
}
