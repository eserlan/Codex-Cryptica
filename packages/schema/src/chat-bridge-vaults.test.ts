import { describe, expect, it } from "bun:test";
import {
  CAPABILITY_GROUP_NAMES,
  GET_VAULT_CONTEXT_TOOL_NAME,
  getActiveVaultTool,
  getVaultContextTool,
  listVaultsTool,
  parseGetActiveVaultArgs,
  parseGetVaultContextArgs,
  parseListVaultsArgs,
  parseSwitchVaultArgs,
  parseVaultAvailabilityProbeRequest,
  parseVaultAvailabilityProbeResponse,
  switchVaultTool,
  VAULT_CONTEXT_TOOL_NAMES,
  vaultContextTools,
} from "./chat-bridge-vaults";

describe("chat-bridge-vaults (#6702)", () => {
  it("defines tool schemas and annotations accurately", () => {
    expect(vaultContextTools.map((t) => t.name)).toEqual([
      "list_vaults",
      "get_active_vault",
      "switch_vault",
    ]);
    expect(VAULT_CONTEXT_TOOL_NAMES).toEqual(
      new Set(["list_vaults", "get_active_vault", "switch_vault"]),
    );

    expect(listVaultsTool.annotations).toEqual({
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    });
    expect(listVaultsTool.inputSchema).toEqual({
      type: "object",
      properties: {},
      additionalProperties: false,
    });

    expect(getActiveVaultTool.annotations).toEqual({
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    });
    expect(getActiveVaultTool.inputSchema).toEqual({
      type: "object",
      properties: {},
      additionalProperties: false,
    });

    expect(switchVaultTool.annotations).toEqual({
      readOnlyHint: false,
      openWorldHint: false,
      destructiveHint: false,
    });
    expect(switchVaultTool.inputSchema).toEqual({
      type: "object",
      required: ["vaultId"],
      additionalProperties: false,
      properties: {
        vaultId: {
          type: "string",
          minLength: 1,
          maxLength: 128,
          description: "Authorised vault ID from list_vaults.",
        },
      },
    });
  });

  it("strictly validates list_vaults and get_active_vault arguments", () => {
    expect(parseListVaultsArgs(undefined)).toEqual({});
    expect(parseListVaultsArgs({})).toEqual({});
    expect(parseGetActiveVaultArgs(undefined)).toEqual({});
    expect(parseGetActiveVaultArgs({})).toEqual({});

    for (const bad of [null, [], "x", 1, { extra: true }, { vaultId: "a" }]) {
      expect(parseListVaultsArgs(bad)).toBeNull();
      expect(parseGetActiveVaultArgs(bad)).toBeNull();
    }
  });

  it("strictly validates switch_vault arguments and rejects malformed/control-char IDs", () => {
    expect(parseSwitchVaultArgs({ vaultId: "vault-demo" })).toEqual({
      vaultId: "vault-demo",
    });
    expect(parseSwitchVaultArgs({ vaultId: "v".repeat(128) })).toEqual({
      vaultId: "v".repeat(128),
    });

    for (const bad of [
      undefined,
      null,
      [],
      {},
      { vaultId: "" },
      { vaultId: "   " },
      { vaultId: " vault-a" },
      { vaultId: "vault-a " },
      { vaultId: "vault\na" },
      { vaultId: "vault\0a" },
      { vaultId: "vault\x7fa" },
      { vaultId: "v".repeat(129) },
      { vaultId: 42 },
      { vaultId: "vault-a", extra: 1 },
    ]) {
      expect(parseSwitchVaultArgs(bad)).toBeNull();
    }
  });

  it("validates vault_availability probe request and filters response strictly to allowedVaultIds", () => {
    expect(
      parseVaultAvailabilityProbeRequest({
        vaultIds: ["vault-a", "vault-b", "vault-a"],
      }),
    ).toEqual({ vaultIds: ["vault-a", "vault-b"] });
    expect(
      parseVaultAvailabilityProbeRequest({ vaultIds: ["bad\nid"] }),
    ).toBeNull();
    expect(
      parseVaultAvailabilityProbeRequest({ vaultIds: ["vault-a"], extra: 1 }),
    ).toBeNull();

    const parsed = parseVaultAvailabilityProbeResponse(
      {
        statuses: [
          {
            vaultId: "vault-a",
            displayName: "Demo Campaign",
            availability: "ready",
          },
          {
            vaultId: "vault-ungranted",
            displayName: "Secret Vault",
            availability: "ready",
          },
          {
            vaultId: "vault-b",
            displayName: "Publishing",
            availability: "deleted",
            reason: "vault_removed",
          },
        ],
      },
      new Set(["vault-a", "vault-b"]),
    );
    expect(parsed).toEqual({
      statuses: [
        {
          vaultId: "vault-a",
          displayName: "Demo Campaign",
          availability: "ready",
        },
        {
          vaultId: "vault-b",
          displayName: "Publishing",
          availability: "unavailable",
          reason: "vault_removed",
        },
      ],
    });
  });
});

describe("get_vault_context contract (#6874)", () => {
  it("exposes tool constant, schema, title, and read-only annotations without changing vaultContextTools", () => {
    expect(GET_VAULT_CONTEXT_TOOL_NAME).toBe("get_vault_context");
    expect(getVaultContextTool.name).toBe(GET_VAULT_CONTEXT_TOOL_NAME);
    expect(getVaultContextTool.title).toBe("Check vault and capabilities");
    expect(typeof getVaultContextTool.description).toBe("string");
    expect(getVaultContextTool.description.length).toBeGreaterThan(20);
    expect(getVaultContextTool.annotations).toEqual({
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    });
    expect(getVaultContextTool.inputSchema).toEqual({
      type: "object",
      properties: {},
      additionalProperties: false,
    });

    expect(CAPABILITY_GROUP_NAMES).toEqual([
      "reads",
      "diagnostics",
      "writes",
      "foregroundWrites",
      "directImageTransfer",
      "outboundImages",
      "vaultSwitching",
    ]);

    expect(vaultContextTools.map((t) => t.name)).toEqual([
      "list_vaults",
      "get_active_vault",
      "switch_vault",
    ]);
    expect(VAULT_CONTEXT_TOOL_NAMES).toEqual(
      new Set(["list_vaults", "get_active_vault", "switch_vault"]),
    );
  });

  it("strictly validates get_vault_context arguments", () => {
    expect(parseGetVaultContextArgs(undefined)).toEqual({});
    expect(parseGetVaultContextArgs({})).toEqual({});

    const protoObj = Object.create({ vaultId: "proto-vault" });
    for (const bad of [
      null,
      [],
      "x",
      1,
      true,
      { vaultId: "x" },
      { extra: true },
      protoObj,
      JSON.parse('{"__proto__":{"polluted":true}}'),
    ]) {
      expect(parseGetVaultContextArgs(bad)).toBeNull();
    }
  });
});
