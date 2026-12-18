/**
 * Secrecy Sanitation, Player-Safe Projection & Artwork Matching for
 * Adventure Canvas Node Hydration (#6026).
 */

import {
  sanitizePublicGeneratorCues,
  selectIllustration,
  type ArtworkAliases,
  type ArtworkAsset,
} from "@codex/adventure-artwork-engine";
import { resolveEntitySilhouette } from "@codex/adventure-artwork-engine/silhouettes";
import type {
  AdventureEdgeType,
  AdventureHydrationKind,
  AdventureNode,
  AdventureNodeType,
} from "./adventure-graph-types";
import type {
  AdventureHydrationArtworkResult,
  AdventureHydrationNeighborContext,
  AdventureNodeHydrationContext,
  HydratedVaultEntityType,
} from "./adventure-node-hydration-types";

const GM_OPERATIONAL_LABELS = (
  "Knowledge\\s*&\\s*Secrets|Why\\s+they\\s+are\\s+dangerous|Author's\\s+Central\\s+Interpretation|" +
  "GM\\s+Operational\\s+Notes|GM\\s+Interpretation|GM\\s+Notes|GM\\s+Advice|GM\\s+Reference|" +
  "Scenario\\s+Hidden\\s*Truths?|Tie\\s+to\\s+Hidden\\s+Truth|Hidden\\s*Truths?|" +
  "Midpoint\\s*Turns?(?:\\s+Tie-?Ins?)?|Unlocks\\s*\\/\\s*Opens|Gated\\s*By|" +
  "Set-?Piece\\s*\\/\\s*Hazard|Climax\\s+Set-?Piece|Escalation(?:\\s+Beats)?|Escalates|" +
  "Secret\\s*&\\s*Leverage|Secret\\s+Leverage|Secret\\s+Weaknesses|Secrets?|" +
  "Leverage(?:\\s*&\\s*Price)?|Active\\s*Move|Tactical\\s+Notes|Tactics?|" +
  "Dilemmas?|Agendas?|Wants(?:\\s*\\/\\s*Drive)?|Graph\\s+Neighbou?rs|Hazards?|Drive|Opens|GM"
).split("|");

const GM_SECTION_ONLY_HEADINGS = (
  "GM|Adventure\\s+Hooks|Adventure\\s*&\\s*Encounter\\s+Hooks|Ground\\s+Truth(?:\\s+for\\s+the\\s+GM)?|" +
  "At\\s+the\\s+Table\\s+Reference|True\\s+Nature|Ultimate\\s+Goal|Fatal\\s+Flaw|The\\s+Villain's\\s+Plan|" +
  "Hidden\\s+Abilities\\s*&\\s*Surprises|True\\s+Origin\\s*&\\s*Hidden\\s+Ecology|Truth\\s+Behind\\s+Rumours|" +
  "Secret\\s+Motives\\s*&\\s*Hidden\\s+Society|Immediate\\s+Hook"
).split("|");

const GM_LABEL_ALT = GM_OPERATIONAL_LABELS.join("|");

const HEADING_LABEL_ALT = [
  ...GM_OPERATIONAL_LABELS.filter((label) => label !== "GM").map((label) =>
    label === "Drive" ? String.raw`Drive(?=\s*(?:$|\*\*|:|[—–-]))` : label,
  ),
  ...GM_SECTION_ONLY_HEADINGS,
].join("|");

// Matches Markdown headings (# .. ######) starting with any forbidden GM heading.
const FORBIDDEN_HEADING_LINE_PATTERN = new RegExp(
  String.raw`^\s*(#{1,6})\s+(?:\*\*\s*)?(?:${HEADING_LABEL_ALT})\b[^\n]*$`,
  "i",
);

// Matches unordered list (-/*/+) items, ordered list (1./1)) items, or explicit
// label lines (Label:, **Label**:, **Label:**, Label —) for GM-only labels.
const FORBIDDEN_LINE_START_PREFIX = String.raw`^\s*(?:>\s*)*(?:(?:[-*+]|\d+[.)])\s+)?`;
const FORBIDDEN_LINE_LABEL_BODY = String.raw`(?:\*\*(?:${GM_LABEL_ALT}):\*\*\s*.*|\*\*(?:${GM_LABEL_ALT})\*\*(?:\s*[:—–-].*|\s*$)|(?:${GM_LABEL_ALT})\s*(?::.*|[—–]\s*.*|-\s+.*))`;
const FORBIDDEN_LINE_PATTERN = new RegExp(
  `${FORBIDDEN_LINE_START_PREFIX}${FORBIDDEN_LINE_LABEL_BODY}$`,
  "i",
);

