import { isPlaceholderImageUrl } from "./placeholder-images";
import {
  buildBoundedVaultConnectionIndex,
  buildVaultConnectionIndex,
  computeConnectionCountsFromInbound,
  computeVaultConnectionCounts,
  matchesConnectionPredicate,
  matchesDraftPolicy,
  projectAuditableEntities,
  type VaultGraphBounds,
} from "./vault-audit-graph";
import type {
  AuditableEntity,
  ConnectionSummaryLike,
  EntityMissingFields,
  VaultAuditCounts,
  VaultAuditResult,
  VaultProjectionOptions,
} from "./vault-audit-types";

export * from "./vault-audit-types";
export {
  buildBoundedVaultConnectionIndex,
  buildVaultConnectionIndex,
  computeConnectionCountsFromInbound,
  computeVaultConnectionCounts,
  matchesConnectionPredicate,
  matchesDraftPolicy,
  projectAuditableEntities,
  type VaultGraphBounds,
};

/** True when the entity has a real (non-placeholder, non-silhouette) image reference. */
export function hasEntityImage(
  entity: Pick<AuditableEntity, "image">,
): boolean {
  if (!entity.image || typeof entity.image !== "string") return false;
  const trimmed = entity.image.trim();
  if (trimmed.length === 0) return false;
  if (trimmed.startsWith("silhouette:") || trimmed === "placeholder") {
    return false;
  }
  if (isPlaceholderImageUrl(trimmed)) return false;
  return true;
}

/**
 * True when the entity has descriptive text in `summary`, `contentPreview`,
 * `content`, or `lore`. Matches native Vault Audit and incomplete-entity rules.
 */
export function hasEntityDescription(
  entity: Pick<
    AuditableEntity,
    "summary" | "contentPreview" | "content" | "lore"
  >,
): boolean {
  return Boolean(
    entity.summary?.trim() ||
    entity.contentPreview?.trim() ||
    entity.content?.trim() ||
    entity.lore?.trim(),
  );
}

/**
 * True when the entity has summary/body text in `summary`, `contentPreview`,
 * or `content` (excluding `lore`). Matches the Table's `summaryMode` filter.
 */
export function hasEntitySummary(
  entity: Pick<AuditableEntity, "summary" | "contentPreview" | "content">,
): boolean {
  return Boolean(
    entity.summary?.trim() ||
    entity.contentPreview?.trim() ||
    entity.content?.trim(),
  );
}

/**
 * Returns `entity.labels` when non-empty, falling back to legacy `tags`
 * (Constitution XII) so pre-migration entities are evaluated consistently.
 */
export function getEffectiveEntityLabels(
  entity: Pick<AuditableEntity, "labels" | "tags">,
): readonly string[] {
  return entity.labels?.length ? entity.labels : (entity.tags ?? []);
}

export function isEntityUnlabelled(
  entity: Pick<AuditableEntity, "labels" | "tags">,
): boolean {
  return getEffectiveEntityLabels(entity).length === 0;
}

export function getConnectionTotal(summary?: ConnectionSummaryLike): number {
  if (!summary) return 0;
  return summary.total ?? (summary.inbound ?? 0) + (summary.outbound ?? 0);
}

export function evaluateEntityMissingFields(
  entity: AuditableEntity,
  connectionSummary?: ConnectionSummaryLike,
): EntityMissingFields {
  const summaryMissing = !hasEntityDescription(entity);
  const labelsMissing = isEntityUnlabelled(entity);
  const connectionsMissing = getConnectionTotal(connectionSummary) === 0;
  const imageMissing = !hasEntityImage(entity);

  return {
    summary: summaryMissing,
    labels: labelsMissing,
    connections: connectionsMissing,
    image: imageMissing,
    isIncomplete: summaryMissing || connectionsMissing,
  };
}

/**
 * Computes native Vault Audit counts. Excludes drafts by default unless
 * `options.draftPolicy` overrides it. When `connectionCounts` is omitted and
 * `options` is provided, computes connection counts from the projected snapshot.
 */
export function computeVaultAuditCounts(
  entities: readonly AuditableEntity[],
  connectionCounts?: Readonly<Record<string, ConnectionSummaryLike>>,
  options?: VaultProjectionOptions,
): VaultAuditCounts {
  const draftPolicy = options?.draftPolicy ?? "exclude";
  const projected = projectAuditableEntities(entities, {
    draftPolicy,
    visibility: options?.visibility,
  });

  const resolvedCounts =
    connectionCounts !== undefined
      ? connectionCounts
      : options !== undefined
        ? buildVaultConnectionIndex(projected, {
            ...options,
            draftPolicy: "include",
            visibility: undefined,
          }).counts
        : undefined;

  let missingImages = 0;
  let missingDescriptions = 0;
  let zeroConnections = 0;
  let unlabelled = 0;
  let incomplete = 0;

  for (let i = 0; i < projected.length; i++) {
    const entity = projected[i];
    const summary = resolvedCounts?.[entity.id];
    const missing = evaluateEntityMissingFields(entity, summary);
    if (missing.image) missingImages++;
    if (missing.summary) missingDescriptions++;
    if (missing.connections) zeroConnections++;
    if (missing.labels) unlabelled++;
    if (missing.isIncomplete) incomplete++;
  }

  return {
    totalEntities: projected.length,
    missingImages,
    missingDescriptions,
    zeroConnections,
    unlabelled,
    incomplete,
  };
}

/**
 * Self-contained audit entrypoint that projects entities (excluding drafts by
 * default), builds the connection index on that exact projection, and returns
 * counts alongside the index and projected entities.
 */
export function auditVault<T extends AuditableEntity>(
  entities: readonly T[],
  options: VaultProjectionOptions = {},
): VaultAuditResult<T> {
  const projected = projectAuditableEntities(entities, {
    draftPolicy: options.draftPolicy ?? "exclude",
    visibility: options.visibility,
  });
  const connectionIndex = buildVaultConnectionIndex(projected, {
    ...options,
    draftPolicy: "include",
    visibility: undefined,
  });
  const counts = computeVaultAuditCounts(projected, connectionIndex.counts, {
    draftPolicy: "include",
  });
  return { counts, connectionIndex, entities: projected };
}

/**
 * Counts incomplete entities across the provided list without filtering drafts,
 * preserving the native Table `countIncompleteEntities` contract.
 */
export function countIncompleteEntities(
  entities: readonly AuditableEntity[],
  connectionCounts: Readonly<Record<string, ConnectionSummaryLike>>,
): number {
  let count = 0;
  for (let i = 0; i < entities.length; i++) {
    const entity = entities[i];
    if (
      evaluateEntityMissingFields(entity, connectionCounts[entity.id])
        .isIncomplete
    ) {
      count++;
    }
  }
  return count;
}
