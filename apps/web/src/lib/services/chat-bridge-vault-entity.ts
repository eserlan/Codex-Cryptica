import { DEFAULT_ENTITY_TYPE, sanitizeId } from "schema";
import { optionalEntryFields, type VaultEntry } from "chat-bridge-engine";
import type { LocalEntity } from "#lib/stores/vault/types.js";
import { deriveIdFromPath, parseMarkdown } from "#lib/utils/markdown.js";

function deriveParentId(
  metadataParent: string | undefined,
  path: string[],
  id: string,
): string | undefined {
  if (metadataParent) {
    const sanitized = sanitizeId(metadataParent);
    if (sanitized) return sanitized;
  }
  for (let i = path.length - 2; i >= 0; i--) {
    const dirId = sanitizeId(path[i]);
    if (dirId && dirId !== id) return dirId;
  }
  return undefined;
}

function extractEntityLabels(rawMeta: Record<string, unknown>): string[] {
  const parsedLabels = Array.isArray(rawMeta.labels)
    ? rawMeta.labels.filter((l): l is string => typeof l === "string")
    : [];
  if (parsedLabels.length > 0) return parsedLabels;
  return Array.isArray(rawMeta.tags)
    ? rawMeta.tags.filter((t): t is string => typeof t === "string")
    : [];
}

function syncPastLabel(
  labels: string[],
  endDate: LocalEntity["end_date"],
): string[] {
  const hasEndDate =
    Boolean(endDate) &&
    typeof endDate?.year === "number" &&
    Number.isFinite(endDate.year);
  const hasPastLabel = labels.includes("past");
  if (hasEndDate && !hasPastLabel) return [...labels, "past"];
  if (!hasEndDate && hasPastLabel) {
    return labels.filter((l: string) => l !== "past");
  }
  return labels;
}

export function parseVaultEntityMarkdown(
  rawText: string,
  path: string[],
): LocalEntity | null {
  const parsed = parseMarkdown(rawText);
  const rawId = parsed.metadata.id || deriveIdFromPath(path);
  const id = sanitizeId(rawId);
  if (!id) return null;

  const fallbackTitle =
    path.length > 0
      ? path[path.length - 1].replace(/\.(md|markdown)$/i, "")
      : rawId;
  const labels = extractEntityLabels(
    parsed.metadata as Record<string, unknown>,
  );
  const title = nonBlankString(parsed.metadata.title, fallbackTitle);
  const type = nonBlankString(parsed.metadata.type, DEFAULT_ENTITY_TYPE);

  const entity: LocalEntity = {
    ...parsed.metadata,
    id,
    type,
    title,
    status: parsed.metadata.status || "active",
    labels,
    aliases: Array.isArray(parsed.metadata.aliases)
      ? parsed.metadata.aliases
      : [],
    connections: parseConnections(parsed.metadata.connections),
    content: parsed.content,
    lore: typeof parsed.metadata.lore === "string" ? parsed.metadata.lore : "",
    parent: deriveParentId(parsed.metadata.parent, path, id),
    _path: path,
    contentLoaded: true,
  };
  delete (entity as { tags?: unknown }).tags;
  entity.labels = syncPastLabel(entity.labels, entity.end_date);

  return entity;
}

export function toVaultEntry(entity: LocalEntity): VaultEntry {
  const raw = entity as LocalEntity & { tags?: string[]; summary?: string };
  return {
    id: entity.id,
    title: entity.title,
    type: entity.type,
    status: entity.status,
    aliases: entity.aliases,
    labels: entity.labels,
    tags: raw.tags,
    summary: raw.summary,
    contentPreview: entity.contentPreview,
    parent: entity.parent,
    filePath: entity._path?.join("/"),
    _path: entity._path,
    visibility: entity.visibility,
    image: entity.image,
    thumbnail: entity.thumbnail,
    imageFocus: entity.imageFocus,
    imageArtDirection: entity.imageArtDirection,
    images: entity.images,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
    connections: entity.connections,
  };
}

function resolveViewPath(
  entry: VaultEntry,
  existing?: LocalEntity,
): string[] | undefined {
  if (Array.isArray(entry._path)) return entry._path;
  if (typeof entry._path === "string") return entry._path.split("/");
  if (typeof entry.filePath === "string") return entry.filePath.split("/");
  return existing?._path;
}

function resolveViewVisibility(
  entry: VaultEntry,
  existing?: LocalEntity,
): LocalEntity["visibility"] {
  if (entry.visibility === "visible" || entry.visibility === "hidden") {
    return entry.visibility;
  }
  return existing?.visibility;
}

export function toLocalEntityFromView(
  entry: VaultEntry,
  text: { content: string; lore: string } | undefined,
  existing?: LocalEntity,
): LocalEntity {
  return {
    ...(existing ?? {}),
    ...optionalEntryFields(entry),
    ...viewIdentityFields(entry, existing),
    ...viewTextFields(text, existing),
    visibility: resolveViewVisibility(entry, existing),
    _path: resolveViewPath(entry, existing),
  } as LocalEntity;
}

function nonBlankString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value : fallback;
}

function parseConnections(
  value: unknown,
): NonNullable<LocalEntity["connections"]> {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (
      connection,
    ): connection is NonNullable<LocalEntity["connections"]>[number] =>
      Boolean(connection) &&
      typeof connection === "object" &&
      typeof connection.target === "string" &&
      connection.target.length > 0,
  );
}

function viewTextFields(
  text: { content: string; lore: string } | undefined,
  existing?: LocalEntity,
) {
  return {
    content: text?.content ?? existing?.content ?? "",
    lore: text?.lore ?? existing?.lore,
    contentLoaded: hasLoadedViewText(text, existing),
  };
}

function viewIdentityFields(entry: VaultEntry, existing?: LocalEntity) {
  return {
    id: entry.id,
    title: entry.title,
    type: entry.type,
    aliases: entry.aliases ?? existing?.aliases ?? [],
    labels: entry.labels ?? [],
    parent: entry.parent ?? undefined,
    connections: (entry.connections ?? []) as LocalEntity["connections"],
  };
}

function hasLoadedViewText(
  text: { content: string; lore: string } | undefined,
  existing?: LocalEntity,
): boolean {
  return text !== undefined || existing?.contentLoaded === true;
}
