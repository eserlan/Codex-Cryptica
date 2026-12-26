/**
 * GM Secret Extraction & Sanitation for Adventure Canvas Node Hydration (#6026).
 */

import { sanitizeHtmlInMarkdown } from "./adventure-node-hydration-html";
import {
  appendUniqueLoreBlock,
  leadingWhitespaceCount,
  stripAndCollectHtmlComments,
  stripMarkdownAndHtml,
  stripMarkdownSectionsByLinePattern,
} from "./adventure-node-hydration-text";

const GM_OPERATIONAL_LABELS = (
  "Knowledge\\s*&\\s*Secrets|Why\\s+they\\s+are\\s+dangerous|Author's\\s+Central\\s+Interpretation|" +
  "GM\\s+Operational\\s+Notes|GM\\s+Interpretation|GM\\s+Briefing|GM\\s+Notes?|GM\\s+Advice|GM\\s+Reference|" +
  "Scenario\\s+Hidden\\s*Truths?|Tie\\s+to\\s+Hidden\\s+Truth|Hidden\\s*Truths?|" +
  "Villain\\s+Motive|" +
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

const FORBIDDEN_HEADING_LINE_PATTERN = new RegExp(
  String.raw`^\s*(#{1,6})\s+(?:\*\*\s*)?(?:${HEADING_LABEL_ALT})\b[^\n]*$`,
  "i",
);

const FORBIDDEN_LINE_START_PREFIX = String.raw`^\s*(?:>\s*)*(?:(?:[-*+]|\d+[.)])\s+)?`;
const FORBIDDEN_LINE_LABEL_BODY = String.raw`(?:\*\*(?:${GM_LABEL_ALT}):\*\*\s*.*|\*\*(?:${GM_LABEL_ALT})\*\*(?:\s*[:—–-].*|\s*$)|(?:${GM_LABEL_ALT})\s*(?::.*|[—–]\s*.*|-\s+.*))`;
const FORBIDDEN_LINE_PATTERN = new RegExp(
  `${FORBIDDEN_LINE_START_PREFIX}${FORBIDDEN_LINE_LABEL_BODY}$`,
  "i",
);

export const FORBIDDEN_INLINE_FORMATTED_LABEL_REGEX = new RegExp(
  [
    String.raw`\*\*\s*(?:${GM_LABEL_ALT})(?:\s*:\*\*|\*\*\s*[:—–-])`,
    String.raw`__\s*(?:${GM_LABEL_ALT})(?:\s*:__|__\s*[:—–-])`,
    String.raw`\*\s*(?:${GM_LABEL_ALT})(?:\s*:\*|\*\s*[:—–-])`,
    String.raw`_\s*(?:${GM_LABEL_ALT})(?:\s*:_|_\s*[:—–-])`,
    String.raw`\`\s*(?:${GM_LABEL_ALT})(?:\s*:\`|\`\s*[:—–-])`,
  ].join("|"),
  "i",
);

export const FORBIDDEN_INLINE_HTML_LABEL_REGEX = new RegExp(
  String.raw`<(?:b|strong|em|i|code|span|mark)\b[^>]*>\s*(?:${GM_LABEL_ALT})\s*(?::\s*</(?:b|strong|em|i|code|span|mark)>|</(?:b|strong|em|i|code|span|mark)>\s*(?::|[—–]|-\s))`,
  "i",
);

export const FORBIDDEN_CONTENT_LABEL_REGEX = new RegExp(
  [
    String.raw`(?:^|\n)\s*#{1,6}\s+(?:\*\*\s*)?(?:${HEADING_LABEL_ALT})\b`,
    String.raw`(?:^|\n)\s*(?:>\s*)*(?:(?:[-*+]|\d+[.)])\s+)?${FORBIDDEN_LINE_LABEL_BODY}`,
  ].join("|"),
  "im",
);

const ADVENTURE_HOOKS_HEADING_PATTERN =
  /^\s*(#{1,6})\s+(?:\*\*\s*)?Adventure\s+(?:&\s+Encounter\s+)?Hooks\b[^\n]*$/i;

const DECEPTION_SENTENCE_PATTERN =
  /[^.\n]*(?:author's central interpretation|deliberate deception|fatal misunderstanding|flawed premise|objective truth)[^.\n]*\.?/gi;

function isForbiddenOperationalLine(line: string): boolean {
  if (FORBIDDEN_LINE_PATTERN.test(line)) return true;
  const plainLine = stripMarkdownAndHtml(line);
  return plainLine
    .split("\n")
    .some((part) => FORBIDDEN_LINE_PATTERN.test(part.trim()));
}

/** A line split into its blockquote depth and the text inside the quote. */
function quoteShape(line: string): { depth: number; body: string } {
  const quote = /^\s*(?:>[ \t]?)+/.exec(line);
  if (!quote) return { depth: 0, body: line };
  return {
    depth: (quote[0].match(/>/g) ?? []).length,
    body: line.slice(quote[0].length),
  };
}

/** A line that starts its own Markdown block, or its own `Label:` line. */
const NEW_BLOCK_START =
  /^\s*(?:[-*+]\s|\d+[.)]\s|#{1,6}\s|`{3}|~{3}|\||(?:[-*_]\s*){3,}$|(?:\*\*|__)?[\p{Lu}][^:\n]{0,40}?(?:\*\*|__)?\s*:)/u;

/**
 * Whether `next` belongs to the marked secret's block (#6055): a nested line,
 * or a lazy continuation of the same paragraph, list item or quote.
 */
function continuesSecretBlock(secretLine: string, next: string): boolean {
  if (!next.trim()) return false;
  const secret = quoteShape(secretLine);
  const shape = quoteShape(next);
  if (!shape.body.trim()) return false;
  // CommonMark permits paragraph continuation lines inside a blockquote to
  // omit their `>` marker. Keep those lines with the secret until a blank line
  // or a new block ends the quote paragraph.
  const lazyQuoteContinuation = secret.depth > 0 && shape.depth === 0;
  if (shape.depth !== secret.depth && !lazyQuoteContinuation) return false;
  if (/^\s*#{1,6}\s/.test(shape.body)) return false;
  if (
    leadingWhitespaceCount(shape.body) > leadingWhitespaceCount(secret.body)
  ) {
    return true;
  }
  return !NEW_BLOCK_START.test(shape.body);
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

    const block: string[] = [line.trim()];
    while (i + 1 < lines.length && continuesSecretBlock(line, lines[i + 1]!)) {
      block.push(lines[i + 1]!.trimEnd());
      i++;
    }
    relocated.push(block.join("\n").trim());
  }

  return {
    content: kept
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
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
 * General secrecy pass returning sanitized `content`, relocated `lore`, and
 * any stripped HTML attribute values so callers can reject attribute smuggling.
 */
export function sanitizeHydratedContentAndLoreWithMeta(
  content: string,
  lore: string,
  options?: { opens?: string; hiddenTruth?: string },
): { content: string; lore: string; strippedAttributeValues: string[] } {
  const commentPass = stripAndCollectHtmlComments(
    content.replace(/\r\n/g, "\n"),
  );
  const headingPass = stripMarkdownSectionsByLinePattern(
    commentPass.cleaned,
    FORBIDDEN_HEADING_LINE_PATTERN,
  );
  const bulletPass = stripForbiddenNpcTableCardSecrets(
    headingPass.cleaned,
    lore.replace(/\r\n/g, "\n"),
  );
  const htmlPass = sanitizeHtmlInMarkdown(bulletPass.content);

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

  const handedOut = splitTomeToPlayerHandout(
    htmlPass.cleaned,
    nextLore,
    options,
  );
  return {
    ...handedOut,
    strippedAttributeValues: htmlPass.strippedAttributeValues,
  };
}

/**
 * General secrecy pass across all hydrated entity drafts: strips HTML comments,
 * disallowed raw HTML tags and attributes, GM-only headings (`#`..`######`),
 * and GM operational bullets/lists/explicit label lines from `content`,
 * relocating secret sections into `lore`.
 */
export function sanitizeHydratedContentAndLore(
  content: string,
  lore: string,
  options?: { opens?: string; hiddenTruth?: string },
): { content: string; lore: string } {
  const { content: safeContent, lore: safeLore } =
    sanitizeHydratedContentAndLoreWithMeta(content, lore, options);
  return { content: safeContent, lore: safeLore };
}