// Matches inline formatted GM labels even mid-paragraph (**, __, *, _, `...`).
const FORBIDDEN_INLINE_FORMATTED_LABEL_REGEX = new RegExp(
  [
    String.raw`\*\*\s*(?:${GM_LABEL_ALT})(?:\s*:\*\*|\*\*\s*[:—–-])`,
    String.raw`__\s*(?:${GM_LABEL_ALT})(?:\s*:__|__\s*[:—–-])`,
    String.raw`\*\s*(?:${GM_LABEL_ALT})(?:\s*:\*|\*\s*[:—–-])`,
    String.raw`_\s*(?:${GM_LABEL_ALT})(?:\s*:_|_\s*[:—–-])`,
    String.raw`\`\s*(?:${GM_LABEL_ALT})(?:\s*:\`|\`\s*[:—–-])`,
  ].join("|"),
  "i",
);

const FORBIDDEN_INLINE_HTML_LABEL_REGEX = new RegExp(
  String.raw`<(?:b|strong|em|i|code|span|mark)\b[^>]*>\s*(?:${GM_LABEL_ALT})\s*(?::\s*</(?:b|strong|em|i|code|span|mark)>|</(?:b|strong|em|i|code|span|mark)>\s*(?::|[—–]|-\s))`,
  "i",
);

const INLINE_HTML_WRAPPER_TAG_REGEX =
  /<\/?(?:b|strong|em|i|u|s|del|ins|code|mark|small|sub|sup|span|a)\b[^>]*>/gi;

const HTML_COMMENT_REGEX = /<!--([\s\S]*?)(?:-->|$)/g;
const STANDALONE_HTML_COMMENT_LINE_REGEX =
  /^[ \t]*<!--([\s\S]*?)(?:-->|$)[ \t]*$/gm;

