import type { Entity, VaultMinimal } from "schema";
import type { AISearchService } from "./config";
import { isRetrievalEntityVisible } from "./context-retrieval-records";

export type RetrievalSearchResults = Awaited<
  ReturnType<AISearchService["search"]>
>;

function scoreGuestEntity(entity: Entity, terms: string[]) {
  const title = (entity.title || "").toLowerCase();
  const aliases = (entity.aliases || []).join(" ").toLowerCase();
  const content = (entity.content || "").toLowerCase();
  let score = 0;
  let matchType: "title" | "aliases" | "content" = "content";
  for (const term of terms) {
    if (title.includes(term)) {
      score += 1;
      matchType = "title";
    } else if (aliases.includes(term)) {
      score += 0.7;
      if (matchType !== "title") matchType = "aliases";
    } else if (content.includes(term)) {
      score += 0.3;
    }
  }
  return { id: entity.id, score: Math.min(score / terms.length, 1), matchType };
}

/** Guest bundles never populate the host's worker-backed search index. */
function guestSearch(query: string, vault: VaultMinimal, limit?: number) {
  const terms = query
    .toLowerCase()
    .split(/\s+/)
    .filter((term) => term.length > 1);
  if (terms.length === 0) return [];
  const entities = vault.allEntities || Object.values(vault.entities || {});
  const results = entities
    .map((entity) => scoreGuestEntity(entity, terms))
    .filter((result) => result.score > 0);
  results.sort((a, b) => b.score - a.score);
  return limit ? results.slice(0, limit) : results;
}

export async function searchVault(
  query: string,
  vault: VaultMinimal,
  searchService: AISearchService,
  options: {
    limit?: number;
    includeDrafts?: boolean;
    signal?: AbortSignal;
  } = {},
): Promise<RetrievalSearchResults> {
  return vault.isGuest
    ? guestSearch(query, vault, options.limit)
    : searchService.search(query, options);
}

function queryKeywords(query: string): string {
  const stopWords = [
    "the",
    "and",
    "was",
    "for",
    "who",
    "how",
    "did",
    "his",
    "her",
    "they",
    "with",
    "from",
  ];
  return query
    .toLowerCase()
    .replace(/[^\w\s']/g, "")
    .split(/\s+/)
    .filter((word) => word.length > 2 && !stopWords.includes(word))
    .join(" ");
}

export async function searchContextCandidates(
  query: string,
  vault: VaultMinimal,
  searchService: AISearchService,
): Promise<RetrievalSearchResults> {
  const search = async (text: string) => {
    const results = await searchVault(text, vault, searchService, {
      limit: 8,
      includeDrafts: true,
    });
    return vault.isGuest
      ? results.filter((result) =>
          isRetrievalEntityVisible(vault.entities[result.id], vault),
        )
      : results;
  };
  const results = await search(query);
  if (results.length > 0) return results;
  const keywords = queryKeywords(query);
  return keywords ? search(keywords) : results;
}
