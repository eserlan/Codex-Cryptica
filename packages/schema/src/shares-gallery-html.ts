import {
  MAX_GENERATOR_SHARE_ID_LENGTH,
  escapeHtmlAttr,
} from "./generator-share-og";

export const SHARES_GALLERY_CANONICAL = "https://codexcryptica.com/shares";
export const SHARES_GALLERY_SSR_ATTR = "data-shares-ssr";
export const SHARES_INITIAL_DATA_ID = "codex-shares-initial-data";
export const MAX_GALLERY_RAW_ITEMS = 24;

const SAFE_SHARE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;
const MAX_DESCRIPTION_CHARS = 280;

const HEAD_STRIP_PATTERNS: readonly RegExp[] = [
  /[ \t]*<!--\s*(?:fallback|shares)-social-metadata\b[\s\S]*?-->\r?\n?/gi,
  /[ \t]*<title\b[^>]*\bdata-shell-meta\b[^>]*>[\s\S]*?<\/title>\r?\n?/gi,
  /[ \t]*<meta\b[^>]*\bname=["']description["'][^>]*\bdata-shell-meta\b[^>]*\/?>\r?\n?/gi,
  /[ \t]*<link\b[^>]*\bdata-shell-canonical\b[^>]*\/?>\r?\n?/gi,
  /[ \t]*<meta\b[^>]*\bproperty=["']og:[^"']+["'][^>]*\/?>\r?\n?/gi,
  /[ \t]*<meta\b[^>]*\bname=["'](?:twitter:[^"']+|robots)["'][^>]*\/?>\r?\n?/gi,
];

export interface SharesGalleryRawItemMetadata {
  description?: string;
  theme?: string;
  labels?: string[];
  generatorPath?: string;
  imageUrl?: string;
  portraitUrl?: string;
  portraitAlt?: string;
  imageWidth?: number;
  imageHeight?: number;
  silhouette?: string;
  illustrationId?: string;
}

export interface SharesGalleryRawItem {
  shareId: string;
  generatorId: string;
  title: string;
  createdAt?: string;
  viewCount?: number;
  featured?: boolean;
  metadata?: SharesGalleryRawItemMetadata;
}

export interface SharesGalleryQuery {
  generator: string;
  theme: string;
  q: string;
}

export interface SharesGalleryHeadMeta {
  title: string;
  description: string;
  canonicalUrl: string;
  robots: string;
  image?: string;
  imageAlt?: string;
  imageWidth?: string | number;
  imageHeight?: string | number;
}

export interface RenderSharesGalleryOptions {
  unavailable?: boolean;
  isFiltered?: boolean;
}

export interface InjectSharesGalleryPayload {
  items: SharesGalleryRawItem[];
  cursor: string | null;
  query: SharesGalleryQuery;
  head: SharesGalleryHeadMeta;
  isFiltered?: boolean;
  unavailable?: boolean;
}

/** Validates a shareId as a safe slug with bounded length and no path traversal. */
export function isSafeShareId(value: string): boolean {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_GENERATOR_SHARE_ID_LENGTH &&
    SAFE_SHARE_ID_PATTERN.test(value)
  );
}

/** Serializes JSON safely for embedding inside an inline `<script>` element. */
export function escapeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

function clipDescription(value: string | undefined): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (trimmed.length <= MAX_DESCRIPTION_CHARS) return trimmed;
  return `${trimmed.slice(0, MAX_DESCRIPTION_CHARS - 1).trimEnd()}…`;
}

function formatCreatedDate(createdAt: string | undefined): string {
  if (typeof createdAt !== "string" || !createdAt.trim()) return "";
  const parsed = new Date(createdAt);
  return Number.isNaN(parsed.getTime())
    ? ""
    : parsed.toISOString().slice(0, 10);
}

function formatViewCount(viewCount: number | undefined): string {
  if (typeof viewCount !== "number" || !Number.isFinite(viewCount)) return "";
  return `${viewCount} ${viewCount === 1 ? "view" : "views"}`;
}

function buildCardMetaParts(item: SharesGalleryRawItem): string[] {
  const e = escapeHtmlAttr;
  const parts = [`<span>${e(item.generatorId.replaceAll("-", " "))}</span>`];
  const theme = item.metadata?.theme?.trim();
  if (theme) parts.push(`<span>${e(theme)}</span>`);
  const views = formatViewCount(item.viewCount);
  if (views) parts.push(`<span>${e(views)}</span>`);
  const createdDate = formatCreatedDate(item.createdAt);
  if (createdDate && item.createdAt) {
    parts.push(
      `<time datetime="${e(item.createdAt)}">${e(createdDate)}</time>`,
    );
  }
  return parts;
}

