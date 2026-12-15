import type { vault } from "#lib/stores/vault.svelte.js";
import { dataUrlToFile } from "#lib/utils/svg-export.js";
import type { EntityMapLinkingService } from "#lib/services/entity-map-linking.js";
import type { ImportDraft } from "./import-draft.js";

export class ImportAttachments {
  constructor(
    private vaultStore: typeof vault,
    private mapLinker: EntityMapLinkingService,
  ) {}
  /** Best-effort: the entity itself already imported successfully. */
  async linkAttachments(
    draft: ImportDraft,
    title: string,
    entityId: string,
  ): Promise<void> {
    if (draft.mapImageDataUrl) {
      try {
        const file = dataUrlToFile(draft.mapImageDataUrl, `${title}.png`);
        await this.mapLinker.linkImageToEntity(file, `${title} Map`, entityId);
      } catch (err) {
        console.error("Failed to link generated map image:", err);
      }
    }
    if (
      !draft.assets ||
      typeof this.vaultStore.saveImageToVault !== "function"
    ) {
      return;
    }
    for (const asset of draft.assets) {
      try {
        const file = dataUrlToFile(asset.dataUrl, asset.originalName);
        await this.vaultStore.saveImageToVault(
          file,
          entityId,
          asset.originalName,
        );
      } catch (err) {
        console.error("Failed to save imported Kanka asset:", err);
      }
    }
  }
}
