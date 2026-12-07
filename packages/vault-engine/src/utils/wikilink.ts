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

function cleanProseText(text: string): string {
  return stripWikilinks(text.replace(/!\[\[[^[\]]*\]\]/g, " "));
}

function collectTableTokens(table: Tokens.Table, parts: string[]): void {
  const rows = [table.header, ...table.rows];
  for (const row of rows) {
    for (const cell of row) {
      collectExcerptFromTokens(cell.tokens, parts);
      parts.push(" ");
    }
  }
}

const INLINE_MARKER_LENGTH: Record<string, number> = {
  strong: 2,
  del: 2,
  em: 1,
};

function collectSingleToken(token: Token, parts: string[]): void {
  if (token.type === "code" || token.type === "codespan") {
    parts.push(token.text);
    return;
  }
  if (token.type === "space" || token.type === "br") {
    parts.push(" ");
    return;
  }
  const markerLen = INLINE_MARKER_LENGTH[token.type];
  if (markerLen && "tokens" in token && Array.isArray(token.tokens)) {
    const marker = token.raw.slice(0, markerLen);
    parts.push(marker);
    collectExcerptFromTokens(token.tokens, parts);
    parts.push(marker);
    return;
  }
  if (token.type === "list") {
    for (const item of (token as Tokens.List).items) {
      collectExcerptFromTokens(item.tokens, parts);
      parts.push(" ");
    }
    return;
  }
  if (token.type === "table") {
    collectTableTokens(token as Tokens.Table, parts);
    return;
  }
  if ("tokens" in token && Array.isArray(token.tokens)) {
    collectExcerptFromTokens(token.tokens, parts);
    parts.push(" ");
    return;
  }
  if ("text" in token && typeof token.text === "string") {
    parts.push(cleanProseText(token.text));
  }
}

function collectExcerptFromTokens(tokens: Token[], parts: string[]): void {
  for (const token of tokens) {
    collectSingleToken(token, parts);
  }
}

/**
 * Normalize raw markdown content into a clean plain-text excerpt by stripping
 * wikilink brackets, embeds, and leading markdown heading markers in prose
 * while preserving code spans and code blocks literally.
 */
export function stripExcerptSyntax(content: string): string {
  if (!content) return "";
  const tokens = marked.lexer(content);
  const parts: string[] = [];
  collectExcerptFromTokens(tokens, parts);
  return parts.join("").replace(/\s+/g, " ").trim();
}

export function getExcerpt(content: string, max = 150): string {
  const cleaned = stripExcerptSyntax(content);
  if (cleaned.length <= max) return cleaned;
  return `${cleaned.slice(0, max).trimEnd()}…`;
}
