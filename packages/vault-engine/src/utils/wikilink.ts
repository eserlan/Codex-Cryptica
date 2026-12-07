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

function findCodeSegmentEnd(text: string, index: number): number {
  if (index === 0 || text[index - 1] === "\n") {
    const fenceEnd = findFencedCodeEnd(text, index);
    if (fenceEnd !== -1) return fenceEnd;
  }
  return -1;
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

  const out: string[] = [];
  const backtickRuns: Array<{ start: number; length: number }> = [];
  for (let cursor = 0; cursor < text.length;) {
    if (text[cursor] !== "`") {
      cursor++;
      continue;
    }
    const length = countCharRun(text, cursor, "`");
    backtickRuns.push({ start: cursor, length });
    cursor += length;
  }
  const nextRunByStart = new Map<number, number>();
  const nextRunByLength = new Map<number, number>();
  for (let runIndex = backtickRuns.length - 1; runIndex >= 0; runIndex--) {
    const run = backtickRuns[runIndex];
    const next = nextRunByLength.get(run.length);
    if (next !== undefined) nextRunByStart.set(run.start, next);
    nextRunByLength.set(run.length, run.start);
  }

  let proseStart = 0;
  let i = 0;

  while (i < text.length) {
    const codeEnd = findCodeSegmentEnd(text, i);
    if (codeEnd !== -1) {
      if (i > proseStart) out.push(transform(text.slice(proseStart, i)));
      out.push(text.slice(i, codeEnd));
      i = codeEnd;
      proseStart = i;
      continue;
    }
    if (text[i] === "`") {
      const runLength = countCharRun(text, i, "`");
      const closingRunStart = nextRunByStart.get(i);
      if (closingRunStart !== undefined) {
        if (i > proseStart) out.push(transform(text.slice(proseStart, i)));
        out.push(text.slice(i, closingRunStart + runLength));
        i = closingRunStart + runLength;
        proseStart = i;
      } else {
        i += runLength;
      }
      continue;
    }
    i++;
  }

  if (proseStart < text.length) {
    out.push(transform(text.slice(proseStart)));
  }
  return out.join("");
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
