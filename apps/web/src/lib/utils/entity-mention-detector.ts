// Performance (#6497): compiled Aho-Corasick automaton replacing the O(L * E)
// startsWith loop (2,135 ms baseline for 60,000 chars x 3,000 titles).
// Observed Bun median timings (60k chars x 3,000 titles): ~8.3 ms compile,
// ~0.85 ms scan (~1.1 ms adversarial repeated-prefix 30k chars).

export interface EntityIndexEntry {
  /** Lowercase title or alias for case-insensitive comparison. */
  text: string;
  /** The canonical entity ID this entry resolves to. */
  id: string;
}

export interface DetectedMatch {
  /** UTF-16 code-unit offset of the first matched character in the source string. */
  start: number;
  /** UTF-16 code-unit offset one past the last matched character. */
  end: number;
  /** The canonical entity ID resolved from the match. */
  entityId: string;
  /** The matched text as it appears in the source (original casing preserved). */
  matchedText: string;
}

interface TrieNode {
  // Single-child fast path: defer Map allocation until a second distinct child is added.
  c0?: number;
  n0?: TrieNode;
  next?: Map<number, TrieNode>;
  fail: TrieNode | null;
  dictFail: TrieNode | null;
  /** Exact UTF-16 length of the lowercased term ending here (0 if non-terminal). */
  length: number;
  /** First entity ID for this term in input order (undefined if non-terminal). */
  primaryId?: string;
  /** First distinct alternate entity ID sharing this exact lowercase term. */
  secondaryId?: string;
  /** Fast 128-slot lookup table for ASCII first code units (root only). */
  ascii?: (TrieNode | undefined)[];
}

export interface CompiledEntityIndex {
  /** True when the compiled index contains zero non-empty terms. */
  readonly isEmpty: boolean;
  /** Number of unique non-empty lowercase terms inserted into the automaton. */
  readonly termCount: number;
  /** Internal automaton state — opaque to callers. */
  readonly root: TrieNode;
}

export interface EntityIndexSnapshot {
  readonly texts: readonly string[];
  readonly ids: readonly string[];
}

interface CandidateMatch {
  start: number;
  end: number;
  entityId: string;
}

const EMPTY_ROOT: TrieNode = {
  fail: null,
  dictFail: null,
  length: 0,
};

const EMPTY_COMPILED_INDEX: CompiledEntityIndex = {
  isEmpty: true,
  termCount: 0,
  root: EMPTY_ROOT,
};

// ASCII word-character table matching [a-zA-Z0-9'] — apostrophes remain word
// continuations so "Aldric" does not match inside "Aldric's", while '-' and '_'
// remain boundaries.
const ASCII_WORD_CHARS = new Uint8Array(128);
for (let c = 48; c <= 57; c++) ASCII_WORD_CHARS[c] = 1; // 0-9
for (let c = 65; c <= 90; c++) ASCII_WORD_CHARS[c] = 1; // A-Z
for (let c = 97; c <= 122; c++) ASCII_WORD_CHARS[c] = 1; // a-z
ASCII_WORD_CHARS[39] = 1; // '

const UNICODE_WORD_CHAR_RE = /[\p{L}\p{N}]/u;

const compiledCache = new WeakMap<
  readonly EntityIndexEntry[],
  { snapshot: EntityIndexSnapshot; compiled: CompiledEntityIndex }
>();

function createNode(fail: TrieNode | null): TrieNode {
  return { fail, dictFail: null, length: 0 };
}

function getChild(node: TrieNode, code: number): TrieNode | undefined {
  if (node.next !== undefined) return node.next.get(code);
  return node.c0 === code ? node.n0 : undefined;
}

function setChild(node: TrieNode, code: number, child: TrieNode): void {
  if (node.next !== undefined) {
    node.next.set(code, child);
    return;
  }
  if (node.c0 === undefined) {
    node.c0 = code;
    node.n0 = child;
    return;
  }
  const map = new Map<number, TrieNode>();
  map.set(node.c0, node.n0!);
  map.set(code, child);
  node.c0 = undefined;
  node.n0 = undefined;
  node.next = map;
}

