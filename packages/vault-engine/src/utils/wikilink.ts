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

/**
 * Normalize raw markdown content into a clean plain-text excerpt by stripping
 * wikilink brackets, embeds, and leading markdown heading markers.
 */
export function stripExcerptSyntax(content: string): string {
  if (!content) return "";
  return stripWikilinks(
    content
      .replace(/!\[\[[^[\]]*\]\]/g, " ")
      .replace(/^\s{0,3}#{1,6}\s+/gm, ""),
  )
    .replace(/\s+/g, " ")
    .trim();
}

export function getExcerpt(content: string, max = 150): string {
  const cleaned = stripExcerptSyntax(content);
  if (cleaned.length <= max) return cleaned;
  return `${cleaned.slice(0, max).trimEnd()}…`;
}
