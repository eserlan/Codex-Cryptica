import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
import type { StorageLike } from "#lib/utils/runtime-deps.js";
import {
  SOLO_DURABLE_INDEX_FILENAME,
  SoloSaveError,
  isNotFoundError,
  isSafeId,
  type SoloDurableIndexPort,
} from "./solo-save-model.js";
export function createStrictLocalStorage(): StorageLike {
  return {
    getItem(key) {
      if (typeof globalThis.localStorage === "undefined") return null;
      try {
        return globalThis.localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    setItem(key, value) {
      if (typeof globalThis.localStorage === "undefined") {
        throw new Error("localStorage unavailable");
      }
      globalThis.localStorage.setItem(key, value);
    },
    removeItem(key) {
      if (typeof globalThis.localStorage === "undefined") return;
      try {
        globalThis.localStorage.removeItem(key);
      } catch {
        // ignore cleanup failure
      }
    },
    get length() {
      if (typeof globalThis.localStorage === "undefined") return 0;
      try {
        return globalThis.localStorage.length;
      } catch {
        return 0;
      }
    },
    key(index) {
      if (typeof globalThis.localStorage === "undefined") return null;
      try {
        return globalThis.localStorage.key(index);
      } catch {
        return null;
      }
    },
  };
}

export function createDefaultDurableIndex(): SoloDurableIndexPort {
  return {
    async read() {
      const root = vaultRegistry.rootHandle;
      if (!root) return null;
      try {
        const handle = await root.getFileHandle(SOLO_DURABLE_INDEX_FILENAME, {
          create: false,
        });
        const file = await handle.getFile();
        return await file.text();
      } catch (cause) {
        if (isNotFoundError(cause)) return null;
        throw cause;
      }
    },
    async write(json) {
      const root = vaultRegistry.rootHandle;
      if (!root) {
        throw new SoloSaveError(
          "storage-unavailable",
          "Local storage root is not open yet.",
        );
      }
      const handle = await root.getFileHandle(SOLO_DURABLE_INDEX_FILENAME, {
        create: true,
      });
      const writable = await handle.createWritable();
      try {
        await writable.write(json);
        await writable.close();
      } catch (cause) {
        await writable.abort?.().catch(() => {});
        throw cause;
      }
    },
  };
}

export async function defaultHasVault(vaultId: string): Promise<boolean> {
  const root = vaultRegistry.rootHandle;
  if (!root || !isSafeId(vaultId)) return false;
  try {
    const vaultsDir = await root.getDirectoryHandle("vaults", {
      create: false,
    });
    await vaultsDir.getDirectoryHandle(vaultId, { create: false });
    return true;
  } catch (cause) {
    if (isNotFoundError(cause)) return false;
    throw cause;
  }
}
