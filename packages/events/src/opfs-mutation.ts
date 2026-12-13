export interface OpfsMutationEvent {
  type: "put" | "delete";
  vaultId: string;
  filePath: string;
}

export type OpfsMutationListener = (event: OpfsMutationEvent) => void;

const listeners = new Set<OpfsMutationListener>();

/**
 * Subscribe to post-commit OPFS file mutations without using AppEventBus,
 * keeping background mirror subscriptions intact across vaultEventBus.reset().
 */
export function onOpfsMutation(listener: OpfsMutationListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Notify listeners of a committed OPFS file mutation.
 * Listener errors are isolated and logged so OPFS writes never fail.
 */
export function emitOpfsMutation(event: OpfsMutationEvent): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener(event);
    } catch (err) {
      console.warn("[OPFS] Mutation listener failed", err);
    }
  }
}
