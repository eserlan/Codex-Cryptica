/**
 * Markdown, HTML & Normalization Helpers for Adventure Canvas Node
 * Hydration Secrecy Sanitation (#6026).
 */

export const HTML_COMMENT_REGEX = /<!--([\s\S]*?)(?:-->|$)/g;
const STANDALONE_HTML_COMMENT_LINE_REGEX =
  /^[ \t]*<!--([\s\S]*?)(?:-->|$)[ \t]*$/gm;

const NAMED_HTML_ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function matchesWholeTerm(
  normalizedHaystack: string,
  normalizedTerm: string,
): boolean {
  if (!normalizedHaystack || !normalizedTerm) return false;
  const pattern = new RegExp(
    `(?:^|[^a-z0-9])${escapeRegExp(normalizedTerm)}(?:$|[^a-z0-9])`,
    "i",
  );
  return pattern.test(normalizedHaystack);
}

export function leadingWhitespaceCount(line: string): number {
  const match = /^\s*/.exec(line);
  return match ? match[0].length : 0;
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

function htmlHeadingToMarkdown(level: string, inner: string): string {
  const hashes = "#".repeat(Number(level));
  return `\n${hashes} ${inner.replace(/\s+/g, " ").trim()}\n`;
}

function stripHtmlWrappers(text: string): string {
  return text
    .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, lvl, inner) =>
      htmlHeadingToMarkdown(lvl, inner),
    )
    .replace(
      /<\/?(?:p|div|li|ul|ol|blockquote|section|article|header|footer|aside|table|tr|td|th|pre|hr|details|summary|figure|figcaption|dl|dt|dd|main|nav|template|script|style|h[1-6]|br)\b[^>]*\/?>/gi,
      "\n",
    )
    .replace(/<\/?[a-z][a-z0-9-]*\b[^>]*\/?>/gi, "");
}

export function stripAndCollectHtmlComments(text: string): {
  cleaned: string;
  relocated: string[];
} {
  const relocated: string[] = [];
  const collectComment = (_match: string, inner: string) => {
    const trimmed = inner.trim();
    if (trimmed) relocated.push(trimmed);
    return "";
  };
  const afterStandalone = text.replace(
    STANDALONE_HTML_COMMENT_LINE_REGEX,
    collectComment,
  );
  const cleaned = afterStandalone
    .replace(HTML_COMMENT_REGEX, collectComment)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/(\S)[ \t]{2,}/g, "$1 ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { cleaned, relocated };
}

export function unwrapHtmlCommentsForScan(text: string): string {
  return text.replace(HTML_COMMENT_REGEX, (_match, inner: string) =>
    inner.trim() ? ` ${inner} ` : " ",
  );
}

export function extractHiddenAttributeAndUrlText(decoded: string): string {
  const parts: string[] = [];
  for (const match of decoded.matchAll(
    /=\s*(?:"([^"]*)"|'([^']*)')|!?\[[^\]]*\]\(([^)]*)\)|^\s*\[[^\]]+\]:\s*(.+)$|^\s*(?:`{3,}|~{3,})([^\n]+)$/gm,
  )) {
    const value = match[1] ?? match[2] ?? match[3] ?? match[4] ?? match[5];
    const trimmed = value?.trim();
    if (trimmed) {
      parts.push(trimmed);
      const spaced = trimmed.replace(/[-_/]+/g, " ").trim();
      if (spaced !== trimmed) parts.push(spaced);
    }
  }
  return parts.join(" ");
}

function stripMarkdownInlineSyntax(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\u2018\u2019\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/\r\n/g, "\n")
    .replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/^\s*(?:`{3,}|~{3,})[^\n]*$/gm, "")
    .replace(/\\([\\`*_{}[\]()#+\-.!:>~|])/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/!?\[([^\]]*)\]\[[^\]]*\]/g, "$1")
    .replace(/\*\*|__|~~|==|`/g, "")
    .replace(/(^|[^\s])\*|\*([^\s]|$)/g, "$1$2")
    .replace(/(^|[^a-z0-9])_+/gi, "$1")
    .replace(/_+(?=[^a-z0-9]|$)/gi, "");
}

export function stripMarkdownAndHtml(text: string): string {
  const decoded = decodeHtmlEntities(text);
  const htmlNormalized = stripHtmlWrappers(decoded);
  return stripMarkdownInlineSyntax(htmlNormalized);
}

export function normalizeTextForComparison(text: string): string {
  return stripMarkdownAndHtml(text)
    .replace(/^\s*(?:>\s*)+/gm, "")
    .replace(/[.,;:!?]+(?=\s|$)/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function appendUniqueLoreBlock(
  lore: string,
  heading: string,
  additions: readonly string[],
): string {
  const cleanAdditions = additions
    .map((item) => item.trim())
    .filter((item) => item.length > 0 && !lore.includes(item));
  if (cleanAdditions.length === 0) return lore.trim();
  const base = lore.trim();
  const block = `${heading}\n${cleanAdditions.join("\n")}`;
  return base ? `${base}\n\n${block}` : block;
}

function flushRelocatedSection(
  relocated: string[],
  sectionLines: string[],
): void {
  const sectionText = sectionLines.join("\n").trim();
  if (sectionText) relocated.push(sectionText);
}

function matchForbiddenHeadingLine(
  line: string,
  headingPattern: RegExp,
): RegExpExecArray | null {
  const direct = headingPattern.exec(line);
  if (direct) return direct;
  const leadingHeading = /^(\s*#{1,6}\s+)(.*)$/.exec(line);
  if (!leadingHeading) return null;
  const normalizedHeading = `${leadingHeading[1]}${stripMarkdownAndHtml(leadingHeading[2]!)}`;
  return headingPattern.exec(normalizedHeading);
}

export function stripMarkdownSectionsByLinePattern(
  markdown: string,
  headingPattern: RegExp,
): { cleaned: string; relocated: string[] } {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const kept: string[] = [];
  const relocated: string[] = [];
  let skipUntilLevel = 0;
  let currentSection: string[] = [];

  for (const line of lines) {
    const anyHeading = /^\s*(#{1,6})\s+/.exec(line);
    if (
      skipUntilLevel > 0 &&
      !(anyHeading && anyHeading[1]!.length <= skipUntilLevel)
    ) {
      currentSection.push(line);
      continue;
    }
    if (skipUntilLevel > 0) {
      flushRelocatedSection(relocated, currentSection);
      currentSection = [];
      skipUntilLevel = 0;
    }

    const forbiddenHeading = matchForbiddenHeadingLine(line, headingPattern);
    if (forbiddenHeading) {
      skipUntilLevel = forbiddenHeading[1]!.length;
      currentSection = [line];
      continue;
    }

    kept.push(line);
  }

  if (skipUntilLevel > 0) {
    flushRelocatedSection(relocated, currentSection);
  }

  return {
    cleaned: kept
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
    relocated,
  };
}