function* childEntries(node: TrieNode): Iterable<[number, TrieNode]> {
  if (node.next !== undefined) {
    yield* node.next;
  } else if (node.c0 !== undefined) {
    yield [node.c0, node.n0!];
  }
}

function lookupRootChild(
  root: TrieNode,
  asciiRoot: (TrieNode | undefined)[] | undefined,
  code: number,
): TrieNode | undefined {
  return code < 128 && asciiRoot !== undefined
    ? asciiRoot[code]
    : getChild(root, code);
}

function findFailureNode(
  root: TrieNode,
  asciiRoot: (TrieNode | undefined)[] | undefined,
  startFail: TrieNode | null,
  code: number,
): TrieNode {
  let fallback = startFail;
  while (fallback !== null) {
    const match =
      fallback === root
        ? lookupRootChild(root, asciiRoot, code)
        : getChild(fallback, code);
    if (match !== undefined) return match;
    fallback = fallback.fail;
  }
  return root;
}

function assignFailureLinks(root: TrieNode): void {
  const asciiRoot = root.ascii;
  const queue: TrieNode[] = [];
  for (const [, child] of childEntries(root)) {
    child.fail = root;
    queue.push(child);
  }
  for (let qIdx = 0; qIdx < queue.length; qIdx++) {
    const node = queue[qIdx];
    for (const [code, child] of childEntries(node)) {
      const fail = findFailureNode(root, asciiRoot, node.fail, code);
      child.fail = fail;
      child.dictFail = fail.length > 0 ? fail : fail.dictFail;
      queue.push(child);
    }
  }
}

function assignTerminalIds(
  node: TrieNode,
  termLength: number,
  entityId: string,
): boolean {
  const isNew = node.length === 0;
  if (isNew) {
    node.length = termLength;
  }
  if (node.primaryId === undefined) {
    node.primaryId = entityId;
  } else if (node.secondaryId === undefined && entityId !== node.primaryId) {
    node.secondaryId = entityId;
  }
  return isNew;
}

function insertTerm(
  root: TrieNode,
  asciiRoot: (TrieNode | undefined)[],
  entry: EntityIndexEntry,
): boolean {
  const term = entry.text.toLowerCase();
  let node = root;

  for (let i = 0; i < term.length; i++) {
    const code = term.charCodeAt(i);
    let next =
      node === root
        ? lookupRootChild(root, asciiRoot, code)
        : getChild(node, code);
    if (next === undefined) {
      next = createNode(root);
      setChild(node, code, next);
      if (node === root && code < 128) {
        asciiRoot[code] = next;
      }
    }
    node = next;
  }

  return assignTerminalIds(node, term.length, entry.id);
}

/**
 * Compiles an array of entity index entries into a reusable Aho-Corasick
 * matcher. Normalises entry text defensively via `.toLowerCase()`.
 */
export function compileEntityIndex(
  index: readonly EntityIndexEntry[],
): CompiledEntityIndex {
  if (index.length === 0) return EMPTY_COMPILED_INDEX;

  const root = createNode(null);
  const asciiRoot = new Array<TrieNode | undefined>(128);
  root.ascii = asciiRoot;

  let termCount = 0;
  for (let i = 0; i < index.length; i++) {
    if (index[i].text.length > 0 && insertTerm(root, asciiRoot, index[i])) {
      termCount++;
    }
  }

  if (termCount === 0) return EMPTY_COMPILED_INDEX;

  assignFailureLinks(root);
  return { isEmpty: false, termCount, root };
}

/**
 * Captures a flat value snapshot of `index` (`texts` and `ids`) so callers
 * can detect both array reassignment and in-place array/entry mutations.
 */
