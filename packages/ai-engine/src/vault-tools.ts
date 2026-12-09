import { parseIdOnlyArgs, parseSearchVaultArgs } from "./vault-tool-arguments";
import { runGetConnections } from "./vault-tool-connections";
import type {
  VaultToolCall,
  VaultToolDependencies,
  VaultToolExecutionResult,
} from "./vault-tool-contract";
import { runGetEntity } from "./vault-tool-entity";
import { runSearchVault } from "./vault-tool-search";

export {
  DEFAULT_MAX_CONNECTIONS_TO_EXAMINE,
  DEFAULT_VAULT_SEARCH_LIMIT,
  MAX_VAULT_SEARCH_LIMIT,
  VAULT_TOOL_DECLARATIONS,
} from "./vault-tool-contract";
export type {
  VaultToolCall,
  VaultToolDeclaration,
  VaultToolDependencies,
  VaultToolExecutionResult,
  VaultToolHandleRegistry,
  VaultToolMutationDelta,
  VaultToolSecrecyPolicy,
  VaultToolTemporalApplicability,
  VaultToolTemporalPolicy,
} from "./vault-tool-contract";
export { createVaultToolHandleRegistry } from "./vault-tool-handles";

export { isRetrievalEntityVisible } from "./context-retrieval-records";

/**
 * Executes a single read-only vault tool call locally against the active vault.
 * Always enforces `isRetrievalEntityVisible` and returns structured `{ error }`
 * payloads on unknown tools, invalid arguments, or missing/hidden entities.
 */
export async function executeVaultToolCall(
  call: VaultToolCall,
  deps: VaultToolDependencies,
): Promise<VaultToolExecutionResult> {
  const rawArgs = call.args ?? {};

  switch (call.name) {
    case "search_vault": {
      const parsed = parseSearchVaultArgs(rawArgs);
      if (!parsed.ok) {
        return {
          ok: false,
          name: call.name,
          entityIds: [],
          response: {
            error: `Invalid arguments for search_vault: ${parsed.error}`,
          },
        };
      }
      return runSearchVault(parsed.data, deps);
    }
    case "get_entity": {
      const parsed = parseIdOnlyArgs(rawArgs);
      if (!parsed.ok) {
        return {
          ok: false,
          name: call.name,
          entityIds: [],
          response: {
            error: `Invalid arguments for get_entity: ${parsed.error}`,
          },
        };
      }
      return runGetEntity(parsed.data, deps);
    }
    case "get_connections": {
      const parsed = parseIdOnlyArgs(rawArgs);
      if (!parsed.ok) {
        return {
          ok: false,
          name: call.name,
          entityIds: [],
          response: {
            error: `Invalid arguments for get_connections: ${parsed.error}`,
          },
        };
      }
      return runGetConnections(parsed.data, deps);
    }
    default:
      return {
        ok: false,
        name: call.name,
        entityIds: [],
        response: { error: `Unknown tool: ${call.name}` },
      };
  }
}
