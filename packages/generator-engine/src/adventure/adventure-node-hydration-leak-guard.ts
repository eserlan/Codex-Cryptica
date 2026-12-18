/**
 * Player-Content Secrecy Guard & Sensitive Term Collector for Adventure
 * Canvas Node Hydration (#6026).
 */

import type { AdventureNode } from "./adventure-graph-types";
import { decodeHtmlEntities } from "./adventure-node-hydration-html";
import {
  FORBIDDEN_CONTENT_LABEL_REGEX,
  FORBIDDEN_INLINE_FORMATTED_LABEL_REGEX,
  FORBIDDEN_INLINE_HTML_LABEL_REGEX,
} from "./adventure-node-hydration-secrecy";
import {
  HTML_COMMENT_REGEX,
  extractHiddenAttributeAndUrlText,
  matchesWholeTerm,
  normalizeTextForComparison,
  stripMarkdownAndHtml,
  unwrapHtmlCommentsForScan,
} from "./adventure-node-hydration-text";
import type { AdventureNodeHydrationContext } from "./adventure-node-hydration-types";
import { collectHiddenNeighborTitles } from "./adventure-node-hydration-visibility";

const INLINE_HTML_WRAPPER_TAG_REGEX =
  /<\/?(?:b|strong|em|i|u|s|del|ins|code|mark|small|sub|sup|span|a)\b[^>]*>/gi;

const FORBIDDEN_CONTENT_MARKERS = (
  "knowledge & secrets|why they are dangerous|wants / drive|escalation beats|" +
  "author's central interpretation|deliberate deception|fatal misunderstanding|" +
  "hiddentruth|hidden_truth|midpointturn|midpoint_turn|gatedby|gated_by|" +
  "climaxsetpiece|climax_set_piece|scenario hidden truth|midpoint turn tie-in|" +
  "gm operational notes|gm interpretation|ground truth for the gm|unlocks / opens"
).split("|");

const COMMON_SHORT_STOPWORDS = new Set(
  "the and for are but not you all can her was one our out his has she two way who may its let use".split(
    " ",
  ),
);

export type SecrecyCheckContext = Pick<
  AdventureNodeHydrationContext,
  "sensitiveTerms"
> &
  Partial<
    Pick<
      AdventureNodeHydrationContext,
      "node" | "neighbors" | "hiddenTruth" | "midpointTurn"
    >
  >;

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

  for (const raw of explicitGmCandidates) pushCandidate(raw, false);
  for (const raw of scenario?.hiddenNeighborTitles ?? []) {
    pushCandidate(raw, true);
  }
  return terms;
}

/**
 * Derives an authoritative list of sensitive terms from the node, validated
 * non-public neighbours, scenario secrets, and any caller-supplied terms.
 */
export function resolveEffectiveSensitiveTerms(
  context: SecrecyCheckContext,
): string[] {
  if (!context.node) return [...context.sensitiveTerms];
  const hiddenNeighborTitles = collectHiddenNeighborTitles(
    context.neighbors ?? [],
  );
  return [
    ...new Set([
      ...collectSensitiveTerms(context.node, {
        hiddenTruth: context.hiddenTruth,
        midpointTurn: context.midpointTurn,
        hiddenNeighborTitles,
      }),
      ...context.sensitiveTerms,
    ]),
  ];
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
  context: SecrecyCheckContext,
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

  for (const term of resolveEffectiveSensitiveTerms(context)) {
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
  context: SecrecyCheckContext,
): void {
  const leaks = findPlayerContentLeaks(content, context);
  if (leaks.length > 0) {
    throw new Error(`Player content leak detected: ${leaks[0]}`);
  }
}
