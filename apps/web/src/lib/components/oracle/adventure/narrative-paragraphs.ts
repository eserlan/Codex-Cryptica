/**
 * Display-only narrative paragraph formatter for Adventure Mode.
 *
 * Heuristic (conservative by design):
 * 1. Normalize line endings (`\r\n`/`\r` -> `\n`) and collapse 3+ blank lines
 *    to a single blank line, trimming outer whitespace.
 * 2. If the narration already contains authored blank-line paragraphs or
 *    Markdown block syntax (headings, lists, blockquotes, fenced code, rules),
 *    preserve authored structure and intentional single line breaks verbatim.
 * 3. Otherwise (unbroken prose), leave text with unbalanced quotes untouched.
 *    For balanced text, split only at unambiguous dialogue boundaries outside
 *    quotes:
 *    - closing quote after terminal punctuation followed by an opening quote,
 *    - safe sentence end followed by an opening quote starting with a letter,
 *    - safe sentence end followed by an explicit speaker label (`Name: "..."`).
 * 4. As a last resort (and never while `streaming: true`, to avoid flicker),
 *    split exceptionally long unbroken passages (>= 420 chars with at least 4
 *    sentences) at safe sentence boundaries outside quotes and parentheses into
 *    balanced ~220–320 char paragraphs without leaving a short trailing orphan.
 *
 * Never rewrites words, infers new speakers, or mutates history, exports, or
 * LLM context.
 */

export interface FormatNarrativeOptions {
  /** Skip last-resort length splitting while text is actively streaming. */
  streaming?: boolean;
}

