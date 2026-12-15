import type { vault } from "#lib/stores/vault.svelte.js";
import type { ImportDraft } from "./import-draft.js";
import {
  importMarker,
  type ImportProgress,
  type VaultEntity,
} from "./import-progress.js";
import type { ImportAttachments } from "./import-attachments.js";

export class ImportEntities {
  constructor(
    private vaultStore: typeof vault,
    private attachments: ImportAttachments,
  ) {}
  async importDraft(
    draft: ImportDraft,
    index: number,
    progress: ImportProgress,
    titles: Set<string>,
    entitiesByImportMarker: Map<string, VaultEntity>,
  ): Promise<{ id: string; title: string }> {
    const resumed = progress.created[index];
    if (resumed && this.vaultStore.entities?.[resumed.id]) return resumed;

    const marker = importMarker(progress.fingerprint, index);
    const recovered = entitiesByImportMarker.get(marker);
    const created = recovered
      ? { id: recovered.id, title: recovered.title }
      : await this.createDraft(draft, marker, titles);

    progress.created[index] = created;
    titles.add(created.title.toLowerCase());
    if (!recovered) {
      await this.attachments.linkAttachments(draft, created.title, created.id);
    }
    return created;
  }

  private uniqueTitle(base: string, titles: Set<string>): string {
    const taken = (title: string) => titles.has(title.toLowerCase());
    let title = base;
    let counter = 1;
    while (taken(title)) {
      title = `${base} (Imported${counter > 1 ? ` ${counter}` : ""})`;
      counter++;
    }
    return title;
  }

  private async createDraft(
    draft: ImportDraft,
    marker: string,
    titles: Set<string>,
  ): Promise<{ id: string; title: string }> {
    const title = this.uniqueTitle(draft.title, titles);
    const id = await this.vaultStore.createEntity(draft.type, title, {
      content: draft.content.replace(
        /!\[([^\]]*)\]\(\s*(?:https?:)?\/\/[^)]+\)/gi,
        "$1",
      ),
      lore: draft.lore || "",
      labels: [...draft.labels, marker],
      status: draft.status,
      ...(draft.kind ? { kind: draft.kind } : {}),
      ...(draft.discoverySource
        ? { discoverySource: draft.discoverySource }
        : {}),
      systemId: draft.systemId,
      ...(draft.metadata ? { metadata: draft.metadata } : {}),
    });
    return { id, title };
  }
}
