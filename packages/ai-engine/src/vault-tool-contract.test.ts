import { describe, expect, it } from "vitest";
import {
  DEFAULT_MAX_CONNECTIONS_TO_EXAMINE,
  DEFAULT_VAULT_SEARCH_LIMIT,
  MAX_VAULT_SEARCH_LIMIT,
  VAULT_TOOL_DECLARATIONS,
} from "./vault-tool-contract";
import * as publicTools from "./vault-tools";

describe("vault tool contract", () => {
  it("preserves the public declarations and defaults through the original entry point", () => {
    expect(Object.keys(publicTools).sort()).toEqual([
      "DEFAULT_MAX_CONNECTIONS_TO_EXAMINE",
      "DEFAULT_VAULT_SEARCH_LIMIT",
      "MAX_VAULT_SEARCH_LIMIT",
      "VAULT_TOOL_DECLARATIONS",
      "createVaultToolHandleRegistry",
      "executeVaultToolCall",
      "hasSearchablePlayerSafeEntities",
      "isRetrievalEntityVisible",
    ]);
    expect(publicTools.VAULT_TOOL_DECLARATIONS).toBe(VAULT_TOOL_DECLARATIONS);
    expect(publicTools.MAX_VAULT_SEARCH_LIMIT).toBe(MAX_VAULT_SEARCH_LIMIT);
    expect(publicTools.DEFAULT_VAULT_SEARCH_LIMIT).toBe(
      DEFAULT_VAULT_SEARCH_LIMIT,
    );
    expect(publicTools.DEFAULT_MAX_CONNECTIONS_TO_EXAMINE).toBe(
      DEFAULT_MAX_CONNECTIONS_TO_EXAMINE,
    );
    expect([
      MAX_VAULT_SEARCH_LIMIT,
      DEFAULT_VAULT_SEARCH_LIMIT,
      DEFAULT_MAX_CONNECTIONS_TO_EXAMINE,
    ]).toEqual([10, 5, 200]);
    expect(
      VAULT_TOOL_DECLARATIONS.map(({ name, parameters }) => [
        name,
        parameters.required,
      ]),
    ).toEqual([
      ["search_vault", ["query"]],
      ["get_entity", ["id"]],
      ["get_connections", ["id"]],
    ]);
    expect(
      VAULT_TOOL_DECLARATIONS[0].parameters.properties.limit.description,
    ).toBe("Maximum number of results to return (1-10, default 5).");
  });
});
