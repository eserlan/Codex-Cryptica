import {
  getConnectionProposer,
  getConnectionProposerGeneration,
  hasConnectionProposer,
  setConnectionProposer,
  type ConnectionProposer,
} from "./hooks";

export type ConnectionProposerLoader = () => Promise<ConnectionProposer | void>;

let connectionProposerPromise: Promise<ConnectionProposer> | undefined;
let cachedGeneration = -1;

/**
 * Lazily loads and registers the connection proposer once, clearing the cached
 * promise on failure or hook reset so subsequent callers can retry cleanly.
 */
export function loadConnectionProposer(
  loader: ConnectionProposerLoader = async () => {
    const mod = await import("../proposer.svelte.js");
    return mod.proposerStore;
  },
): Promise<ConnectionProposer> {
  if (hasConnectionProposer()) {
    return Promise.resolve(getConnectionProposer());
  }
  const generation = getConnectionProposerGeneration();
  if (!connectionProposerPromise || cachedGeneration !== generation) {
    cachedGeneration = generation;
    const pending: Promise<ConnectionProposer> = Promise.resolve()
      .then(() => loader())
      .then((loaded) => {
        if (getConnectionProposerGeneration() !== generation) {
          throw new Error("Connection proposer load was superseded");
        }
        const resolved = hasConnectionProposer()
          ? getConnectionProposer()
          : (loaded ?? null);
        if (!resolved) {
          throw new Error("Connection proposer failed to register");
        }
        setConnectionProposer(resolved);
        return resolved;
      })
      .catch((error: unknown) => {
        if (connectionProposerPromise === pending) {
          connectionProposerPromise = undefined;
        }
        throw error;
      });
    connectionProposerPromise = pending;
  }
  return connectionProposerPromise;
}

export async function proposeConnectionsForEntity(
  entityId: string,
  options?: { apply?: boolean; analysisText?: string },
) {
  const proposerStore = await loadConnectionProposer();
  if (options?.apply) {
    return proposerStore.analyzeAndApplyEntityById(
      entityId,
      options.analysisText,
    );
  }
  return proposerStore.analyzeEntityById(
    entityId,
    false,
    options?.analysisText,
  );
}
