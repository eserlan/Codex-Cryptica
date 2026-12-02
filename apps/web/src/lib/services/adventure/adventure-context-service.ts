import type { AdventureRetrievalDiagnostics } from "./adventure-retrieval-diagnostics";
import {
  activeScenarioSearchTerms,
  buildPrimaryActionTerms,
  expandRelationshipCandidates,
} from "./adventure-relationship-retrieval";
import type { Entity } from "schema";
import type {
  WorldCalendar,
  TemporalMetadata,
  DateSelection,
} from "chronology-engine";
import {
  classifyEntityAt,
  periodExcerpt,
  resolveTemporalWorldContext,
  type TemporalWorldContext,
} from "./temporal-world-context";
import { resolveWorldEntryPreview } from "./world-entry-context-preview";
import {
  requiredGroundingSources,
  selectGroundingCandidates,
  MAX_GROUNDING_RECORDS,
} from "@codex/adventure-engine";
import type {
  AdventureSession,
  PlaceRecordCandidate,
  ResolvedSourceExcerpt,
  SourceRecordReference,
} from "@codex/adventure-engine";

/** Authoritative record data as loaded from the Vault. */
export interface AdventureSourceRecord {
  id: string;
  title: string;
  type: string;
  text: string;
  lore?: string;
  connections?: Entity["connections"];
  /**
   * Metadata restored with the body. Date-aware projections decide on these,
   * so the loaded values override the (possibly stale) graph index.
   */
  visibility?: Entity["visibility"];
  start_date?: Entity["start_date"];
  end_date?: Entity["end_date"];
  date?: Entity["date"];
}

export interface AdventureSearchHydrationOutcome {
  id: string;
  status: "loaded" | "filtered" | "unavailable";
}

export interface AdventureSourceResolver {
  /** Optional world snapshot adapter for date-aware exploration starts. */
  getWorldSnapshot?(vaultId: string): Promise<{
    entities: Entity[];
    calendar: WorldCalendar;
  }>;
  getById(
    vaultId: string,
    recordId: string,
  ): Promise<AdventureSourceRecord | null>;
  search(
    vaultId: string,
    query: string,
    limit: number,
    onCandidates?: (
      ids: string[],
      hydration?: AdventureSearchHydrationOutcome[],
    ) => void,
    options?: { includeHidden?: boolean },
  ): Promise<AdventureSourceRecord[]>;
}

const METADATA_KEYS = ["visibility", "start_date", "end_date", "date"] as const;

/** Apply loaded body and metadata onto the indexed entity. */
function hydrateEntity(entity: Entity, loaded: AdventureSourceRecord): Entity {
  const hydrated: Entity = {
    ...entity,
    content: loaded.text,
    lore: loaded.lore,
    connections: loaded.connections ?? entity.connections,
  };
  for (const key of METADATA_KEYS) {
    if (key in loaded) {
      (hydrated as Record<string, unknown>)[key] = loaded[key];
    }
  }
  return hydrated;
}

/** Date context for a dated World Entry session, or null for other sessions. */
interface PeriodPolicy {
  classify(record: AdventureSourceRecord): ReturnType<typeof classifyEntityAt>;
}

/** Drops records the session already carries as anchored sources. */
function withoutAnchored<T extends { id: string }>(
  session: AdventureSession,
  records: T[],
): T[] {
  const anchored = new Set(
    requiredGroundingSources(session).map((reference) => reference.recordId),
  );
  return records.filter((record) => !anchored.has(record.id));
}

/**
 * Resolve canonical roots from committed play, not the initial location alone.
 * In a long adventure the current place may differ from World Entry.
 */
function worldEntryCanonicalRoots(session: AdventureSession): {
  characterId?: string;
  locationId?: string;
} {
  const entry = session.worldEntry!;
  return {
    characterId:
      session.playerCharacter.kind === "canonical"
        ? session.playerCharacter.recordId
        : undefined,
    locationId:
      session.visibleState?.location?.sourceRecordId ??
      (entry.location.kind === "canonical"
        ? entry.location.recordId
        : undefined),
  };
}

export class AdventureContextService {
  constructor(private resolver: AdventureSourceResolver) {}

  setResolver(resolver: AdventureSourceResolver): void {
    this.resolver = resolver;
  }

