import type { VaultMinimal } from "schema";
import type { AISearchService } from "./config";
import { RetrievalDiagnostics } from "./context-retrieval-diagnostics";
import { hydrateContextCandidates } from "./context-retrieval-hydration";
import {
  searchContextCandidates,
  type RetrievalSearchResults,
} from "./context-retrieval-search";
import {
  hasRetrievalSubjectAnchor,
  resolveRetrievalSubjects,
} from "./context-retrieval-subject";
import {
  hasDistinctiveTerms,
  isUnrelatedSuggestedSearch,
} from "./retrieval-evidence";

function evaluateSearchEvidence(
  query: string,
  results: RetrievalSearchResults,
  vault: VaultMinimal,
  hasSubjectAnchor: boolean,
  lastEntityId?: string,
) {
  // Suggested hits may score highly with no lexical evidence. Only reject
  // them when the user has not anchored the turn to a record.
  const rejectedSuggestedHits =
    !hasSubjectAnchor && isUnrelatedSuggestedSearch(query, results, vault);
  const noRelevantMatch =
    rejectedSuggestedHits ||
    (!hasSubjectAnchor &&
      !lastEntityId &&
      results.length === 0 &&
      hasDistinctiveTerms(query));
  return { rejectedSuggestedHits, noRelevantMatch };
}

export async function retrieveContextCandidates({
  query,
  vault,
  searchService,
  lastEntityId,
  options,
}: {
  query: string;
  vault: VaultMinimal;
  searchService: AISearchService;
  lastEntityId?: string;
  options?: { pinnedEntityIds?: string[]; focusEntityIds?: string[] };
}) {
  const results = await searchContextCandidates(query, vault, searchService);
  const subjects = resolveRetrievalSubjects(
    query,
    results,
    vault,
    lastEntityId,
    options,
  );
  // Hydrate before checking evidence so lore-only hits remain eligible.
  const hydratedPinnedOverflow = await hydrateContextCandidates(vault, {
    ...subjects,
    lastEntityId,
    results,
  });
  const evidence = evaluateSearchEvidence(
    query,
    results,
    vault,
    hasRetrievalSubjectAnchor(subjects, vault, lastEntityId),
    lastEntityId,
  );
  const diagnostics = new RetrievalDiagnostics(vault.isGuest, results);
  if (evidence.rejectedSuggestedHits) diagnostics.rejectSuggested(results);
  return {
    ...subjects,
    ...evidence,
    lastEntityId,
    hydratedPinnedOverflow,
    diagnostics,
    primaryEntityId: evidence.rejectedSuggestedHits
      ? undefined
      : subjects.primaryEntityId,
    results: evidence.rejectedSuggestedHits ? [] : results,
  };
}
