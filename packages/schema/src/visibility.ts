import { isPrivateConnection } from "./connection";
import type { Entity } from "./entity";
import {
  collectHiddenEntityImagePaths,
  isHiddenEntityImagePath,
  isPrivateImagePath,
  sanitizePlayerSafeEntityImages,
  type EntityImageAttachment,
} from "./entity-image";

export type VisibilitySettings = {
  sharedMode: boolean;
  defaultVisibility: "visible" | "hidden";
};

/** True when the entity's own `visibility` field keeps it from players. */
function hasHiddenVisibility(entity: { visibility?: unknown }): boolean {
  if (typeof entity.visibility !== "string") return false;
  const visibility = entity.visibility.trim().toLowerCase();
  return visibility === "hidden" || visibility === "gm-only";
}

/**
 * Core visibility check logic for Fog of War.
 * Precedence Rule: hidden `visibility` field > 'hidden' tag/label > 'revealed' tag/label > defaultVisibility.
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

  if (hasHiddenVisibility(entity)) return false;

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

const isHiddenMarker = (value: string) =>
  value.trim().toLowerCase() === "hidden";
const isRevealedMarker = (value: string) => {
  const v = value.trim().toLowerCase();
  return v === "revealed" || v === "visible";
};

/**
 * The change that makes an entity visible to guests, or null when it already
 * is or never can be (drafts and reports stay on the GM's device). Drops
 * `hidden` from labels and legacy tags, sets a hidden `visibility` back to
 * visible and, when entities are hidden by default, adds a `revealed` label.
 * Matches `isPlayerSafeEntity`, which decides what a live session sends.
 */
export function revealEntityPatch(
  entity: Entity,
  defaultVisibility: VisibilitySettings["defaultVisibility"],
): { labels: string[]; tags?: string[]; visibility?: "visible" } | null {
  if (entity.status === "draft" || entity.kind === "report") return null;
  if (isPlayerSafeEntity(entity, defaultVisibility)) return null;
  const labels = (entity.labels ?? []).filter((l) => !isHiddenMarker(l));
  if (defaultVisibility === "hidden" && !labels.some(isRevealedMarker)) {
    labels.push("revealed");
  }
  const patch: { labels: string[]; tags?: string[]; visibility?: "visible" } = {
    labels,
  };
  const tags = (entity as { tags?: string[] }).tags;
  if (tags?.some(isHiddenMarker)) {
    patch.tags = tags.filter((t) => !isHiddenMarker(t));
  }
  if (hasHiddenVisibility(entity)) {
    patch.visibility = "visible";
  }
  return patch;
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
  if (hasHiddenVisibility(entity)) return false;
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

const ENTITY_LINK_HREF_PREFIX = "#codex-entity-";
const EMPTY_STRING_SET: ReadonlySet<string> = new Set();

export interface PlayerSafeSanitizeOptions {
  /** Predicate returning true when a candidate target ID refers to a known excluded entity. */
  isExcludedTarget?: (candidateId: string) => boolean;
  /** Redact trailing incomplete Markdown link/reference openings if input was truncated beforehand. */
  redactTrailingIncomplete?: boolean;
}

function tryDecodeUri(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function extractLinkDestination(rawInner: string): string {
  const trimmed = rawInner.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("<")) {
    const closeAngle = trimmed.indexOf(">");
    if (closeAngle > 0) return trimmed.slice(1, closeAngle).trim();
  }
  const spaceIdx = trimmed.search(/\s/);
  return spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx);
}

