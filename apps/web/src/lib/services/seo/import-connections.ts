import type { vault } from "#lib/stores/vault.svelte.js";
import type { ImportDraft } from "./import-draft.js";
import { collectConnections } from "./import-draft-links.js";

export class ImportConnections {
  constructor(private vaultStore: typeof vault) {}
  /** Sets parents and connections; safe to re-run without duplicating links. */
  async wireDrafts(
    drafts: ImportDraft[],
    titleToId: Map<string, string>,
  ): Promise<void> {
    for (const draft of drafts) {
      const sourceId = titleToId.get(draft.title.toLowerCase());
      if (!sourceId) continue;
      await this.setParent(draft, sourceId, titleToId);
    }
    for (const draft of drafts) {
      const sourceId = titleToId.get(draft.title.toLowerCase());
      if (!sourceId) continue;
      await this.addConnections(
        sourceId,
        collectConnections(draft, sourceId, titleToId),
      );
    }
  }

  private async setParent(
    draft: ImportDraft,
    sourceId: string,
    titleToId: Map<string, string>,
  ): Promise<void> {
    if (
      !draft.parentReference ||
      typeof this.vaultStore.updateEntity !== "function"
    ) {
      return;
    }
    const parentId = titleToId.get(draft.parentReference.toLowerCase());
    if (!parentId || sourceId === parentId) return;
    try {
      await this.vaultStore.updateEntity(sourceId, { parent: parentId });
    } catch {
      // Non-fatal: the entity itself already imported successfully.
    }
  }

  private async addConnections(
    sourceId: string,
    connections: ReturnType<typeof collectConnections>,
  ): Promise<void> {
    for (const connection of connections) {
      const existing = this.vaultStore.entities?.[sourceId]?.connections;
      if (
        existing?.some(
          (c) =>
            c.target === connection.targetId &&
            c.type === connection.type &&
            c.label === connection.label,
        )
      ) {
        continue;
      }
      try {
        await this.vaultStore.addConnection(
          sourceId,
          connection.targetId,
          connection.type,
          connection.label,
        );
      } catch {
        // Non-fatal: link wiring is best-effort
      }
    }
  }
}
