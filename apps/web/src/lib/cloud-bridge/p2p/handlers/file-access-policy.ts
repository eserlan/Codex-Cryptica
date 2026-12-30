import {
  collectHiddenEntityImagePaths,
  isHiddenEntityImagePath,
  isPlayerSafeEntity,
  isPrivateArtworkSnapshotPath,
  isPrivateImagePath,
  normalizeImagePathKey,
} from "schema";

export interface FileAccessPolicyEntity {
  id?: string;
  status?: "active" | "draft";
  kind?: string;
  visibility?: "visible" | "hidden";
  labels?: string[];
  tags?: readonly string[];
  image?: string;
  thumbnail?: string;
  images?: ReadonlyArray<{
    image?: string;
    thumbnail?: string;
    visibility?: "visible" | "hidden";
  }>;
  soundBite?: { audioFile?: string };
}

export interface FileAccessPolicyToken {
  visibleTo?: string;
  imageUrl?: string | null;
}

export interface FileAccessPolicyMap {
  assetPath?: string;
}

export interface FileAccessPolicyContext {
  vault?: {
    entities?: Record<string, FileAccessPolicyEntity>;
    maps?: Record<string, FileAccessPolicyMap>;
    defaultVisibility?: "visible" | "hidden";
  };
  sessionModeStore?: {
    sharedMode?: boolean;
  };
  mapStore?: {
    activeMap?: FileAccessPolicyMap | null;
  };
  mapSession?: {
    mapId?: string | null;
    tokens?: Record<string, FileAccessPolicyToken>;
    sharedTokenImage?: { imagePath?: string } | null;
    activeSharedImagePath?: string | null;
    mediaManager?: {
      activeSharedImagePath?: string | null;
    } | null;
  };
}

const URI_SCHEME_RE = /^(?:https?:|data:|blob:|file:)/i;
const RASTER_FALLBACK_EXT_RE = /\.(jpg|jpeg|png)$/i;
const DERIVED_THUMB_SOURCE_EXT_RE = /\.(webp|png|jpg|jpeg)$/i;
const THUMB_SUFFIX_RE = /_thumb\.(?:webp|png|jpg|jpeg)$/i;
const HARD_DENIED_EXT_RE = /\.(?:md|markdown|json)$/i;

function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function hasForbiddenCharactersOrScheme(trimmed: string): boolean {
  return (
    !trimmed ||
    hasControlCharacter(trimmed) ||
    trimmed.includes("\\") ||
    URI_SCHEME_RE.test(trimmed)
  );
}

function hasInvalidSegment(segment: string): boolean {
  return (
    !segment || segment === "." || segment === ".." || segment.startsWith(".")
  );
}

function isHardDeniedPath(normalized: string): boolean {
  const lower = normalized.toLowerCase();
  return (
    lower === ".codex" ||
    lower.startsWith(".codex/") ||
    HARD_DENIED_EXT_RE.test(lower) ||
    isPrivateArtworkSnapshotPath(normalized)
  );
}

function validateAndJoinSegments(relativePath: string): string | null {
  if (!relativePath) return null;
  const segments = relativePath.split("/");
  if (segments.some(hasInvalidSegment)) return null;

  const normalized = segments.join("/");
  return isHardDeniedPath(normalized) ? null : normalized;
}

/**
 * Normalises a guest-supplied vault file path and rejects traversal, leading `/`,
 * backslashes, control/null bytes, dotfile directories (`.codex/*`), and `.md`/`.json` files.
 */
export function normalizeRequestedVaultPath(rawPath: string): string | null {
  if (typeof rawPath !== "string") return null;
  const trimmed = rawPath.trim();
  if (hasForbiddenCharactersOrScheme(trimmed) || trimmed.startsWith("/")) {
    return null;
  }

  const withoutDotSlash = trimmed.replace(/^(?:\.\/)+/, "");
  return validateAndJoinSegments(withoutDotSlash);
}

function normalizeAllowlistedAssetPath(rawPath: unknown): string | null {
  if (typeof rawPath !== "string") return null;
  const trimmed = rawPath.trim();
  if (hasForbiddenCharactersOrScheme(trimmed)) return null;

  const withoutLeadingPrefix = trimmed.replace(/^(?:\.\/|\/)+/, "");
  const validated = validateAndJoinSegments(withoutLeadingPrefix);
  return validated ? (normalizeImagePathKey(validated) ?? null) : null;
}

function addAllowlistedAsset(allowlist: Set<string>, rawPath: unknown): void {
  const normalized = normalizeAllowlistedAssetPath(rawPath);
  if (normalized) {
    allowlist.add(normalized);
  }
}

function addDerivedEntityThumbnail(
  allowlist: Set<string>,
  rawImagePath: unknown,
): void {
  const normalized = normalizeAllowlistedAssetPath(rawImagePath);
  if (!normalized) return;
  const canDerive =
    DERIVED_THUMB_SOURCE_EXT_RE.test(normalized) &&
    !THUMB_SUFFIX_RE.test(normalized);
  if (canDerive) {
    allowlist.add(
      normalized.replace(DERIVED_THUMB_SOURCE_EXT_RE, "_thumb.webp"),
    );
  }
}