export function snapshotEntityIndex(
  index: readonly EntityIndexEntry[],
): EntityIndexSnapshot {
  const len = index.length;
  const texts = new Array<string>(len);
  const ids = new Array<string>(len);
  for (let i = 0; i < len; i++) {
    texts[i] = index[i].text;
    ids[i] = index[i].id;
  }
  return { texts, ids };
}

/**
 * Returns true when `next` has the exact same `(text, id)` sequence as `snapshot`.
 */
export function areEntityIndexesEqual(
  snapshot: EntityIndexSnapshot,
  next: readonly EntityIndexEntry[],
): boolean {
  const len = snapshot.texts.length;
  if (len !== next.length) return false;
  for (let i = 0; i < len; i++) {
    const entry = next[i];
    if (entry.text !== snapshot.texts[i] || entry.id !== snapshot.ids[i]) {
      return false;
    }
  }
  return true;
}

/**
 * Builds an index mapping from `lower` UTF-16 offsets back to `text` UTF-16
 * offsets when length-changing Unicode case folding (such as `'İ'` -> `'i\u0307'`)
 * shifts string length. Interior code units of expanded or astral characters map
 * to `-1` so partial matches inside folded characters are rejected.
 */
function buildLowerToOrig(text: string, lowerLength: number): Int32Array {
  const map = new Int32Array(lowerLength + 1);
  map.fill(-1);
  let origPos = 0;
  let lowerPos = 0;
  for (const cp of text) {
    if (lowerPos < lowerLength) {
      map[lowerPos] = origPos;
    }
    const lowerCp = cp.toLowerCase();
    origPos += cp.length;
    lowerPos += lowerCp.length;
  }
  map[lowerLength] = text.length;
  return map;
}

function isWordCharAt(text: string, index: number): boolean {
  if (index < 0 || index >= text.length) return false;
  const code = text.charCodeAt(index);
  if (code < 128) return ASCII_WORD_CHARS[code] === 1;
  const cp = text.codePointAt(index)!;
  return UNICODE_WORD_CHAR_RE.test(String.fromCodePoint(cp));
}

function isWordCharBefore(text: string, start: number): boolean {
  if (start <= 0 || start > text.length) return false;
  const prevIdx = start - 1;
  const code = text.charCodeAt(prevIdx);
  if (code < 128) return ASCII_WORD_CHARS[code] === 1;
  if (code >= 0xdc00 && code <= 0xdfff && prevIdx > 0) {
    const high = text.charCodeAt(prevIdx - 1);
    if (high >= 0xd800 && high <= 0xdbff) {
      const cp = text.codePointAt(prevIdx - 1)!;
      return UNICODE_WORD_CHAR_RE.test(String.fromCodePoint(cp));
    }
  }
  return UNICODE_WORD_CHAR_RE.test(text[prevIdx]);
}

function followFailureLinks(
  root: TrieNode,
  asciiRoot: (TrieNode | undefined)[] | undefined,
  node: TrieNode,
  code: number,
): TrieNode {
  let fallback = node.fail!;
  while (fallback !== root) {
    const next = getChild(fallback, code);
    if (next !== undefined) return next;
    fallback = fallback.fail!;
  }
  return lookupRootChild(root, asciiRoot, code) ?? root;
}

function collectBoundaryMatches(
  node: TrieNode,
  text: string,
  lowerToOrig: Int32Array | null,
  lEnd: number,
  origEnd: number,
  currentEntityId: string,
  candidates: CandidateMatch[],
): void {
  let current: TrieNode | null = node.length > 0 ? node : node.dictFail;
  while (current !== null) {
    const lStart = lEnd - current.length;
    const origStart = lowerToOrig !== null ? lowerToOrig[lStart] : lStart;
    if (origStart !== -1 && !isWordCharBefore(text, origStart)) {
      const entityId =
        current.primaryId !== currentEntityId
          ? current.primaryId
          : current.secondaryId;
      if (entityId !== undefined) {
        candidates.push({ start: origStart, end: origEnd, entityId });
      }
    }
    current = current.dictFail;
  }
}