function filterSafeItems(
  items: readonly SharesGalleryRawItem[],
): SharesGalleryRawItem[] {
  const safe: SharesGalleryRawItem[] = [];
  for (const item of items) {
    if (!item || !isSafeShareId(item.shareId)) continue;
    safe.push(item);
    if (safe.length >= MAX_GALLERY_RAW_ITEMS) break;
  }
  return safe;
}

function renderActiveFilterSummary(query: SharesGalleryQuery): string {
  const parts: string[] = [];
  if (query.generator) parts.push(`generator ${query.generator}`);
  if (query.theme) parts.push(`theme ${query.theme}`);
  if (query.q) parts.push(`search "${query.q}"`);
  if (parts.length === 0) return "";
  return `\n\t\t\t<p class="text-sm text-theme-text">Active filter: ${escapeHtmlAttr(parts.join(" · "))}</p>`;
}

function renderShareItemCard(item: SharesGalleryRawItem): string {
  const e = escapeHtmlAttr;
  const href = `/share/${encodeURIComponent(item.shareId)}`;
  const description = clipDescription(item.metadata?.description);
  const metaParts = buildCardMetaParts(item);

  return [
    `\t\t\t\t<li class="rounded-xl border border-theme-border bg-theme-bg p-4">`,
    `\t\t\t\t\t<article class="space-y-2">`,
    `\t\t\t\t\t\t<div class="flex flex-wrap items-center gap-2 text-xs text-theme-text">${metaParts.join(" · ")}</div>`,
    `\t\t\t\t\t\t<h2 class="text-lg font-bold text-theme-text"><a href="${e(href)}" class="underline-offset-4 hover:underline">${e(item.title)}</a></h2>`,
    ...(description
      ? [`\t\t\t\t\t\t<p class="text-sm text-theme-text">${e(description)}</p>`]
      : []),
    `\t\t\t\t\t</article>`,
    `\t\t\t\t</li>`,
  ].join("\n");
}

/**
 * Renders a semantic, text-first SSR `<main data-shares-ssr="true">` fallback
 * for crawlers and pre-hydration browsers without emitting `<img>` tags.
 */
export function renderSharesGalleryMarkup(
  items: readonly SharesGalleryRawItem[],
  query: SharesGalleryQuery,
  options: RenderSharesGalleryOptions = {},
): string {
  const safeItems = filterSafeItems(items);
  const filterNote = renderActiveFilterSummary(query);

  let bodyContent: string;
  if (options.unavailable) {
    bodyContent = `\t\t\t<p role="alert" class="rounded-xl border border-theme-border p-4 text-sm text-theme-text">The public share gallery is unavailable right now.</p>`;
  } else if (safeItems.length === 0) {
    bodyContent = `\t\t\t<p class="rounded-xl border border-theme-border p-4 text-sm text-theme-text">No public shared results matched this view yet.</p>`;
  } else {
    bodyContent = [
      `\t\t\t<ul aria-label="Public community shares" class="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">`,
      ...safeItems.map(renderShareItemCard),
      `\t\t\t</ul>`,
    ].join("\n");
  }

  return [
    `<main ${SHARES_GALLERY_SSR_ATTR}="true" class="min-h-screen bg-theme-bg text-theme-text">`,
    `\t<div class="mx-auto max-w-7xl space-y-8 px-4 py-12 sm:px-6 lg:px-8">`,
    `\t\t<header class="space-y-3">`,
    `\t\t\t<p class="font-mono text-xs font-semibold uppercase tracking-widest text-theme-text">Community Gallery</p>`,
    `\t\t\t<h1 class="text-3xl font-extrabold tracking-tight text-theme-text sm:text-4xl">Public Share Gallery</h1>`,
    `\t\t\t<p class="max-w-2xl text-base leading-relaxed text-theme-text">Browse NPCs, taverns, heists, locations, and other creations shared by fellow game masters and worldbuilders. Shares are unlisted by default and only appear here when creators opt in.</p>${filterNote}`,
    `\t\t</header>`,
    bodyContent,
    `\t</div>`,
    `</main>`,
  ].join("\n");
}

