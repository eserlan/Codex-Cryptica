import type { Entity } from "schema";
import {
  requiredGroundingSources,
  type AdventureSession,
  type ResolvedSourceExcerpt,
} from "@codex/adventure-engine";
import {
  remainingRecords,
  withoutAnchored,
  sourceSizeMetadata,
  type AdventureSourceResolver,
} from "./adventure-context-records";
import type { AdventureRetrievalDiagnostics } from "./adventure-retrieval-diagnostics";
import { sourceExcerpt } from "./adventure-source-projection";
import { resolveTemporalWorld } from "./adventure-temporal-retrieval";
import { resolveWorldEntryPreview } from "./world-entry-context-preview";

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

export async function resolveWorldEntryOpening(
  resolver: AdventureSourceResolver,
  session: AdventureSession,
  maxRecords = Math.min(14, remainingRecords(session)),
  trace?: AdventureRetrievalDiagnostics,
): Promise<ResolvedSourceExcerpt[]> {
  const entry = session.worldEntry;
  if (!entry || !resolver.getWorldSnapshot || remainingRecords(session) === 0)
    return [];
  const candidateRecords = await openingCandidates(
    resolver,
    session,
    maxRecords,
  );
  const eligible = withoutAnchored(session, candidateRecords).slice(
    0,
    remainingRecords(session),
  );
  trace?.record(
    "world-entry",
    candidateRecords.map((record) => record.id),
    eligible.map((record) => record.id),
    requiredGroundingSources(session).map((reference) => reference.recordId),
  );
  const relevant = await Promise.all(
    eligible.map(async (record) => {
      const source = await resolver.getById(session.vaultId, record.id);
      if (!source) {
        trace?.unavailable("world-entry", record.id);
        return null;
      }
      trace?.annotate("world-entry", record.id, {
        linkedBy: record.linkedBy,
        applicability: record.applicability,
        ...sourceSizeMetadata(source),
      });
      // Undated prose stays GM-only lore; only dated events are content.
      const { content, lore } = sourceExcerpt(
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

async function openingCandidates(
  resolver: AdventureSourceResolver,
  session: AdventureSession,
  maxRecords: number,
) {
  const entry = session.worldEntry!;
  const { characterId, locationId } = worldEntryCanonicalRoots(session);
  if (entry.at && (characterId || locationId)) {
    return (
      await resolveTemporalWorld(resolver, {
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
  const snapshot = await resolver.getWorldSnapshot!(session.vaultId);
  return resolveWorldEntryPreview({
    entities: snapshot.entities,
    calendar: snapshot.calendar,
    characterId,
    locationId,
    at: entry.at,
    maxRecords,
  }).records;
}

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
