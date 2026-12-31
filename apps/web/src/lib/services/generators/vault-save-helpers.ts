/** Shared multi-entity vault write primitives and transactional rollback. */

export interface MultiEntityVaultGateway<TType extends string> {
  createEntity(
    type: TType,
    title: string,
    data: {
      kind?: string;
      content?: string;
      lore?: string;
      labels?: string[];
      status?: "active" | "draft";
      visibility?: "visible" | "hidden";
    },
  ): Promise<string | { id: string }>;
  addConnection(
    sourceId: string,
    targetId: string,
    type: string,
    label?: string,
  ): Promise<unknown>;
  bulkDelete(ids: string[]): Promise<{
    failedIds: string[];
    cancelledIds: string[];
  }>;
  deleteInVault?: (
    vaultId: string,
    ids: string[],
  ) => Promise<{
    failedIds: string[];
    cancelledIds: string[];
  }>;
}

export function applyVisibilityLabels(
  labels: readonly string[],
  visibility?: "visible" | "hidden",
): string[] {
  const withoutHidden = labels.filter(
    (label) => label.trim().toLowerCase() !== "hidden",
  );
  if (visibility === "hidden") return [...withoutHidden, "hidden"];
  if (visibility === "visible") return withoutHidden;
  return [...labels];
}

export function createdEntityId(created: string | { id: string }): string {
  return typeof created === "string" ? created : created.id;
}

export function renameOccurrences(
  text: string,
  from: string,
  to: string,
): string {
  return from && from !== to ? text.split(from).join(to) : text;
}

export function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw signal.reason ?? new DOMException("Cancelled", "AbortError");
  }
}

export async function rollbackCreatedEntities<TType extends string>(
  vault: MultiEntityVaultGateway<TType>,
  created: string[],
  originalError: unknown,
  contextLabel: string,
  incompleteErrorMessage: string,
  shouldRollback: () => boolean = () => true,
  targetVaultId?: string | null,
): Promise<never> {
  const canDeleteInVault =
    typeof vault.deleteInVault === "function" &&
    typeof targetVaultId === "string" &&
    targetVaultId.length > 0;
  if (created.length > 0 && (canDeleteInVault || shouldRollback())) {
    let cleanup: Awaited<
      ReturnType<MultiEntityVaultGateway<TType>["bulkDelete"]>
    >;
    try {
      cleanup =
        canDeleteInVault && vault.deleteInVault && targetVaultId
          ? await vault.deleteInVault(targetVaultId, created)
          : await vault.bulkDelete(created);
    } catch (cleanupErr) {
      console.error(`Could not remove a partial ${contextLabel}:`, cleanupErr);
      throw new Error(incompleteErrorMessage, { cause: cleanupErr });
    }
    const remaining = [...cleanup.failedIds, ...cleanup.cancelledIds];
    if (remaining.length > 0) {
      console.error(
        `Could not remove all entities from a partial ${contextLabel}:`,
        remaining,
      );
      throw new Error(incompleteErrorMessage, { cause: originalError });
    }
  }
  throw originalError;
}
