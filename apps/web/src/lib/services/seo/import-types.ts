import type { BrowserStorageFailureKind } from "./storage-errors.js";
import type { PendingImportClaimOptions } from "./pending-import-claim.js";
import type { PendingAdventureEnvelope } from "./pending-adventure-handoff.js";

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
      fingerprint?: string;
      packageId?: string;
    }
  | {
      status: "needs_adventure_confirmation";
      envelope: PendingAdventureEnvelope;
      vaults: VaultPickerOption[];
      activeVaultId: string | null;
      activeVaultName: string;
      fingerprint: string;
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
  | { status: "invalid"; message?: string }
  | {
      status: "failed";
      message: string;
      failureKind?: BrowserStorageFailureKind;
      fingerprint?: string;
      packageId?: string;
    };

export type ExecuteClaimedPendingAdventureResult<T> =
  | { status: "ok"; value: T; vaultName: string; isFirstRunVault: boolean }
  | { status: "claimed" }
  | { status: "cancelled"; message: string }
  | {
      status: "failed";
      message: string;
      failureKind?: BrowserStorageFailureKind;
    };

export interface DiscardPendingImportOptions {
  expectedRawPayload?: string | null;
  fingerprint?: string;
  choicesPackageId?: string;
}

export type DiscardPendingImportResult =
  | { ok: true }
  | {
      ok: false;
      failureKind: BrowserStorageFailureKind;
      message: string;
      stale?: boolean;
    };

export type SeoImportOptions = PendingImportClaimOptions;

export interface CheckPendingImportOptions {
  targetVaultId?: string;
  isRetry?: boolean;
}
