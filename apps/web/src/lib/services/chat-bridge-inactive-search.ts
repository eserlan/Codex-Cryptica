import { isPlayerSafeEntity, type Entity } from "schema";
import {
  toSharedNote,
  type SharedNote,
  type StoredChange,
  type VaultEntry,
} from "chat-bridge-engine";
import { rankNotes } from "chat-bridge-engine/src/answer";
import { withChanges } from "chat-bridge-engine/src/changes";
import {
  matchesNoteFilters,
  type SearchEntitiesRequest,
} from "chat-bridge-engine/src/search";
import { CHAT_BRIDGE_CHANGES_PREFIX } from "#lib/config/chat-bridge.js";
import { entityDb, type EntityDb } from "#lib/utils/entity-db.js";

const MAX_INACTIVE_SEARCH_LIMIT = 200;
const MAX_INACTIVE_SCAN_ROWS = 2_000;

export interface InactiveVaultSearchOptions {
  vaultId: string;
  query: string;
  limit: number;
  defaultVisibility?: "visible" | "hidden";
  db?: EntityDb;
}

export interface InactiveVaultFilteredSearchOptions extends InactiveVaultSearchOptions {
  filters?: Pick<SearchEntitiesRequest, "labels" | "labelMatch" | "type">;
}

async function loadScopedSharedNotes(
  vaultId: string,
  defaultVisibility: "visible" | "hidden",
  db: EntityDb,
): Promise<SharedNote[]> {
  const [graphRecords, contentRecords, changesRow] = await Promise.all([
    db.graphEntities
      .where("vaultId")
      .equals(vaultId)
      .limit(MAX_INACTIVE_SCAN_ROWS)
      .toArray(),
    db.entityContent
      .where("vaultId")
      .equals(vaultId)
      .limit(MAX_INACTIVE_SCAN_ROWS)
      .toArray(),
    db.appSettings.get(CHAT_BRIDGE_CHANGES_PREFIX + vaultId),
  ]);

  const entries: VaultEntry[] = graphRecords.map((record) => ({
    id: record.id,
    title: record.title,
    type: record.type,
    aliases: record.aliases,
    labels: record.labels,
    parent: record.parent,
    filePath: record.filePath,
    _path: record._path,
    visibility: record.visibility,
    image: record.image,
    thumbnail: record.thumbnail,
    imageFocus: record.imageFocus,
    imageArtDirection: record.imageArtDirection,
    images: record.images,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    connections: record.connections,
  }));

  const texts = new Map(
    contentRecords.map((row) => [
      row.entityId,
      { content: row.content, lore: row.lore },
    ]),
  );

  // Fallback to bounded preview text only when entityContent has not been populated yet.
  for (const record of graphRecords) {
    if (!texts.has(record.id) && typeof record.contentPreview === "string") {
      texts.set(record.id, { content: record.contentPreview, lore: "" });
    }
  }

  const changes = Array.isArray(changesRow?.value)
    ? (changesRow.value as StoredChange[])
    : [];
  const view = withChanges({ entries, texts, changes });

  const notes: SharedNote[] = [];
  for (const [id, entry] of view.byId) {
    const text = view.texts.get(id);
    if (!text) continue;
    const isSecret = !isPlayerSafeEntity(entry as Entity, defaultVisibility);
    notes.push(toSharedNote(entry, text, isSecret));
  }
  return notes;
}

/**
 * Bounded vault-scoped search over `CodexEntityDb.graphEntities` + `entityContent`
 * filtered strictly by `vaultId`. Never touches singleton `searchService`.
 */
export async function searchInactiveVaultNoteIds(
  options: InactiveVaultSearchOptions,
): Promise<string[]> {
  const trimmed = options.query.trim();
  if (!trimmed || options.limit <= 0) return [];
  const db = options.db ?? entityDb;
  const visibility = options.defaultVisibility ?? "hidden";
  const boundedLimit = Math.min(options.limit, MAX_INACTIVE_SEARCH_LIMIT);

  const notes = await loadScopedSharedNotes(options.vaultId, visibility, db);
  return rankNotes(notes, trimmed, boundedLimit);
}

/**
 * Bounded vault-scoped search with optional label/type filters, reusing
 * `matchesNoteFilters` and `rankNotes` from `chat-bridge-engine`.
 */
export async function searchFilteredInactiveVaultNoteIds(
  options: InactiveVaultFilteredSearchOptions,
): Promise<string[]> {
  if (options.limit <= 0) return [];
  const db = options.db ?? entityDb;
  const visibility = options.defaultVisibility ?? "hidden";
  const boundedLimit = Math.min(options.limit, MAX_INACTIVE_SEARCH_LIMIT);

  const notes = await loadScopedSharedNotes(options.vaultId, visibility, db);
  const req: SearchEntitiesRequest = {
    query: options.query,
    labels: options.filters?.labels,
    labelMatch: options.filters?.labelMatch ?? "all",
    type: options.filters?.type,
    limit: boundedLimit,
    offset: 0,
    structured: true,
  };

  const filtered = notes.filter((note) =>
    matchesNoteFilters(
      {
        id: note.id,
        title: note.title,
        type: note.type,
        labels: note.labels,
        hidden: note.hidden,
      },
      req,
    ),
  );

  if (!options.query.trim()) {
    return filtered.slice(0, boundedLimit).map((note) => note.id);
  }
  return rankNotes(filtered, options.query.trim(), boundedLimit);
}
