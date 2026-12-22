export const PUBLIC_ASSET_ORIGIN = "https://assets.codexcryptica.com";
export const LEGACY_PUBLIC_APP_ORIGIN = "https://codexcryptica.com";
export const DEFAULT_SHARE_OG_IMAGE =
  "https://assets.codexcryptica.com/screenshots/living-lore-graph.png";
export const DEFAULT_SHARE_OG_IMAGE_ALT =
  "Codex Cryptica campaign vault showing an interactive knowledge graph and note editor";
export const DEFAULT_SHARE_OG_IMAGE_WIDTH = 1600;
export const DEFAULT_SHARE_OG_IMAGE_HEIGHT = 1000;
export const DEFAULT_SHARE_PORTRAIT_WIDTH = 768;
export const DEFAULT_SHARE_PORTRAIT_HEIGHT = 1024;
export const MAX_SHARE_IMAGE_URL_LENGTH = 500;
export const MAX_GENERATOR_SHARE_ID_LENGTH = 256;

export interface ShareOgInput {
  shareId: string;
  generatorId: string;
  title: string;
  createdAt?: string;
  metadata?: {
    description?: string;
    imageUrl?: string;
    portraitUrl?: string;
    portraitAlt?: string;
    imageWidth?: number;
    imageHeight?: number;
  };
}

export interface ShareOgMetadata {
  title: string;
  description: string;
  url: string;
  siteName: string;
  type: "article";
  robots: string;
  image: string;
  imageAlt: string;
  imageWidth?: number;
  imageHeight?: number;
  publishedTime?: string;
  twitterCard: "summary_large_image";
}

function hasForbiddenUrlChars(value: string): boolean {
  return (
    value.length === 0 ||
    value.length > MAX_SHARE_IMAGE_URL_LENGTH ||
    value.includes("%") ||
    value.includes("\\") ||
    /\s/.test(value)
  );
}

function hasUnsafeUrlParts(
  url: URL,
  value: string,
  allowedOrigin: string,
  pathPattern: RegExp,
): boolean {
  const wrongOrigin = url.origin !== allowedOrigin || url.href !== value;
  const hasAuthOrQuery = Boolean(
    url.username || url.password || url.search || url.hash,
  );
  const badPath =
    url.pathname.includes("..") ||
    url.pathname.includes("//") ||
    !pathPattern.test(url.pathname);
  return wrongOrigin || hasAuthOrQuery || badPath;
}

function parseUrlOnOrigin(
  value: unknown,
  allowedOrigin: string,
  pathPattern: RegExp,
): URL | null {
  if (typeof value !== "string" || hasForbiddenUrlChars(value)) return null;
  try {
    const url = new URL(value);
    return hasUnsafeUrlParts(url, value, allowedOrigin, pathPattern)
      ? null
      : url;
  } catch {
    return null;
  }
}

/**
 * Accepts only first-party HTTPS asset URLs on `assets.codexcryptica.com` with
 * a clean path and no credentials, query parameters, fragments, or encoding.
 */
export function isAllowedPublicAssetUrl(value: unknown): value is string {
  return (
    parseUrlOnOrigin(value, PUBLIC_ASSET_ORIGIN, /^\/[a-zA-Z0-9._/-]+$/) !==
    null
  );
}

/**
 * Accepts only approved character/creature portrait WebPs hosted under
 * `https://assets.codexcryptica.com/adventure-artwork/*.webp`.
 */
export function isAllowedPortraitAssetUrl(value: unknown): value is string {
  return (
    parseUrlOnOrigin(
      value,
      PUBLIC_ASSET_ORIGIN,
      /^\/adventure-artwork\/[a-zA-Z0-9_/-]+\.webp$/,
    ) !== null
  );
}

/**
 * Permits pre-allowlist `https://codexcryptica.com/...` image URLs when reading
 * historical share records from storage. New writes use `isAllowedPublicAssetUrl`.
 */
export function isAllowedLegacyShareImageUrl(value: unknown): value is string {
  return (
    isAllowedPublicAssetUrl(value) ||
    parseUrlOnOrigin(
      value,
      LEGACY_PUBLIC_APP_ORIGIN,
      /^\/[a-zA-Z0-9._/-]+$/,
    ) !== null
  );
}

