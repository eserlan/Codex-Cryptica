import type { Entity, VaultMinimal } from "schema";
import type { AISearchService } from "./config";

export const MAX_VAULT_SEARCH_LIMIT = 10;
export const DEFAULT_VAULT_SEARCH_LIMIT = 5;
export const DEFAULT_MAX_CONNECTIONS_TO_EXAMINE = 200;
export interface VaultToolDeclaration {
  name: "search_vault" | "get_entity" | "get_connections";
  description: string;
  parameters: {
    type: "OBJECT";
    properties: Record<string, Record<string, unknown>>;
    required: string[];
  };
}

export const VAULT_TOOL_DECLARATIONS: readonly VaultToolDeclaration[] = [
  {
    name: "search_vault",
    description:
      "Search the user's local Codex vault for entities matching a query. Returns matching entity IDs, titles, types, and short excerpts.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: {
          type: "STRING",
          description: "Search keywords, entity name, title, or topic.",
        },
        limit: {
          type: "INTEGER",
          description: `Maximum number of results to return (1-${MAX_VAULT_SEARCH_LIMIT}, default ${DEFAULT_VAULT_SEARCH_LIMIT}).`,
        },
      },
      required: ["query"],
    },
  },
  {
    name: "get_entity",
    description:
      "Retrieve the full visible lore record for a single entity by its exact ID.",
    parameters: {
      type: "OBJECT",
      properties: {
        id: {
          type: "STRING",
          description: "The exact entity ID to fetch.",
        },
      },
      required: ["id"],
    },
  },
  {
    name: "get_connections",
    description:
      "List visible entities connected to a given entity ID, including relationship labels.",
    parameters: {
      type: "OBJECT",
      properties: {
        id: {
          type: "STRING",
          description:
            "The exact entity ID whose connections should be listed.",
        },
      },
      required: ["id"],
    },
  },
] as const;

export interface VaultToolCall {
  name: string;
  args?: Record<string, unknown>;
}

export type VaultToolSecrecyPolicy = "full" | "player-visible";

export interface VaultToolHandleRegistry {
  toHandle(fullId: string): string;
  resolveId(handleOrId: string): string;
}

export type VaultToolTemporalApplicability =
  | "established"
  | "historical"
  | "future"
  | "uncertain"
  | "contradictory";

export interface VaultToolTemporalPolicy {
  cacheKey: string;
  classifyEntity(entity: Entity): VaultToolTemporalApplicability | null;
  formatEntityDate?(
    entity: Entity,
    applicability: VaultToolTemporalApplicability,
  ): string | undefined;
}

export interface VaultToolMutationDelta {
  revision: number | string;
  unchanged?: boolean;
  dirtyIds?: ReadonlySet<string>;
  reset?: boolean;
}

export interface VaultToolDependencies {
  vault: VaultMinimal;
  searchService?: AISearchService;
  loadEntityContent?: (
    id: string,
    signal?: AbortSignal,
  ) => Promise<{ content?: string; lore?: string } | undefined>;
  getEntity?: (id: string) => Entity | undefined;
  signal?: AbortSignal;
  excludeIds?: ReadonlySet<string>;
  /** Secrecy projection policy for tool results; Adventure AI GM enforces "player-visible". */
  secrecyPolicy?: VaultToolSecrecyPolicy;
  /** Application-authorized hidden entity IDs permitted through player-visible projection (still excludes lore). */
  authorizedEntityIds?: ReadonlySet<string>;
  /** Session world-date policy binding search, lookup, connections, and links to period canon. */
  temporalPolicy?: VaultToolTemporalPolicy;
  /** Optional incremental mutation tracker avoiding repeated whole-vault stamp scans. */
  resolveDirtyEntities?: (
    sinceRevision?: number | string,
  ) => VaultToolMutationDelta | undefined;
  /** Optional stable owner object keying incremental search state across array rebuilds. */
  vaultCacheKey?: object;
  /** Optional handle registry preserving exact multi-hop lookups for long IDs. */
  idHandles?: VaultToolHandleRegistry;
  /** Optional limits for callers that need a smaller per-call work budget. */
  maxEntityContentChars?: number;
  maxConnectionsToExamine?: number;
  maxSearchEntitiesToExamine?: number;
  maxSearchEntitiesToTokenize?: number;
  maxSearchCharsToIndex?: number;
  yieldBatch?: () => Promise<void>;
}

export interface VaultToolExecutionResult {
  ok: boolean;
  name: string;
  entityIds: string[];
  privateLore?: string;
  /** Structured GM-only text returned in `response` (plus `lore`), used by Adventure secrecy guards. */
  gmOnlyTexts?: string[];
  response: Record<string, unknown>;
}
