import type { Entity } from "schema";
import type {
  AdventureSession,
  ResolvedSourceExcerpt,
  SourceRecordReference,
} from "@codex/adventure-engine";
import {
  isEntityHidden,
  type AdventureSourceRecord,
  type AdventureSourceResolver,
} from "./adventure-context-records";
import { classifyEntityAt, periodExcerpt } from "./temporal-world-context";

const METADATA_KEYS = [
  "visibility",
  "labels",
  "start_date",
  "end_date",
  "date",
] as const;

/** Apply loaded body and metadata onto the indexed entity. */
export function hydrateEntity(
  entity: Entity,
  loaded: AdventureSourceRecord,
): Entity {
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
export interface PeriodPolicy {
  classify(record: AdventureSourceRecord): ReturnType<typeof classifyEntityAt>;
}

/**
 * The same date policy the opening uses, applied to anchors and later
 * retrieval. Uses the session's World Entry date; returns null when the
 * session is undated or no world snapshot is available.
 */
export async function createPeriodPolicy(
  resolver: AdventureSourceResolver,
  session: AdventureSession,
): Promise<PeriodPolicy | null> {
  const at = session.worldEntry?.at;
  if (!at) return null;
  const elapsedMinutes = session.worldTime?.elapsedMinutes ?? 0;
  if (!resolver.getWorldSnapshot)
    throw new Error("temporal-world-not-configured");
  const snapshot = await resolver.getWorldSnapshot(session.vaultId);
  const byId = new Map(snapshot.entities.map((entity) => [entity.id, entity]));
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

export function sourceExcerpt(
  record: AdventureSourceRecord,
  policy: PeriodPolicy | null,
  maxChars: number,
): { content: string; lore?: string } {
  const applicability = policy?.classify(record);
  if (isEntityHidden(record)) {
    return {
      content:
        "[GM-only source: existence and identity are not player knowledge]" +
        (applicability ? " [Period applicability: " + applicability + "]" : ""),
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

export function isEligibleForPurpose(
  record: AdventureSourceRecord,
  policy: PeriodPolicy | null,
  includeHidden: boolean,
): boolean {
  if (!includeHidden && isEntityHidden(record)) return false;
  if (!includeHidden && policy) {
    const applicability = policy.classify(record);
    if (applicability !== "established" && applicability !== "historical")
      return false;
  }
  return true;
}

export function toTurnExcerpt(
  record: AdventureSourceRecord,
  policy: PeriodPolicy | null,
  maxChars = 4_000,
): ResolvedSourceExcerpt {
  const { content, lore } = sourceExcerpt(record, policy, maxChars);
  return {
    recordId: record.id,
    displayName: record.title,
    content,
    lore,
    role: "turn-source" as SourceRecordReference["role"],
  };
}
