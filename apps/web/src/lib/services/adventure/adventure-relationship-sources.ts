import {
  requiredGroundingSources,
  type AdventureSession,
  type ResolvedSourceExcerpt,
} from "@codex/adventure-engine";
import type {
  AdventureSourceRecord,
  AdventureSourceResolver,
} from "./adventure-context-records";
import {
  isEligibleForPurpose,
  toTurnExcerpt,
  type PeriodPolicy,
} from "./adventure-source-projection";
import {
  collectLocationAncestorIds,
  collectSessionEntityRoots,
  expandRelationshipCandidates,
} from "./adventure-relationship-retrieval";

export async function resolveRelationshipExcerpts(
  resolver: AdventureSourceResolver,
  session: AdventureSession,
  action: string,
  searchedIds: readonly string[],
  policy: PeriodPolicy | null,
  includeHidden: boolean,
  maxCandidates: number,
): Promise<{
  prioritized: ResolvedSourceExcerpt[];
  supplemental: ResolvedSourceExcerpt[];
}> {
  if (!resolver.getWorldSnapshot || maxCandidates <= 0) {
    return { prioritized: [], supplemental: [] };
  }
  const snapshot = await resolver.getWorldSnapshot(session.vaultId);
  const anchoredIds = requiredGroundingSources(session).map(
    (reference) => reference.recordId,
  );
  const locationSeeds = [
    session.visibleState?.location?.sourceRecordId,
    session.worldEntry?.location.kind === "canonical"
      ? session.worldEntry.location.recordId
      : undefined,
  ];
  const ancestorRoots = collectLocationAncestorIds(
    snapshot.entities,
    locationSeeds,
    includeHidden,
  );
  const sessionRoots = collectSessionEntityRoots(
    snapshot.entities,
    session,
    includeHidden,
  );
  const roots = [
    ...locationSeeds,
    ...ancestorRoots,
    ...sessionRoots,
    session.playerCharacter.kind === "canonical"
      ? session.playerCharacter.recordId
      : undefined,
    ...anchoredIds,
    ...searchedIds.slice(0, 3),
  ].filter((id): id is string => Boolean(id));

  const excluded = new Set([...anchoredIds, ...searchedIds]);
  const hydrated = new Map<string, AdventureSourceRecord | null>();
  const expandedCandidates = await expandRelationshipCandidates({
    entities: snapshot.entities,
    roots,
    query: action,
    includeHidden,
    maxCandidates: Math.min(6, maxCandidates),
    canTraverse: async (entity) => {
      if (includeHidden) return true;
      const loaded = await resolver.getById(session.vaultId, entity.id);
      hydrated.set(entity.id, loaded);
      return Boolean(loaded && isEligibleForPurpose(loaded, policy, false));
    },
  });
  const candidates = expandedCandidates.filter(
    (candidate) => !excluded.has(candidate.entity.id),
  );

  return hydrateRelationshipCandidates(
    resolver,
    session,
    candidates,
    policy,
    includeHidden,
    hydrated,
  );
}

async function hydrateRelationshipCandidates(
  resolver: AdventureSourceResolver,
  session: AdventureSession,
  candidates: Awaited<ReturnType<typeof expandRelationshipCandidates>>,
  policy: PeriodPolicy | null,
  includeHidden: boolean,
  hydrated: Map<string, AdventureSourceRecord | null> = new Map(),
): Promise<{
  prioritized: ResolvedSourceExcerpt[];
  supplemental: ResolvedSourceExcerpt[];
}> {
  const prioritized: ResolvedSourceExcerpt[] = [];
  const supplemental: ResolvedSourceExcerpt[] = [];
  for (const candidate of candidates) {
    const loaded = hydrated.has(candidate.entity.id)
      ? hydrated.get(candidate.entity.id)
      : await resolver.getById(session.vaultId, candidate.entity.id);
    if (!loaded || !isEligibleForPurpose(loaded, policy, includeHidden))
      continue;
    const excerpt = toTurnExcerpt(loaded, policy, 4_000);
    if (candidate.score >= 10) prioritized.push(excerpt);
    else supplemental.push(excerpt);
  }
  return { prioritized, supplemental };
}
