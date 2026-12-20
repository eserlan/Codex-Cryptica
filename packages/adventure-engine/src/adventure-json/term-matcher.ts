type Node = {
  // Most trie nodes in ID lists have a single child; defer Map allocation
  // until a second distinct character is inserted.
  c0?: string;
  n0?: Node;
  next?: Map<string, Node>;
  fail: Node | null;
  dictFail: Node | null;
  length: number;
};

const WORD = /[\p{L}\p{N}_-]/u;
const MAX_TRIE_TERM_LENGTH = 256;

/**
 * Common English nouns, directions, labels, and structural words that collide
 * with ordinary narration if boundary-matched inside prose when used verbatim
 * as a record ID. Alphabetic IDs outside this allowlist (of length >= 3) are
 * boundary-matched in free text so uncommon single-word IDs cannot leak.
 */
const COMMON_PLAIN_WORD_ID_ALLOWLIST = new Set<string>([
  "the",
  "and",
  "for",
  "with",
  "from",
  "one",
  "two",
  "three",
  "four",
  "five",
  "old",
  "new",
  "dark",
  "deep",
  "high",
  "low",
  "first",
  "second",
  "third",
  "last",
  "next",
  "other",
  "elsewhere",
  "unrelated",
  "unknown",
  "none",
  "null",
  "true",
  "false",
  "hidden",
  "visible",
  "public",
  "active",
  "open",
  "close",
  "start",
  "end",
  "entry",
  "exit",
  "north",
  "south",
  "east",
  "west",
  "left",
  "right",
  "place",
  "location",
  "scene",
  "encounter",
  "actor",
  "faction",
  "clue",
  "rumour",
  "rumor",
  "item",
  "secret",
  "ending",
  "hall",
  "room",
  "door",
  "town",
  "city",
  "village",
  "keep",
  "gate",
  "road",
  "path",
  "bridge",
  "tavern",
  "inn",
  "crypt",
  "vault",
  "camp",
  "cave",
  "forest",
  "woods",
  "river",
  "lake",
  "sea",
  "harbour",
  "harbor",
  "dock",
  "pier",
  "jetty",
  "quay",
  "mill",
  "yard",
  "cellar",
  "market",
  "square",
  "tower",
  "temple",
  "shrine",
  "church",
  "chapel",
  "castle",
  "manor",
  "house",
  "home",
  "shop",
  "store",
  "well",
  "bell",
  "hub",
  "guild",
  "watch",
  "guard",
  "guards",
  "soldier",
  "knight",
  "king",
  "queen",
  "lord",
  "lady",
  "duke",
  "baron",
  "prince",
  "princess",
  "mayor",
  "smith",
  "mage",
  "wizard",
  "witch",
  "priest",
  "monk",
  "cleric",
  "thief",
  "rogue",
  "spy",
  "scout",
  "guide",
  "merchant",
  "captain",
  "wolf",
  "rat",
  "dog",
  "hound",
  "horse",
  "crow",
  "raven",
  "bear",
  "dragon",
  "key",
  "ring",
  "blade",
  "sword",
  "dagger",
  "axe",
  "bow",
  "staff",
  "wand",
  "shield",
  "coin",
  "gold",
  "silver",
  "chest",
  "map",
  "note",
  "book",
  "ledger",
  "letter",
  "scroll",
  "tome",
  "test",
  "sample",
]);

/**
 * Skips short (< 3 char) or allowlisted common English plain-word IDs that
 * collide with ordinary prose, while boundary-matching structured/code IDs
 * ("s2", "42", "hidden-actor") as well as uncommon alphabetic IDs ("vornak",
 * "xylarion").
 */
export function isFreeTextMatchableId(id: string): boolean {
  if (id.length === 0) return false;
  if (!/^\p{L}+$/u.test(id)) return true;
  return (
    id.length >= 3 && !COMMON_PLAIN_WORD_ID_ALLOWLIST.has(id.toLowerCase())
  );
}

function createNode(fail: Node | null): Node {
  return { fail, dictFail: null, length: 0 };
}

function getChild(node: Node, char: string): Node | undefined {
  if (node.next !== undefined) return node.next.get(char);
  return node.c0 === char ? node.n0 : undefined;
}

function setChild(node: Node, char: string, child: Node): void {
  if (node.next !== undefined) {
    node.next.set(char, child);
    return;
  }
  if (node.c0 === undefined) {
    node.c0 = char;
    node.n0 = child;
    return;
  }
  const map = new Map<string, Node>();
  map.set(node.c0, node.n0!);
  map.set(char, child);
  node.c0 = undefined;
  node.n0 = undefined;
  node.next = map;
}

