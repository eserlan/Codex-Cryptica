const NON_ASSERTED_CLAUSE_PREFIX =
  /^(?:no\b|not (?:a|an|the)\b|(?:a |an |the )?(?:rumou?rs?|rumou?red|legend|story|report|reportedly|supposedly|allegedly|statue|picture)\b)/i;

const NON_ASSERTED_CLAUSE_FRAME =
  /\b(?:rumou?rs?\s+(?:say|claim|suggest)|said to be|in disguise|pretends? to be|used to be)\b/i;

const THIRD_PARTY_SUBJECT_PREFIX =
  /^(?:his|her|their|its)\s+(?:brother|sister|father|mother|parent|sibling|uncle|aunt|cousin|friend|companion|ally|rival|enemy|mentor|master|apprentice|employer|boss|captain|lord|lady|king|queen|guard|herald)\s+(?:is|was|are|were|became|met|saw|fought|killed)\b/i;

const CLAUSE_SCOPE_SPLIT =
  /(?<![-\w])(?:not|never|without|no|neither|nor|might|could|would|formerly|rumou?red|supposedly|allegedly|beside|near|next to|behind|whom|whose|met|saw|spoke|talked|fought|killed|served|hired by|employed by|friend of|rival of)(?![-\w])/i;

/**
 * Extracts affirmative, subject-scoped spans from prose so negated/hypothetical
 * trailing spans ("A wizard without a beard") preserve the leading identity while
 * third-party mentions ("his brother is a wizard", "beside a wizard") are excluded.
 */
export function extractGuardedProseClauses(text?: string): string[] {
  if (!text) return [];
  const clauses = (text.match(/[^.!?;]+[.!?;]?/g) ?? [])
    .filter((part) => !part.trim().endsWith("?"))
    .map((part) => part.replace(/[.!;]$/, "").trim())
    .filter(Boolean);

  const kept: string[] = [];
  for (const clause of clauses) {
    if (NON_ASSERTED_CLAUSE_PREFIX.test(clause)) continue;
    if (NON_ASSERTED_CLAUSE_FRAME.test(clause)) continue;
    if (THIRD_PARTY_SUBJECT_PREFIX.test(clause)) continue;

    // Truncate at negated, hypothetical, or third-party interaction spans.
    const leading = clause.split(CLAUSE_SCOPE_SPLIT, 1)[0]?.trim();
    if (leading) kept.push(leading);
  }
  return kept;
}
