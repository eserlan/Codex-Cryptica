import type { vault } from "#lib/stores/vault.svelte.js";
import type { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
import {
  formatImportStorageError,
  type BrowserStorageFailureKind,
} from "./storage-errors.js";
import type { VaultPickerOption } from "./import-types.js";

type EnsureVaultOutcome =
  | { kind: "ready"; createdNewVault: boolean }
  | { kind: "needs_selection"; vaults: VaultPickerOption[] }
  | {
      kind: "boot_failed";
      failureKind: BrowserStorageFailureKind;
      message: string;
    };

function bootFailureKind(
  errorCode: string | null | undefined,
): BrowserStorageFailureKind {
  if (errorCode === "quota_exceeded") return "quota_exceeded";
  if (errorCode === "storage_denied") return "storage_blocked";
  return "unknown";
}

function toVaultPickerOptions(available: readonly any[]): VaultPickerOption[] {
  return available.map((v: any) => ({
    id: v.id,
    name: v.name,
    entityCount: v.entityCount,
    lastOpenedAt: v.lastOpenedAt,
  }));
}

export class ImportVault {
  constructor(
    private vaultStore: typeof vault,
    private registryStore: typeof vaultRegistry,
  ) {}
  private async ensureVaultInitialized(): Promise<EnsureVaultOutcome | null> {
    if (this.vaultStore.isInitialized) return null;
    await this.vaultStore.init();
    const storeWithStatus = this.vaultStore as {
      isInitialized: boolean;
      status?: string;
      errorMessage?: string | null;
      bootDiagnostics?: { errorCode?: string | null };
    };
    if (!storeWithStatus.isInitialized && storeWithStatus.status === "error") {
      const failureKind = bootFailureKind(
        storeWithStatus.bootDiagnostics?.errorCode,
      );
      return {
        kind: "boot_failed",
        failureKind,
        message: formatImportStorageError(
          failureKind,
          storeWithStatus.errorMessage || undefined,
        ),
      };
    }
    return null;
  }

  private async resolveVaultWhenNoneActive(): Promise<EnsureVaultOutcome> {
    await this.registryStore.init();
    if (this.vaultStore.activeVaultId) {
      return { kind: "ready", createdNewVault: false };
    }

    const available = this.registryStore.availableVaults;
    if (available.length === 0) {
      const newVaultId = await this.registryStore.createVault("My Codex Vault");
      await this.vaultStore.switchVault(newVaultId);
      return { kind: "ready", createdNewVault: true };
    }

    if (available.length === 1) {
      await this.vaultStore.switchVault(available[0].id);
      return { kind: "ready", createdNewVault: false };
    }

    return {
      kind: "needs_selection",
      vaults: toVaultPickerOptions(available),
    };
  }

  async listAvailableVaults(): Promise<VaultPickerOption[]> {
    await this.registryStore.init();
    return toVaultPickerOptions(this.registryStore.availableVaults);
  }

  async ensureVault(targetVaultId?: string): Promise<EnsureVaultOutcome> {
    const bootFailure = await this.ensureVaultInitialized();
    if (bootFailure) return bootFailure;

    if (targetVaultId) {
      if (this.vaultStore.activeVaultId !== targetVaultId) {
        await this.vaultStore.switchVault(targetVaultId);
      }
      return { kind: "ready", createdNewVault: false };
    }

    if (this.vaultStore.activeVaultId) {
      return { kind: "ready", createdNewVault: false };
    }

    return this.resolveVaultWhenNoneActive();
  }

  resolveActiveVaultName(): string {
    return (
      this.registryStore.availableVaults.find(
        (v: any) => v.id === this.vaultStore.activeVaultId,
      )?.name ?? this.registryStore.vaultName
    );
  }
}
