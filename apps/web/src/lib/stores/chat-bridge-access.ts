import { InactiveVaultAccessProvider } from "#lib/services/chat-bridge-inactive-source.js";
import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
import {
  createActiveOnlyVaultAccessProvider,
  type SavedShare,
  type VaultAccessProvider,
} from "chat-bridge-engine";
import type { ChatBridgeStoreDependencies } from "./chat-bridge-types";
function isMultiVaultEnabled(deps: ChatBridgeStoreDependencies): boolean {
  return (
    deps.isMultiVaultEnabled ??
    (() => featureFlags.isEnabled("chatBridgeMultiVault"))
  )();
}
export function createChatBridgeVaultAccess(
  deps: ChatBridgeStoreDependencies,
  share: () => SavedShare | null,
): VaultAccessProvider {
  const isMultiVault = () => isMultiVaultEnabled(deps);
  let inactiveProvider: InactiveVaultAccessProvider | null = null;
  const activeOnlyProvider = createActiveOnlyVaultAccessProvider(deps.source);
  const resolveProvider = (): VaultAccessProvider => {
    if (isMultiVault()) {
      inactiveProvider ??= new InactiveVaultAccessProvider({
        isMultiVaultEnabled: isMultiVault,
        isAiDisabled: async () => !deps.isAllowed(),
        getActiveVaultId: () => deps.source.activeVaultId(),
        getSessionKey: () => share()?.key ?? null,
      });
      return inactiveProvider;
    }
    return activeOnlyProvider;
  };
  return (
    deps.vaultAccess ?? {
      getAvailability: (vaultId) => resolveProvider().getAvailability(vaultId),
      openScopedSource: (envelope) =>
        resolveProvider().openScopedSource(envelope),
    }
  );
}
export function getAuthorisedVaultIds(
  deps: ChatBridgeStoreDependencies,
  share: SavedShare | null,
): string[] {
  if (!isMultiVaultEnabled(deps) || !share) {
    return share ? [share.grant.vaultId] : [];
  }
  const grantsStore = deps.grantsStore;
  if (!hasGrantQueries(grantsStore)) return [share.grant.vaultId];
  if (grantsStore.corrupt) return [];
  const connectionId = share.key.split(".")[0];
  if (!grantsStore.registry.connections[connectionId]) {
    return [share.grant.vaultId];
  }
  return grantsStore
    .grantsForConnection(connectionId)
    .filter((grant) => grantsStore.isGrantActive(grant))
    .map((grant) => grant.vaultId);
}

type GrantsStore = NonNullable<ChatBridgeStoreDependencies["grantsStore"]>;
function hasGrantQueries(
  store: GrantsStore | undefined,
): store is GrantsStore & {
  [K in "registry" | "grantsForConnection" | "isGrantActive"]-?: NonNullable<
    GrantsStore[K]
  >;
} {
  return !!(
    store &&
    store.registry &&
    store.grantsForConnection &&
    store.isGrantActive
  );
}
