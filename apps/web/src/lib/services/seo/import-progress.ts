import type { vault } from "#lib/stores/vault.svelte.js";
import type { StorageLike } from "#lib/utils/runtime-deps.js";

export const PENDING_IMPORT_PROGRESS_KEY = "__codex_pending_import_progress";

export interface ImportProgress {
  fingerprint: string;
  vaultId: string;
  created: Record<number, { id: string; title: string }>;
}

export type VaultEntity = (typeof vault.allEntities)[number];

/** Collision-resistant identity without copying the payload into progress. */
export async function fingerprintOf(payload: string): Promise<string> {
  const bytes = new TextEncoder().encode(payload);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export const importMarker = (fingerprint: string, index: number) =>
  `__codex_pending_import:${fingerprint}:${index}`;

export class ImportProgressJournal {
  constructor(
    private vaultStore: typeof vault,
    private storage: StorageLike,
  ) {}
  private readProgress(): ImportProgress | null {
    try {
      const raw = this.storage.getItem(PENDING_IMPORT_PROGRESS_KEY);
      return raw ? (JSON.parse(raw) as ImportProgress) : null;
    } catch {
      return null;
    }
  }

  loadProgress(fingerprint: string): ImportProgress {
    const vaultId = this.vaultStore.activeVaultId ?? "";
    const saved = this.readProgress();
    return saved?.fingerprint === fingerprint && saved.vaultId === vaultId
      ? { ...saved, created: saved.created ?? {} }
      : { fingerprint, vaultId, created: {} };
  }

  findImportedEntities(
    entities: VaultEntity[],
    fingerprint: string,
  ): Map<string, VaultEntity> {
    const prefix = `__codex_pending_import:${fingerprint}:`;
    const imported = new Map<string, VaultEntity>();
    for (const entity of entities) {
      for (const label of entity.labels ?? []) {
        if (label.startsWith(prefix)) imported.set(label, entity);
      }
    }
    return imported;
  }

  saveProgress(progress: ImportProgress): void {
    const serialized = JSON.stringify({
      fingerprint: progress.fingerprint,
      vaultId: progress.vaultId,
    });
    this.storage.setItem(PENDING_IMPORT_PROGRESS_KEY, serialized);
    if (this.storage.getItem(PENDING_IMPORT_PROGRESS_KEY) !== serialized) {
      throw new Error("Import progress could not be saved. Please retry.");
    }
  }

  async removeImportMarkers(progress: ImportProgress): Promise<void> {
    if (typeof this.vaultStore.updateEntity !== "function") return;
    for (const [index, created] of Object.entries(progress.created)) {
      const entity = this.vaultStore.entities?.[created.id];
      const marker = importMarker(progress.fingerprint, Number(index));
      if (!entity?.labels?.includes(marker)) continue;
      await this.vaultStore.updateEntity(created.id, {
        labels: entity.labels.filter((label: string) => label !== marker),
      });
    }
  }

  /** Removes the stored progress record only when it still belongs to `fingerprint`. */
  clearProgressIfMatches(fingerprint: string): void {
    try {
      if (this.readProgress()?.fingerprint === fingerprint) {
        this.storage.removeItem(PENDING_IMPORT_PROGRESS_KEY);
      }
    } catch {
      // Best-effort cleanup of auxiliary progress record.
    }
  }
}
