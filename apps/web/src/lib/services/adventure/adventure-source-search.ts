import type { AdventureSession } from "@codex/adventure-engine";
import {
  remainingRecords,
  withoutAnchored,
  type AdventureSearchHydrationOutcome,
  type AdventureSourceResolver,
} from "./adventure-context-records";
import type { AdventureRetrievalDiagnostics } from "./adventure-retrieval-diagnostics";
import {
  createPeriodPolicy,
  isEligibleForPurpose,
} from "./adventure-source-projection";

const MAX_SEARCH_WINDOW = 2048;

/** Search the Vault without changing the adapter's optional-argument contract. */
export async function searchSources(
  resolver: AdventureSourceResolver,
  session: AdventureSession,
  terms: Array<string | undefined>,
  trace?: AdventureRetrievalDiagnostics,
  scenarioQueryChars = 0,
  limitOverride?: number,
  includeHidden = true,
) {
  const query = terms.filter(Boolean).join(" ");
  trace?.query(query.length, scenarioQueryChars);
  let rankedIds: string[] | undefined;
  let hydration: AdventureSearchHydrationOutcome[] | undefined;
  const onCandidates: Parameters<AdventureSourceResolver["search"]>[3] = (
    ids,
    outcomes,
  ) => {
    rankedIds = ids;
    hydration = outcomes;
  };
  const limit = limitOverride ?? Math.min(8, remainingRecords(session));
  const searchOptions = includeHidden ? undefined : { includeHidden: false };
  const records = await (
    trace || searchOptions
      ? resolver.search(
          session.vaultId,
          query,
          limit,
          onCandidates,
          ...(searchOptions ? [searchOptions] : []),
        )
      : resolver.search(session.vaultId, query, limit)
  ).catch((error) => {
    trace?.failed();
    throw error;
  });
  const policy = await createPeriodPolicy(resolver, session);
  return { records, policy, rankedIds, hydration };
}

async function searchEligibleWindow(
  resolver: AdventureSourceResolver,
  session: AdventureSession,
  terms: Array<string | undefined>,
  limit: number,
  includeHidden: boolean,
  trace?: AdventureRetrievalDiagnostics,
) {
  const result = await searchSources(
    resolver,
    session,
    terms,
    trace,
    0,
    limit,
    includeHidden,
  );
  const eligible = withoutAnchored(session, result.records).filter((record) =>
    isEligibleForPurpose(record, result.policy, includeHidden),
  );
  return { ...result, eligible };
}

type EligibleSearchResult = Awaited<ReturnType<typeof searchEligibleWindow>>;

function needsWiderSearch(
  result: EligibleSearchResult,
  targetCount: number,
  limit: number,
): boolean {
  const candidateCount = result.rankedIds?.length ?? result.records.length;
  return (
    result.eligible.length < targetCount &&
    limit < MAX_SEARCH_WINDOW &&
    candidateCount >= limit
  );
}

function recordFilteredSources(
  session: AdventureSession,
  result: EligibleSearchResult,
  includeHidden: boolean,
  trace?: AdventureRetrievalDiagnostics,
): void {
  if (!trace) return;
  for (const record of withoutAnchored(session, result.records)) {
    if (!isEligibleForPurpose(record, result.policy, includeHidden)) {
      trace.filtered("search", record.id);
    }
  }
}

/** Widen player-safe searches until enough eligible sources or the cap is reached. */
export async function searchEligibleSources(
  resolver: AdventureSourceResolver,
  session: AdventureSession,
  terms: Array<string | undefined>,
  targetCount: number,
  includeHidden: boolean,
  trace?: AdventureRetrievalDiagnostics,
) {
  let limit = includeHidden
    ? Math.min(8, targetCount)
    : Math.min(MAX_SEARCH_WINDOW, Math.max(targetCount * 2, 16));
  let result = await searchEligibleWindow(
    resolver,
    session,
    terms,
    limit,
    includeHidden,
    trace,
  );
  while (!includeHidden && needsWiderSearch(result, targetCount, limit)) {
    limit = Math.min(MAX_SEARCH_WINDOW, limit * 2);
    result = await searchEligibleWindow(
      resolver,
      session,
      terms,
      limit,
      includeHidden,
      trace,
    );
  }
  recordFilteredSources(session, result, includeHidden, trace);
  return result;
}
