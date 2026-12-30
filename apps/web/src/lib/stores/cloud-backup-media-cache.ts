import {
  planAssetUploads,
  type CloudBackupTiming,
} from "@codex/cloud-backup-sync";
import type { StorageLike } from "#lib/utils/runtime-deps.js";

/** Device-local media hashes. Storage/hash failures only increase upload work. */
export class CloudBackupMediaCache {
  hashes: Record<string, string> = {};
  /**
   * Whether `hashes` names every map file in the backup. The stored copy may
   * have been lost, so this is only true after a full save or a look at the
   * backup; pulls add what other devices send after that.
   */
  knowsMapFiles = false;

  constructor(
    private storage: () => StorageLike,
    private measureNow: () => number = () => performance.now(),
  ) {}

  reset(vaultId: string): void {
    this.hashes = {};
    this.knowsMapFiles = false;
    this.save(vaultId);
  }

  /**
   * Detects unchanged media so the upload can skip known bytes. Timed apart
   * from the network: hashing is the CPU-proportional block on this side of
   * the upload. Falls back to uploading everything when hashing is
   * unavailable (no WebCrypto), as before.
   */
  async planUploads(
    assets: { assetId: string; bytes: Uint8Array; mimeType: string }[],
    timing?: (timing: CloudBackupTiming) => void,
  ): Promise<{
    skipAssetUploadIds: string[];
    freshHashes: Record<string, string>;
  }> {
    const hashStartedAt = this.measureNow();
    try {
      const plan = await planAssetUploads(assets, this.hashes);
      timing?.({
        stage: "hash",
        durationMs: this.measureNow() - hashStartedAt,
        count: assets.length,
        bytes: assets.reduce((total, asset) => total + asset.bytes.length, 0),
      });
      return {
        skipAssetUploadIds: plan.skippedIds,
        freshHashes: plan.hashes,
      };
    } catch {
      return { skipAssetUploadIds: [], freshHashes: {} };
    }
  }

  /**
   * Records what a full save left in the backup. Files kept there unread count
   * as stored, so later edits can still go up as changes. Without a known hash,
   * a copy that becomes readable is sent again.
   */
  commit(
    vaultId: string,
    fresh: Record<string, string>,
    keptIds: readonly string[],
  ): void {
    const kept = keptIds.map((id) => [id, this.hashes[id] ?? ""]);
    this.hashes = { ...Object.fromEntries(kept), ...fresh };
    this.knowsMapFiles = true;
    this.save(vaultId);
  }

  /** Adds the map files the backup lists; an empty hash marks an unread one. */
  addMapFiles(vaultId: string, ids: readonly string[]): void {
    for (const id of ids) this.hashes[id] ??= "";
    this.knowsMapFiles = true;
    this.save(vaultId);
  }

  private hashCacheKey(vaultId: string): string {
    return `codex.cloud-backup-hashes.${vaultId}`;
  }

  load(vaultId: string): void {
    this.knowsMapFiles = false;
    try {
      const raw = this.storage().getItem(this.hashCacheKey(vaultId));
      this.hashes = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      this.hashes = {};
    }
  }

  save(vaultId: string): void {
    try {
      this.storage().setItem(
        this.hashCacheKey(vaultId),
        JSON.stringify(this.hashes),
      );
    } catch {
      // Storage blocked: uploads just get more expensive, never broken.
    }
  }
}
