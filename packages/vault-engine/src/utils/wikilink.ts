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

function parseWikilinkParts(inner: string): {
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

function escapeMarkdownLinkText(text: string): string {
  return text.replace(/[[\]\\]/g, "\\$&");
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

function countCharRun(text: string, start: number, ch: string): number {
  let len = 0;
  while (text[start + len] === ch) len++;
  return len;
}

/**
 * Find the end index of a fenced code block starting at `start` (at line start),
 * or -1 if `text.slice(start)` does not open a fenced code block.
 */
function findFencedCodeEnd(text: string, start: number): number {
  const lineEnd = text.indexOf("\n", start);
  const firstLine = (
    lineEnd === -1 ? text.slice(start) : text.slice(start, lineEnd)
  ).replace(/\r$/, "");
  const openMatch = /^[ ]{0,3}(`{3,}|~{3,})(.*)$/.exec(firstLine);
  if (!openMatch) return -1;

  const fence = openMatch[1];
  // CommonMark: backtick fence info strings cannot contain backticks.
  if (fence[0] === "`" && openMatch[2].includes("`")) return -1;
  if (lineEnd === -1) return text.length;

  const closePattern = new RegExp(
    `^[ ]{0,3}${fence[0]}{${fence.length},}[ \\t]*$`,
  );
  let cursor = lineEnd + 1;
  while (cursor < text.length) {
    const nextNewline = text.indexOf("\n", cursor);
    const line = (
      nextNewline === -1 ? text.slice(cursor) : text.slice(cursor, nextNewline)
    ).replace(/\r$/, "");
    if (closePattern.test(line)) {
      return nextNewline === -1 ? text.length : nextNewline + 1;
    }
    if (nextNewline === -1) break;
    cursor = nextNewline + 1;
  }
  return text.length;
}

function buildInlineCodeEndMap(text: string): Map<number, number> {
  const runs: Array<{ start: number; length: number }> = [];
  for (let cursor = 0; cursor < text.length;) {
    if (text[cursor] !== "`") {
      cursor++;
      continue;
    }
    const length = countCharRun(text, cursor, "`");
    runs.push({ start: cursor, length });
    cursor += length;
  }

  const endByStart = new Map<number, number>();
  const nextStartByLength = new Map<number, number>();
  for (let idx = runs.length - 1; idx >= 0; idx--) {
    const run = runs[idx];
    const nextStart = nextStartByLength.get(run.length);
    if (nextStart !== undefined) {
      endByStart.set(run.start, nextStart + run.length);
    }
    nextStartByLength.set(run.length, run.start);
  }
  return endByStart;
}

function splitFencedCodeSegments(
  text: string,
): Array<{ text: string; isFence: boolean }> {
  const segments: Array<{ text: string; isFence: boolean }> = [];
  let proseStart = 0;
  let cursor = 0;

  while (cursor < text.length) {
    const fenceEnd = findFencedCodeEnd(text, cursor);
    if (fenceEnd !== -1) {
      if (cursor > proseStart) {
        segments.push({ text: text.slice(proseStart, cursor), isFence: false });
      }
      segments.push({ text: text.slice(cursor, fenceEnd), isFence: true });
      cursor = fenceEnd;
      proseStart = cursor;
      continue;
    }
    const nextNewline = text.indexOf("\n", cursor);
    if (nextNewline === -1) break;
    cursor = nextNewline + 1;
  }

  if (proseStart < text.length) {
    segments.push({ text: text.slice(proseStart), isFence: false });
  }
  return segments;
}

function mapProseOutsideInlineCode(
  chunk: string,
  transform: (prose: string) => string,
): string {
  const out: string[] = [];
  const inlineCodeEnds = buildInlineCodeEndMap(chunk);
  let proseStart = 0;
  let i = 0;

  while (i < chunk.length) {
    const codeEnd = inlineCodeEnds.get(i);
    if (codeEnd !== undefined) {
      if (i > proseStart) out.push(transform(chunk.slice(proseStart, i)));
      out.push(chunk.slice(i, codeEnd));
      i = codeEnd;
      proseStart = i;
      continue;
    }
    i += chunk[i] === "`" ? countCharRun(chunk, i, "`") : 1;
  }

  if (proseStart < chunk.length) {
    out.push(transform(chunk.slice(proseStart)));
  }
  return out.join("");
}

/**
 * Apply `transform` only to prose segments outside CommonMark fenced code blocks
 * (``` or ~~~) and inline code spans (matching exact backtick-run lengths).
 */
export function mapProseOutsideCode(
  text: string,
  transform: (prose: string) => string,
): string {
  if (!text) return "";
  return splitFencedCodeSegments(text)
    .map((segment) =>
      segment.isFence
        ? segment.text
        : mapProseOutsideInlineCode(segment.text, transform),
    )
    .join("");
}

/**
 * Strip `[[Target]]` / `[[Target|Alias]]` wikilinks outside fenced code blocks
 * and inline code spans so code examples remain literal.
 */
export function stripWikilinksOutsideCode(text: string): string {
  return mapProseOutsideCode(text, stripWikilinks);
}

/**
 * Resolve `[[Target]]` / `[[Target|Alias]]` wikilinks outside code blocks/spans.
 * When `resolveEntity` returns an entity ID for `Target`, emits a markdown link
 * targeting `#codex-entity-<id>` so aliased wikilinks remain navigable in read mode.
 */
export function resolveWikilinksOutsideCode(
  text: string,
  resolveEntity?: (target: string) => string | undefined,
): string {
  if (!resolveEntity) return stripWikilinksOutsideCode(text);
  return mapProseOutsideCode(text, (prose) =>
    prose.replace(/\[\[([^[\]]*?)\]\]/g, (_match, inner: string) => {
      const { target, display } = parseWikilinkParts(inner);
      if (!display) return "";
      const entityId = target ? resolveEntity(target) : undefined;
      if (entityId) {
        return `[${escapeMarkdownLinkText(display)}](${ENTITY_LINK_HREF_PREFIX}${encodeURIComponent(entityId)})`;
      }
      return display;
    }),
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
