import type { AssetStore } from "./asset-store.svelte";

interface AssetAccessDependencies {
  isGuest: () => boolean;
  /** A guest viewing a published world (R2 snapshot), not a live session. */
  isPublishedGuest: () => boolean;
  resolveGuestImage: (path: string) => string | undefined;
  assets: () => Pick<
    AssetStore,
    | "resolveImageUrl"
    | "resolveThumbnailUrl"
    | "releaseImageUrl"
    | "releaseThumbnailUrl"
  >;
}

/**
 * Keeps snapshot image URLs separate from the host's asset caches. Only a
 * published world reads the snapshot; a live-session guest goes through the
 * asset store, which fetches each image from the host.
 */
export class VaultAssetAccess {
  constructor(private deps: AssetAccessDependencies) {}
  private usesSnapshot(): boolean {
    return this.deps.isGuest() && this.deps.isPublishedGuest();
  }
  resolveImageUrl(
    path: string,
    fetcher?: (path: string) => Promise<Blob>,
  ): Promise<string> {
    if (this.usesSnapshot()) return this.resolveGuestImage(path);
    return this.deps.assets().resolveImageUrl(path, fetcher);
  }
  resolveThumbnailUrl(path: string): Promise<string> {
    if (this.usesSnapshot()) return this.resolveGuestImage(path);
    return this.deps.assets().resolveThumbnailUrl(path);
  }
  releaseImageUrl(path: string) {
    this.deps.assets().releaseImageUrl(path);
  }
  releaseThumbnailUrl(path: string) {
    if (!this.usesSnapshot()) this.deps.assets().releaseThumbnailUrl(path);
  }
  private resolveGuestImage(path: string): Promise<string> {
    return Promise.resolve(this.deps.resolveGuestImage(path) || "");
  }
}