function* childEntries(node: Node): Iterable<[string, Node]> {
  if (node.next !== undefined) {
    yield* node.next;
  } else if (node.c0 !== undefined) {
    yield [node.c0, node.n0!];
  }
}

/** Builds a case-insensitive, boundary-aware matcher with bounded trie memory. */
export function createBoundaryMatcher(
  terms: Iterable<string>,
): (text: string) => boolean {
  const root = createNode(null);
  const longTerms: string[] = [];
  for (const rawTerm of terms) {
    const term = rawTerm.toLowerCase();
    if (!term) continue;
    if (term.length > MAX_TRIE_TERM_LENGTH) {
      longTerms.push(term);
    } else {
      addTerm(root, term);
    }
  }
  assignFailureLinks(root);
  return (rawText) => {
    const text = rawText.toLowerCase();
    if (hasBoundaryMatch(root, text)) return true;
    for (const term of longTerms) {
      if (hasSingleTermBoundaryMatch(text, term)) return true;
    }
    return false;
  };
}

/** Builds a case-insensitive Aho-Corasick substring matcher with bounded trie memory. */
export function createSubstringMatcher(
  terms: Iterable<string>,
): (text: string) => boolean {
  const root = createNode(null);
  const longTerms: string[] = [];
  let hasTerm = false;
  for (const rawTerm of terms) {
    const term = rawTerm.toLowerCase();
    if (!term) continue;
    hasTerm = true;
    if (term.length > MAX_TRIE_TERM_LENGTH) {
      longTerms.push(term);
    } else {
      addTerm(root, term);
    }
  }
  if (!hasTerm) return () => false;
  assignFailureLinks(root);
  return (rawText) => {
    const text = rawText.toLowerCase();
    if (hasSubstringMatch(root, text)) return true;
    for (const term of longTerms) {
      if (text.includes(term)) return true;
    }
    return false;
  };
}

function hasSubstringMatch(root: Node, text: string): boolean {
  if (root.c0 === undefined && root.next === undefined) return false;
  let node = root;
  for (const char of text) {
    while (node !== root && !getChild(node, char)) node = node.fail ?? root;
    node = getChild(node, char) ?? root;
    if (node.length > 0 || node.dictFail !== null) return true;
  }
  return false;
}

function addTerm(root: Node, term: string): void {
  let node = root;
  for (const char of term) {
    let next = getChild(node, char);
    if (!next) {
      next = createNode(root);
      setChild(node, char, next);
    }
    node = next;
  }
  node.length = term.length;
}

function assignFailureLinks(root: Node): void {
  const queue: Node[] = [];
  for (const [, child] of childEntries(root)) {
    child.fail = root;
    queue.push(child);
  }
  for (let index = 0; index < queue.length; index += 1) {
    const node = queue[index]!;
    for (const [char, child] of childEntries(node)) {
      let fallback = node.fail;
      while (fallback && !getChild(fallback, char)) fallback = fallback.fail;
      const fail = (fallback && getChild(fallback, char)) ?? root;
      child.fail = fail;
      child.dictFail = fail.length > 0 ? fail : fail.dictFail;
      queue.push(child);
    }
  }
}

function hasBoundaryMatch(root: Node, text: string): boolean {
  if (root.c0 === undefined && root.next === undefined) return false;
  let node = root;
  let index = 0;
  for (const char of text) {
    while (node !== root && !getChild(node, char)) node = node.fail ?? root;
    node = getChild(node, char) ?? root;
    if (hasBoundaryMatchAt(node, text, index + char.length)) return true;
    index += char.length;
  }
  return false;
}

function hasBoundaryMatchAt(node: Node, text: string, end: number): boolean {
  let current: Node | null = node.length > 0 ? node : node.dictFail;
  while (current !== null) {
    if (isBoundary(text, end - current.length - 1) && isBoundary(text, end)) {
      return true;
    }
    current = current.dictFail;
  }
  return false;
}

function hasSingleTermBoundaryMatch(text: string, term: string): boolean {
  if (term.length > text.length) return false;
  let from = 0;
  for (;;) {
    const start = text.indexOf(term, from);
    if (start === -1) return false;
    const end = start + term.length;
    if (isBoundary(text, start - 1) && isBoundary(text, end)) return true;
    from = start + 1;
  }
}

function isBoundary(text: string, index: number): boolean {
  if (index < 0 || index >= text.length) return true;
  const char = String.fromCodePoint(text.codePointAt(index)!);
  return !WORD.test(char);
}
