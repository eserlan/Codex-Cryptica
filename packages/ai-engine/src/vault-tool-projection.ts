import {
  isPlayerSafeEntity,
  sanitizePlayerSafeEntity,
  truncatePlayerSafeText,
  type Entity,
  type VaultMinimal,
} from "schema";
import { isRetrievalEntityVisible } from "./context-retrieval-records";
import type {
  VaultToolDependencies,
  VaultToolTemporalApplicability,
  VaultToolTemporalPolicy,
} from "./vault-tool-contract";
import { findEntityById } from "./vault-tool-entities";
import {
  MAX_TOOL_TITLE_CHARS,
  MAX_TOOL_TYPE_CHARS,
  truncateBounded,
} from "./vault-tool-output";

export const PRE_SANITIZE_CONTENT_CHARS = 64_000;
const EMPTY_ID_SET: ReadonlySet<string> = new Set();

export function isPlayerVisibleMode(deps: VaultToolDependencies): boolean {
  return deps.secrecyPolicy === "player-visible" || Boolean(deps.vault.isGuest);
}

function isTemporalAllowed(
  entity: Entity,
  temporalPolicy?: VaultToolTemporalPolicy,
): boolean {
  if (!temporalPolicy) return true;
  const applicability = temporalPolicy.classifyEntity(entity);
  return applicability === "established" || applicability === "historical";
}

export interface SearchablePlayerSafeEntitiesOptions {
  defaultVisibility?: "visible" | "hidden";
  authorizedEntityIds?: ReadonlySet<string>;
  temporalPolicy?: VaultToolTemporalPolicy;
  liveEntities?: Readonly<Record<string, Entity>>;
}

/**
 * Returns `true` when at least one entity is player-safe and temporally
 * eligible for read-only vault tool retrieval, short-circuiting on the first match.
 */
export function hasSearchablePlayerSafeEntities(
  entities: readonly Entity[] | undefined,
  options: SearchablePlayerSafeEntitiesOptions = {},
): boolean {
  if (!entities?.length) return false;
  const defaultVisibility = options.defaultVisibility ?? "visible";
  const { authorizedEntityIds, temporalPolicy, liveEntities } = options;
  return entities.some((entity) => {
    const resolved =
      liveEntities &&
      Object.prototype.hasOwnProperty.call(liveEntities, entity.id)
        ? (liveEntities[entity.id] ?? entity)
        : entity;
    return (
      isPlayerSafeEntity(resolved, defaultVisibility, authorizedEntityIds) &&
      isTemporalAllowed(resolved, temporalPolicy)
    );
  });
}

export function isAllowedEntity(
  entity: Entity | undefined | null,
  deps: VaultToolDependencies,
): entity is Entity {
  if (!entity) return false;
  if (deps.excludeIds?.has(entity.id)) return false;
  if (!isPlayerVisibleMode(deps)) {
    return isRetrievalEntityVisible(entity, deps.vault);
  }
  if (
    !isPlayerSafeEntity(
      entity,
      deps.vault.defaultVisibility ?? "visible",
      deps.authorizedEntityIds,
    )
  ) {
    return false;
  }
  return isTemporalAllowed(entity, deps.temporalPolicy);
}

export function isHiddenVaultEntity(
  entity: Entity,
  vault: VaultMinimal,
): boolean {
  if (vault.isGuest) return false;
  return !isPlayerSafeEntity(entity, vault.defaultVisibility ?? "visible");
}

function sanitizeBoundedBody(
  entity: Entity,
  deps: VaultToolDependencies,
  preSanitizeLimit: number,
): string {
  const rawContent = entity.content ?? "";
  const needsFullRefScan =
    rawContent.length > preSanitizeLimit &&
    rawContent.length <= PRE_SANITIZE_CONTENT_CHARS &&
    rawContent.includes("]:");
  const effectiveLimit = needsFullRefScan
    ? PRE_SANITIZE_CONTENT_CHARS
    : preSanitizeLimit;
  const wasTruncated = rawContent.length > effectiveLimit;
  const preBounded = wasTruncated
    ? rawContent.slice(0, effectiveLimit)
    : rawContent;
  const preSanitized: Entity = {
    id: entity.id,
    title: entity.title,
    type: entity.type,
    labels: [],
    aliases: [],
    connections: [],
    status: entity.status,
    content: preBounded,
    ...(entity.biome !== undefined ? { biome: entity.biome } : {}),
  };
  const sanitized = sanitizePlayerSafeEntity(
    preSanitized,
    EMPTY_ID_SET,
    EMPTY_ID_SET,
    {
      redactTrailingIncomplete: wasTruncated,
      isExcludedTarget: (candidateId) => {
        const target = findEntityById(deps.vault, candidateId);
        return Boolean(target && !isAllowedEntity(target, deps));
      },
    },
  );
  return (sanitized.content ?? "").trim();
}

function formatTemporalSummary(
  entity: Entity,
  applicability: VaultToolTemporalApplicability,
  deps: VaultToolDependencies,
): string {
  const safeTitle = truncateBounded(entity.title, MAX_TOOL_TITLE_CHARS);
  const safeType = truncateBounded(entity.type, MAX_TOOL_TYPE_CHARS);
  const rawDate = deps.temporalPolicy?.formatEntityDate?.(
    entity,
    applicability,
  );
  const datePart = rawDate?.trim()
    ? `, ${truncateBounded(rawDate.trim(), MAX_TOOL_TYPE_CHARS)}`
    : "";
  return `[Period applicability: ${applicability}] ${safeTitle} (${safeType}${datePart}).`;
}

export function projectPlayerSafeContent(
  entity: Entity,
  deps: VaultToolDependencies,
  maxOutputChars: number,
  options?: { ellipsis?: boolean; preSanitizeLimit?: number },
): string {
  const applicability = deps.temporalPolicy?.classifyEntity(entity) ?? null;
  const body = applicability
    ? formatTemporalSummary(entity, applicability, deps)
    : sanitizeBoundedBody(
        entity,
        deps,
        options?.preSanitizeLimit ?? PRE_SANITIZE_CONTENT_CHARS,
      );
  return truncatePlayerSafeText(body, maxOutputChars, {
    ellipsis: options?.ellipsis ?? true,
  });
}