  private remainingRecords(session: AdventureSession): number {
    return Math.max(
      0,
      MAX_GROUNDING_RECORDS - requiredGroundingSources(session).length,
    );
  }

  /**
   * Titles and types of the open Vault's records, from the in-memory index (no
   * bodies are loaded), so places can be tied to location records. Undefined when
   * the resolver has no world snapshot, so callers can tell "unknown" from "empty".
   */
  async listPlaceRecords(
    vaultId: string,
  ): Promise<PlaceRecordCandidate[] | undefined> {
    if (!this.resolver.getWorldSnapshot) return undefined;
    const { entities } = await this.resolver.getWorldSnapshot(vaultId);
    return entities.map(({ id, title, type }) => ({ id, title, type }));
  }

  /** Recheck explicitly selected records after asynchronous retrieval. */
  async verifyRequiredSources(session: AdventureSession): Promise<void> {
    for (const reference of requiredGroundingSources(session)) {
      if (!(await this.resolver.getById(session.vaultId, reference.recordId))) {
        throw new Error("required-source-unavailable");
      }
    }
  }

  /** Date-aware, bounded source retrieval; never writes or rewrites Vault canon. */
  async resolveTemporalWorld(input: {
    vaultId: string;
    characterId?: string;
    locationId?: string;
    at: TemporalMetadata | DateSelection;
    maxRecords?: number;
    elapsedMinutes?: number;
  }): Promise<TemporalWorldContext> {
    if (!this.resolver.getWorldSnapshot) {
      throw new Error("temporal-world-not-configured");
    }
    const source = await this.resolver.getWorldSnapshot(input.vaultId);
    // The Vault graph index may contain metadata-only records. Select the
    // small relevant subset *before* loading bodies from OPFS.
    const initial = resolveTemporalWorldContext({ ...input, ...source });
    const byId = new Map(source.entities.map((entity) => [entity.id, entity]));
    // Only the bounded selection creates asynchronous OPFS reads. Mapping
    // every Vault record into a Promise would scale memory with Vault size.
    const hydrated = await Promise.all(
      initial.gmOnly.map(async (record) => {
        const entity = byId.get(record.id)!;
        const loaded = await this.resolver.getById(input.vaultId, entity.id);
        return [
          record.id,
          loaded ? hydrateEntity(entity, loaded) : entity,
        ] as const;
      }),
    );
    const overrides = new Map(hydrated);
    const entities = source.entities.map(
      (entity) => overrides.get(entity.id) ?? entity,
    );
    // Recompute with the restored metadata: a record restored as hidden, or
    // with a new end date, must not keep its index classification.
    const resolved = resolveTemporalWorldContext({
      ...input,
      ...source,
      entities,
    });
    // Reclassification may discover new candidates after metadata changes.
    // Leave those for a later interaction rather than hydrating beyond this selection.
    const selected = (record: { id: string }) => overrides.has(record.id);
    return {
      ...resolved,
      playerSafe: resolved.playerSafe.filter(selected),
      gmOnly: resolved.gmOnly.filter(selected),
      unresolved: resolved.unresolved.filter(selected),
      omitted:
        resolved.omitted +
        resolved.gmOnly.filter((record) => !selected(record)).length,
    };
  }

  /**
   * The same date policy the opening uses, applied to anchors and later
   * retrieval. Uses the session's World Entry date; returns null when the
   * session is undated or no world snapshot is available.
   */
  private async periodPolicy(
    session: AdventureSession,
  ): Promise<PeriodPolicy | null> {
    const at = session.worldEntry?.at;
    if (!at) return null;
    const elapsedMinutes = session.worldTime?.elapsedMinutes ?? 0;
    if (!this.resolver.getWorldSnapshot)
      throw new Error("temporal-world-not-configured");
    const snapshot = await this.resolver.getWorldSnapshot(session.vaultId);
    const byId = new Map(
      snapshot.entities.map((entity) => [entity.id, entity]),
    );
    return {
      classify(record) {
        const indexed = byId.get(record.id);
        const entity = indexed
          ? hydrateEntity(indexed, record)
          : ({
              id: record.id,
              title: record.title,
              type: record.type,
              content: record.text,
              connections: [],
              ...Object.fromEntries(
                METADATA_KEYS.filter((key) => key in record).map((key) => [
                  key,
                  record[key],
                ]),
              ),
            } as unknown as Entity);
        return classifyEntityAt(entity, at, snapshot.calendar, elapsedMinutes);
      },
    };
  }