function isExcludedEntityTarget(
  rawTarget: string,
  isTargetExcluded: (candidateId: string) => boolean,
): boolean {
  const dest = extractLinkDestination(rawTarget);
  if (!dest) return false;

  if (dest.startsWith(ENTITY_LINK_HREF_PREFIX)) {
    const decoded = tryDecodeUri(dest.slice(ENTITY_LINK_HREF_PREFIX.length));
    return Boolean(decoded && isTargetExcluded(decoded));
  }

  const withoutHashOrQuery = dest.split("#")[0].split("?")[0].trim();
  if (!withoutHashOrQuery) return false;

  let resolved = withoutHashOrQuery;
  if (resolved.startsWith("file:///")) resolved = resolved.slice(8);
  while (resolved.startsWith("./")) resolved = resolved.slice(2);
  resolved = resolved.replace(/^\/+/, "");
  if (resolved.endsWith(".md")) {
    resolved = resolved.slice(0, -3);
  } else if (resolved.endsWith(".markdown")) {
    resolved = resolved.slice(0, -9);
  }
  const lastSegment = resolved.slice(resolved.lastIndexOf("/") + 1);
  const decodedLast = tryDecodeUri(lastSegment);
  const decodedResolved = tryDecodeUri(resolved);

  return (
    isTargetExcluded(withoutHashOrQuery) ||
    isTargetExcluded(resolved) ||
    isTargetExcluded(lastSegment) ||
    isTargetExcluded(decodedResolved) ||
    isTargetExcluded(decodedLast)
  );
}

function normalizeRefLabel(label: string): string {
  return label.trim().replace(/\s+/g, " ").toLowerCase();
}

function findNextUnescapedChar(
  text: string,
  start: number,
  target: string,
): number {
  for (let i = start; i < text.length; i += 1) {
    if (text[i] === "\\") {
      i += 1;
      continue;
    }
    if (text[i] === target) return i;
  }
  return -1;
}

function findMatchingBracket(text: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "\\") {
      i += 1;
      continue;
    }
    if (ch === "[") depth += 1;
    else if (ch === "]") {
      depth -= 1;
      if (depth === 0) return i;
    } else if (ch === "\n" && text[i + 1] === "\n") {
      return -1;
    }
  }
  return -1;
}

function findMatchingParen(text: string, openIdx: number): number {
  let depth = 0;
  let inAngles = false;
  for (let i = openIdx; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "\\") {
      i += 1;
      continue;
    }
    if (ch === "\n" && text[i + 1] === "\n") return -1;
    if (ch === "<") {
      inAngles = true;
    } else if (ch === ">") {
      inAngles = false;
    } else if (!inAngles && ch === "(") {
      depth += 1;
    } else if (!inAngles && ch === ")" && --depth === 0) {
      return i;
    }
  }
  return -1;
}

function collectAndRedactRefDefinitions(
  content: string,
  isTargetExcluded: (candidateId: string) => boolean,
): { text: string; excludedRefs: Set<string> } {
  const excludedRefs = new Set<string>();
  if (!content.includes("]:")) return { text: content, excludedRefs };

  const lines = content.split(/\r?\n/);
  let changed = false;
  for (let i = 0; i < lines.length; i += 1) {
    const match = /^[ \t]{0,3}\[([^\]]+)\]:[ \t]*(.+)$/.exec(lines[i]);
    if (!match) continue;
    if (!isExcludedEntityTarget(match[2], isTargetExcluded)) continue;
    excludedRefs.add(normalizeRefLabel(match[1]));
    lines[i] = "[Redacted]";
    changed = true;
    // Strip an optional multiline CommonMark link title on the next line.
    if (i + 1 < lines.length && /^[ \t]*["'(]/.test(lines[i + 1])) {
      lines[i + 1] = "";
    }
  }
  return { text: changed ? lines.join("\n") : content, excludedRefs };
}

function tryMatchWikilink(
  text: string,
  start: number,
  isTargetExcluded: (candidateId: string) => boolean,
  redactTrailingIncomplete: boolean,
): { replacement: string; nextIndex: number } | null {
  const isEmbed = text.startsWith("![[", start);
  if (!isEmbed && !text.startsWith("[[", start)) return null;
  const bodyStart = start + (isEmbed ? 3 : 2);
  const closeIdx = text.indexOf("]]", bodyStart);
  if (closeIdx === -1) {
    if (!redactTrailingIncomplete) return null;
    const paragraphBreak = text.indexOf("\n\n", bodyStart);
    if (paragraphBreak === -1) {
      return { replacement: "[Redacted]", nextIndex: text.length };
    }
    return null;
  }
  const inner = text.slice(bodyStart, closeIdx);
  const pipeIdx = inner.indexOf("|");
  const rawTarget = pipeIdx === -1 ? inner : inner.slice(0, pipeIdx);
  if (isExcludedEntityTarget(rawTarget, isTargetExcluded)) {
    return { replacement: "[Redacted]", nextIndex: closeIdx + 2 };
  }
  return null;
}

