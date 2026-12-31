import {
  isPlayerSafeEntity,
  normalizeEntityAliases,
  normalizeEntityLabels,
  type Entity,
} from "schema";
import {
  toSharedNote,
  type SharedNote,
  type StoredChange,
  type VaultEntry,
  type VaultNoteSummary,
} from "chat-bridge-engine";
import {
  matchNoteNameOrAlias,
  normalizeSearchTitleKey,
} from "chat-bridge-engine/src/aliases";
import { rankNotes } from "chat-bridge-engine/src/answer";
import { withChanges } from "chat-bridge-engine/src/changes";
import { CHAT_BRIDGE_CHANGES_PREFIX } from "#lib/config/chat-bridge.js";
import {
  entityDb,
  type EntityDb,
  type GraphEntityRecord,
} from "#lib/utils/entity-db.js";

const MAX_INACTIVE_SEARCH_LIMIT = 200;

export interface InactiveVaultSearchOptions {
  vaultId: string;
  query: string;
  limit: number;
  defaultVisibility?: "visible" | "hidden";
  db?: EntityDb;
}

export interface InactiveVaultExactLookupOptions {
  vaultId: string;
  queryKey: string;
  defaultVisibility?: "visible" | "hidden";
  db?: EntityDb;
}

function toGraphVaultEntry(record: GraphEntityRecord): VaultEntry {
  const raw = record as GraphEntityRecord & {
    tags?: string[];
    summary?: string;
  };
  return {
    id: record.id,
    title: record.title,
    type: record.type,
    status: record.status,
    aliases: record.aliases,
    labels: record.labels,
    tags: raw.tags,
    summary: raw.summary,
    contentPreview: record.contentPreview,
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
  };
}

async function loadScopedSharedNotes(
  vaultId: string,
  defaultVisibility: "visible" | "hidden",
  db: EntityDb,
): Promise<SharedNote[]> {
  const [graphRecords, contentRecords, changesRow] = await Promise.all([
    db.graphEntities.where("vaultId").equals(vaultId).toArray(),
    db.entityContent.where("vaultId").equals(vaultId).toArray(),
    db.appSettings.get(CHAT_BRIDGE_CHANGES_PREFIX + vaultId),
  ]);

  const entries: VaultEntry[] = graphRecords.map(toGraphVaultEntry);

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
 * Fast vault-scoped exact title/alias lookup over `CodexEntityDb.graphEntities`
 * and pending bridge changes, filtered strictly by `vaultId`. Never walks OPFS.
 */
export async function findInactiveVaultExactNotes(
  options: InactiveVaultExactLookupOptions,
): Promise<VaultNoteSummary[]> {
  const queryKey = normalizeSearchTitleKey(options.queryKey);
  if (queryKey === null) return [];
  const db = options.db ?? entityDb;
  const visibility = options.defaultVisibility ?? "hidden";

  const [graphRecords, changesRow] = await Promise.all([
    db.graphEntities.where("vaultId").equals(options.vaultId).toArray(),
    db.appSettings.get(CHAT_BRIDGE_CHANGES_PREFIX + options.vaultId),
  ]);

  const entries: VaultEntry[] = graphRecords.map(toGraphVaultEntry);
  const changes = Array.isArray(changesRow?.value)
    ? (changesRow.value as StoredChange[])
    : [];
  const view = withChanges({ entries, texts: new Map(), changes });

  const matches: VaultNoteSummary[] = [];
  for (const entry of view.byId.values()) {
    const aliases = normalizeEntityAliases(entry.aliases);
    if (
      matchNoteNameOrAlias({ title: entry.title, aliases }, queryKey) !== null
    ) {
      matches.push({
        id: entry.id,
        title: entry.title,
        type: entry.type,
        labels: normalizeEntityLabels(entry.labels),
        aliases,
        hidden: !isPlayerSafeEntity(entry as Entity, visibility),
      });
    }
  }
  return matches;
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