const AUTHORED_BLOCK_RE =
  /\n[ \t]*\n|^(?:#{1,6}\s|(?:[-*+]|\d+\.)\s|>\s|```|(?:---+|\*\*\*+)\s*$)/m;

const SPEAKER_LABEL_START_RE =
  /^(?:\*\*|__)?\p{Lu}[\p{L}' -]{0,38}(?:\*\*|__)?:\s*["“«]/u;

const OPEN_QUOTE_LETTER_RE = /^["“«]\s*\p{L}/u;

const CJK_SENTENCE_END_RE = /[。！？]/;
const TERMINAL_PUNCT_RE = /[.!?…！？。]/;
const QUOTE_CHAR_RE = /["“”«»]/;
const HORIZONTAL_WS_RE = /[ \t]/;
const DIGIT_RE = /\d/;
const LETTER_RE = /\p{L}/u;
const LOWER_RE = /\p{Ll}/u;

const COMMON_ABBREVIATIONS = new Set([
  "mr",
  "mrs",
  "ms",
  "dr",
  "prof",
  "st",
  "sr",
  "jr",
  "sgt",
  "capt",
  "lt",
  "col",
  "gen",
  "rev",
  "hon",
  "vs",
  "etc",
  "cf",
  "no",
  "vol",
  "ch",
  "p",
  "pp",
  "kl",
  "nr",
]);

const LONG_PASSAGE_THRESHOLD = 420;
const TARGET_CHUNK_MIN = 220;
const TARGET_CHUNK_MAX = 320;
const ORPHAN_CHUNK_CHARS = 80;

interface QuoteState {
  straightOpen: boolean;
  curlyDepth: number;
  guillemetDepth: number;
  parenDepth: number;
}

function createQuoteState(): QuoteState {
  return {
    straightOpen: false,
    curlyDepth: 0,
    guillemetDepth: 0,
    parenDepth: 0,
  };
}

function isInsideDelimiters(state: QuoteState): boolean {
  return (
    state.straightOpen ||
    state.curlyDepth > 0 ||
    state.guillemetDepth > 0 ||
    state.parenDepth > 0
  );
}

function advanceDelimiterState(state: QuoteState, ch: string): void {
  if (ch === '"') state.straightOpen = !state.straightOpen;
  else if (ch === "“") state.curlyDepth += 1;
  else if (ch === "”") state.curlyDepth = Math.max(0, state.curlyDepth - 1);
  else if (ch === "«") state.guillemetDepth += 1;
  else if (ch === "»")
    state.guillemetDepth = Math.max(0, state.guillemetDepth - 1);
  else if (ch === "(") state.parenDepth += 1;
  else if (ch === ")") state.parenDepth = Math.max(0, state.parenDepth - 1);
}

/** Normalizes line endings and collapses excessive blank lines conservatively. */
export function normalizeNarrativeWhitespace(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, "\n\n")
    .trim();
}

/** True when text already has authored paragraph breaks or Markdown blocks. */
export function hasAuthoredStructure(text: string): boolean {
  return AUTHORED_BLOCK_RE.test(text);
}

/** True when straight, curly, and guillemet quotation marks are all balanced. */
export function hasBalancedQuotes(text: string): boolean {
  let straight = 0;
  let curly = 0;
  let guillemet = 0;
  for (const ch of text) {
    if (ch === '"') straight += 1;
    else if (ch === "“") curly += 1;
    else if (ch === "”") {
      curly -= 1;
      if (curly < 0) return false;
    } else if (ch === "«") guillemet += 1;
    else if (ch === "»") {
      guillemet -= 1;
      if (guillemet < 0) return false;
    }
  }
  return straight % 2 === 0 && curly === 0 && guillemet === 0;
}

function precedingToken(text: string, dotIndex: number): string {
  let start = dotIndex;
  while (start > 0 && /[\p{L}\p{N}.]/u.test(text[start - 1]!)) {
    start -= 1;
  }
  return text.slice(start, dotIndex);
}

function nextNonHorizontalWs(text: string, start: number): number {
  let i = start;
  while (i < text.length && HORIZONTAL_WS_RE.test(text[i]!)) i += 1;
  return i;
}

function isEllipsisContinuation(text: string, index: number): boolean {
  const isDotRun = text[index - 1] === "." || text[index + 1] === ".";
  if (!isDotRun) return false;
  if (text[index + 1] === ".") return true;
  const next = nextNonHorizontalWs(text, index + 1);
  return next < text.length && LOWER_RE.test(text[next]!);
}

function isAbbreviationDot(text: string, index: number): boolean {
  const token = precedingToken(text, index);
  if (!token) return false;
  // Multi-dot abbreviations like "e.g.", "i.e.", "U.S.", "a.m.".
  if (token.includes(".")) return true;
  // Single-letter initials like "J. K.".
  if (token.length === 1 && LETTER_RE.test(token)) return true;
  return COMMON_ABBREVIATIONS.has(token.toLowerCase());
}

/** True when `text[index]` is a safe, unambiguous sentence-ending character. */
export function isSafeSentenceEnd(text: string, index: number): boolean {
  const ch = text[index];
  if (!ch || !TERMINAL_PUNCT_RE.test(ch)) return false;
  if (CJK_SENTENCE_END_RE.test(ch)) return true;
  if (ch === "!" || ch === "?") {
    return text[index + 1] !== "!" && text[index + 1] !== "?";
  }
  if (ch === "…") {
    const next = nextNonHorizontalWs(text, index + 1);
    return !(next < text.length && LOWER_RE.test(text[next]!));
  }
  // Dot: exclude decimals/versions, ellipsis continuations, and abbreviations.
  if (
    index > 0 &&
    DIGIT_RE.test(text[index - 1]!) &&
    index + 1 < text.length &&
    DIGIT_RE.test(text[index + 1]!)
  ) {
    return false;
  }
  if (isEllipsisContinuation(text, index)) return false;
  return !isAbbreviationDot(text, index);
}

function isClosingQuoteAfterTerminal(text: string, index: number): boolean {
  const ch = text[index];
  if (ch !== '"' && ch !== "”" && ch !== "»") return false;
  const prev = text[index - 1];
  if (!prev) return false;
  if (TERMINAL_PUNCT_RE.test(prev)) return true;
  // Some guillemet styles place a space before `»`.
  return ch === "»" && index >= 2 && TERMINAL_PUNCT_RE.test(text[index - 2]!);
}

function isUnambiguousDialogueBreak(
  text: string,
  wsStart: number,
  nextStart: number,
): boolean {
  if (nextStart >= text.length) return false;
  const rest = text.slice(nextStart);
  const prev = wsStart - 1;
  if (isClosingQuoteAfterTerminal(text, prev)) {
    return /^["“«]/.test(rest) || SPEAKER_LABEL_START_RE.test(rest);
  }
  if (!isSafeSentenceEnd(text, prev)) return false;
  return OPEN_QUOTE_LETTER_RE.test(rest) || SPEAKER_LABEL_START_RE.test(rest);
}

function scanTopLevel(
  text: string,
  visit: (index: number, ch: string) => number | void,
): void {
  const state = createQuoteState();
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (QUOTE_CHAR_RE.test(ch) || ch === "(" || ch === ")") {
      advanceDelimiterState(state, ch);
      continue;
    }
    if (isInsideDelimiters(state)) continue;
    const next = visit(i, ch);
    if (next !== undefined) i = next;
  }
}

/** Splits unbroken prose only at unambiguous dialogue boundaries outside quotes. */
function splitUnambiguousDialogue(block: string): string[] {
  if (!hasBalancedQuotes(block)) return [block];
  const chunks: string[] = [];
  let start = 0;

  scanTopLevel(block, (i, ch) => {
    if (!HORIZONTAL_WS_RE.test(ch)) return undefined;
    const nextStart = nextNonHorizontalWs(block, i);
    if (isUnambiguousDialogueBreak(block, i, nextStart)) {
      const piece = block.slice(start, i).trim();
      if (piece) chunks.push(piece);
      start = nextStart;
    }
    return nextStart - 1;
  });

  const tail = block.slice(start).trim();
  if (tail) chunks.push(tail);
  return chunks.length > 0 ? chunks : [block];
}

function boundaryAfterSentenceEnd(
  block: string,
  index: number,
  ch: string,
): number | null {
  if (CJK_SENTENCE_END_RE.test(ch)) {
    const hasNext =
      index + 1 < block.length && !HORIZONTAL_WS_RE.test(block[index + 1]!);
    return hasNext ? index + 1 : null;
  }
  const nextStart = nextNonHorizontalWs(block, index + 1);
  return nextStart > index + 1 && nextStart < block.length ? nextStart : null;
}

function collectSentenceBoundaries(block: string): number[] {
  const boundaries: number[] = [];
  scanTopLevel(block, (i, ch) => {
    if (!isSafeSentenceEnd(block, i)) return;
    const boundary = boundaryAfterSentenceEnd(block, i, ch);
    if (boundary !== null) boundaries.push(boundary);
  });
  return boundaries;
}

function shouldBreakChunk(
  len: number,
  sentences: number,
  remaining: number,
): boolean {
  if (len < TARGET_CHUNK_MIN || remaining < ORPHAN_CHUNK_CHARS) return false;
  return len >= TARGET_CHUNK_MAX || sentences >= 3;
}

function appendTail(chunks: string[], tail: string): void {
  if (!tail) return;
  if (chunks.length > 0 && tail.length < ORPHAN_CHUNK_CHARS) {
    chunks[chunks.length - 1] = `${chunks[chunks.length - 1]} ${tail}`;
    return;
  }
  chunks.push(tail);
}

/** Splits an exceptionally long unbroken block into balanced sentence groups. */
function splitLongPassage(block: string): string[] {
  if (block.length < LONG_PASSAGE_THRESHOLD) return [block];
  const boundaries = collectSentenceBoundaries(block);
  if (boundaries.length < 3) return [block];

  const chunks: string[] = [];
  let start = 0;
  let sentencesInChunk = 0;

  for (const boundary of boundaries) {
    sentencesInChunk += 1;
    if (
      !shouldBreakChunk(
        boundary - start,
        sentencesInChunk,
        block.length - boundary,
      )
    ) {
      continue;
    }
    const piece = block.slice(start, boundary).trim();
    if (piece) chunks.push(piece);
    start = boundary;
    sentencesInChunk = 0;
  }

  appendTail(chunks, block.slice(start).trim());
  return chunks.length > 0 ? chunks : [block];
}

/** Formats GM narration into display-ready paragraphs without mutating source text. */
export function formatNarrativeParagraphs(
  narration: string,
  options: FormatNarrativeOptions = {},
): string[] {
  const normalized = normalizeNarrativeWhitespace(narration);
  if (!normalized) return [];

  if (hasAuthoredStructure(normalized)) {
    return normalized
      .split(/\n[ \t]*\n/)
      .map((paragraph) => paragraph.trim())
      .filter((paragraph) => paragraph.length > 0);
  }

  const dialogueChunks = splitUnambiguousDialogue(normalized);
  if (options.streaming) return dialogueChunks;
  return dialogueChunks.flatMap(splitLongPassage);
}