type LinkMatch = { replacement: string; nextIndex: number };

function incompleteBoundaryMatch(
  textLength: number,
  redactTrailingIncomplete: boolean,
): LinkMatch | null {
  return redactTrailingIncomplete
    ? { replacement: "[Redacted]", nextIndex: textLength }
    : null;
}

function tryMatchInlineLink(
  text: string,
  closeBracket: number,
  isTargetExcluded: (candidateId: string) => boolean,
  redactTrailingIncomplete: boolean,
): LinkMatch | null {
  const closeParen = findMatchingParen(text, closeBracket + 1);
  if (closeParen === -1) {
    return incompleteBoundaryMatch(text.length, redactTrailingIncomplete);
  }
  const rawDest = text.slice(closeBracket + 2, closeParen);
  return isExcludedEntityTarget(rawDest, isTargetExcluded)
    ? { replacement: "[Redacted]", nextIndex: closeParen + 1 }
    : null;
}

function tryMatchReferenceLink(
  text: string,
  openIdx: number,
  closeBracket: number,
  isTargetExcluded: (candidateId: string) => boolean,
  excludedRefs: ReadonlySet<string>,
  redactTrailingIncomplete: boolean,
): LinkMatch | null {
  const refClose = findMatchingBracket(text, closeBracket + 1);
  if (refClose === -1) {
    return incompleteBoundaryMatch(text.length, redactTrailingIncomplete);
  }
  const rawRef = text.slice(closeBracket + 2, refClose);
  const labelText = text.slice(openIdx + 1, closeBracket);
  const linkLabel = rawRef.length > 0 ? rawRef : labelText;
  const isCollapsedExcluded =
    rawRef.length === 0 && isExcludedEntityTarget(labelText, isTargetExcluded);
  if (isCollapsedExcluded || excludedRefs.has(normalizeRefLabel(linkLabel))) {
    return { replacement: "[Redacted]", nextIndex: refClose + 1 };
  }
  return null;
}

function tryMatchStandardLink(
  text: string,
  start: number,
  isTargetExcluded: (candidateId: string) => boolean,
  excludedRefs: ReadonlySet<string>,
  redactTrailingIncomplete: boolean,
): LinkMatch | null {
  const isImage = text[start] === "!" && text[start + 1] === "[";
  const openIdx = isImage ? start + 1 : start;
  if (text[openIdx] !== "[") return null;

  const closeBracket = findMatchingBracket(text, openIdx);
  if (closeBracket === -1) {
    return incompleteBoundaryMatch(text.length, redactTrailingIncomplete);
  }

  const nextChar = text[closeBracket + 1];
  if (nextChar === "(") {
    return tryMatchInlineLink(
      text,
      closeBracket,
      isTargetExcluded,
      redactTrailingIncomplete,
    );
  }
  if (nextChar === "[") {
    return tryMatchReferenceLink(
      text,
      openIdx,
      closeBracket,
      isTargetExcluded,
      excludedRefs,
      redactTrailingIncomplete,
    );
  }
  const shortcutLabel = text.slice(openIdx + 1, closeBracket);
  return nextChar !== ":" && excludedRefs.has(normalizeRefLabel(shortcutLabel))
    ? { replacement: "[Redacted]", nextIndex: closeBracket + 1 }
    : null;
}

function findNextLinkCandidateStart(text: string, from: number): number {
  const ch = text[from];
  if (ch === "[") return from;
  if (ch === "!" && text[from + 1] === "[") return from;
  const nextBracket = findNextUnescapedChar(text, from + 1, "[");
  if (nextBracket === -1) return -1;
  return nextBracket > from && text[nextBracket - 1] === "!"
    ? nextBracket - 1
    : nextBracket;
}

