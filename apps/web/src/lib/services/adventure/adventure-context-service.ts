import {
  recordSearch,
  type AdventureRetrievalDiagnostics,
} from "./adventure-retrieval-diagnostics";
import {
  searchEligibleSources,
  searchSources,
} from "./adventure-source-search";
import { buildPrimaryActionTerms } from "./adventure-relationship-retrieval";
import { resolveRelationshipExcerpts } from "./adventure-relationship-sources";
import { resolveWorldEntryOpening } from "./adventure-world-entry-sources";
import {
  resolveScenarioAnchorReferences,
  resolveScenarioBackfill,
  scenarioSearchTerms,
} from "./adventure-scenario-sources";
import {
  resolveAnchors,
  verifyRequiredSources,
} from "./adventure-anchor-sources";
import type { TemporalWorldContext } from "./temporal-world-context";
import {
  remainingRecords,
  withoutAnchored,
  uniqueSourceExcerpts,
  type AdventureSourceResolver,
} from "./adventure-context-records";
export {
  isEntityHidden,
  type AdventureSourceRecord,
  type AdventureSearchHydrationOutcome,
  type AdventureSourceResolver,
} from "./adventure-context-records";
import { sourceExcerpt, toTurnExcerpt } from "./adventure-source-projection";
import { resolveTemporalWorld } from "./adventure-temporal-retrieval";
import { requiredGroundingSources } from "@codex/adventure-engine";
import type {
  AdventureSession,
  PlaceRecordCandidate,
  ResolvedSourceExcerpt,
} from "@codex/adventure-engine";

export class AdventureContextService {
  constructor(private resolver: AdventureSourceResolver) {}

  setResolver(resolver: AdventureSourceResolver): void {
    this.resolver = resolver;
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
  verifyRequiredSources(session: AdventureSession): Promise<void> {
    return verifyRequiredSources(this.resolver, session);
  }

  /** Date-aware, bounded source retrieval; never writes or rewrites Vault canon. */
  resolveTemporalWorld(
    input: Parameters<typeof resolveTemporalWorld>[1],
  ): Promise<TemporalWorldContext> {
    return resolveTemporalWorld(this.resolver, input);
  }

  resolveAnchors(session: AdventureSession): Promise<ResolvedSourceExcerpt[]> {
    return resolveAnchors(this.resolver, session);
  }

  async resolveActionRelevant(
    session: AdventureSession,
    action: string,
    trace?: AdventureRetrievalDiagnostics,
    options?: { purpose?: "play" | "ooc" },
  ): Promise<ResolvedSourceExcerpt[]> {
    const remaining = remainingRecords(session);
    if (remaining === 0) return [];
    const includeHidden = options?.purpose !== "ooc";
    const {
      records,
      policy,
      rankedIds,
      hydration,
      eligible: eligiblePrimary,
    } = await searchEligibleSources(
      this.resolver,
      session,
      buildPrimaryActionTerms(session, action),
      remaining,
      includeHidden,
      trace,
    );
    const searched = eligiblePrimary
      .slice(0, remaining)
      .map((record) => toTurnExcerpt(record, policy, 4_000));
    recordSearch(
      trace,
      rankedIds,
      hydration,
      records,
      searched.map((source) => source.recordId),
      requiredGroundingSources(session).map((reference) => reference.recordId),
    );

    const relationships = await resolveRelationshipExcerpts(
      this.resolver,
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

    const scenarioBackfill = await resolveScenarioBackfill(
      this.resolver,
      session,
      remaining - mergedPrimary.length,
      includeHidden,
      policy,
    );

    const usedCount = mergedPrimary.length + scenarioBackfill.length;
    const neighbors =
      includeHidden && session.worldEntry && remaining > usedCount
        ? await resolveWorldEntryOpening(
            this.resolver,
            session,
            Math.min(14, remaining - usedCount),
            trace,
          )
        : [];

    const scenarioAnchors = await resolveScenarioAnchorReferences(
      this.resolver,
      session,
      usedCount + neighbors.length,
      trace,
    );
    return uniqueSourceExcerpts([
      ...mergedPrimary,
      ...scenarioBackfill,
      ...neighbors,
      ...scenarioAnchors,
    ]).slice(0, remaining);
  }

  async resolveOpeningRelevant(
    session: AdventureSession,
    trace?: AdventureRetrievalDiagnostics,
  ): Promise<ResolvedSourceExcerpt[]> {
    if (session.worldEntry) {
      const world = await resolveWorldEntryOpening(
        this.resolver,
        session,
        undefined,
        trace,
      );
      const anchors = await resolveScenarioAnchorReferences(
        this.resolver,
        session,
        world.length,
        trace,
      );
      return uniqueSourceExcerpts([...world, ...anchors]);
    }
    if (remainingRecords(session) === 0) return [];
    const playerCharacter = session.playerCharacter;
    const characterContext =
      playerCharacter.kind === "canonical"
        ? playerCharacter.name
        : `${playerCharacter.name} ${playerCharacter.description}`;
    const scenarioTerms = scenarioSearchTerms(session);
    const { records, policy, rankedIds, hydration } = await searchSources(
      this.resolver,
      session,
      [session.title, session.premise, characterContext, ...scenarioTerms],
      trace,
      scenarioTerms.join(" ").length,
    );
    const relevant = withoutAnchored(session, records)
      .slice(0, remainingRecords(session))
      .map((record) => ({
        recordId: record.id,
        displayName: record.title,
        ...sourceExcerpt(record, policy, 4_000),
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
    const scenarioAnchors = await resolveScenarioAnchorReferences(
      this.resolver,
      session,
      relevant.length,
      trace,
    );
    return uniqueSourceExcerpts([...relevant, ...scenarioAnchors]);
  }
}

export const adventureContextService = new AdventureContextService({
  async getById() {
    return null;
  },
  async search() {
    return [];
  },
});
