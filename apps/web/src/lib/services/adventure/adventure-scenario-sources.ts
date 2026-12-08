import type {
  AdventureSession,
  ResolvedSourceExcerpt,
} from "@codex/adventure-engine";
import {
  remainingRecords,
  sourceSizeMetadata,
  type AdventureSourceResolver,
} from "./adventure-context-records";
import type { AdventureRetrievalDiagnostics } from "./adventure-retrieval-diagnostics";
import {
  createPeriodPolicy,
  sourceExcerpt,
  toTurnExcerpt,
  type PeriodPolicy,
} from "./adventure-source-projection";
import { activeScenarioSearchTerms } from "./adventure-relationship-retrieval";
import { searchEligibleSources } from "./adventure-source-search";

export function scenarioSearchTerms(session: AdventureSession): string[] {
  return (session.scenarioCollection?.items ?? []).flatMap((item) => [
    item.playerVisible.rumour,
    item.playerVisible.lead,
    item.gmOnly.truth,
    ...(item.gmOnly.ifInvestigated ? [item.gmOnly.ifInvestigated] : []),
  ]);
}

export async function resolveScenarioAnchorReferences(
  resolver: AdventureSourceResolver,
  session: AdventureSession,
  alreadySelected: number,
  trace?: AdventureRetrievalDiagnostics,
): Promise<ResolvedSourceExcerpt[]> {
  const limit = Math.max(0, remainingRecords(session) - alreadySelected);
  if (!limit) return [];
  const seen = new Set<string>();
  const ids = (session.scenarioCollection?.items ?? [])
    .flatMap((item) => item.anchorRefs)
    .filter((id) => !seen.has(id) && Boolean(seen.add(id)));
  const selectedIds = ids.slice(0, limit);
  trace?.record("scenario-anchor", ids, selectedIds);
  const policy = await createPeriodPolicy(resolver, session);
  const resolved = await Promise.all(
    selectedIds.map(async (id) => {
      const record = await resolver.getById(session.vaultId, id);
      if (!record) {
        trace?.unavailable("scenario-anchor", id);
        return null;
      }
      trace?.annotate("scenario-anchor", id, sourceSizeMetadata(record));
      const { content, lore } = sourceExcerpt(record, policy, 4_000);
      return {
        recordId: record.id,
        displayName: record.title,
        content,
        lore,
        role: "anchor" as const,
      };
    }),
  );
  return resolved.filter(
    (source): source is NonNullable<typeof source> => source !== null,
  );
}

/** Fill unused action slots with active scenario context under the primary policy. */
export async function resolveScenarioBackfill(
  resolver: AdventureSourceResolver,
  session: AdventureSession,
  remaining: number,
  includeHidden: boolean,
  policy: PeriodPolicy | null,
): Promise<ResolvedSourceExcerpt[]> {
  const terms = activeScenarioSearchTerms(session, includeHidden);
  if (remaining <= 0 || terms.length === 0) return [];
  const result = await searchEligibleSources(
    resolver,
    session,
    terms,
    remaining,
    includeHidden,
  );
  return result.eligible
    .slice(0, remaining)
    .map((record) => toTurnExcerpt(record, policy, 4_000));
}