  private excerpt(
    record: AdventureSourceRecord,
    policy: PeriodPolicy | null,
    maxChars: number,
  ): { content: string; lore?: string } {
    const applicability = policy?.classify(record);
    if (record.visibility === "hidden") {
      return {
        content:
          "[GM-only source: existence and identity are not player knowledge]" +
          (applicability
            ? " [Period applicability: " + applicability + "]"
            : ""),
        lore: [
          applicability
            ? "Period applicability: " +
              applicability +
              "; never project future or uncertain facts into established current knowledge."
            : "",
          record.title,
          record.text,
          record.lore,
        ]
          .filter(Boolean)
          .join("\n")
          .slice(0, maxChars),
      };
    }
    if (!applicability) {
      return {
        content: record.text.slice(0, maxChars),
        ...(record.lore ? { lore: record.lore } : {}),
      };
    }
    const projected = periodExcerpt({
      title: record.title,
      type: record.type,
      text: record.text.slice(0, maxChars),
      lore: record.lore,
      applicability,
    });
    return {
      content: projected.content.slice(0, maxChars),
      ...(projected.lore ? { lore: projected.lore.slice(0, maxChars) } : {}),
    };
  }

  async resolveAnchors(
    session: AdventureSession,
  ): Promise<ResolvedSourceExcerpt[]> {
    const policy = await this.periodPolicy(session);
    const excerpts: ResolvedSourceExcerpt[] = [];
    const references = requiredGroundingSources(session);
    selectGroundingCandidates(
      references.map((reference) => reference.recordId),
      [],
    );
    for (const reference of references) {
      const record = await this.resolver.getById(
        session.vaultId,
        reference.recordId,
      );
      if (!record) throw new Error("required-source-unavailable");
      const { content, lore } = this.excerpt(
        record,
        policy,
        Math.max(8_000, record.text.length, record.lore?.length ?? 0),
      );
      excerpts.push({
        recordId: record.id,
        displayName: record.title,
        content,
        lore,
        role: reference.role,
      });
    }
    return excerpts;
  }

  private isEligibleForPurpose(
    record: AdventureSourceRecord,
    policy: PeriodPolicy | null,
    includeHidden: boolean,
  ): boolean {
    if (!includeHidden && record.visibility === "hidden") return false;
    if (!includeHidden && policy) {
      const applicability = policy.classify(record);
      if (applicability !== "established" && applicability !== "historical")
        return false;
    }
    return true;
  }

  private toTurnExcerpt(
    record: AdventureSourceRecord,
    policy: PeriodPolicy | null,
    maxChars = 4_000,
  ): ResolvedSourceExcerpt {
    const { content, lore } = this.excerpt(record, policy, maxChars);
    return {
      recordId: record.id,
      displayName: record.title,
      content,
      lore,
      role: "turn-source" as SourceRecordReference["role"],
    };
  }