function positiveInt(value: unknown): number | undefined {
  if (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 4096
  ) {
    return value;
  }
  return undefined;
}

function normalizeOrigin(origin: string | undefined): string {
  if (typeof origin !== "string") return LEGACY_PUBLIC_APP_ORIGIN;
  const trimmed = origin.trim();
  if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://")) {
    return LEGACY_PUBLIC_APP_ORIGIN;
  }
  try {
    return new URL(trimmed).origin;
  } catch {
    return LEGACY_PUBLIC_APP_ORIGIN;
  }
}

interface OgImageChoice {
  image: string;
  imageAlt: string;
  imageWidth?: number;
  imageHeight?: number;
}

function resolvePortraitOgChoice(
  metadata: ShareOgInput["metadata"],
  rawTitle: string,
): OgImageChoice | null {
  const url = metadata?.portraitUrl;
  if (!isAllowedPortraitAssetUrl(url)) return null;
  const alt = metadata?.portraitAlt?.trim();
  return {
    image: url,
    imageAlt: alt || (rawTitle ? `${rawTitle} portrait` : "Character portrait"),
    imageWidth:
      positiveInt(metadata?.imageWidth) ?? DEFAULT_SHARE_PORTRAIT_WIDTH,
    imageHeight:
      positiveInt(metadata?.imageHeight) ?? DEFAULT_SHARE_PORTRAIT_HEIGHT,
  };
}

function resolvePublicOgChoice(
  metadata: ShareOgInput["metadata"],
  rawTitle: string,
): OgImageChoice | null {
  const url = metadata?.imageUrl;
  if (!isAllowedPublicAssetUrl(url)) return null;
  return {
    image: url,
    imageAlt: rawTitle
      ? `${rawTitle} — shared RPG result`
      : "Codex Cryptica shared RPG result",
    imageWidth: positiveInt(metadata?.imageWidth),
    imageHeight: positiveInt(metadata?.imageHeight),
  };
}

function resolveOgImageChoice(
  metadata: ShareOgInput["metadata"],
  rawTitle: string,
): OgImageChoice {
  return (
    resolvePortraitOgChoice(metadata, rawTitle) ??
    resolvePublicOgChoice(metadata, rawTitle) ?? {
      image: DEFAULT_SHARE_OG_IMAGE,
      imageAlt: rawTitle
        ? `${rawTitle} — shared RPG result`
        : DEFAULT_SHARE_OG_IMAGE_ALT,
      imageWidth: DEFAULT_SHARE_OG_IMAGE_WIDTH,
      imageHeight: DEFAULT_SHARE_OG_IMAGE_HEIGHT,
    }
  );
}

/** Resolves sanitized OG and Twitter metadata for a shared generator snapshot. */
export function resolveShareOgMetadata(
  share: ShareOgInput,
  origin = LEGACY_PUBLIC_APP_ORIGIN,
): ShareOgMetadata {
  const safeOrigin = normalizeOrigin(origin);
  const rawTitle = share.title.trim();
  const title = rawTitle
    ? `${rawTitle} | Codex Cryptica`
    : "Shared RPG Result | Codex Cryptica";
  const description =
    share.metadata?.description?.trim() ||
    "A shared RPG result created with Codex Cryptica.";
  const url = `${safeOrigin}/share/${encodeURIComponent(share.shareId)}`;
  const rawCreated =
    typeof share.createdAt === "string" ? share.createdAt.trim() : "";

  return {
    title,
    description,
    url,
    siteName: "Codex Cryptica",
    type: "article",
    robots: "noindex, follow",
    ...(rawCreated ? { publishedTime: rawCreated } : {}),
    twitterCard: "summary_large_image",
    ...resolveOgImageChoice(share.metadata, rawTitle),
  };
}

