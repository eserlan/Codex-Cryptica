/**
 * Structural HTML Tag/Attribute Scanner & Sanitizer for Adventure Canvas
 * Node Hydration (#6026).
 */

const ALLOWLIST_NO_ATTR_HTML_TAGS = new Set(
  "b strong em i u s del ins code mark small sub sup span p br ul ol li blockquote h1 h2 h3 h4 h5 h6".split(
    " ",
  ),
);

const DROP_BODY_HTML_TAGS = new Set(
  "script style template iframe object embed svg math".split(" "),
);

const NAMED_HTML_ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

interface ParsedHtmlTag {
  tagName: string;
  isClosing: boolean;
  isSelfClosing: boolean;
  attributeValues: string[];
  endPos: number;
}

function decodeCodePoint(raw: string, radix: number, fallback: string): string {
  const codePoint = Number.parseInt(raw, radix);
  return codePoint > 0 && codePoint <= 0x10ffff
    ? String.fromCodePoint(codePoint)
    : fallback;
}

export function decodeHtmlEntities(text: string): string {
  return text
    .replace(
      /&(nbsp|amp|lt|gt|quot|apos);/gi,
      (_match, name: string) => NAMED_HTML_ENTITIES[name.toLowerCase()] ?? " ",
    )
    .replace(/&#(\d+);/g, (match, dec: string) =>
      decodeCodePoint(dec, 10, match),
    )
    .replace(/&#x([0-9a-f]+);/gi, (match, hex: string) =>
      decodeCodePoint(hex, 16, match),
    );
}

function skipWs(source: string, pos: number): number {
  let cursor = pos;
  while (cursor < source.length && /\s/.test(source[cursor]!)) {
    cursor++;
  }
  return cursor;
}

function readQuotedAttributeValue(
  source: string,
  start: number,
  quote: string,
): { value: string; nextPos: number } {
  const closeIdx = source.indexOf(quote, start + 1);
  const end = closeIdx === -1 ? source.length : closeIdx;
  return {
    value: source.slice(start + 1, end),
    nextPos: closeIdx === -1 ? source.length : end + 1,
  };
}

function readUnquotedAttributeValue(
  source: string,
  start: number,
): { value: string; nextPos: number } {
  let end = start;
  while (end < source.length && !/[\s>]/.test(source[end]!)) {
    end++;
  }
  const raw = source.slice(start, end);
  const cleaned =
    source[end] === ">" && raw.endsWith("/") ? raw.slice(0, -1) : raw;
  return { value: cleaned, nextPos: end };
}

function readTagAttributeValue(
  source: string,
  pos: number,
): { value: string; nextPos: number } {
  const start = skipWs(source, pos);
  if (start >= source.length) return { value: "", nextPos: start };
  const quote = source[start];
  if (quote === '"' || quote === "'") {
    return readQuotedAttributeValue(source, start, quote);
  }
  return readUnquotedAttributeValue(source, start);
}

