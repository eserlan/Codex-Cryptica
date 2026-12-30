import { AssetManager, type SaveImageOptions } from "@codex/vault-engine";
import { asset } from "$app/paths";
import type { AssetPath } from "$app/types";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";

export type AssetStoreSaveImageOptions = SaveImageOptions & {
  vaultHandle?: FileSystemDirectoryHandle;
};

export interface AssetStoreDependencies {
  assetManager: AssetManager;
  getActiveVaultHandle: () => Promise<FileSystemDirectoryHandle | undefined>;
  getActiveFolderHandle: () => Promise<FileSystemDirectoryHandle | undefined>;
  isGuest: () => boolean;
}

export class AssetStore {
  constructor(private deps: AssetStoreDependencies) {}

  async resolveImageUrl(
    path: string,
    fileFetcher?: (path: string) => Promise<Blob>,
  ) {
    // If we are in guest mode, we need to fetch files from the host
    const effectiveFetcher =
      fileFetcher ||
      (this.deps.isGuest()
        ? async (p: string) =>
            (
              await import("../../cloud-bridge/p2p/guest-service")
            ).p2pGuestService.getFile(p)
        : undefined);

    return this.deps.assetManager.resolveImageUrl(
      await this.deps.getActiveVaultHandle(),
      path,
      effectiveFetcher,
      await this.deps.getActiveFolderHandle(),
    );
  }

  releaseImageUrl(path: string) {
    this.deps.assetManager.releaseImageUrl(path);
  }

  /** Graph-sized image; see `AssetManager.resolveThumbnailUrl`. */
  async resolveThumbnailUrl(path: string) {
    return this.deps.assetManager.resolveThumbnailUrl(
      await this.deps.getActiveVaultHandle(),
      path,
      this.deps.isGuest()
        ? async (p: string) =>
            (
              await import("../../cloud-bridge/p2p/guest-service")
            ).p2pGuestService.getFile(p)
        : undefined,
      await this.deps.getActiveFolderHandle(),
    );
  }

  /** Copies an external image into the vault; see `AssetManager.importExternalImage`. */
  async importExternalImage(url: string, entityId: string) {
    return this.deps.assetManager.importExternalImage(
      await this.deps.getActiveVaultHandle(),
      url,
      entityId,
    );
  }

  releaseThumbnailUrl(path: string) {
    this.deps.assetManager.releaseThumbnailUrl(path);
  }

  async saveImageToVault(
    blob: Blob | File,
    entityId: string,
    originalName?: string,
    options?: AssetStoreSaveImageOptions,
  ) {
    const { vaultHandle: explicitHandle, ...forwardOptions } = options ?? {};
    const handle = explicitHandle ?? (await this.deps.getActiveVaultHandle());
    const hasForwardOptions = Object.keys(forwardOptions).length > 0;
    return hasForwardOptions
      ? this.deps.assetManager.saveImageToVault(
          handle,
          blob,
          entityId,
          originalName,
          forwardOptions,
        )
      : this.deps.assetManager.saveImageToVault(
          handle,
          blob,
          entityId,
          originalName,
        );
  }

  async ensureAssetPersisted(
    path: string,
    vaultHandle: FileSystemDirectoryHandle,
  ) {
    // If we are in demo mode, we need a fetcher that knows how to find the sample images
    const fetcher = sessionModeStore.activeDemoTheme
      ? async (p: string) => {
          const clean = p.replace(/^\//, "");
          const assetPath = (
            clean.startsWith("vault-samples/")
              ? clean
              : `vault-samples/${clean}`
          ) as AssetPath;
          const url = asset(assetPath);
          const r = await fetch(url);
          if (!r.ok) throw new Error(`Failed to fetch sample asset: ${url}`);
          return r.blob();
        }
      : undefined;

    return this.deps.assetManager.ensureAssetPersisted(
      path,
      vaultHandle,
      fetcher,
      await this.deps.getActiveFolderHandle(),
    );
  }

  clear() {
    this.deps.assetManager.clear();
  }
}
