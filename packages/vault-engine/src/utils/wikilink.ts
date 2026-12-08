import { marked, type Token, type Tokens } from "marked";

export const ENTITY_LINK_HREF_PREFIX = "#codex-entity-";

/** Decode a reserved entity-link fragment without letting malformed Markdown fail rendering. */
export function decodeEntityLinkId(href: string): string | undefined {
  if (!href.startsWith(ENTITY_LINK_HREF_PREFIX)) return undefined;
  try {
    return (
      decodeURIComponent(href.slice(ENTITY_LINK_HREF_PREFIX.length)) ||
      undefined
    );
  } catch {
    return undefined;
  }
}

export function parseWikilinkParts(inner: string): {
  target: string;
  display: string;
} {
  const pipeIndex = inner.indexOf("|");
  if (pipeIndex === -1) {
    const target = inner.trim();
    return { target, display: target };
  }
  const target = inner.slice(0, pipeIndex).trim();
  const alias = inner.slice(pipeIndex + 1).trim();
  return {
    target,
    display: alias || target,
  };
}

/**
 * Replace `[[Target]]` with `Target` and `[[Target|Alias]]` with `Alias`.
 * Leaves unclosed brackets untouched and falls back to Target when the alias is empty.
 */
export function stripWikilinks(text: string): string {
  if (!text) return "";
  return text.replace(
    /\[\[([^[\]]*?)\]\]/g,
    (_match, inner: string) => parseWikilinkParts(inner).display,
  );
}

interface ExcerptOptions {
  omitCode?: boolean;
  preserveInlineFormatting?: boolean;
}

const INLINE_MARKER_LENGTH: Record<string, number> = {
  strong: 2,
  del: 2,
  em: 1,
};

const BLOCK_TOKEN_TYPES = new Set([
  "paragraph",
  "heading",
  "blockquote",
  "list_item",
]);

function cleanProseText(text: string): string {
  return stripWikilinks(text.replace(/!\[\[[^[\]]*\]\]/g, " "));
}

function wrapAsInlineCodeSpan(text: string): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  if (!collapsed) return "";
  const matches = collapsed.match(/`+/g);
  const maxRun = matches ? Math.max(...matches.map((m) => m.length)) : 0;
  const fence = "`".repeat(maxRun + 1);
  const pad = collapsed.startsWith("`") || collapsed.endsWith("`") ? " " : "";
  return `${fence}${pad}${collapsed}${pad}${fence}`;
}

function collectTableTokens(
  table: Tokens.Table,
  parts: string[],
  options: ExcerptOptions,
): void {
  const rows = [table.header, ...table.rows];
  for (const row of rows) {
    for (const cell of row) {
      collectTokens(cell.tokens, parts, options);
      parts.push(" ");
    }
  }
}

function collectCodeToken(
  token: Token,
  parts: string[],
  options: ExcerptOptions,
): boolean {
  if (token.type !== "code" && token.type !== "codespan") return false;
  if (options.omitCode) {
    parts.push(" ");
    return true;
  }
  parts.push(
    token.type === "codespan"
      ? token.raw
      : wrapAsInlineCodeSpan((token as Tokens.Code).text),
  );
  return true;
}

function collectContainerToken(
  token: Token,
  parts: string[],
  options: ExcerptOptions,
): boolean {
  if (token.type === "list") {
    for (const item of (token as Tokens.List).items) {
      collectTokens(item.tokens, parts, options);
      parts.push(" ");
    }
    return true;
  }
  if (token.type === "table") {
    collectTableTokens(token as Tokens.Table, parts, options);
    return true;
  }
  return false;
}

function collectSingleToken(
  token: Token,
  parts: string[],
  options: ExcerptOptions,
): void {
  if (collectCodeToken(token, parts, options)) return;
  if (token.type === "image") {
    parts.push(" ");
    return;
  }
  if (token.type === "space" || token.type === "br") {
    parts.push(" ");
    return;
  }
  const markerLen = options.preserveInlineFormatting
    ? INLINE_MARKER_LENGTH[token.type]
    : undefined;
  if (markerLen && "tokens" in token && Array.isArray(token.tokens)) {
    const marker = token.raw.slice(0, markerLen);
    parts.push(marker);
    collectTokens(token.tokens, parts, options);
    parts.push(marker);
    return;
  }
  if (collectContainerToken(token, parts, options)) return;
  if ("tokens" in token && Array.isArray(token.tokens)) {
    collectTokens(token.tokens, parts, options);
    if (BLOCK_TOKEN_TYPES.has(token.type)) {
      parts.push(" ");
    }
    return;
  }
  if ("text" in token && typeof token.text === "string") {
    parts.push(cleanProseText(token.text));
  }
}

function collectTokens(
  tokens: Token[],
  parts: string[],
  options: ExcerptOptions,
): void {
  for (const token of tokens) {
    collectSingleToken(token, parts, options);
  }
}

/**
 * Normalize raw markdown content into a clean excerpt by stripping wikilink
 * brackets, embeds, and leading markdown heading markers in prose while
 * preserving code spans and code blocks as inline code.
 */
export function stripExcerptSyntax(content: string): string {
  if (!content) return "";
  const parts: string[] = [];
  collectTokens(marked.lexer(content), parts, {
    preserveInlineFormatting: true,
  });
  return parts.join("").replace(/\s+/g, " ").trim();
}

/**
 * Strip markdown formatting, code spans/blocks, images, embeds, and wikilinks
 * into a flat plain-text snippet for table cells.
 */
export function stripPlainSnippet(content: string): string {
  if (!content) return "";
  const parts: string[] = [];
  collectTokens(marked.lexer(content), parts, { omitCode: true });
  return parts.join("").replace(/\s+/g, " ").trim();
}

export function getExcerpt(content: string, max = 150): string {
  const cleaned = stripExcerptSyntax(content);
  if (cleaned.length <= max) return cleaned;
  return `${cleaned.slice(0, max).trimEnd()}…`;
}
