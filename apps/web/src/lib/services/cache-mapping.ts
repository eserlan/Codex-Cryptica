import type {
  EntityContentRecord,
  GraphEntityRecord,
} from "../utils/entity-db";
import type { LocalEntity } from "../stores/vault/types";

export const CONTENT_PREVIEW_VERSION = 1;
const CONTENT_PREVIEW_LIMIT = 280;

export function buildContentPreview(content: unknown, lore?: unknown): string {
  const source =
    typeof content === "string" && content.trim()
      ? content
      : typeof lore === "string"
        ? lore
        : "";
  return source.replace(/\s+/g, " ").trim().slice(0, CONTENT_PREVIEW_LIMIT);
}

/**
 * Parses the composite cache key used by the vault adapter layer.
 * The key is formatted as `"<vaultId>:<filePath>"` where vaultId is a
 * unique vault identifier (never contains a colon) and filePath is the
 * relative path of the markdown file within the vault directory.
 */
export function parseKey(key: string): { vaultId: string; filePath: string } {
  const idx = key.indexOf(":");
  if (idx === -1) {
    return { vaultId: "", filePath: key };
  }
  return {
    vaultId: key.substring(0, idx),
    filePath: key.substring(idx + 1),
  };
}

function normalizePath(
  path: string | string[] | undefined,
  filePath: string,
): string[] {
  const raw = path || filePath.split("/");
  return typeof raw === "string" ? raw.split("/") : raw;
}

export function toCachedGraphEntity(record: GraphEntityRecord): {
  lastModified: number;
  entity: LocalEntity;
} {
  const {
    vaultId: _vid,
    lastModified,
    filePath,
    contentPreview: _preview,
    contentPreviewVersion: _previewVersion,
    ...graphData
  } = record;
  const entity: LocalEntity = {
    ...graphData,
    content: record.contentPreview ?? "",
    lore: undefined, // lore is large — kept lazy-loaded per entity
    contentPreview: record.contentPreview ?? "",
    contentLoaded: false,
    _path: normalizePath(graphData._path, filePath),
  };
  return { lastModified, entity };
}

export function toCacheWriteBundle(
  path: string,
  lastModified: number,
  raw: Record<string, any>,
  fallbackUpdatedAt: number,
): {
  graphRecord: GraphEntityRecord;
  contentRecord: EntityContentRecord;
  preloadedEntity: LocalEntity;
} {
  const { vaultId, filePath } = parseKey(path);
  const {
    content,
    lore,
    contentPreview: _preview,
    contentLoaded: _loaded,
    ...graphData
  } = raw;
  const contentStr = String(content || "");
  const loreStr = String(lore || "");
  const contentPreview = buildContentPreview(content, lore);

  const graphRecord = {
    ...graphData,
    contentPreview,
    contentPreviewVersion: CONTENT_PREVIEW_VERSION,
    updatedAt:
      typeof raw.updatedAt === "number" ? raw.updatedAt : fallbackUpdatedAt,
    status: raw.status || "active",
    vaultId,
    lastModified,
    filePath,
  } as unknown as GraphEntityRecord;

  const contentRecord: EntityContentRecord = {
    entityId: String(raw.id),
    vaultId: String(vaultId),
    content: contentStr,
    lore: loreStr,
  };

  const preloadedEntity = {
    ...graphData,
    content: contentStr,
    lore: loreStr,
    contentPreview,
    contentLoaded: true,
    _path: normalizePath(graphData._path, filePath),
  } as LocalEntity;

  return { graphRecord, contentRecord, preloadedEntity };
}

export function toUnprefixedVaultMap(
  vaultId: string,
  entries: Map<string, { lastModified: number; entity: LocalEntity }>,
): Map<string, { lastModified: number; entity: LocalEntity }> {
  const prefix = `${vaultId}:`;
  const result = new Map<
    string,
    { lastModified: number; entity: LocalEntity }
  >();
  for (const [key, value] of entries) {
    if (key.startsWith(prefix)) {
      result.set(key.slice(prefix.length), value);
    }
  }
  return result;
}
