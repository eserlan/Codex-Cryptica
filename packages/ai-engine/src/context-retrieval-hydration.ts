import type { VaultMinimal } from "schema";
import type { RetrievalSearchResults } from "./context-retrieval-search";

export async function hydrateEntityContent(
  vault: VaultMinimal,
  id: string,
): Promise<void> {
  if (!vault.loadEntityContent) return;
  const loaded = await vault.loadEntityContent(id);
  if (!loaded || typeof loaded !== "object") return;
  const target = vault.entities?.[id];
  if (!target) return;
  if (typeof loaded.content === "string") target.content = loaded.content;
  if (typeof loaded.lore === "string") target.lore = loaded.lore;
}

export async function hydrateContextCandidates(
  vault: VaultMinimal,
  candidates: {
    pinned: string[];
    activeId: string | null;
    explicitSubject?: string;
    primaryEntityId?: string;
    lastEntityId?: string;
    focusIds: string[];
    relatedIds: string[];
    results: RetrievalSearchResults;
  },
): Promise<Set<string>> {
  // Hundreds of @mentions must not fan out into unbounded OPFS reads.
  const maxHydratedPinned = 20;
  const overflow = new Set(candidates.pinned.slice(maxHydratedPinned));
  if (!vault.loadEntityContent) return overflow;

  const candidateIds = new Set(candidates.pinned.slice(0, maxHydratedPinned));
  for (const id of [
    candidates.activeId,
    candidates.explicitSubject,
    candidates.primaryEntityId,
    candidates.lastEntityId,
  ]) {
    if (id) candidateIds.add(id);
  }
  for (const id of candidates.focusIds) candidateIds.add(id);
  for (const id of candidates.relatedIds) candidateIds.add(id);
  for (const result of candidates.results) candidateIds.add(result.id);
  for (const result of candidates.results.slice(0, 3)) {
    const entity = vault.entities[result.id];
    for (const connection of entity?.connections || [])
      candidateIds.add(connection.target);
  }
  await Promise.all(
    Array.from(candidateIds, (id) => hydrateEntityContent(vault, id)),
  );
  return overflow;
}