function readTagAttributes(
  source: string,
  startPos: number,
): {
  attributeValues: string[];
  endPos: number;
  closed: boolean;
  isSelfClosing: boolean;
} {
  const attributeValues: string[] = [];
  let cursor = startPos;
  while (cursor < source.length) {
    cursor = skipWs(source, cursor);
    const ch = source[cursor];
    if (!ch) break;
    if (ch === ">") {
      return {
        attributeValues,
        endPos: cursor + 1,
        closed: true,
        isSelfClosing: source.slice(startPos, cursor).trimEnd().endsWith("/"),
      };
    }
    if (ch === "/" && source[cursor + 1] === ">") {
      return {
        attributeValues,
        endPos: cursor + 2,
        closed: true,
        isSelfClosing: true,
      };
    }
    const nameMatch = /^[^\s=/>"']+/.exec(source.slice(cursor));
    if (!nameMatch) {
      cursor++;
      continue;
    }
    cursor = skipWs(source, cursor + nameMatch[0].length);
    if (source[cursor] === "=") {
      const parsed = readTagAttributeValue(source, cursor + 1);
      const decoded = decodeHtmlEntities(parsed.value).trim();
      if (decoded) attributeValues.push(decoded);
      cursor = parsed.nextPos;
    }
  }
  return {
    attributeValues,
    endPos: source.length,
    closed: false,
    isSelfClosing: false,
  };
}

function scanHtmlTagAt(source: string, start: number): ParsedHtmlTag | null {
  const slice = source.slice(start);
  if (
    /^<!--/.test(slice) ||
    /^<(?:[a-z][a-z0-9+.-]*:\/\/|mailto:|[^\s>@]+@[^\s>@]+>)/i.test(slice)
  ) {
    return null;
  }
  const header = /^<(\/?)([a-z][a-z0-9-]*)(?=[\s/>])/i.exec(slice);
  if (!header) return null;

  const tagName = header[2]!.toLowerCase();
  const afterName = start + header[0].length;
  if (header[1] === "/") {
    const closeIdx = source.indexOf(">", afterName);
    return closeIdx === -1
      ? null
      : {
          tagName,
          isClosing: true,
          isSelfClosing: false,
          attributeValues: [],
          endPos: closeIdx + 1,
        };
  }
  const parsed = readTagAttributes(source, afterName);
  if (!parsed.closed && parsed.attributeValues.length === 0) return null;
  return {
    tagName,
    isClosing: false,
    isSelfClosing: parsed.isSelfClosing,
    attributeValues: parsed.attributeValues,
    endPos: parsed.endPos,
  };
}

/**
 * Extracts all HTML attribute values (double-quoted, single-quoted, and
 * unquoted) plus `<scheme://...>` autolinks from raw text.
 */
export function extractHtmlAttributeAndAutolinkValues(text: string): string[] {
  const values: string[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const lt = text.indexOf("<", cursor);
    if (lt === -1) break;
    const autolink = /^<((?:https?|ftp):\/\/[^>\s]+)>/i.exec(text.slice(lt));
    if (autolink) {
      values.push(autolink[1]!);
      cursor = lt + autolink[0].length;
      continue;
    }
    const tag = scanHtmlTagAt(text, lt);
    if (!tag) {
      cursor = lt + 1;
      continue;
    }
    values.push(...tag.attributeValues);
    cursor = tag.endPos;
  }
  return values;
}

function findDroppedBodyEnd(
  source: string,
  fromPos: number,
  tagName: string,
): number {
  const closePattern = new RegExp(`</${tagName}\\s*>`, "i");
  const match = closePattern.exec(source.slice(fromPos));
  return match ? fromPos + match.index + match[0].length : source.length;
}

function sanitizeParsedTag(
  markdown: string,
  tag: ParsedHtmlTag,
): { replacement: string; nextCursor: number } {
  if (DROP_BODY_HTML_TAGS.has(tag.tagName)) {
    const nextCursor =
      tag.isClosing || tag.isSelfClosing
        ? tag.endPos
        : findDroppedBodyEnd(markdown, tag.endPos, tag.tagName);
    return { replacement: "", nextCursor };
  }
  if (ALLOWLIST_NO_ATTR_HTML_TAGS.has(tag.tagName)) {
    const replacement = tag.isClosing
      ? `</${tag.tagName}>`
      : `<${tag.tagName}>`;
    return { replacement, nextCursor: tag.endPos };
  }
  return { replacement: "", nextCursor: tag.endPos };
}

/**
 * Structurally removes disallowed HTML elements and strips ALL attributes from
 * allowlisted formatting tags, returning the cleaned Markdown and all stripped
 * attribute values for leak inspection.
 */
export function sanitizeHtmlInMarkdown(markdown: string): {
  cleaned: string;
  strippedAttributeValues: string[];
} {
  const out: string[] = [];
  const strippedAttributeValues: string[] = [];
  let cursor = 0;

  while (cursor < markdown.length) {
    const lt = markdown.indexOf("<", cursor);
    if (lt === -1) {
      out.push(markdown.slice(cursor));
      break;
    }
    if (lt > cursor) out.push(markdown.slice(cursor, lt));

    const tag = scanHtmlTagAt(markdown, lt);
    if (!tag) {
      out.push("<");
      cursor = lt + 1;
      continue;
    }
    strippedAttributeValues.push(...tag.attributeValues);
    const sanitized = sanitizeParsedTag(markdown, tag);
    if (sanitized.replacement) out.push(sanitized.replacement);
    cursor = sanitized.nextCursor;
  }

  return { cleaned: out.join(""), strippedAttributeValues };
}