function collectEntityImageAttachments(
  allowlist: Set<string>,
  images: FileAccessPolicyEntity["images"],
): void {
  if (!Array.isArray(images)) return;
  for (const attachment of images) {
    if (!attachment || attachment.visibility === "hidden") continue;
    if (isPrivateImagePath(attachment.image)) continue;
    addAllowlistedAsset(allowlist, attachment.image);
    addDerivedEntityThumbnail(allowlist, attachment.image);
    if (!isPrivateImagePath(attachment.thumbnail)) {
      addAllowlistedAsset(allowlist, attachment.thumbnail);
    }
  }
}

function collectEntityAssets(
  allowlist: Set<string>,
  entities: Record<string, FileAccessPolicyEntity>,
  defaultVisibility: "visible" | "hidden",
): void {
  for (const entity of Object.values(entities)) {
    if (!entity || !isPlayerSafeEntity(entity, defaultVisibility)) continue;
    const hiddenImagePaths = collectHiddenEntityImagePaths(entity.images);
    const isLegacyImageHidden = isHiddenEntityImagePath(
      entity.image,
      hiddenImagePaths,
    );
    if (!isLegacyImageHidden) {
      addAllowlistedAsset(allowlist, entity.image);
      addDerivedEntityThumbnail(allowlist, entity.image);
    }
    if (
      !isLegacyImageHidden &&
      !isHiddenEntityImagePath(entity.thumbnail, hiddenImagePaths)
    ) {
      addAllowlistedAsset(allowlist, entity.thumbnail);
    }
    collectEntityImageAttachments(allowlist, entity.images);
    addAllowlistedAsset(allowlist, entity.soundBite?.audioFile);
  }
}

function collectMapAssets(
  allowlist: Set<string>,
  context: FileAccessPolicyContext,
): void {
  addAllowlistedAsset(allowlist, context.mapStore?.activeMap?.assetPath);
  const activeSessionMapId = context.mapSession?.mapId;
  const sessionMap = activeSessionMapId
    ? context.vault?.maps?.[activeSessionMapId]
    : undefined;
  addAllowlistedAsset(allowlist, sessionMap?.assetPath);
}

function collectTokenAssets(
  allowlist: Set<string>,
  tokens: Record<string, FileAccessPolicyToken>,
): void {
  for (const token of Object.values(tokens)) {
    if (!token || token.visibleTo === "gm-only") continue;
    addAllowlistedAsset(allowlist, token.imageUrl);
  }
}

function collectSharedImageAssets(
  allowlist: Set<string>,
  mapSession: FileAccessPolicyContext["mapSession"],
): void {
  addAllowlistedAsset(allowlist, mapSession?.activeSharedImagePath);
  addAllowlistedAsset(
    allowlist,
    mapSession?.mediaManager?.activeSharedImagePath,
  );
  addAllowlistedAsset(allowlist, mapSession?.sharedTokenImage?.imagePath);
}

/**
 * Builds the deny-by-default set of normalised vault-relative asset paths a guest
 * may fetch in the current live session.
 */
export function buildGuestFileAllowlist(
  context: FileAccessPolicyContext,
): Set<string> {
  const allowlist = new Set<string>();
  const vault = context?.vault;
  if (!vault) return allowlist;

  // Fail closed when defaultVisibility is missing. Live P2P guests are always
  // subject to shared-mode visibility even when the host UI is in GM view.
  const defaultVisibility = vault.defaultVisibility;
  if (defaultVisibility !== "visible" && defaultVisibility !== "hidden") {
    return allowlist;
  }

  collectEntityAssets(allowlist, vault.entities ?? {}, defaultVisibility);
  collectMapAssets(allowlist, context);
  collectTokenAssets(allowlist, context.mapSession?.tokens ?? {});
  collectSharedImageAssets(allowlist, context.mapSession);

  return allowlist;
}

/**
 * Resolves the ordered list of allowlisted vault paths that may satisfy `rawPath`
 * (including exact-stem `.jpg`/`.jpeg`/`.png` -> `.webp` fallback when that
 * `.webp` target is itself allowlisted). Returns `[]` when refused.
 */
export function resolveAllowedGuestFilePaths(
  rawPath: string,
  context: FileAccessPolicyContext,
): string[] {
  const normalized = normalizeRequestedVaultPath(rawPath);
  if (!normalized) return [];

  const allowlist = buildGuestFileAllowlist(context);
  if (allowlist.size === 0) return [];

  const candidates: string[] = [];
  if (allowlist.has(normalized)) {
    candidates.push(normalized);
  }

  if (RASTER_FALLBACK_EXT_RE.test(normalized)) {
    const webpCandidate = normalized.replace(RASTER_FALLBACK_EXT_RE, ".webp");
    if (webpCandidate !== normalized && allowlist.has(webpCandidate)) {
      candidates.push(webpCandidate);
    }
  }

  return candidates;
}

export function isGuestFileAllowed(
  rawPath: string,
  context: FileAccessPolicyContext,
): boolean {
  return resolveAllowedGuestFilePaths(rawPath, context).length > 0;
}