const ADVENTURE_HOOKS_HEADING_PATTERN =
  /^\s*(#{1,6})\s+(?:\*\*\s*)?Adventure\s+(?:&\s+Encounter\s+)?Hooks\b[^\n]*$/i;

const FORBIDDEN_CONTENT_MARKERS = (
  "knowledge & secrets|why they are dangerous|wants / drive|escalation beats|" +
  "author's central interpretation|deliberate deception|fatal misunderstanding|" +
  "hiddentruth|hidden_truth|midpointturn|midpoint_turn|gatedby|gated_by|" +
  "climaxsetpiece|climax_set_piece|scenario hidden truth|midpoint turn tie-in|" +
  "gm operational notes|gm interpretation|ground truth for the gm|unlocks / opens"
).split("|");

const FORBIDDEN_CONTENT_LABEL_REGEX = new RegExp(
  [
    String.raw`(?:^|\n)\s*#{1,6}\s+(?:\*\*\s*)?(?:${HEADING_LABEL_ALT})\b`,
    String.raw`(?:^|\n)\s*(?:>\s*)*(?:(?:[-*+]|\d+[.)])\s+)?${FORBIDDEN_LINE_LABEL_BODY}`,
  ].join("|"),
  "im",
);

const COMMON_SHORT_STOPWORDS = new Set(
  "the and for are but not you all can her was one our out his has she two way who may its let use".split(
    " ",
  ),
);

const RESERVED_VISIBILITY_LABELS = new Set(
  "hidden revealed visible gm-only gm_only private secret draft report".split(
    " ",
  ),
);

const MIN_PUBLIC_CUES = 3;
const MAX_PUBLIC_CUES = 10;

const SAFE_FALLBACK_CUES_BY_NODE_TYPE: Record<
  AdventureNodeType,
  readonly string[]
> = {
  npc: ["character", "traveller", "portrait", "silhouette"],
  location: ["landmark", "setting", "architecture", "atmosphere"],
  threat: ["adversary", "menace", "encounter", "shadow"],
  clue: ["relic", "evidence", "artefact", "detail"],
  situation: ["scene", "opening", "setting", "moment"],
  outcome: ["aftermath", "resolution", "turning-point", "scene"],
};

const UNIVERSAL_SAFE_BACKUP_CUES = [
  "scene",
  "adventure",
  "setting",
  "detail",
  "story",
  "chronicle",
  "motif",
  "record",
] as const;

const HIDDEN_HYDRATION_KINDS: ReadonlySet<AdventureHydrationKind> = new Set([
  "villain",
  "creature",
  "item",
  "note",
]);

/**
 * Resolves whether an Adventure edge type itself is confidential (`requires` or `holds_clue`).
 */
export function isConfidentialAdventureEdge(
  relation: AdventureEdgeType,
): boolean {
  return relation === "requires" || relation === "holds_clue";
}

/**
 * Default player visibility for an Adventure node type (and optional kind override).
 */
export function resolveAdventureNodeDefaultVisibility(
  nodeType: AdventureNodeType,
  hydrationKindOverride?: AdventureHydrationKind,
): "visible" | "hidden" {
  if (nodeType === "situation") return "visible";
  if (nodeType === "outcome") return "hidden";
  if (hydrationKindOverride) {
    return HIDDEN_HYDRATION_KINDS.has(hydrationKindOverride)
      ? "hidden"
      : "visible";
  }
  return nodeType === "clue" || nodeType === "threat" ? "hidden" : "visible";
}

/**
 * Resolves a node's effective visibility (`horizon` sketches are treated as hidden).
 */
export function resolveAdventureNodeEffectiveVisibility(
  node: Pick<AdventureNode, "type"> & {
    data: Pick<
      AdventureNode["data"],
      "hydratedVisibility" | "detailState" | "hydrationKindOverride"
    >;
  },
): "visible" | "hidden" {
  if (node.data.detailState === "horizon") return "hidden";
  return (
    node.data.hydratedVisibility ??
    resolveAdventureNodeDefaultVisibility(
      node.type,
      node.data.hydrationKindOverride,
    )
  );
}

/**
 * Determines whether an incident neighbour is safe to expose in player-facing context.
 */
export function isNeighborPlayerVisible(
  neighbor: Pick<
    AdventureHydrationNeighborContext,
    "type" | "relation" | "detailState" | "visibility" | "playerVisible"
  >,
): boolean {
  if (typeof neighbor.playerVisible === "boolean") {
    return neighbor.playerVisible;
  }
  if (isConfidentialAdventureEdge(neighbor.relation)) return false;
  if (neighbor.detailState === "horizon") return false;
  const visibility =
    neighbor.visibility ?? resolveAdventureNodeDefaultVisibility(neighbor.type);
  return visibility === "visible";
}

/**
 * Shared player-visible graph projection splitting incident neighbours into public vs. hidden sets.
 */
export function partitionAdventureNeighborsByPlayerVisibility(
  neighbors: readonly AdventureHydrationNeighborContext[],
): {
  publicNeighbors: AdventureHydrationNeighborContext[];
  hiddenNeighbors: AdventureHydrationNeighborContext[];
} {
  const publicNeighbors: AdventureHydrationNeighborContext[] = [];
  const hiddenNeighbors: AdventureHydrationNeighborContext[] = [];
  for (const neighbor of neighbors) {
    if (isNeighborPlayerVisible(neighbor)) {
      publicNeighbors.push(neighbor);
    } else {
      hiddenNeighbors.push(neighbor);
    }
  }
  return { publicNeighbors, hiddenNeighbors };
}

/**
 * Removes reserved visibility/secrecy control labels (e.g. `hidden`,
 * `gm-only`, `revealed`) from hydrated player-facing entity labels.
 */
export function sanitizeHydratedLabels(labels: readonly string[]): string[] {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of labels) {
    const trimmed = raw.trim();
    const lower = trimmed.toLowerCase();
    if (!trimmed || RESERVED_VISIBILITY_LABELS.has(lower) || seen.has(lower)) {
      continue;
    }
    seen.add(lower);
    cleaned.push(trimmed);
  }
  return cleaned;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesWholeTerm(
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

const DECEPTION_SENTENCE_PATTERN =
  /[^.\n]*(?:author's central interpretation|deliberate deception|fatal misunderstanding|flawed premise|objective truth)[^.\n]*\.?/gi;

const NAMED_HTML_ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function decodeCodePoint(raw: string, radix: number, fallback: string): string {
  const codePoint = Number.parseInt(raw, radix);
  return codePoint > 0 && codePoint <= 0x10ffff
    ? String.fromCodePoint(codePoint)
    : fallback;
}

function decodeHtmlEntities(text: string): string {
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

function stripAndCollectHtmlComments(text: string): {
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

function unwrapHtmlCommentsForScan(text: string): string {
  return text.replace(HTML_COMMENT_REGEX, (_match, inner: string) =>
    inner.trim() ? ` ${inner} ` : " ",
  );
}

function extractHiddenAttributeAndUrlText(decoded: string): string {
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
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/!?\[([^\]]*)\]\[[^\]]*\]/g, "$1")
    .replace(/\*\*|__|~~|==|`/g, "")
    .replace(/(^|[^\s])\*|\*([^\s]|$)/g, "$1$2")
    .replace(/(^|[^a-z0-9])_+/gi, "$1")
    .replace(/_+(?=[^a-z0-9]|$)/gi, "");
}

function stripMarkdownAndHtml(text: string): string {
  const decoded = decodeHtmlEntities(text);
  const htmlNormalized = stripHtmlWrappers(decoded);
  return stripMarkdownInlineSyntax(htmlNormalized);
}

function normalizeTextForComparison(text: string): string {
  return stripMarkdownAndHtml(text)
    .replace(/^\s*(?:>\s*)+/gm, "")
    .replace(/[.,;:!?]+(?=\s|$)/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function appendUniqueLoreBlock(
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

function stripMarkdownSectionsByLinePattern(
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

function leadingWhitespaceCount(line: string): number {
  const match = /^\s*/.exec(line);
  return match ? match[0].length : 0;
}

function isForbiddenOperationalLine(line: string): boolean {
  if (FORBIDDEN_LINE_PATTERN.test(line)) return true;
  const plainLine = stripMarkdownAndHtml(line);
  return plainLine
    .split("\n")
    .some((part) => FORBIDDEN_LINE_PATTERN.test(part.trim()));
}

/**
 * Removes forbidden GM-only operational lines (`Knowledge & Secrets`, `Secret`,
 * `Leverage`, `Hidden Truth`, `Midpoint Turn`, `Dilemma`, `Agenda`, `Tactic`,
 * etc.) across unordered lists, ordered lists, and explicit label lines,
 * relocating them into `lore`.
 */
export function stripForbiddenNpcTableCardSecrets(
  content: string,
  lore: string,
): { content: string; lore: string } {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const kept: string[] = [];
  const relocated: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!isForbiddenOperationalLine(line)) {
      kept.push(line);
      continue;
    }

    const baseIndent = leadingWhitespaceCount(line);
    const block: string[] = [line.trim()];
    while (i + 1 < lines.length) {
      const next = lines[i + 1]!;
      if (
        !next.trim() ||
        /^\s*#{1,6}\s+/.test(next) ||
        leadingWhitespaceCount(next) <= baseIndent
      ) {
        break;
      }
      block.push(next.trimEnd());
      i++;
    }
    relocated.push(block.join("\n").trim());
  }

  const cleanedContent = kept
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return {
    content: cleanedContent,
    lore: appendUniqueLoreBlock(
      lore,
      "### Relocated GM Operational Notes",
      relocated,
    ),
  };
}

/**
 * Strips author-deception meta commentary and GM `Adventure Hooks` from
 * `public-tome` / handout outputs so player-facing clue `content` contains
 * only inspectable physical details and in-world text.
 */
export function splitTomeToPlayerHandout(
  content: string,
  lore: string,
  nodeContext?: { opens?: string; hiddenTruth?: string },
): { content: string; lore: string } {
  const relocated: string[] = [];
  let working = content.replace(DECEPTION_SENTENCE_PATTERN, (sentence) => {
    const trimmed = sentence.trim();
    if (trimmed) relocated.push(`- **GM Interpretation**: ${trimmed}`);
    return "";
  });

  const hooksSplit = stripMarkdownSectionsByLinePattern(
    working,
    ADVENTURE_HOOKS_HEADING_PATTERN,
  );
  working = hooksSplit.cleaned;
  relocated.push(...hooksSplit.relocated);

  if (nodeContext?.opens && !lore.includes(nodeContext.opens)) {
    relocated.push(`- **Unlocks / Opens**: ${nodeContext.opens}`);
  }
  if (nodeContext?.hiddenTruth && !lore.includes(nodeContext.hiddenTruth)) {
    relocated.push(`- **Tie to Hidden Truth**: ${nodeContext.hiddenTruth}`);
  }

  return {
    content: working.replace(/\n{3,}/g, "\n\n").trim(),
    lore: appendUniqueLoreBlock(lore, "### GM Clue Interpretation", relocated),
  };
}

/**
 * General secrecy pass across all hydrated entity drafts: strips any GM-only
 * headings (`#`..`######`, e.g. `Why they are dangerous`, `Leverage`,
 * `Hidden Truth`, `Tactical Notes`) and GM operational bullets/lists/explicit
 * label lines from `content` and relocates them into `lore`.
 */
export function sanitizeHydratedContentAndLore(
  content: string,
  lore: string,
  options?: { opens?: string; hiddenTruth?: string },
): { content: string; lore: string } {
  const normalizedContent = content.replace(/\r\n/g, "\n");
  const normalizedLore = lore.replace(/\r\n/g, "\n");
  const commentPass = stripAndCollectHtmlComments(normalizedContent);
  const headingPass = stripMarkdownSectionsByLinePattern(
    commentPass.cleaned,
    FORBIDDEN_HEADING_LINE_PATTERN,
  );
  const bulletPass = stripForbiddenNpcTableCardSecrets(
    headingPass.cleaned,
    normalizedLore,
  );

  let nextLore = appendUniqueLoreBlock(
    bulletPass.lore,
    "### Relocated GM Operational Notes",
    commentPass.relocated,
  );
  for (const section of headingPass.relocated) {
    if (!nextLore.includes(section)) {
      nextLore = nextLore ? `${nextLore}\n\n${section}` : section;
    }
  }

  return splitTomeToPlayerHandout(bulletPass.content, nextLore, options);
}

function isShortOrExemptSeedTerm(
  normalized: string,
  publicNodeSeedText: string,
  allowAnyLengthSeedExemption: boolean,
): boolean {
  if (normalized.length < 8 && COMMON_SHORT_STOPWORDS.has(normalized)) {
    return true;
  }
  if (!allowAnyLengthSeedExemption && normalized.length >= 8) {
    return false;
  }
  return matchesWholeTerm(publicNodeSeedText, normalized);
}

/**
 * Collects sensitive GM-only phrases from the node and locked scenario truth.
 * Excludes short generic words, the node's own public title, and hidden-edge
 * neighbour titles that already appear verbatim in the node's own public seed
 * prose (such as a Clue's `(found at <Location>, ...)`).
 */
export function collectSensitiveTerms(
  node: AdventureNode,
  scenario?: {
    hiddenTruth?: string;
    midpointTurn?: string;
    hiddenNeighborTitles?: readonly string[];
  },
): string[] {
  const publicTitle = normalizeTextForComparison(node.data.title ?? "");
  const publicNodeSeedText = normalizeTextForComparison(
    [
      node.data.title,
      node.data.role,
      node.data.description,
      node.data.summary,
      node.data.coldOpen,
    ]
      .filter(Boolean)
      .join(" "),
  );
  const explicitGmCandidates = [
    node.data.secret,
    node.data.leverage,
    node.data.dilemma,
    node.data.agenda,
    node.data.wants,
    node.data.tactic,
    node.data.hazard,
    node.data.gatedBy,
    node.data.climaxSetPiece,
    node.data.hiddenTruth,
    node.data.midpointTurn,
    ...(node.data.escalationBeats ?? []),
    node.data.horizon?.hook,
    node.data.horizon?.stakes,
    node.data.horizon?.gate,
    node.data.horizon?.factionOwner,
    scenario?.hiddenTruth,
    scenario?.midpointTurn,
  ];

  const seen = new Set<string>();
  const terms: string[] = [];

  const pushCandidate = (
    raw: unknown,
    allowAnyLengthSeedExemption: boolean,
  ) => {
    if (typeof raw !== "string") return;
    const normalized = normalizeTextForComparison(raw);
    if (normalized.length < 2 || normalized === publicTitle) return;
    if (
      isShortOrExemptSeedTerm(
        normalized,
        publicNodeSeedText,
        allowAnyLengthSeedExemption,
      )
    ) {
      return;
    }
    if (seen.has(normalized)) return;
    seen.add(normalized);
    terms.push(raw.trim());
  };

  for (const raw of explicitGmCandidates) {
    pushCandidate(raw, false);
  }
  for (const raw of scenario?.hiddenNeighborTitles ?? []) {
    pushCandidate(raw, true);
  }

  return terms;
}

function hasForbiddenContentLabel(content: string): boolean {
  const decoded = decodeHtmlEntities(content);
  if (
    FORBIDDEN_CONTENT_LABEL_REGEX.test(content) ||
    FORBIDDEN_CONTENT_LABEL_REGEX.test(stripMarkdownAndHtml(content))
  ) {
    return true;
  }
  const withoutInlineTags = decoded.replace(INLINE_HTML_WRAPPER_TAG_REGEX, "");
  return (
    FORBIDDEN_INLINE_FORMATTED_LABEL_REGEX.test(withoutInlineTags) ||
    FORBIDDEN_INLINE_HTML_LABEL_REGEX.test(decoded)
  );
}

function isNormalizedTermLeaked(
  normalizedViews: readonly string[],
  normalizedTerm: string,
): boolean {
  return normalizedViews.some((view) =>
    normalizedTerm.length >= 8
      ? view.includes(normalizedTerm)
      : matchesWholeTerm(view, normalizedTerm),
  );
}

/**
 * Returns a list of leak findings if `content` contains GM-only markers,
 * unstripped HTML comments, hidden attributes/links, or verbatim sensitive terms.
 */
export function findPlayerContentLeaks(
  content: string,
  context: Pick<AdventureNodeHydrationContext, "sensitiveTerms">,
): string[] {
  const leaks: string[] = [];
  if (HTML_COMMENT_REGEX.test(content)) {
    HTML_COMMENT_REGEX.lastIndex = 0;
    leaks.push("HTML comment in player content");
  }

  const decoded = decodeHtmlEntities(content);
  const rawViews = [
    content,
    unwrapHtmlCommentsForScan(content),
    extractHiddenAttributeAndUrlText(decoded),
  ].filter((view) => view.trim().length > 0);
  const normalizedViews = rawViews.map(normalizeTextForComparison);

  for (const marker of FORBIDDEN_CONTENT_MARKERS) {
    if (normalizedViews.some((view) => view.includes(marker))) {
      leaks.push(`Forbidden player-content marker: "${marker}"`);
    }
  }

  if (rawViews.some(hasForbiddenContentLabel)) {
    leaks.push(
      "Forbidden GM operational heading or bullet label in player content",
    );
  }

  for (const term of context.sensitiveTerms) {
    const normalizedTerm = normalizeTextForComparison(term);
    if (!normalizedTerm) continue;
    if (isNormalizedTermLeaked(normalizedViews, normalizedTerm)) {
      leaks.push(`Leaked GM-only field content: "${term.slice(0, 48)}"`);
    }
  }

  return leaks;
}

/**
 * Throws if `content` contains any GM-only marker or sensitive term.
 */
export function assertPlayerContentLeakFree(
  content: string,
  context: Pick<AdventureNodeHydrationContext, "sensitiveTerms">,
): void {
  const leaks = findPlayerContentLeaks(content, context);
  if (leaks.length > 0) {
    throw new Error(`Player content leak detected: ${leaks[0]}`);
  }
}

const CUE_STOPWORDS = new Set(
  (
    "the and for are but not you all can her was one our out his has she two way who may its let use " +
    "with from into that this under over above below near inside within without through across " +
    "against between among behind around during before after until while where when which whose what " +
    "they them their there these those have been will would could should only even still also very " +
    "more most some such each every many much"
  ).split(" "),
);

export interface CueContextFilterInput {
  genre?: string;
  themeId?: string;
  hiddenTruth?: string;
  midpointTurn?: string;
  sensitiveTerms?: readonly string[];
  neighbors?: AdventureNodeHydrationContext["neighbors"];
}

interface CueSecrecyFilter {
  sensitiveTerms: readonly string[];
  secretPhrases: readonly string[];
  nonPublicSecretTokens: ReadonlySet<string>;
}

function extractCueTokens(text: string): string[] {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3 && !CUE_STOPWORDS.has(token));
}

function collectPublicSeedTokens(
  node: AdventureNode,
  gmContext?: CueContextFilterInput,
): Set<string> {
  const fields = [
    node.data.title,
    node.data.role,
    node.data.description,
    node.data.summary,
    node.data.coldOpen,
    gmContext?.genre,
    gmContext?.themeId,
    node.type,
  ].filter((value): value is string => typeof value === "string");
  return new Set(fields.flatMap(extractCueTokens));
}

export function collectHiddenNeighborTitles(
  neighbors: readonly AdventureHydrationNeighborContext[],
): string[] {
  const { publicNeighbors, hiddenNeighbors } =
    partitionAdventureNeighborsByPlayerVisibility(neighbors);
  const publicTitleSet = new Set(
    publicNeighbors.map((n) => n.title.trim().toLowerCase()),
  );
  return hiddenNeighbors
    .map((n) => n.title)
    .filter((title) => !publicTitleSet.has(title.trim().toLowerCase()));
}

function collectCueSensitiveTerms(
  node: AdventureNode,
  gmContext?: CueContextFilterInput,
): string[] {
  const hiddenNeighborTitles = collectHiddenNeighborTitles(
    gmContext?.neighbors ?? [],
  );
  return [
    ...new Set([
      ...collectSensitiveTerms(node, {
        hiddenTruth: gmContext?.hiddenTruth,
        midpointTurn: gmContext?.midpointTurn,
        hiddenNeighborTitles,
      }),
      ...(gmContext?.sensitiveTerms ?? []),
    ]),
  ];
}

function buildCueSecrecyFilter(
  node: AdventureNode,
  gmContext?: CueContextFilterInput,
): CueSecrecyFilter {
  const publicSeedTokens = collectPublicSeedTokens(node, gmContext);
  const sensitiveTerms = collectCueSensitiveTerms(node, gmContext);
  const secretPhrases = sensitiveTerms
    .map(normalizeTextForComparison)
    .filter((phrase) => phrase.length >= 3);
  const nonPublicSecretTokens = new Set(
    sensitiveTerms
      .flatMap(extractCueTokens)
      .filter((token) => !publicSeedTokens.has(token)),
  );
  return { sensitiveTerms, secretPhrases, nonPublicSecretTokens };
}

function isCueSecretLeak(cue: string, filter: CueSecrecyFilter): boolean {
  const spacedCue = normalizeTextForComparison(cue.replace(/[-_]+/g, " "));
  if (!spacedCue) return false;
  const tokens = extractCueTokens(spacedCue);
  if (tokens.some((token) => filter.nonPublicSecretTokens.has(token))) {
    return true;
  }
  if (
    tokens.length >= 2 &&
    filter.secretPhrases.some((phrase) => matchesWholeTerm(phrase, spacedCue))
  ) {
    return true;
  }
  return filter.secretPhrases.some(
    (phrase) => phrase.length >= 3 && matchesWholeTerm(spacedCue, phrase),
  );
}

/**
 * Throws if AI-returned `publicCues` include GM-only secrets or component tokens
 * of non-public GM truth.
 */
export function assertPlayerCuesLeakFree(
  cues: readonly string[] | undefined,
  context: AdventureNodeHydrationContext,
): void {
  if (!cues || cues.length === 0) return;
  const filter = buildCueSecrecyFilter(context.node, context);
  for (const cue of cues) {
    assertPlayerContentLeakFree(cue, context);
    if (isCueSecretLeak(cue, filter)) {
      throw new Error(
        `Player content leak detected: GM-derived visual cue "${cue.slice(0, 32)}"`,
      );
    }
  }
}

function enforceVisualCueBounds(
  filteredCues: readonly string[],
  nodeType: AdventureNodeType,
  filter: CueSecrecyFilter,
): string[] {
  const bounded: string[] = [];
  const seen = new Set<string>();
  const tryPush = (cue: string) => {
    if (bounded.length >= MAX_PUBLIC_CUES || seen.has(cue)) return;
    if (
      isCueSecretLeak(cue, filter) ||
      findPlayerContentLeaks(cue, { sensitiveTerms: filter.sensitiveTerms })
        .length > 0
    ) {
      return;
    }
    seen.add(cue);
    bounded.push(cue);
  };

  for (const cue of filteredCues) {
    tryPush(cue);
  }
  if (bounded.length >= MIN_PUBLIC_CUES) {
    return bounded;
  }

  for (const candidate of [
    ...SAFE_FALLBACK_CUES_BY_NODE_TYPE[nodeType],
    ...UNIVERSAL_SAFE_BACKUP_CUES,
  ]) {
    if (bounded.length >= MIN_PUBLIC_CUES) break;
    tryPush(candidate);
  }
  return bounded;
}

/**
 * Extracts strictly player-visible visual cues (3-10 bounded) from an
 * AdventureNode and genre, filtering against full scenario/node secret context
 * before artwork selection.
 */
export function extractPlayerVisibleVisualCues(
  node: AdventureNode,
  genre: string,
  themeId?: string,
  extraCues: readonly string[] = [],
  gmContext?: CueContextFilterInput,
): string[] {
  const subjectType: "npc" | "monster" | "location" =
    node.type === "location"
      ? "location"
      : node.type === "threat"
        ? "monster"
        : "npc";

  const filter = buildCueSecrecyFilter(node, {
    ...gmContext,
    genre,
    themeId,
  });
  const publicWordTokens = [
    node.data.role,
    node.data.description,
    node.data.summary,
  ]
    .filter((value): value is string => typeof value === "string")
    .flatMap(extractCueTokens)
    .filter((word) => word.length <= 28);
  const safeExtraCues = [...extraCues, ...publicWordTokens].filter((cue) => {
    const norm = normalizeTextForComparison(cue);
    return norm.length > 0 && !isCueSecretLeak(cue, filter);
  });

  const cues = sanitizePublicGeneratorCues({
    type: subjectType,
    curatedFields: [genre, themeId, node.type],
    visualCues: safeExtraCues,
    title: node.data.title,
    generatedText: [node.data.summary, node.data.description],
    allowSpaceToKebab: true,
    limit: MAX_PUBLIC_CUES,
  });

  return enforceVisualCueBounds(cues, node.type, filter);
}

function artworkSubjectTypeForHydrationKind(
  hydrationKind: AdventureHydrationKind,
): "npc" | "creature" | "location" | null {
  switch (hydrationKind) {
    case "character":
    case "villain":
      return "npc";
    case "creature":
      return "creature";
    case "location":
      return "location";
    case "faction":
    case "item":
    case "note":
      return null;
  }
}

/**
 * Resolves R2 catalogue `illustrationId` (for supported subject types when
 * `assets` are provided) and deterministic `silhouette` using strictly
 * player-visible cues and sanitized `content` (never `lore` or `secret`).
 */
export function resolveAdventureNodeArtwork(input: {
  hydrationKind: AdventureHydrationKind;
  entityType: HydratedVaultEntityType;
  entityKind?: string;
  title: string;
  labels: readonly string[];
  content: string;
  publicCues: readonly string[];
  genre: string;
  themeId?: string;
  assets?: readonly ArtworkAsset[];
  aliases?: ArtworkAliases;
}): AdventureHydrationArtworkResult {
  const artworkType = artworkSubjectTypeForHydrationKind(input.hydrationKind);
  const theme = input.themeId?.trim() || input.genre;
  let illustrationId: string | undefined;

  if (artworkType && input.assets && input.assets.length > 0) {
    const match = selectIllustration(
      input.assets,
      {
        type: artworkType,
        title: input.title,
        seed: input.title,
        labels: input.labels,
        cues: input.publicCues,
      },
      theme,
      input.aliases,
    );
    illustrationId = match?.id;
  }

  const silhouette = resolveEntitySilhouette(
    {
      type: input.entityType,
      kind: input.entityKind,
      title: input.title,
      labels: input.labels,
      content: input.content,
    },
    { worldTheme: theme },
  ).id;

  return {
    ...(illustrationId ? { illustrationId } : {}),
    silhouette,
    publicCues: [...input.publicCues],
  };
}