function collectMatchesAtEnd(
  node: TrieNode,
  text: string,
  lowerToOrig: Int32Array | null,
  lEnd: number,
  currentEntityId: string,
  candidates: CandidateMatch[],
): void {
  const origEnd = lowerToOrig !== null ? lowerToOrig[lEnd] : lEnd;
  if (origEnd === -1 || isWordCharAt(text, origEnd)) return;
  collectBoundaryMatches(
    node,
    text,
    lowerToOrig,
    lEnd,
    origEnd,
    currentEntityId,
    candidates,
  );
}

function selectNonOverlappingMatches(
  text: string,
  candidates: CandidateMatch[],
): DetectedMatch[] {
  if (candidates.length === 0) return [];
  if (candidates.length > 1) {
    candidates.sort((a, b) => a.start - b.start || b.end - a.end);
  }

  const results: DetectedMatch[] = [];
  let cursor = 0;
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (c.start < cursor) continue;
    results.push({
      start: c.start,
      end: c.end,
      entityId: c.entityId,
      matchedText: text.slice(c.start, c.end),
    });
    cursor = c.end;
  }
  return results;
}

/**
 * Scans `text` against a precompiled Aho-Corasick index in `O(text.length)`
 * automaton transitions, returning leftmost-longest non-overlapping matches
 * with self-link suppression.
 */
export function detectEntityMentionsWithIndex(
  text: string,
  compiled: CompiledEntityIndex,
  currentEntityId: string,
): DetectedMatch[] {
  if (compiled.isEmpty || text.length === 0) return [];

  const lower = text.toLowerCase();
  const lowerToOrig =
    lower.length !== text.length ? buildLowerToOrig(text, lower.length) : null;

  const root = compiled.root;
  const asciiRoot = root.ascii;
  const candidates: CandidateMatch[] = [];
  let node = root;

  for (let i = 0; i < lower.length; i++) {
    const code = lower.charCodeAt(i);
    let next =
      node === root
        ? lookupRootChild(root, asciiRoot, code)
        : getChild(node, code);
    if (next === undefined && node !== root) {
      next = followFailureLinks(root, asciiRoot, node, code);
    }
    node = next ?? root;
    if (node.length === 0 && node.dictFail === null) continue;

    const lEnd = i + 1;
    collectMatchesAtEnd(
      node,
      text,
      lowerToOrig,
      lEnd,
      currentEntityId,
      candidates,
    );
  }

  return selectNonOverlappingMatches(text, candidates);
}

/**
 * Returns a new array sorted longest-first (descending by text.length).
 * Must be called before passing to detectEntityMentions to guarantee
 * longest-match-wins behaviour.
 *
 * Does NOT mutate the input array.
 */
export function sortEntityIndex(index: EntityIndexEntry[]): EntityIndexEntry[] {
  return [...index].sort((a, b) => b.text.length - a.text.length);
}

/**
 * Scans `text` for occurrences of entity names defined in `sortedIndex`,
 * returning non-overlapping longest-first matches with self-link suppression.
 *
 * Caches the compiled automaton per array reference with snapshot validation
 * so in-place mutations never return stale matches.
 */
export function detectEntityMentions(
  text: string,
  sortedIndex: EntityIndexEntry[],
  currentEntityId: string,
): DetectedMatch[] {
  if (sortedIndex.length === 0 || text.length === 0) return [];

  let cached = compiledCache.get(sortedIndex);
  if (!cached || !areEntityIndexesEqual(cached.snapshot, sortedIndex)) {
    const compiled = compileEntityIndex(sortedIndex);
    cached = {
      snapshot: snapshotEntityIndex(sortedIndex),
      compiled,
    };
    compiledCache.set(sortedIndex, cached);
  }

  return detectEntityMentionsWithIndex(text, cached.compiled, currentEntityId);
}