  private async hydrateRelationshipCandidates(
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
        : await this.resolver.getById(session.vaultId, candidate.entity.id);
      if (!loaded || !this.isEligibleForPurpose(loaded, policy, includeHidden))
        continue;
      const excerpt = this.toTurnExcerpt(loaded, policy, 4_000);
      if (candidate.score >= 10) prioritized.push(excerpt);
      else supplemental.push(excerpt);
    }
    return { prioritized, supplemental };
  }

  private async resolveRelationshipExcerpts(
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
    if (!this.resolver.getWorldSnapshot || maxCandidates <= 0) {
      return { prioritized: [], supplemental: [] };
    }
    const snapshot = await this.resolver.getWorldSnapshot(session.vaultId);
    const anchoredIds = requiredGroundingSources(session).map(
      (reference) => reference.recordId,
    );
    const roots = [
      session.visibleState?.location?.sourceRecordId,
      session.worldEntry?.location.kind === "canonical"
        ? session.worldEntry.location.recordId
        : undefined,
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
        const loaded = await this.resolver.getById(session.vaultId, entity.id);
        hydrated.set(entity.id, loaded);
        return Boolean(
          loaded && this.isEligibleForPurpose(loaded, policy, false),
        );
      },
    });
    const candidates = expandedCandidates.filter(
      (candidate) => !excluded.has(candidate.entity.id),
    );

    return this.hydrateRelationshipCandidates(
      session,
      candidates,
      policy,
      includeHidden,
      hydrated,
    );
  }

  private async searchEligibleSources(
    session: AdventureSession,
    terms: Array<string | undefined>,
    targetCount: number,
    includeHidden: boolean,
    trace?: AdventureRetrievalDiagnostics,
  ) {
    const maxWindow = 2048;
    let limit = includeHidden
      ? Math.min(8, targetCount)
      : Math.min(maxWindow, Math.max(targetCount * 2, 16));
    let result = await this.searchSources(
      session,
      terms,
      trace,
      0,
      limit,
      includeHidden,
    );
    let eligible = withoutAnchored(session, result.records).filter((record) =>
      this.isEligibleForPurpose(record, result.policy, includeHidden),
    );
    while (
      !includeHidden &&
      eligible.length < targetCount &&
      limit < maxWindow &&
      (result.rankedIds?.length ?? result.records.length) >= limit
    ) {
      limit = Math.min(maxWindow, limit * 2);
      result = await this.searchSources(
        session,
        terms,
        trace,
        0,
        limit,
        includeHidden,
      );
      eligible = withoutAnchored(session, result.records).filter((record) =>
        this.isEligibleForPurpose(record, result.policy, includeHidden),
      );
    }
    if (trace) {
      for (const record of withoutAnchored(session, result.records)) {
        if (!this.isEligibleForPurpose(record, result.policy, includeHidden)) {
          trace.filtered("search", record.id);
        }
      }
    }
    return { ...result, eligible };
  }

  async resolveActionRelevant(
    session: AdventureSession,
    action: string,
    trace?: AdventureRetrievalDiagnostics,
    options?: { purpose?: "play" | "ooc" },
  ): Promise<ResolvedSourceExcerpt[]> {
    const remaining = this.remainingRecords(session);
    if (remaining === 0) return [];
    const includeHidden = options?.purpose !== "ooc";
    const {
      records,
      policy,
      rankedIds,
      hydration,
      eligible: eligiblePrimary,
    } = await this.searchEligibleSources(
      session,
      buildPrimaryActionTerms(session, action),
      remaining,
      includeHidden,
      trace,
    );
    const searched = eligiblePrimary
      .slice(0, remaining)
      .map((record) => this.toTurnExcerpt(record, policy, 4_000));
    recordSearch(
      trace,
      rankedIds,
      hydration,
      records,
      searched.map((source) => source.recordId),
      requiredGroundingSources(session).map((reference) => reference.recordId),
    );

    const relationships = await this.resolveRelationshipExcerpts(
      session,
      action,
      eligiblePrimary.map((record) => record.id),
      policy,
      includeHidden,
      remaining,
    );

    const mergedPrimary = [
      ...relationships.prioritized,
      ...searched,
      ...relationships.supplemental,
    ].slice(0, remaining);

    const scenarioTerms = activeScenarioSearchTerms(session, includeHidden);
    const scenarioRemaining = remaining - mergedPrimary.length;
    const scenarioBackfill =
      scenarioRemaining > 0 && scenarioTerms.length > 0
        ? (
            await this.searchEligibleSources(
              session,
              scenarioTerms,
              scenarioRemaining,
              includeHidden,
            )
          ).eligible
            .slice(0, scenarioRemaining)
            .map((record) => this.toTurnExcerpt(record, policy, 4_000))
        : [];

    const usedCount = mergedPrimary.length + scenarioBackfill.length;
    const neighbors =
      includeHidden && session.worldEntry && remaining > usedCount
        ? await this.resolveWorldEntryOpening(
            session,
            Math.min(14, remaining - usedCount),
            trace,
          )
        : [];

    const scenarioAnchors = await this.resolveScenarioAnchorReferences(
      session,
      usedCount + neighbors.length,
      trace,
    );
    return [
      ...new Map(
        [
          ...mergedPrimary,
          ...scenarioBackfill,
          ...neighbors,
          ...scenarioAnchors,
        ].map((source) => [source.recordId, source]),
      ).values(),
    ].slice(0, remaining);
  }

  private async resolveWorldEntryOpening(
    session: AdventureSession,
    maxRecords = Math.min(14, this.remainingRecords(session)),
    trace?: AdventureRetrievalDiagnostics,
  ): Promise<ResolvedSourceExcerpt[]> {
    const entry = session.worldEntry;
    if (
      !entry ||
      !this.resolver.getWorldSnapshot ||
      this.remainingRecords(session) === 0
    )
      return [];
    const candidateRecords = await this.openingCandidates(session, maxRecords);
    const eligible = withoutAnchored(session, candidateRecords).slice(
      0,
      this.remainingRecords(session),
    );
    trace?.record(
      "world-entry",
      candidateRecords.map((record) => record.id),
      eligible.map((record) => record.id),
      requiredGroundingSources(session).map((reference) => reference.recordId),
    );
    const relevant = await Promise.all(
      eligible.map(async (record) => {
        const source = await this.resolver.getById(session.vaultId, record.id);
        if (!source) {
          trace?.unavailable("world-entry", record.id);
          return null;
        }
        trace?.annotate("world-entry", record.id, {
          linkedBy: record.linkedBy,
          applicability: record.applicability,
          rawContentChars: source.text.length,
          rawLoreChars: source.lore?.length ?? 0,
        });
        // Undated prose stays GM-only lore; only dated events are content.
        const { content, lore } = this.excerpt(
          source,
          { classify: () => record.applicability },
          1_500,
        );
        return {
          recordId: record.id,
          displayName: record.title,
          content: content.slice(0, 1_500),
          // GM-only lore never appears in the UI or player projections.
          ...relationshipLore(lore, source.connections),
          role: "turn-source" as const,
        };
      }),
    );
    return relevant.filter(
      (value): value is NonNullable<typeof value> => value !== null,
    );
  }

  private async openingCandidates(
    session: AdventureSession,
    maxRecords: number,
  ) {
    const entry = session.worldEntry!;
    const { characterId, locationId } = worldEntryCanonicalRoots(session);
    if (entry.at && (characterId || locationId)) {
      return (
        await this.resolveTemporalWorld({
          vaultId: session.vaultId,
          characterId,
          locationId,
          at: entry.at,
          elapsedMinutes: session.worldTime?.elapsedMinutes ?? 0,
          maxRecords,
        })
      ).gmOnly;
    }
    // Only undated/provisional entry needs the fallback preview; a dated
    // lookup already fetched the graph once inside resolveTemporalWorld.
    const snapshot = await this.resolver.getWorldSnapshot!(session.vaultId);
    return resolveWorldEntryPreview({
      entities: snapshot.entities,
      calendar: snapshot.calendar,
      characterId,
      locationId,
      at: entry.at,
      maxRecords,
    }).records;
  }

  private async searchSources(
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
    const limit = limitOverride ?? Math.min(8, this.remainingRecords(session));
    const searchOptions = includeHidden ? undefined : { includeHidden: false };
    const records = await (
      trace
        ? this.resolver.search(
            session.vaultId,
            query,
            limit,
            (ids, outcomes) => {
              rankedIds = ids;
              hydration = outcomes;
            },
            ...(searchOptions ? [searchOptions] : []),
          )
        : searchOptions
          ? this.resolver.search(
              session.vaultId,
              query,
              limit,
              (ids, outcomes) => {
                rankedIds = ids;
                hydration = outcomes;
              },
              searchOptions,
            )
          : this.resolver.search(session.vaultId, query, limit)
    ).catch((error) => {
      trace?.failed();
      throw error;
    });
    const policy = await this.periodPolicy(session);
    return { records, policy, rankedIds, hydration };
  }

  async resolveOpeningRelevant(
    session: AdventureSession,
    trace?: AdventureRetrievalDiagnostics,
  ): Promise<ResolvedSourceExcerpt[]> {
    if (session.worldEntry) {
      const world = await this.resolveWorldEntryOpening(
        session,
        undefined,
        trace,
      );
      const anchors = await this.resolveScenarioAnchorReferences(
        session,
        world.length,
        trace,
      );
      return [
        ...new Map(
          [...world, ...anchors].map((source) => [source.recordId, source]),
        ).values(),
      ];
    }
    if (this.remainingRecords(session) === 0) return [];
    const playerCharacter = session.playerCharacter;
    const characterContext =
      playerCharacter.kind === "canonical"
        ? playerCharacter.name
        : `${playerCharacter.name} ${playerCharacter.description}`;
    const scenarioTerms = scenarioSearchTerms(session);
    const { records, policy, rankedIds, hydration } = await this.searchSources(
      session,
      [session.title, session.premise, characterContext, ...scenarioTerms],
      trace,
      scenarioTerms.join(" ").length,
    );
    const relevant = withoutAnchored(session, records)
      .slice(0, this.remainingRecords(session))
      .map((record) => ({
        recordId: record.id,
        displayName: record.title,
        ...this.excerpt(record, policy, 4_000),
        role: "turn-source" as const,
      }));
    recordSearch(
      trace,
      rankedIds,
      hydration,
      records,
      relevant.map((source) => source.recordId),
      requiredGroundingSources(session).map((reference) => reference.recordId),
    );
    const scenarioAnchors = await this.resolveScenarioAnchorReferences(
      session,
      relevant.length,
      trace,
    );
    return [
      ...new Map(
        [...relevant, ...scenarioAnchors].map((source) => [
          source.recordId,
          source,
        ]),
      ).values(),
    ];
  }

  private async resolveScenarioAnchorReferences(
    session: AdventureSession,
    alreadySelected: number,
    trace?: AdventureRetrievalDiagnostics,
  ): Promise<ResolvedSourceExcerpt[]> {
    const limit = Math.max(0, this.remainingRecords(session) - alreadySelected);
    if (!limit) return [];
    const seen = new Set<string>();
    const ids = (session.scenarioCollection?.items ?? [])
      .flatMap((item) => item.anchorRefs)
      .filter((id) => !seen.has(id) && Boolean(seen.add(id)));
    const selectedIds = ids.slice(0, limit);
    trace?.record("scenario-anchor", ids, selectedIds);
    const policy = await this.periodPolicy(session);
    const resolved = await Promise.all(
      selectedIds.map(async (id) => {
        const record = await this.resolver.getById(session.vaultId, id);
        if (!record) {
          trace?.unavailable("scenario-anchor", id);
          return null;
        }
        trace?.annotate("scenario-anchor", id, {
          rawContentChars: record.text.length,
          rawLoreChars: record.lore?.length ?? 0,
        });
        const { content, lore } = this.excerpt(record, policy, 4_000);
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
}

function scenarioSearchTerms(session: AdventureSession): string[] {
  return (session.scenarioCollection?.items ?? []).flatMap((item) => [
    item.playerVisible.rumour,
    item.playerVisible.lead,
    item.gmOnly.truth,
    ...(item.gmOnly.ifInvestigated ? [item.gmOnly.ifInvestigated] : []),
  ]);
}

export const adventureContextService = new AdventureContextService({
  async getById() {
    return null;
  },
  async search() {
    return [];
  },
});

/** Relationships are references, not proof of period or character knowledge. */
function relationshipLore(
  lore: string | undefined,
  connections: Entity["connections"] | undefined,
): { lore?: string } {
  const relations = connections?.length
    ? "GM-only undated relationship references; do not assume these hold at the chosen date or are character knowledge: " +
      JSON.stringify(connections.slice(0, 12))
    : "";
  const text = [lore, relations].filter(Boolean).join("\n").slice(0, 3_000);
  return text ? { lore: text } : {};
}

function recordSearch(
  trace: AdventureRetrievalDiagnostics | undefined,
  rankedIds: string[] | undefined,
  hydration: AdventureSearchHydrationOutcome[] | undefined,
  records: AdventureSourceRecord[],
  selected: string[],
  anchored: string[],
) {
  if (!trace) return;
  const hydrated = records.map((record) => record.id);
  const candidates = rankedIds ?? hydrated;
  trace.record("search", candidates, selected, anchored);
  for (const record of records)
    trace.annotate("search", record.id, {
      rawContentChars: record.text.length,
      rawLoreChars: record.lore?.length ?? 0,
    });
  const hydratedIds = new Set(hydrated);
  const outcomes = new Map(hydration?.map(({ id, status }) => [id, status]));
  for (const id of candidates) {
    const status = outcomes.get(id);
    if (status === "filtered") trace.filtered("search", id);
    else if (status === "unavailable" || !hydratedIds.has(id))
      trace.unavailable("search", id);
  }
}