/** Escapes text for use inside a double-quoted HTML attribute value. */
export function escapeHtmlAttr(value: string): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function buildShareOgBlock(meta: ShareOgMetadata): string {
  const e = escapeHtmlAttr;
  const lines = [
    `\t<!-- share-social-metadata (functions/share/[shareId].ts) -->`,
    `\t<title data-shell-meta>${e(meta.title)}</title>`,
    `\t<meta name="description" content="${e(meta.description)}" data-shell-meta />`,
    `\t<meta name="robots" content="${e(meta.robots)}" />`,
    `\t<link rel="canonical" href="${e(meta.url)}" data-shell-canonical />`,
    `\t<meta property="og:type" content="${e(meta.type)}" />`,
    `\t<meta property="og:site_name" content="${e(meta.siteName)}" />`,
    `\t<meta property="og:title" content="${e(meta.title)}" />`,
    `\t<meta property="og:description" content="${e(meta.description)}" />`,
    `\t<meta property="og:url" content="${e(meta.url)}" />`,
    `\t<meta property="og:image" content="${e(meta.image)}" />`,
    `\t<meta property="og:image:alt" content="${e(meta.imageAlt)}" />`,
  ];
  if (meta.imageWidth) {
    lines.push(
      `\t<meta property="og:image:width" content="${e(String(meta.imageWidth))}" />`,
    );
  }
  if (meta.imageHeight) {
    lines.push(
      `\t<meta property="og:image:height" content="${e(String(meta.imageHeight))}" />`,
    );
  }
  if (meta.publishedTime) {
    lines.push(
      `\t<meta property="article:published_time" content="${e(meta.publishedTime)}" />`,
    );
  }
  lines.push(
    `\t<meta name="twitter:card" content="${e(meta.twitterCard)}" />`,
    `\t<meta name="twitter:title" content="${e(meta.title)}" />`,
    `\t<meta name="twitter:description" content="${e(meta.description)}" />`,
    `\t<meta name="twitter:image" content="${e(meta.image)}" />`,
    `\t<meta name="twitter:image:alt" content="${e(meta.imageAlt)}" />`,
    "",
  );
  return lines.join("\n");
}

/**
 * Replaces the SPA shell's fallback social metadata with share-specific OG,
 * Twitter, canonical, and robots tags inside `<head>` without duplicating tags.
 */
export function injectShareOgIntoHtml(
  html: string,
  meta: ShareOgMetadata,
): string {
  const closeHeadMatch = /<\/head>/i.exec(html);
  if (!closeHeadMatch) return html;

  const closeHeadIndex = closeHeadMatch.index;
  const openHeadMatch = /<head\b[^>]*>/i.exec(html.slice(0, closeHeadIndex));
  const headStartIndex = openHeadMatch
    ? openHeadMatch.index + openHeadMatch[0].length
    : 0;

  const prefix = html.slice(0, headStartIndex);
  const headInner = html.slice(headStartIndex, closeHeadIndex);
  const suffix = html.slice(closeHeadIndex);

  const strippedHead = headInner
    .replace(/[ \t]*<!--\s*fallback-social-metadata\b[\s\S]*?-->\r?\n?/gi, "")
    .replace(/[ \t]*<!--\s*share-social-metadata\b[\s\S]*?-->\r?\n?/gi, "")
    .replace(
      /[ \t]*<title\b[^>]*\bdata-shell-meta\b[^>]*>[\s\S]*?<\/title>\r?\n?/gi,
      "",
    )
    .replace(
      /[ \t]*<meta\b[^>]*\bname=["']description["'][^>]*\bdata-shell-meta\b[^>]*\/?>\r?\n?/gi,
      "",
    )
    .replace(/[ \t]*<link\b[^>]*\bdata-shell-canonical\b[^>]*\/?>\r?\n?/gi, "")
    .replace(
      /[ \t]*<meta\b[^>]*\bproperty=["'](?:og|article):[^"']+["'][^>]*\/?>\r?\n?/gi,
      "",
    )
    .replace(
      /[ \t]*<meta\b[^>]*\bname=["'](?:twitter:[^"']+|robots)["'][^>]*\/?>\r?\n?/gi,
      "",
    )
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]*$/, "");

  const separator =
    strippedHead.length > 0 && !strippedHead.endsWith("\n") ? "\n" : "";
  return `${prefix}${strippedHead}${separator}${buildShareOgBlock(meta)}${suffix}`;
}
