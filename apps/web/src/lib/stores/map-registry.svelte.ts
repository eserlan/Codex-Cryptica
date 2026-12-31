import { isMapMediaPath } from "#lib/services/map-media-path.js";
import type { Map } from "schema";
import { getVaultDir, deleteOpfsEntry } from "../utils/opfs";
import { vaultRegistry } from "./vault-registry.svelte";
import { saveMapsToDisk, loadMapsFromDisk } from "./vault/io";
import type { KeyedTaskQueue } from "@codex/vault-engine";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { guestVault } from "./guest-vault.svelte";
import { updateLastInternalChange } from "./vault/registry";

/** Every write of the map list shares one queue, so the newest list wins. */
const MAP_LIST_QUEUE = "maps-metadata";

class MapRegistryStore {
  _maps = $state<Record<string, Map>>({});
  get maps() {
    if (sessionModeStore.isGuestMode) {
      const record: Record<string, Map> = {};
      for (const m of guestVault.maps) {
        record[m.id] = m;
      }
      return record;
    }
    return this._maps;
  }
  set maps(val: Record<string, Map>) {
    this._maps = val;
  }

  allMaps = $derived.by(() => {
    if (sessionModeStore.isGuestMode) {
      return guestVault.maps;
    }
    return Object.values(this.maps);
  });
  status = $state<"idle" | "loading" | "saving" | "error">("idle");
  /** The vault that `maps` holds. Null while maps are being read. */
  loadedVaultId = $state<string | null>(null);
  private saveQueue: KeyedTaskQueue | null = null;
  private pendingSaveCount = 0;
  /** Each vault's map list as this tab last read or wrote it. */
  private knownLists: Record<string, string> = {};

  init(saveQueue: KeyedTaskQueue) {
    this.saveQueue = saveQueue;
  }

  async loadFromVault(vaultId: string) {
    if (!vaultRegistry.rootHandle) return;
    this.status = "loading";
    this.loadedVaultId = null;
    try {
      const vaultDir = await getVaultDir(vaultRegistry.rootHandle, vaultId);
      const maps = await loadMapsFromDisk(vaultDir);
      this.knownLists[vaultId] = JSON.stringify(maps);
      this.maps = maps;
      this.loadedVaultId = vaultId;
      this.status = "idle";
    } catch (e) {
      console.error("[MapRegistryStore] Failed to load maps", e);
      this.status = "error";
    }
  }

  private async isListKnown(vaultDir: FileSystemDirectoryHandle, id: string) {
    const stored = JSON.stringify(await loadMapsFromDisk(vaultDir));
    return stored === this.knownLists[id];
  }

  private async writeList(
    vaultDir: FileSystemDirectoryHandle,
    vaultId: string,
    maps: Record<string, Map>,
  ) {
    await saveMapsToDisk(vaultDir, maps);
    this.knownLists[vaultId] = JSON.stringify(maps);
  }

  /** False when another tab has changed the active vault's stored maps. */
  async areMapsCurrent(): Promise<boolean> {
    const { activeVaultId: vaultId, rootHandle } = vaultRegistry;
    if (!vaultId || !rootHandle || !this.saveQueue) return false;
    return this.saveQueue.enqueue(MAP_LIST_QUEUE, async () =>
      this.isListKnown(await getVaultDir(rootHandle, vaultId), vaultId),
    );
  }

  /** With `onlyIfCurrent`, never writes over maps another tab has stored. */
  async saveMaps({ onlyIfCurrent = false } = {}): Promise<boolean> {
    if (
      !vaultRegistry.activeVaultId ||
      !vaultRegistry.rootHandle ||
      !this.saveQueue
    )
      return false;
    const vaultId = vaultRegistry.activeVaultId;
    // `maps` may hold another vault's maps, or none, by the time this runs.
    const maps = $state.snapshot(this.maps) as Record<string, Map>;

    this.pendingSaveCount++;
    this.status = "saving";
    return this.saveQueue.enqueue(MAP_LIST_QUEUE, async () => {
      let settled = false;
      try {
        const vaultDir = await getVaultDir(vaultRegistry.rootHandle!, vaultId);
        if (onlyIfCurrent && !(await this.isListKnown(vaultDir, vaultId))) {
          settled = true;
          return false;
        }
        await this.writeList(vaultDir, vaultId, maps);
        settled = true;

        try {
          await updateLastInternalChange(vaultId, { kind: "maps" });
        } catch (err) {
          console.warn(
            "[MapRegistryStore] Could not update map sync metadata",
            err,
          );
        }

        return true;
      } catch (err) {
        console.error("[MapRegistryStore] Failed to save maps", err);
        this.status = "error";
        notificationStore.notify(
          "Failed to save map data. Please check your storage quota.",
          "error",
        );
        return false;
      } finally {
        this.pendingSaveCount = Math.max(0, this.pendingSaveCount - 1);
        if (settled && this.pendingSaveCount === 0) {
          this.status = "idle";
        }
      }
    });
  }

  async deleteMap(id: string): Promise<void> {
    const activeVaultId = vaultRegistry.activeVaultId;
    if (!activeVaultId || !vaultRegistry.rootHandle || !this.saveQueue) return;

    if (sessionModeStore.isDemoMode) {
      notificationStore.notify("Deletion is disabled in Demo Mode.", "info");
      return;
    }

    const vaultDir = await getVaultDir(vaultRegistry.rootHandle, activeVaultId);
    const map = this.maps[id];
    if (!map) return;

    const newMaps = { ...this.maps };
    delete newMaps[id];
    this.maps = newMaps;
    const remaining = $state.snapshot(newMaps) as Record<string, Map>;

    return this.saveQueue.enqueue(MAP_LIST_QUEUE, async () => {
      try {
        if (map.assetPath && isMapMediaPath(map.assetPath)) {
          const pathSegments = map.assetPath.split("/");
          await deleteOpfsEntry(vaultDir, pathSegments, activeVaultId).catch(
            (e) => {
              if (e.name !== "NotFoundError") throw e;
            },
          );
        }

        if (map.fogOfWar?.maskPath && isMapMediaPath(map.fogOfWar.maskPath)) {
          const maskSegments = map.fogOfWar.maskPath.split("/");
          await deleteOpfsEntry(vaultDir, maskSegments, activeVaultId).catch(
            (e) => {
              if (e.name !== "NotFoundError") throw e;
            },
          );
        }

        await this.writeList(vaultDir, activeVaultId, remaining);

        await updateLastInternalChange(activeVaultId, { kind: "maps" });
      } catch (err: any) {
        console.error("[MapRegistryStore] Failed to delete map files", err);
        this.status = "error";
        notificationStore.notify(
          `Failed to fully delete map: ${err.message}`,
          "error",
        );
      }
    });
  }
}

export const mapRegistry = new MapRegistryStore();
