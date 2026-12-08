import { isPrivateArtworkSnapshotPath } from "./adventure-artwork";
import type { Entity } from "./entity";

export type VisibilitySettings = {
  sharedMode: boolean;
  defaultVisibility: "visible" | "hidden";
};

/**
 * Core visibility check logic for Fog of War.
 * Precedence Rule: 'hidden' tag/label > 'revealed' tag/label > defaultVisibility.
 * Checks legacy tags as a fallback and current labels.
 *
 * @param entity The entity to check
 * @param settings The current visibility settings
 * @returns true if the entity should be visible, false otherwise
 */
export function isEntityVisible(
  entity: Entity,
  settings: VisibilitySettings,
): boolean {
  // Shared Mode must be active for Fog of War logic to apply.
  if (!settings.sharedMode) {
    return true;
  }

  // Optimization: Use imperative loops and simple string comparison
  // to avoid regex execution overhead on hot paths (~10x faster).
  let explicitlyRevealed = false;

  // Check Labels
  if (entity.labels) {
    for (let i = 0; i < entity.labels.length; i++) {
      const label = entity.labels[i].toLowerCase();
      if (label === "hidden") return false; // Early exit
      if (label === "revealed" || label === "visible")
        explicitlyRevealed = true;
    }
  }

  // Check legacy tags (fallback for unmigrated objects)
  const legacyTags = (entity as { tags?: string[] }).tags;
  if (legacyTags) {
    for (let i = 0; i < legacyTags.length; i++) {
      const tag = legacyTags[i].toLowerCase();
      if (tag === "hidden") return false; // Early exit
      if (tag === "revealed" || tag === "visible") explicitlyRevealed = true;
    }
  }

  if (explicitlyRevealed) return true;

  // 3. Fallback to global setting
  return settings.defaultVisibility === "visible";
}

function hasHiddenLabelOrTag(entity: {
  labels?: readonly string[];
  tags?: readonly string[];
}): boolean {
  const isHidden = (item: string) => item.trim().toLowerCase() === "hidden";
  return Boolean(entity.labels?.some(isHidden) || entity.tags?.some(isHidden));
}

/**
 * Canonical player-safe inclusion predicate shared by Guest export and
 * player-visible vault tools. Excludes drafts, reports, hidden/gm-only
 * entities, and Fog-of-War hidden entities (unless explicitly authorized).
 */
export function isPlayerSafeEntity(
  entity:
    | (Partial<Pick<Entity, "status" | "kind" | "visibility" | "labels">> & {
        id?: string;
        tags?: readonly string[];
      })
    | undefined
    | null,
  defaultVisibility: "visible" | "hidden" = "visible",
  authorizedEntityIds?: ReadonlySet<string>,
): boolean {
  if (!entity) return false;
  if (entity.status === "draft" || entity.kind === "report") return false;
  if (entity.id && authorizedEntityIds?.has(entity.id)) return true;
  const visibility =
    typeof entity.visibility === "string"
      ? entity.visibility.trim().toLowerCase()
      : undefined;
  if (visibility === "hidden" || visibility === "gm-only") return false;
  if (hasHiddenLabelOrTag(entity)) return false;
  return isEntityVisible(entity as Entity, {
    sharedMode: true,
    defaultVisibility,
  });
}

function redactBiomeReferenceLinks(
  content: string,
  referenceLinks: readonly { url: string }[],
): string {
  const withoutSection = content.replace(
    /(^|\r?\n)## Reference links\r?\n[\s\S]*?(?=\r?\n## |\s*$)/,
    "$1",
  );
  // Labels are user-controlled and may contain headings that terminate the
  // section matcher early. Remove each private URL independently as well.
  return referenceLinks.reduce(
    (result, link) => result.replaceAll(link.url, ""),
    withoutSection,
  );
}

/**
 * Replaces any inline markdown links referencing private or excluded entities with a [Redacted] placeholder.
 */
function redactDanglingEntityLinks(
  content: string,
  includedEntityIds: ReadonlySet<string>,
  allKnownEntityIds: ReadonlySet<string>,
): string {
  if (!content) return "";
  return content.replace(
    /(^|[^!])\[([^\]]*)\]\(([^)]+)\)/g,
    (match, prefix, _text, target) => {
      const cleanTarget = target.split("#")[0].trim();
      let resolvedId = cleanTarget;
      if (resolvedId.startsWith("file:///")) {
        resolvedId = resolvedId.substring(8);
      }
      if (resolvedId.endsWith(".md")) {
        resolvedId = resolvedId.substring(0, resolvedId.length - 3);
      } else if (resolvedId.endsWith(".markdown")) {
        resolvedId = resolvedId.substring(0, resolvedId.length - 9);
      }

      const lastSegment = resolvedId.substring(resolvedId.lastIndexOf("/") + 1);

      const isTargetKnownEntity =
        allKnownEntityIds.has(resolvedId) ||
        allKnownEntityIds.has(lastSegment) ||
        allKnownEntityIds.has(cleanTarget);

      if (!isTargetKnownEntity) return match;

      const isTargetIncluded =
        includedEntityIds.has(resolvedId) ||
        includedEntityIds.has(lastSegment) ||
        includedEntityIds.has(cleanTarget);

      return isTargetIncluded ? match : `${prefix}[Redacted]`;
    },
  );
}

/**
 * Canonical player-safe entity projection shared by Guest export and
 * player-visible vault tools: strips GM-only fields (`lore`, `artDirection`,
 * `adventureArtwork`, `adventureSource`, private artwork paths) and redacts
 * biome reference links plus dangling links to excluded entities.
 */
export function sanitizePlayerSafeEntity(
  entity: Entity,
  includedEntityIds: ReadonlySet<string>,
  allKnownEntityIds: ReadonlySet<string>,
): Entity {
  const sanitized: Entity = { ...entity };
  delete sanitized.lore;
  delete sanitized.artDirection;
  delete sanitized.adventureArtwork;
  delete sanitized.adventureSource;
  if (isPrivateArtworkSnapshotPath(sanitized.image)) delete sanitized.image;
  if (isPrivateArtworkSnapshotPath(sanitized.thumbnail)) {
    delete sanitized.thumbnail;
  }
  delete (sanitized as { _path?: unknown })._path;

  if (sanitized.biome) {
    const referenceLinks = sanitized.biome.referenceLinks;
    sanitized.biome = { ...sanitized.biome, referenceLinks: [] };
    if (sanitized.content) {
      sanitized.content = redactBiomeReferenceLinks(
        sanitized.content,
        referenceLinks,
      );
    }
  }
  if (sanitized.content) {
    sanitized.content = redactDanglingEntityLinks(
      sanitized.content,
      includedEntityIds,
      allKnownEntityIds,
    );
  }
  return sanitized;
}
