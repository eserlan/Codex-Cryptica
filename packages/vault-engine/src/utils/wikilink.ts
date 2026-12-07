/**
 * Replace `[[Target]]` with `Target` and `[[Target|Alias]]` with `Alias`.
 * Leaves unclosed brackets untouched and falls back to Target when the alias is empty.
 */
export function stripWikilinks(text: string): string {
  if (!text) return "";
  return text.replace(/\[\[([^[\]]*?)\]\]/g, (_match, inner: string) => {
    const pipeIndex = inner.indexOf("|");
    if (pipeIndex === -1) return inner.trim();
    const alias = inner.slice(pipeIndex + 1).trim();
    if (alias) return alias;
    return inner.slice(0, pipeIndex).trim();
  });
}

/**
 * Strip `[[Target]]` / `[[Target|Alias]]` wikilinks outside fenced code blocks
 * and inline code spans so code examples remain literal.
 */
export function stripWikilinksOutsideCode(text: string): string {
  if (!text) return "";
  return text
    .split(/(```[\s\S]*?```|`[^`\n]*`)/g)
    .map((segment, index) =>
      index % 2 === 1 ? segment : stripWikilinks(segment),
    )
    .join("");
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
