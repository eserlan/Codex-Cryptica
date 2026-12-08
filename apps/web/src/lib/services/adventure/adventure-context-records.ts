import type { Entity } from "schema";
import type { WorldCalendar } from "chronology-engine";
import {
  requiredGroundingSources,
  MAX_GROUNDING_RECORDS,
  type AdventureSession,
  type ResolvedSourceExcerpt,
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
  labels?: readonly string[];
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

/** Drops records the session already carries as anchored sources. */
export function withoutAnchored<T extends { id: string }>(
  session: AdventureSession,
  records: T[],
): T[] {
  const anchored = new Set(
    requiredGroundingSources(session).map((reference) => reference.recordId),
  );
  return records.filter((record) => !anchored.has(record.id));
}

export function remainingRecords(session: AdventureSession): number {
  return Math.max(
    0,
    MAX_GROUNDING_RECORDS - requiredGroundingSources(session).length,
  );
}

/** Diagnostics carry sizes, never the source text or GM lore. */
export function sourceSizeMetadata(record: AdventureSourceRecord): {
  rawContentChars: number;
  rawLoreChars: number;
} {
  return {
    rawContentChars: record.text.length,
    rawLoreChars: record.lore?.length ?? 0,
  };
}

export function isEntityHidden(
  entity:
    | { visibility?: string; labels?: readonly string[] }
    | null
    | undefined,
): boolean {
  if (!entity) return false;
  if (entity.visibility === "hidden") return true;
  return (
    entity.labels?.some((label) => label.trim().toLowerCase() === "hidden") ??
    false
  );
}

/** Last excerpt wins for a repeated ID; its original selection order is kept. */
export function uniqueSourceExcerpts(
  sources: ResolvedSourceExcerpt[],
): ResolvedSourceExcerpt[] {
  return [
    ...new Map(sources.map((source) => [source.recordId, source])).values(),
  ];
}
