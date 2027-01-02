import type { RequestEnvelope } from "schema";
import {
  planRelationshipEdit,
  type CommitRelationship,
} from "chat-bridge-engine";
import { runLockedVaultMutation } from "./chat-bridge-vault-mutations";
import { persistInactiveEntityWrite } from "./chat-bridge-vault-persistence";
import { locateAndReadOpfsEntity } from "./chat-bridge-vault-read";
import { resolveDb } from "./chat-bridge-vault-storage";
import type { InactiveVaultAccessDeps } from "./chat-bridge-vault-types";

/**
 * Changes or removes one link of an entry in a vault that is not open. The
 * vault stays locked from the read to the save, so that two requests cannot
 * both build on the same links.
 */
export function createInactiveVaultCommitRelationship(
  envelope: RequestEnvelope,
  deps: InactiveVaultAccessDeps,
): CommitRelationship {
  const { vaultId } = envelope;
  return async (command, current) => {
    const { sourceId, expectedVaultId } = command;
    if (
      !current() ||
      (expectedVaultId !== undefined && expectedVaultId !== vaultId)
    )
      return { status: "unavailable" };
    return runLockedVaultMutation<Awaited<ReturnType<CommitRelationship>>>(
      vaultId,
      deps,
      envelope,
      () => ({ status: "unavailable" }),
      async (vaultDir) => {
        const source = await locateAndReadOpfsEntity(
          vaultDir,
          vaultId,
          sourceId,
          resolveDb(deps),
        );
        if (!source) return { status: "invalid", reason: "missing_entity" };
        const plan = await planRelationshipEdit(command, source.connections);
        if (!current()) return { status: "unavailable" };
        if (deps.isEntityEditing?.(vaultId, sourceId))
          return { status: "editing" };
        if (!plan.ok) return plan.refusal;
        if (!plan.changed) return plan.saved;
        try {
          await persistInactiveEntityWrite(
            vaultDir,
            vaultId,
            { ...source, connections: plan.links },
            deps,
          );
        } catch {
          // The file may have been written before a later step failed.
          return { status: "unknown" };
        }
        return plan.saved;
      },
    );
  };
}
