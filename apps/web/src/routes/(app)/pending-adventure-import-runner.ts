import { formatPendingAdventureSaveError } from "#lib/components/pending-adventure-import-helpers.js";
import type { OneShotMaterialiseOutcome } from "#lib/services/generators/one-shot-materialise-types.js";
import type {
  ExecuteClaimedPendingAdventureResult,
  PendingImportResult,
} from "#lib/services/seo/import-types.js";
import {
  writePendingAdventureChoices,
  type PendingAdventureEnvelope,
} from "#lib/services/seo/pending-adventure-handoff.js";
import type { PendingAdventureMaterialiseChoices } from "#lib/services/seo/pending-adventure-materialise.js";

export type PendingAdventureConfirmation = Extract<
  PendingImportResult,
  { status: "needs_adventure_confirmation" }
>;

export interface AdventureImportRunnerDeps {
  vaultStore: {
    activeVaultId: string | null;
    selectedEntityId: string | null;
    createEntity: (
      type: any,
      title: string,
      data?: Record<string, unknown>,
    ) => Promise<string>;
  };
  executeClaimed: <T>(
    fingerprint: string,
    packageId: string,
    run: (assertOwned: () => boolean) => Promise<T>,
  ) => Promise<ExecuteClaimedPendingAdventureResult<T>>;
}

export type ClaimedAdventureOutcome =
  | {
      status: "ok";
      outcome: OneShotMaterialiseOutcome;
      vaultName: string;
      isFirstRunVault: boolean;
    }
  | { status: "error"; message: string };

export async function runClaimedAdventureImport(
  confirmation: PendingAdventureConfirmation,
  choices: PendingAdventureMaterialiseChoices,
  deps: AdventureImportRunnerDeps,
): Promise<ClaimedAdventureOutcome> {
  writePendingAdventureChoices(confirmation.envelope.packageId, {
    noteTitle: choices.noteTitle,
    gmOnly: choices.gmOnly,
    parentId: choices.parentId ?? null,
    confirmedReuse: choices.confirmedReuse,
    targetVaultId: confirmation.activeVaultId,
  });

  let capturedRollbackError: unknown = null;
  try {
    const { materialisePendingAdventure } =
      await import("#lib/services/seo/pending-adventure-materialise.js");
    const result = await deps.executeClaimed(
      confirmation.fingerprint,
      confirmation.envelope.packageId,
      async (assertOwned) => {
        try {
          return await materialisePendingAdventure(confirmation.envelope, {
            vault: deps.vaultStore as never,
            choices: {
              ...choices,
              requestVaultId: confirmation.activeVaultId,
              getActiveVaultId: () => {
                if (!assertOwned()) {
                  throw new Error(
                    "This staged adventure is currently being imported in another tab.",
                  );
                }
                return deps.vaultStore.activeVaultId ?? null;
              },
            },
          });
        } catch (err) {
          capturedRollbackError = err;
          throw err;
        }
      },
    );

    if (result.status === "claimed") {
      return {
        status: "error",
        message:
          "This staged adventure is currently being imported in another tab. Please wait or refresh.",
      };
    }
    if (result.status === "failed") {
      return {
        status: "error",
        message: capturedRollbackError
          ? formatPendingAdventureSaveError(capturedRollbackError, false)
          : result.message,
      };
    }
    return {
      status: "ok",
      outcome: result.value,
      vaultName: result.vaultName,
      isFirstRunVault: result.isFirstRunVault,
    };
  } catch (err) {
    return {
      status: "error",
      message: formatPendingAdventureSaveError(err, false),
    };
  }
}

export type ClaimedFallbackOutcome =
  | {
      status: "ok";
      entityId: string;
      title: string;
      vaultName: string;
      isFirstRunVault: boolean;
    }
  | { status: "error"; message: string };

export async function runClaimedFallbackNoteSave(
  confirmation: PendingAdventureConfirmation,
  draft: NonNullable<PendingAdventureEnvelope["fallbackDraft"]>,
  deps: AdventureImportRunnerDeps,
): Promise<ClaimedFallbackOutcome> {
  const result = await deps.executeClaimed(
    confirmation.fingerprint,
    confirmation.envelope.packageId,
    async (assertOwned) => {
      if (!assertOwned()) {
        throw new Error(
          "This staged adventure is currently being imported in another tab.",
        );
      }
      const createdId = await deps.vaultStore.createEntity(
        draft.type,
        draft.title,
        {
          content: draft.content,
          lore: draft.lore ?? "",
          labels: draft.labels ?? ["imported-draft"],
          status: draft.status ?? "active",
          ...(draft.kind ? { kind: draft.kind } : {}),
          ...(draft.systemId ? { systemId: draft.systemId } : {}),
          ...(draft.metadata ? { metadata: draft.metadata } : {}),
        },
      );
      deps.vaultStore.selectedEntityId = createdId;
      return createdId;
    },
  );
  if (result.status === "claimed") {
    return {
      status: "error",
      message:
        "This staged adventure is currently being imported in another tab. Please wait or refresh.",
    };
  }
  if (result.status === "failed") {
    return { status: "error", message: result.message };
  }
  return {
    status: "ok",
    entityId: result.value,
    title: draft.title,
    vaultName: result.vaultName,
    isFirstRunVault: result.isFirstRunVault,
  };
}
