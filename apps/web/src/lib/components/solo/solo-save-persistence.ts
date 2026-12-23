import type { StorageLike } from "#lib/utils/runtime-deps.js";
import {
  SOLO_SAVE_INDEX_KEY,
  SoloSaveError,
  errorNameOf,
  isPermissionError,
  type SoloSaveIndex,
  type SoloDurableIndexPort,
} from "./solo-save-model.js";
import { emptyIndex, parseIndexJson, mergeIndexes } from "./solo-save-index.js";
export class SoloSaveIndexPersistence {
  constructor(
    private readonly storage: StorageLike,
    private readonly durableIndex: SoloDurableIndexPort | null,
  ) {}
  readIndex(): SoloSaveIndex {
    try {
      return parseIndexJson(this.storage.getItem(SOLO_SAVE_INDEX_KEY));
    } catch {
      return emptyIndex();
    }
  }

  private writeStorageIndexVerified(
    serialized: string,
  ): { ok: true } | { ok: false; error: unknown } {
    try {
      this.storage.setItem(SOLO_SAVE_INDEX_KEY, serialized);
      if (this.storage.getItem(SOLO_SAVE_INDEX_KEY) !== serialized) {
        return { ok: false, error: new Error("index-write-not-persisted") };
      }
      return { ok: true };
    } catch (error) {
      return { ok: false, error };
    }
  }

  writeIndexBestEffort(index: SoloSaveIndex): void {
    const serialized = JSON.stringify(index);
    this.writeStorageIndexVerified(serialized);
    void this.durableIndex?.write(serialized).catch(() => {});
  }

  async persistIndexDurably(index: SoloSaveIndex): Promise<void> {
    const serialized = JSON.stringify(index);
    let durableOk = false;
    let durableError: unknown = null;
    if (this.durableIndex) {
      try {
        await this.durableIndex.write(serialized);
        durableOk = true;
      } catch (cause) {
        durableError = cause;
      }
    }
    const storageResult = this.writeStorageIndexVerified(serialized);
    if (durableOk || storageResult.ok) return;
    const cause = storageResult.error ?? durableError;
    throw new SoloSaveError(
      errorNameOf(cause) === "QuotaExceededError"
        ? "storage-full"
        : isPermissionError(cause)
          ? "storage-permission"
          : "write-failed",
      "Could not persist your solo library index on this device. Your new save slot was kept so retrying won't create a duplicate.",
      { cause },
    );
  }

  async readMergedIndex(): Promise<SoloSaveIndex> {
    const localIndex = this.readIndex();
    const durableRaw = await this.durableIndex?.read().catch(() => null);
    return mergeIndexes(
      localIndex,
      durableRaw ? parseIndexJson(durableRaw) : null,
    );
  }
}
