import { parseExpectedVaultId } from "schema/src/chat-bridge-scope";

const vaultId = {
  type: "string",
  minLength: 1,
  maxLength: 128,
  description:
    "The vault to change, from list_vaults. Only needed when more than one vault is connected.",
};

const exportVaultId = {
  type: "string",
  minLength: 1,
  maxLength: 128,
  description:
    "Optional vault assertion from a preview or list_vaults; export is refused with vault_mismatch if another vault is now active.",
};

/** A tool that changes a vault, as a client sees it when several may be connected. */
export const withVaultField = (tool) => ({
  ...tool,
  inputSchema: {
    ...tool.inputSchema,
    properties: { ...tool.inputSchema.properties, vaultId },
  },
});

/** An outbound export tool that may assert the previewed vault in multi-vault mode. */
export const withExportVaultField = (tool) => ({
  ...tool,
  inputSchema: {
    ...tool.inputSchema,
    properties: { ...tool.inputSchema.properties, vaultId: exportVaultId },
  },
});

/**
 * Clients name the vault in `vaultId`. Between the relay and the app the same
 * value is called `expectedVaultId`, which no client may send itself.
 *
 * Returns null when the arguments are not valid.
 */
export function takeVaultField(args, isMultiVault) {
  if (!args || typeof args !== "object" || Array.isArray(args)) return { args };
  if (Object.hasOwn(args, "expectedVaultId")) return null;
  if (!Object.hasOwn(args, "vaultId")) return { args };
  const { vaultId: named, ...rest } = args;
  const expectedVaultId = isMultiVault ? parseExpectedVaultId(named) : null;
  return expectedVaultId === null ? null : { args: rest, expectedVaultId };
}
