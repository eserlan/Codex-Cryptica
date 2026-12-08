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

  const generateToolTurn =
    typeof textGeneration.generateToolTurn === "function"
      ? (request: TextGenerationToolTurnRequest) =>
          textGeneration.generateToolTurn!({
            ...request,
            guestMode: true,
            messages: snapshotValue(request.messages),
            tools: request.tools ? snapshotValue(request.tools) : undefined,
          })
      : undefined;

  const executeVaultTool = async (
    call: VaultToolCall,
    dependencies?: { signal?: AbortSignal },
  ) => {
    const entities = snapshotValue(vault.entities ?? {});
    const allEntities = vault.allEntities
      ? snapshotValue(vault.allEntities)
      : Object.values(entities);
    const excludeIds = new Set<string>();
    for (const entity of allEntities) {
      const vis = (entity as { visibility?: string }).visibility;
      if (vis === "hidden" || vis === "gm-only") {
        excludeIds.add(entity.id);
      }
    }
    return executeVaultToolCall(call, {
      vault: {
        activeVaultId: vault.activeVaultId ?? undefined,
        selectedEntityId: vault.selectedEntityId ?? null,
        entities,
        allEntities,
        inboundConnections: vault.inboundConnections
          ? snapshotValue(vault.inboundConnections)
          : {},
        defaultVisibility: vault.defaultVisibility ?? "hidden",
        isGuest: true,
      },
      searchService,
      signal: dependencies?.signal,
      excludeIds,
      getEntity: (id) => vault.entities?.[id],
      loadEntityContent: vault.loadEntityContent
        ? async (id, signal) => {
            if (signal?.aborted) {
              const error = new Error("Vault tool execution aborted");
              error.name = "AbortError";
              throw error;
            }
            const vaultId = vault.activeVaultId;
            const entitiesRef = vault.entities;
            await vault.loadEntityContent?.(id);
            if (signal?.aborted) return undefined;
            if (
              vault.activeVaultId !== vaultId ||
              vault.entities !== entitiesRef
            ) {
              return undefined;
            }
            const entity = vault.entities?.[id];
            return entity ? { content: entity.content } : undefined;
          }
        : undefined,
    });
  };

  return {
    vaultToolDeclarations: VAULT_TOOL_DECLARATIONS,
    ...(generateToolTurn ? { generateToolTurn } : {}),
    executeVaultTool,
  };
}