function tryMatchLinkAt(
  text: string,
  index: number,
  isTargetExcluded: (candidateId: string) => boolean,
  excludedRefs: ReadonlySet<string>,
  redactTrailingIncomplete: boolean,
): LinkMatch | null {
  return (
    tryMatchWikilink(text, index, isTargetExcluded, redactTrailingIncomplete) ??
    tryMatchStandardLink(
      text,
      index,
      isTargetExcluded,
      excludedRefs,
      redactTrailingIncomplete,
    )
  );
}

function scanAndRedactMarkdownLinks(
  text: string,
  isTargetExcluded: (candidateId: string) => boolean,
  excludedRefs: ReadonlySet<string>,
  redactTrailingIncomplete: boolean,
): string {
  const chunks: string[] = [];
  let plainStart = 0;
  let i = 0;

  while (i < text.length) {
    if (text[i] === "\\") {
      i += 2;
      continue;
    }
    const candidateStart = findNextLinkCandidateStart(text, i);
    if (candidateStart === -1) break;
    i = candidateStart;

    const match = tryMatchLinkAt(
      text,
      i,
      isTargetExcluded,
      excludedRefs,
      redactTrailingIncomplete,
    );
    if (match) {
      chunks.push(text.slice(plainStart, i), match.replacement);
      i = match.nextIndex;
      plainStart = i;
      continue;
    }
    i += text[i] === "!" ? 2 : 1;
  }

  if (plainStart === 0) return text;
  if (plainStart < text.length) chunks.push(text.slice(plainStart));
  return chunks.join("");
}

/**
 * Replaces inline links, image links, wikilinks, reference-style links/defs,
 * and (when truncated) trailing incomplete link syntax targeting excluded entities.
 */
function redactDanglingEntityLinks(
  content: string,
  isTargetExcluded: (candidateId: string) => boolean,
  redactTrailingIncomplete = false,
): string {
  if (!content) return "";
  const { text, excludedRefs } = collectAndRedactRefDefinitions(
    content,
    isTargetExcluded,
  );
  return scanAndRedactMarkdownLinks(
    text,
    isTargetExcluded,
    excludedRefs,
    redactTrailingIncomplete,
  );
}

/**
 * Truncates sanitized text to `maxChars` without leaving an incomplete trailing
 * Markdown link/reference fragment across the output cut boundary.
 */
export function truncatePlayerSafeText(
  text: string,
  maxChars: number,
  options?: { ellipsis?: boolean },
): string {
  if (maxChars <= 0) return "";
  if (text.length <= maxChars) return text;
  const useEllipsis = options?.ellipsis ?? true;
  const budget = useEllipsis ? Math.max(0, maxChars - 1) : maxChars;
  let cut = text.slice(0, budget);
  const redactedCut = scanAndRedactMarkdownLinks(
    cut,
    () => false,
    EMPTY_STRING_SET,
    true,
  );
  if (redactedCut !== cut) {
    cut = redactedCut.slice(0, maxChars);
    return cut;
  }
  return useEllipsis ? `${cut.trimEnd()}…` : cut;
}

const PLAYER_SAFE_ENTITY_METADATA_KEYS = [
  "coordinates",
  "width",
  "height",
] as const;

function sanitizeEntityMetadata(
  metadata: Entity["metadata"],
): Entity["metadata"] | undefined {
  if (!metadata || typeof metadata !== "object") return undefined;
  const record = metadata as Record<string, unknown>;
  const safe: Record<string, unknown> = {};
  for (const key of PLAYER_SAFE_ENTITY_METADATA_KEYS) {
    if (record[key] !== undefined) {
      safe[key] = record[key];
    }
  }
  return Object.keys(safe).length > 0
    ? (safe as Entity["metadata"])
    : undefined;
}

