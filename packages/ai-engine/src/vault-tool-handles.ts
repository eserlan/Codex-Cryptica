import type {
  VaultToolDependencies,
  VaultToolHandleRegistry,
} from "./vault-tool-contract";

const MAX_TOOL_ID_CHARS = 256;
const MAX_HANDLE_REGISTRY_ENTRIES = 1024;

function hashLongId(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** Creates a bounded bi-directional handle registry for entity IDs exceeding tool field caps. */
export function createVaultToolHandleRegistry(
  maxEntries = MAX_HANDLE_REGISTRY_ENTRIES,
): VaultToolHandleRegistry {
  const fullToHandle = new Map<string, string>();
  const handleToFull = new Map<string, string>();
  let seq = 0;

  return {
    toHandle(fullId: string): string {
      if (fullId.length <= MAX_TOOL_ID_CHARS) return fullId;
      const existing = fullToHandle.get(fullId);
      if (existing) {
        fullToHandle.delete(fullId);
        fullToHandle.set(fullId, existing);
        return existing;
      }
      if (fullToHandle.size >= maxEntries) {
        const oldest = fullToHandle.keys().next();
        if (!oldest.done) {
          const removedHandle = fullToHandle.get(oldest.value);
          fullToHandle.delete(oldest.value);
          if (removedHandle) handleToFull.delete(removedHandle);
        }
      }
      let handle = `vt-ref-${++seq}-${hashLongId(fullId)}`;
      while (handleToFull.has(handle)) {
        handle = `vt-ref-${++seq}-${hashLongId(fullId)}`;
      }
      fullToHandle.set(fullId, handle);
      handleToFull.set(handle, fullId);
      return handle;
    },
    resolveId(handleOrId: string): string {
      return handleToFull.get(handleOrId) ?? handleOrId;
    },
  };
}

const fallbackHandleRegistries = new WeakMap<object, VaultToolHandleRegistry>();

function getHandleRegistry(
  deps: VaultToolDependencies,
): VaultToolHandleRegistry {
  if (deps.idHandles) return deps.idHandles;
  const key: object =
    deps.vault.entities ?? deps.vault.allEntities ?? deps.vault;
  let registry = fallbackHandleRegistries.get(key);
  if (!registry) {
    registry = createVaultToolHandleRegistry();
    fallbackHandleRegistries.set(key, registry);
  }
  return registry;
}

export function toToolId(fullId: string, deps: VaultToolDependencies): string {
  return getHandleRegistry(deps).toHandle(fullId);
}

export function resolveToolId(
  rawId: string,
  deps: VaultToolDependencies,
): string {
  return getHandleRegistry(deps).resolveId(rawId);
}
