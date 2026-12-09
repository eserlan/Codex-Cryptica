import type { Entity } from "schema";
import { MAX_ENTITY_ALIASES } from "./vault-tool-output";

export interface SourceEntityStamp {
  entity: Entity;
  id: string;
  title: string;
  type: string;
  status: Entity["status"];
  kind: Entity["kind"];
  visibility: Entity["visibility"];
  labelsKey: string;
  aliasesKey: string;
  biomeRefCount: number;
  contentLen: number;
  contentSig: number;
  contentLoaded: unknown;
  updatedAt: unknown;
}

function computeContentSignature(content: string | undefined): number {
  if (!content || content.length === 0) return 0;
  const len = content.length;
  return (
    content.charCodeAt(0) ^
    (content.charCodeAt(len >> 1) << 8) ^
    (content.charCodeAt(len - 1) << 16)
  );
}

function joinBoundedStrings(
  values: readonly string[] | undefined,
  limit?: number,
): string {
  if (!values || values.length === 0) return "";
  const slice = limit !== undefined ? values.slice(0, limit) : values;
  return slice.join("\0");
}

export function createSourceStamp(entity: Entity): SourceEntityStamp {
  const rawRecord = entity as { contentLoaded?: unknown; updatedAt?: unknown };
  const content = entity.content;
  return {
    entity,
    id: entity.id,
    title: entity.title,
    type: entity.type,
    status: entity.status,
    kind: entity.kind,
    visibility: entity.visibility,
    labelsKey: joinBoundedStrings(entity.labels),
    aliasesKey: joinBoundedStrings(entity.aliases, MAX_ENTITY_ALIASES),
    biomeRefCount: entity.biome?.referenceLinks?.length ?? 0,
    contentLen: content?.length ?? 0,
    contentSig: computeContentSignature(content),
    contentLoaded: rawRecord.contentLoaded,
    updatedAt: rawRecord.updatedAt,
  };
}

function isEntityMetaEqual(entity: Entity, stamp: SourceEntityStamp): boolean {
  return (
    stamp.entity === entity &&
    stamp.id === entity.id &&
    stamp.title === entity.title &&
    stamp.type === entity.type &&
    stamp.status === entity.status &&
    stamp.kind === entity.kind &&
    stamp.visibility === entity.visibility
  );
}

function isEntityContentEqual(
  entity: Entity,
  stamp: SourceEntityStamp,
): boolean {
  const content = entity.content;
  return (
    stamp.contentLen === (content?.length ?? 0) &&
    stamp.contentSig === computeContentSignature(content)
  );
}

function isEntityCollectionsEqual(
  entity: Entity,
  stamp: SourceEntityStamp,
): boolean {
  return (
    stamp.labelsKey === joinBoundedStrings(entity.labels) &&
    stamp.aliasesKey ===
      joinBoundedStrings(entity.aliases, MAX_ENTITY_ALIASES) &&
    stamp.biomeRefCount === (entity.biome?.referenceLinks?.length ?? 0)
  );
}

function isEntityLoadStateEqual(
  entity: Entity,
  stamp: SourceEntityStamp,
): boolean {
  const rawRecord = entity as { contentLoaded?: unknown; updatedAt?: unknown };
  return (
    stamp.contentLoaded === rawRecord.contentLoaded &&
    stamp.updatedAt === rawRecord.updatedAt
  );
}

export function isEntityStampEqual(
  entity: Entity,
  stamp: SourceEntityStamp,
): boolean {
  return (
    isEntityMetaEqual(entity, stamp) &&
    isEntityContentEqual(entity, stamp) &&
    isEntityCollectionsEqual(entity, stamp) &&
    isEntityLoadStateEqual(entity, stamp)
  );
}
