import type { VaultMinimal } from "schema";
import { hydrateEntityContent } from "./context-retrieval-hydration";
import { isRetrievalEntityVisible } from "./context-retrieval-records";
import { getConsolidatedContext } from "./text-generation-context";
import type { RetrievalSearchResults } from "./context-retrieval-search";

type VaultSearch = (
  query: string,
  vault: VaultMinimal,
  options: { limit?: number; includeDrafts?: boolean },
) => Promise<RetrievalSearchResults>;

const styleKeywords = [
  "art style",
  "visual aesthetic",
  "style guide",
  "art direction",
  "visual direction",
];

function findStyleId(results: RetrievalSearchResults, vault: VaultMinimal) {
  return results.find((result) => {
    const title = vault.entities[result.id]?.title?.toLowerCase() || "";
    return (
      result.score > 0.4 &&
      styleKeywords.some((keyword) => title.includes(keyword))
    );
  })?.id;
}

export class RetrievalStyleCache {
  private context: string | null = null;
  private title: string | null = null;
  private vaultId: string | null = null;

  constructor(
    private readonly search: VaultSearch,
    private readonly consolidate = getConsolidatedContext,
  ) {}

  async retrieve(
    vault: VaultMinimal,
  ): Promise<{ context: string; title?: string }> {
    this.useVault(vault);
    if (this.context !== null)
      return { context: this.context, title: this.title || undefined };

    const results = await this.search(
      "art style direction visual aesthetic style guide",
      vault,
      { limit: 3, includeDrafts: true },
    );
    const bestStyleId = findStyleId(results, vault);
    if (!bestStyleId) return { context: "", title: undefined };

    await hydrateEntityContent(vault, bestStyleId);
    const entity = vault.entities[bestStyleId];
    if (!entity || !isRetrievalEntityVisible(entity, vault))
      return { context: "", title: undefined };

    this.context = `--- GLOBAL ART STYLE ---\n${this.consolidate(entity, { isGuest: vault.isGuest })}\n\n`;
    this.title = entity.title || "";
    return { context: this.context, title: entity.title };
  }

  private useVault(vault: VaultMinimal) {
    const currentVaultId = vault.activeVaultId || vault.id || "default";
    if (this.vaultId !== currentVaultId) {
      this.clear();
      this.vaultId = currentVaultId;
    }
  }

  clear() {
    this.context = null;
    this.title = null;
    this.vaultId = null;
  }
}
