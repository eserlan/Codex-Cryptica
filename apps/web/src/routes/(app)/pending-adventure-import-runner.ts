import { formatPendingAdventureSaveError } from "#lib/components/pending-adventure-import-helpers.js";
import { rollbackMaterialisation } from "#lib/services/adventure/adventure-graph-materialiser-rollback.js";
import { IncompleteMaterialisationRollbackError } from "#lib/services/adventure/adventure-graph-materialiser-types.js";
import type { OneShotMaterialiseOutcome } from "#lib/services/generators/one-shot-materialise-types.js";
import { toMaterialiserVaultGateway } from "#lib/services/generators/one-shot-materialise-save.js";
import type {
  ExecuteClaimedPendingAdventureResult,
  PendingImportResult,
} from "#lib/services/seo/import-types.js";
import { CANCELLED_PENDING_ADVENTURE_MESSAGE } from "#lib/services/seo/pending-adventure-execution.js";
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
    bulkDelete?: (
      ids: string[],
      expectedVaultId?: string,
    ) => Promise<{ failedIds: string[]; cancelledIds: string[] }>;
    deleteInVault?: (
      vaultId: string,
      ids: string[],
    ) => Promise<{ failedIds: string[]; cancelledIds: string[] }>;
  };
  executeClaimed: <T>(
    fingerprint: string,
    packageId: string,
    run: (
      assertOwned: () => boolean,
      signal?: AbortSignal,
      registerRollback?: (rollback: (value: T) => Promise<void>) => void,
    ) => Promise<T>,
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

function createCancelledAbortError(): DOMException {
  return new DOMException(CANCELLED_PENDING_ADVENTURE_MESSAGE, "AbortError");
}

async function rollbackCreatedOutcome(
  gateway: ReturnType<typeof toMaterialiserVaultGateway>,
  expectedVaultId: string | null,
  getActiveVaultId: () => string | null,
  outcome: OneShotMaterialiseOutcome,
): Promise<void> {
  if (
    outcome.createdEntityIds.length === 0 &&
    outcome.reusedEntityIds.length === 0
  ) {
    return;
  }
  const abortError = createCancelledAbortError();
  try {
    await rollbackMaterialisation({
      gateway,
      expectedVaultId,
      getActiveVaultId,
      createdEntityIds: outcome.createdEntityIds,
      knownPaths: new Map(),
      addedLabels: outcome.reusedEntityIds.map((entityId) => ({
        entityId,
        labels: [outcome.adventureLabel],
      })),
      originalError: abortError,
    });
  } catch (err) {
    if (err !== abortError) throw err;
  }
}

function assertDeleteResult(
  res: { failedIds: string[]; cancelledIds: string[] },
  expectedVaultId: string | null,
): void {
  if (res.failedIds.length > 0 || res.cancelledIds.length > 0) {
    throw new IncompleteMaterialisationRollbackError({
      message:
        "Adventure save was cancelled and rollback could not remove the fallback note.",
      expectedVaultId,
      remainingCreatedIds: [...res.failedIds, ...res.cancelledIds],
      unrevertedLabelEntityIds: [],
    });
  }
}

async function rollbackFallbackNote(
  vaultStore: AdventureImportRunnerDeps["vaultStore"],
  createdId: string,
  expectedVaultId: string | null,
): Promise<void> {
  if (expectedVaultId && vaultStore.deleteInVault) {
    assertDeleteResult(
      await vaultStore.deleteInVault(expectedVaultId, [createdId]),
      expectedVaultId,
    );
    return;
  }
  if (
    vaultStore.bulkDelete &&
    (vaultStore.activeVaultId ?? null) === expectedVaultId
  ) {
    assertDeleteResult(
      await vaultStore.bulkDelete([createdId], expectedVaultId ?? undefined),
      expectedVaultId,
    );
  }
}

function formatClaimedFailure<T>(
  result: ExecuteClaimedPendingAdventureResult<T>,
  capturedError: unknown,
): { status: "error"; message: string } | null {
  if (result.status === "claimed") {
    return {
      status: "error",
      message:
        "This staged adventure is currently being imported in another tab. Please wait or refresh.",
    };
  }
  if (result.status === "failed" || result.status === "cancelled") {
    return {
      status: "error",
      message: capturedError
        ? formatPendingAdventureSaveError(capturedError, false)
        : result.message,
    };
  }
  return null;
}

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
    const result = await deps.executeClaimed<OneShotMaterialiseOutcome>(
      confirmation.fingerprint,
      confirmation.envelope.packageId,
      async (assertOwned, signal, registerRollback) => {
        const expectedVaultId = confirmation.activeVaultId ?? null;
        const getActiveVaultId = () => deps.vaultStore.activeVaultId ?? null;
        const gateway = toMaterialiserVaultGateway(deps.vaultStore);
        const beforeWrite = () => {
          if (signal?.aborted || !assertOwned()) {
            throw createCancelledAbortError();
          }
        };
        registerRollback?.((outcome) =>
          rollbackCreatedOutcome(
            gateway,
            expectedVaultId,
            getActiveVaultId,
            outcome,
          ),
        );

        try {
          beforeWrite();
          const outcome = await materialisePendingAdventure(
            confirmation.envelope,
            {
              vault: gateway,
              choices: {
                ...choices,
                requestVaultId: expectedVaultId,
                getActiveVaultId,
                signal,
                beforeWrite,
              },
            },
          );
          if (signal?.aborted || !assertOwned()) {
            await rollbackCreatedOutcome(
              gateway,
              expectedVaultId,
              getActiveVaultId,
              outcome,
            );
            throw createCancelledAbortError();
          }
          return outcome;
        } catch (err) {
          capturedRollbackError = err;
          throw err;
        }
      },
    );

    const failure = formatClaimedFailure(result, capturedRollbackError);
    if (failure) return failure;
    if (result.status !== "ok")
      return { status: "error", message: "Import failed." };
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

function buildFallbackEntityData(
  draft: NonNullable<PendingAdventureEnvelope["fallbackDraft"]>,
): Record<string, unknown> {
  return {
    content: draft.content,
    lore: draft.lore ?? "",
    labels: draft.labels ?? ["imported-draft"],
    status: draft.status ?? "active",
    ...(draft.kind ? { kind: draft.kind } : {}),
    ...(draft.systemId ? { systemId: draft.systemId } : {}),
    ...(draft.metadata ? { metadata: draft.metadata } : {}),
  };
}

async function executeFallbackNoteCreate(
  vaultStore: AdventureImportRunnerDeps["vaultStore"],
  draft: NonNullable<PendingAdventureEnvelope["fallbackDraft"]>,
  expectedVaultId: string | null,
  assertOwned: () => boolean,
  signal: AbortSignal | undefined,
  registerRollback:
    | ((rollback: (value: string) => Promise<void>) => void)
    | undefined,
  onRollbackError: (err: unknown) => void,
): Promise<string> {
  if (signal?.aborted || !assertOwned()) {
    throw createCancelledAbortError();
  }
  const createdId = await vaultStore.createEntity(
    draft.type,
    draft.title,
    buildFallbackEntityData(draft),
  );
  registerRollback?.((id) =>
    rollbackFallbackNote(vaultStore, id, expectedVaultId),
  );
  if (signal?.aborted || !assertOwned()) {
    try {
      await rollbackFallbackNote(vaultStore, createdId, expectedVaultId);
    } catch (rollbackErr) {
      onRollbackError(rollbackErr);
      throw rollbackErr;
    }
    throw createCancelledAbortError();
  }
  return createdId;
}

export async function runClaimedFallbackNoteSave(
  confirmation: PendingAdventureConfirmation,
  draft: NonNullable<PendingAdventureEnvelope["fallbackDraft"]>,
  deps: AdventureImportRunnerDeps,
): Promise<ClaimedFallbackOutcome> {
  let capturedError: unknown = null;
  const expectedVaultId = confirmation.activeVaultId ?? null;
  const result = await deps.executeClaimed<string>(
    confirmation.fingerprint,
    confirmation.envelope.packageId,
    (assertOwned, signal, registerRollback) =>
      executeFallbackNoteCreate(
        deps.vaultStore,
        draft,
        expectedVaultId,
        assertOwned,
        signal,
        registerRollback,
        (err) => {
          capturedError = err;
        },
      ),
  );
  const failure = formatClaimedFailure(result, capturedError);
  if (failure) return failure;
  if (result.status !== "ok")
    return { status: "error", message: "Import failed." };
  deps.vaultStore.selectedEntityId = result.value;
  return {
    status: "ok",
    entityId: result.value,
    title: draft.title,
    vaultName: result.vaultName,
    isFirstRunVault: result.isFirstRunVault,
  };
}
