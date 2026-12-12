// apps/web/src/lib/stores/vault-registry.svelte.ts
import { getDB, type VaultRecord } from "../utils/idb";
import { getOpfsRoot, createVaultDir } from "../utils/opfs";
import { debugStore } from "./debug.svelte";
import * as registry from "./vault/registry";
import { systemClock } from "#lib/utils/runtime-deps.js";

class VaultRegistryStore {
  availableVaults = $state<VaultRecord[]>([]);
  activeVaultId = $state<string | null>(null);
  vaultName = $state<string>("Local Vault");
  isInitialized = $state(false);
  isLoading = $state(false);

  #opfsRoot: FileSystemDirectoryHandle | undefined = undefined;
  #initPromise: Promise<void> | null = null;

  activeVaultRecord = $derived(
    this.availableVaults.find((v) => v.id === this.activeVaultId),
  );

  constructor() {
    if (typeof registry.onRegistryRefresh === "function") {
      registry.onRegistryRefresh(() => {
        void this.refreshVaults();
      });
    }
  }

  get rootHandle() {
    return this.#opfsRoot;
  }

  private async ensureDefaultVault(
    db: Awaited<ReturnType<typeof getDB>>,
  ): Promise<void> {
    if (!this.#opfsRoot) return;
    const existing = await registry.getVault("default");
    if (!existing) {
      await createVaultDir(this.#opfsRoot, "default");
      await db.put("vaults", {
        id: "default",
        name: "Default Vault",
        createdAt: systemClock.now(),
        lastOpenedAt: systemClock.now(),
        entityCount: 0,
        artworkMode: "illustrations-first",
        lastInternalChange: systemClock.now(),
        lastSavedToFolder: 0,
      });
    }
    if (this.activeVaultId) return;
    this.activeVaultId = "default";
    await db.put("settings", "default", "activeVaultId");
  }

  private async resolveStoredActiveVault(
    db: Awaited<ReturnType<typeof getDB>>,
  ): Promise<VaultRecord | null> {
    const storedActiveVaultId =
      (await db.get("settings", "activeVaultId")) || null;
    if (!storedActiveVaultId) return null;

    const record = (await registry.getVault(storedActiveVaultId)) ?? null;
    if (!this.activeVaultId) {
      if (record) {
        this.activeVaultId = storedActiveVaultId;
      } else {
        await db.delete?.("settings", "activeVaultId");
      }
    }
    return record;
  }

  private async resolveInitialActiveVault(
    db: Awaited<ReturnType<typeof getDB>>,
    createDefault: boolean,
  ): Promise<void> {
    if (this.activeVaultId || !createDefault) return;
    if (this.availableVaults.length === 0) {
      await this.ensureDefaultVault(db);
      await this.listVaults();
      return;
    }
    if (this.availableVaults.length === 1) {
      const onlyVault = this.availableVaults[0];
      this.activeVaultId = onlyVault.id;
      await db.put("settings", onlyVault.id, "activeVaultId");
    }
    // When multiple vaults exist and none is active, leave activeVaultId
    // empty so importers or the workspace can ask the user which vault
    // to open rather than silently guessing or creating a Default Vault.
  }

  /**
   * Load the registry. With no active vault, a "Default Vault" is created and
   * opened, unless `createDefault` is false: a caller about to create and open
   * a named vault does not want an empty extra one.
   */
  async init({ createDefault = true }: { createDefault?: boolean } = {}) {
    if (this.isInitialized) return;
    if (this.#initPromise) return this.#initPromise;

    this.#initPromise = (async () => {
      this.isLoading = true;

      try {
        this.#opfsRoot = await getOpfsRoot();
        const db = await getDB();

        const resolvedActiveRecord = await this.resolveStoredActiveVault(db);
        await this.listVaults();
        await this.resolveInitialActiveVault(db, createDefault);

        const vaultRecord = this.activeVaultId
          ? (resolvedActiveRecord ??
            this.availableVaults.find((v) => v.id === this.activeVaultId) ??
            (await registry.getVault(this.activeVaultId)))
          : null;
        this.vaultName = vaultRecord?.name || "Local Vault";

        // Startup restores the active vault straight from settings rather than
        // through `setActiveVault`, so this was the one open path that never
        // stamped the field. "Last opened" therefore showed the last explicit
        // switch, which read as "the app has not opened this vault since then"
        // and sent a user chasing a data-loss bug in the wrong direction
        // (#2619). It is a diagnostic; it has to be true.
        if (this.activeVaultId) {
          await registry.updateLastOpened(this.activeVaultId);
        }
        this.isInitialized = true;
      } catch (err) {
        console.error("[VaultRegistry] Init failed", err);
        debugStore.error("Vault Registry initialization failed", err);
        this.isInitialized = false;
        throw err;
      } finally {
        this.isLoading = false;
        this.#initPromise = null;
      }
    })();

    return this.#initPromise;
  }

  async listVaults(): Promise<VaultRecord[]> {
    const nextVaults = await registry.listVaults();
    this.availableVaults = nextVaults;
    return this.availableVaults;
  }

  async refreshVaults(): Promise<void> {
    await this.listVaults();
  }

  async createVault(name: string): Promise<string> {
    if (!this.#opfsRoot) throw new Error("Storage not initialized");
    const record = await registry.createVault(this.#opfsRoot, name);
    await this.listVaults();
    return record.id;
  }

  async setArtworkMode(
    mode: import("../services/library-artwork").ArtworkMode,
  ) {
    const id = this.activeVaultId;
    if (!id) throw new Error("No active vault");
    const db = await getDB();
    const tx = db.transaction("vaults", "readwrite");
    const record = await tx.store.get(id);
    if (!record) throw new Error("Unknown vault");
    await tx.store.put({ ...record, artworkMode: mode });
    await tx.done;
    await this.listVaults();
  }

  async renameVault(id: string, newName: string): Promise<void> {
    const record = await registry.renameVault(id, newName);
    if (record && this.activeVaultId === id) {
      this.vaultName = newName;
    }
    await this.listVaults();
  }

  async deleteVault(id: string): Promise<void> {
    if (id === this.activeVaultId)
      throw new Error("Cannot delete active vault");
    if (!this.#opfsRoot) return;

    await registry.deleteVault(this.#opfsRoot, id);
    await this.listVaults();
  }

  async setActiveVault(id: string): Promise<void> {
    const vaultRecord = await registry.getVault(id);
    if (!vaultRecord) throw new Error(`Vault ${id} not found`);

    this.activeVaultId = id;
    this.vaultName = vaultRecord.name;

    const db = await getDB();
    await db.put("settings", id, "activeVaultId");

    await registry.updateLastOpened(id);
    await this.listVaults();
  }

  async clearActiveVault(): Promise<void> {
    this.activeVaultId = null;
    this.vaultName = "Local Vault";
    const db = await getDB();
    await db.delete("settings", "activeVaultId");
    await this.listVaults();
  }

  async updateEntityCount(id: string, count: number): Promise<void> {
    const db = await getDB();
    const vaultRecord = await db.get("vaults", id);
    if (vaultRecord) {
      vaultRecord.entityCount = count;
      await db.put("vaults", vaultRecord);
      // Update in-memory without a full DB round-trip
      this.availableVaults = this.availableVaults.map((v) =>
        v.id === id ? { ...v, entityCount: count } : v,
      );
    }
  }
}

const REGISTRY_KEY = "__codex_vault_registry_instance__";
export const vaultRegistry: VaultRegistryStore =
  (globalThis as any)[REGISTRY_KEY] ??
  ((globalThis as any)[REGISTRY_KEY] = new VaultRegistryStore());
