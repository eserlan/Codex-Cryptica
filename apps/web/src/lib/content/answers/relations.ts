import { compareAscii } from "./discover-shared";

/**
 * Computes symmetric `relatedAnswers` lists from authored cross-links.
 *
 * Authored slugs stay first in their authored order (preserving invalid or
 * self-referential slugs on the source so tests and mesh checks still catch
 * typos), followed by any missing inbound links sorted ASCII by slug.
 */
export function symmetrizeRelatedMap(
  authoredRelated: Record<string, readonly string[]>,
): Record<string, string[]> {
  const knownSlugs = new Set(Object.keys(authoredRelated));
  const inboundByTarget = new Map<string, Set<string>>();

  for (const [sourceSlug, targets] of Object.entries(authoredRelated)) {
    for (const targetSlug of targets) {
      if (targetSlug === sourceSlug || !knownSlugs.has(targetSlug)) {
        continue;
      }
      let inbound = inboundByTarget.get(targetSlug);
      if (!inbound) {
        inbound = new Set<string>();
        inboundByTarget.set(targetSlug, inbound);
      }
      inbound.add(sourceSlug);
    }
  }

  const symmetric: Record<string, string[]> = {};
  for (const [slug, authored] of Object.entries(authoredRelated)) {
    const authoredSet = new Set(authored);
    const inbound = [...(inboundByTarget.get(slug) ?? [])]
      .filter((sourceSlug) => !authoredSet.has(sourceSlug))
      .sort(compareAscii);
    symmetric[slug] = [...authored, ...inbound];
  }

  return symmetric;
}

/**
 * Applies symmetric `relatedAnswers` to a map of answer configs keyed by slug,
 * preserving each answer's authored order and adding sorted inbound links.
 */
export function symmetrizeAnswers<
  T extends { slug: string; relatedAnswers: string[] },
>(answersBySlug: Record<string, T>): Record<string, T> {
  const authoredRelated = Object.fromEntries(
    Object.entries(answersBySlug).map(([slug, answer]) => [
      slug,
      answer.relatedAnswers,
    ]),
  );
  const symmetricMap = symmetrizeRelatedMap(authoredRelated);

  return Object.fromEntries(
    Object.entries(answersBySlug).map(([slug, answer]) => [
      slug,
      {
        ...answer,
        relatedAnswers: symmetricMap[slug] ?? answer.relatedAnswers,
      },
    ]),
  );
}