function sanitizeLegacyEntityMedia(
  sanitized: Entity,
  safeImages: readonly EntityImageAttachment[] | undefined,
  hiddenImagePaths: ReadonlySet<string>,
): void {
  const legacyImageHidden =
    isPrivateImagePath(sanitized.image) ||
    isHiddenEntityImagePath(sanitized.image, hiddenImagePaths);
  if (legacyImageHidden) {
    const fallbackPrimary = safeImages?.[0];
    if (!fallbackPrimary) {
      delete sanitized.image;
      delete sanitized.thumbnail;
      return;
    }
    sanitized.image = fallbackPrimary.image;
    if (fallbackPrimary.thumbnail) {
      sanitized.thumbnail = fallbackPrimary.thumbnail;
    } else {
      delete sanitized.thumbnail;
    }
    if (fallbackPrimary.imageFocus) {
      sanitized.imageFocus = fallbackPrimary.imageFocus;
    } else {
      delete sanitized.imageFocus;
    }
    return;
  }

  if (
    isPrivateImagePath(sanitized.thumbnail) ||
    isHiddenEntityImagePath(sanitized.thumbnail, hiddenImagePaths)
  ) {
    delete sanitized.thumbnail;
  }
}

const ADVENTURE_LABEL_PREFIX = "adventure:";

const isAdventureLabel = (label: string) =>
  label.trim().toLowerCase().startsWith(ADVENTURE_LABEL_PREFIX);

/**
 * Canonical player-safe entity projection shared by Guest export and
 * player-visible vault tools: strips GM-only fields (`lore`, `artDirection`,
 * `adventureArtwork`, `adventureSource`, private artwork paths) and
 * `adventure:<slug>` labels, which spell out the title of an adventure that may
 * be hidden and mark the visible entries it reuses. Also redacts
 * biome reference links plus dangling links to excluded entities.
 */
export function sanitizePlayerSafeEntity(
  entity: Entity,
  includedEntityIds: ReadonlySet<string>,
  allKnownEntityIds: ReadonlySet<string>,
  options?: PlayerSafeSanitizeOptions,
): Entity {
  const sanitized: Entity = { ...entity };
  delete sanitized.lore;
  delete sanitized.artDirection;
  delete sanitized.adventureArtwork;
  delete sanitized.adventureSource;
  if (sanitized.labels?.some(isAdventureLabel)) {
    sanitized.labels = sanitized.labels.filter((l) => !isAdventureLabel(l));
  }
  const safeMetadata = sanitizeEntityMetadata(sanitized.metadata);
  if (safeMetadata === undefined) {
    delete sanitized.metadata;
  } else {
    sanitized.metadata = safeMetadata;
  }
  const hiddenImagePaths = collectHiddenEntityImagePaths(sanitized.images);
  const safeImages = sanitizePlayerSafeEntityImages(sanitized.images);
  if (safeImages === undefined) {
    delete sanitized.images;
  } else {
    sanitized.images = safeImages;
  }
  sanitizeLegacyEntityMedia(sanitized, safeImages, hiddenImagePaths);
  delete (sanitized as { _path?: unknown })._path;

  const isTargetExcluded =
    options?.isExcludedTarget ??
    ((candidate: string) =>
      allKnownEntityIds.has(candidate) && !includedEntityIds.has(candidate));

  if (Array.isArray(sanitized.connections)) {
    sanitized.connections = sanitized.connections.filter(
      (conn) =>
        !isPrivateConnection(conn) &&
        Boolean(conn.target) &&
        !isTargetExcluded(conn.target),
    );
  }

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
      isTargetExcluded,
      Boolean(options?.redactTrailingIncomplete),
    );
  }
  return sanitized;
}

/**
 * Effective player visibility for a single image attachment: both the parent
 * entity and the individual attachment must be player-visible and non-private.
 */
export function isImageVisibleToPlayers(
  entity: Parameters<typeof isPlayerSafeEntity>[0],
  attachment: Pick<EntityImageAttachment, "visibility" | "image">,
  defaultVisibility: VisibilitySettings["defaultVisibility"],
): boolean {
  return (
    isPlayerSafeEntity(entity, defaultVisibility) &&
    attachment.visibility !== "hidden" &&
    !isPrivateImagePath(attachment.image)
  );
}
