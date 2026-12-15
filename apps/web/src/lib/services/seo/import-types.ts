import type { BrowserStorageFailureKind } from "./storage-errors.js";
import type { PendingImportClaimOptions } from "./pending-import-claim.js";

export interface VaultPickerOption {
  id: string;
  name: string;
  entityCount?: number;
  lastOpenedAt?: number;
}

export type PendingImportResult =
  | { status: "none" }
  | { status: "claimed" }
  | {
      status: "needs_vault_selection";
      vaults: VaultPickerOption[];
      draftSummary: { count: number; rootTitle: string };
    }
  | {
      status: "imported";
      rootId: string;
      count: number;
      vaultName: string;
      rootTitle: string;
      sourceGeneratorType: string | null;
      isFirstRunVault: boolean;
    }
  | { status: "invalid" }
  | {
      status: "failed";
      message: string;
      failureKind?: BrowserStorageFailureKind;
    };

export type DiscardPendingImportResult =
  | { ok: true }
  | { ok: false; failureKind: BrowserStorageFailureKind; message: string };

export type SeoImportOptions = PendingImportClaimOptions;

export interface CheckPendingImportOptions {
  targetVaultId?: string;
  isRetry?: boolean;
}
