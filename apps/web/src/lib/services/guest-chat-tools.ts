import {
  VAULT_TOOL_DECLARATIONS,
  executeVaultToolCall,
  type VaultToolCall,
} from "@codex/ai-engine/vault-tools";
import type { AISearchService } from "@codex/ai-engine/config";
import type {
  Entity,
  TextGenerationToolTurnRequest,
  VaultMinimal,
} from "schema";

export interface GuestChatToolVaultSource {
  activeVaultId?: string | null;
  selectedEntityId?: string | null;
  entities?: Record<string, Entity>;
  allEntities?: Entity[];
  inboundConnections?: VaultMinimal["inboundConnections"];
  defaultVisibility?: VaultMinimal["defaultVisibility"];
  isGuest?: boolean;
  loadEntityContent?: (id: string) => Promise<unknown>;
}

export interface GuestChatToolTextGenerationSource {
  generateToolTurn?: (request: TextGenerationToolTurnRequest) => Promise<{
    text?: string;
    functionCalls?: Array<{ name: string; args?: Record<string, unknown> }>;
  }>;
}

function snapshotValue<T>(value: T): T {
  if (typeof $state !== "undefined" && typeof $state.snapshot === "function") {
    return $state.snapshot(value) as T;
  }
  return value;
}

/**
 * Builds strictly guest-scoped vault tool-calling dependencies for Guest
 * Character Chat. Always enforces `isGuest: true` and `guestMode: true` so
 * hidden / `gm-only` entities, hidden connections, and GM `lore` fields can
 * never be returned — even when executed on the host.
 */
export function buildGuestChatToolDependencies(options: {
  vault: GuestChatToolVaultSource;
  textGeneration: GuestChatToolTextGenerationSource;
  searchService?: AISearchService;
}) {
  const { vault, textGeneration, searchService } = options;
  const requestVaultId = vault.activeVaultId;
  // VaultViews.entities synthesizes a new merged map on every guest-mode read.
  // Its allEntities view is stable until the underlying guest/host collections
  // change, so use that as the request identity when available.
  const requestEntitiesRef = vault.allEntities ?? vault.entities;
  const entities = snapshotValue(vault.entities ?? {});
  const allEntities = vault.allEntities
    ? snapshotValue(vault.allEntities)
    : Object.values(entities);
  const inboundConnections = vault.inboundConnections
    ? snapshotValue(vault.inboundConnections)
    : {};
  const defaultVisibility = vault.defaultVisibility ?? "hidden";
  const selectedEntityId = vault.selectedEntityId ?? null;

  const assertRequestVaultIsCurrent = () => {
    if (
      vault.activeVaultId === requestVaultId &&
      (vault.allEntities ?? vault.entities) === requestEntitiesRef
    )
      return;
    const error = new Error("Guest chat vault changed during the request");
    error.name = "AbortError";
    throw error;
  };

  const generateToolTurn =
    typeof textGeneration.generateToolTurn === "function"
      ? async (request: TextGenerationToolTurnRequest) => {
          assertRequestVaultIsCurrent();
          const result = await textGeneration.generateToolTurn!({
            ...request,
            guestMode: true,
            messages: snapshotValue(request.messages),
            tools: request.tools ? snapshotValue(request.tools) : undefined,
          });
          assertRequestVaultIsCurrent();
          return result;
        }
      : undefined;

  const executeVaultTool = async (
    call: VaultToolCall,
    dependencies?: { signal?: AbortSignal },
  ) => {
    assertRequestVaultIsCurrent();
    const excludeIds = new Set<string>();
    for (const entity of allEntities) {
      const vis = (entity as { visibility?: string }).visibility;
      if (vis === "hidden" || vis === "gm-only") {
        excludeIds.add(entity.id);
      }
    }
    const result = await executeVaultToolCall(call, {
      vault: {
        activeVaultId: requestVaultId ?? undefined,
        selectedEntityId,
        entities,
        allEntities,
        inboundConnections,
        defaultVisibility,
        isGuest: true,
      },
      searchService,
      signal: dependencies?.signal,
      excludeIds,
      getEntity: (id) => entities[id],
      maxEntityContentChars: 8_000,
      maxConnectionsToExamine: 100,
      loadEntityContent: vault.loadEntityContent
        ? async (id, signal) => {
            assertRequestVaultIsCurrent();
            if (signal?.aborted) {
              const error = new Error("Vault tool execution aborted");
              error.name = "AbortError";
              throw error;
            }
            await vault.loadEntityContent?.(id);
            if (signal?.aborted) return undefined;
            assertRequestVaultIsCurrent();
            const entity = vault.entities?.[id];
            return entity ? { content: entity.content } : undefined;
          }
        : undefined,
    });
    assertRequestVaultIsCurrent();
    return result;
  };

  return {
    vaultToolDeclarations: VAULT_TOOL_DECLARATIONS,
    ...(generateToolTurn ? { generateToolTurn } : {}),
    executeVaultTool,
  };
}