function buildSharesHeadBlock(meta: SharesGalleryHeadMeta): string {
  const e = escapeHtmlAttr;
  const lines = [
    `\t<!-- shares-social-metadata (functions/shares.ts) -->`,
    `\t<title data-shell-meta>${e(meta.title)}</title>`,
    `\t<meta name="description" content="${e(meta.description)}" data-shell-meta />`,
    `\t<meta name="robots" content="${e(meta.robots)}" data-shell-meta />`,
    `\t<link rel="canonical" href="${e(meta.canonicalUrl)}" data-shell-canonical />`,
    `\t<meta property="og:type" content="website" />`,
    `\t<meta property="og:site_name" content="Codex Cryptica" />`,
    `\t<meta property="og:title" content="${e(meta.title)}" />`,
    `\t<meta property="og:description" content="${e(meta.description)}" />`,
    `\t<meta property="og:url" content="${e(meta.canonicalUrl)}" />`,
  ];
  if (meta.image) {
    lines.push(`\t<meta property="og:image" content="${e(meta.image)}" />`);
    if (meta.imageAlt) {
      lines.push(
        `\t<meta property="og:image:alt" content="${e(meta.imageAlt)}" />`,
      );
    }
    if (meta.imageWidth !== undefined) {
      lines.push(
        `\t<meta property="og:image:width" content="${e(String(meta.imageWidth))}" />`,
      );
    }
    if (meta.imageHeight !== undefined) {
      lines.push(
        `\t<meta property="og:image:height" content="${e(String(meta.imageHeight))}" />`,
      );
    }
  }
  lines.push(
    `\t<meta name="twitter:card" content="summary_large_image" />`,
    `\t<meta name="twitter:title" content="${e(meta.title)}" />`,
    `\t<meta name="twitter:description" content="${e(meta.description)}" />`,
  );
  if (meta.image) {
    lines.push(`\t<meta name="twitter:image" content="${e(meta.image)}" />`);
    if (meta.imageAlt) {
      lines.push(
        `\t<meta name="twitter:image:alt" content="${e(meta.imageAlt)}" />`,
      );
    }
  }
  lines.push("");
  return lines.join("\n");
}

function stripExistingHeadTags(headInner: string): string {
  let cleaned = headInner;
  for (const pattern of HEAD_STRIP_PATTERNS) {
    cleaned = cleaned.replace(pattern, "");
  }
  return cleaned.replace(/\n{3,}/g, "\n\n").replace(/[ \t]*$/, "");
}

function injectHeadMetadata(html: string, meta: SharesGalleryHeadMeta): string {
  const closeHeadMatch = /<\/head>/i.exec(html);
  if (!closeHeadMatch) return html;

  const openHeadMatch = /<head\b[^>]*>/i.exec(
    html.slice(0, closeHeadMatch.index),
  );
  const headStart = openHeadMatch
    ? openHeadMatch.index + openHeadMatch[0].length
    : 0;

  const strippedHead = stripExistingHeadTags(
    html.slice(headStart, closeHeadMatch.index),
  );
  const separator =
    strippedHead.length > 0 && !strippedHead.endsWith("\n") ? "\n" : "";
  const headBlock = buildSharesHeadBlock(meta);

  return `${html.slice(0, headStart)}${strippedHead}${separator}${headBlock}${html.slice(closeHeadMatch.index)}`;
}

function injectBodyGallery(
  html: string,
  payload: InjectSharesGalleryPayload,
): string {
  const closeBodyMatch = /<\/body>/i.exec(html);
  if (!closeBodyMatch) return html;

  const openBodyMatch = /<body\b[^>]*>/i.exec(
    html.slice(0, closeBodyMatch.index),
  );
  const bodyStart = openBodyMatch
    ? openBodyMatch.index + openBodyMatch[0].length
    : 0;

  const ssrPattern = new RegExp(
    `[ \\t]*<main\\b[^>]*\\b${SHARES_GALLERY_SSR_ATTR}\\b[^>]*>[\\s\\S]*?<\\/main>\\r?\\n?`,
    "gi",
  );
  const scriptPattern = new RegExp(
    `[ \\t]*<script\\b[^>]*\\bid=["']${SHARES_INITIAL_DATA_ID}["'][^>]*>[\\s\\S]*?<\\/script>\\r?\\n?`,
    "gi",
  );

  const strippedBody = html
    .slice(bodyStart, closeBodyMatch.index)
    .replace(ssrPattern, "")
    .replace(scriptPattern, "")
    .replace(/[ \t]*$/, "");

  const safeItems = filterSafeItems(payload.items);
  const markup = renderSharesGalleryMarkup(safeItems, payload.query, {
    unavailable: payload.unavailable,
    isFiltered: payload.isFiltered,
  });

  const blocks = [markup];
  if (!payload.unavailable) {
    const jsonText = escapeJsonForScript({
      items: safeItems,
      cursor: payload.cursor,
      query: payload.query,
    });
    blocks.push(
      `<script type="application/json" id="${SHARES_INITIAL_DATA_ID}">${jsonText}</script>`,
    );
  }

  const separator =
    strippedBody.length > 0 && !strippedBody.endsWith("\n") ? "\n" : "";
  return `${html.slice(0, bodyStart)}${strippedBody}${separator}${blocks.join("\n")}\n${html.slice(closeBodyMatch.index)}`;
}

/**
 * Injects gallery head metadata, SSR markup, and hydration JSON into `build/shares.html`
 * idempotently using function replacers so `$` tokens in user text are never interpreted.
 */
export function injectSharesGalleryIntoHtml(
  html: string,
  payload: InjectSharesGalleryPayload,
): string {
  const withHead = injectHeadMetadata(html, payload.head);
  return injectBodyGallery(withHead, payload);
}
