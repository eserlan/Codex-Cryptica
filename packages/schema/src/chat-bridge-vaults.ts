import {
  MAX_VAULT_ID_LENGTH,
  type VaultGrantScope,
} from "./chat-bridge-grants";
import { parseExpectedVaultId } from "./chat-bridge-scope";

export const VAULT_AVAILABILITY_STATES = [
  "ready",
  "paused",
  "unavailable",
  "permission_required",
] as const;

export type VaultAvailability = (typeof VAULT_AVAILABILITY_STATES)[number];

export const VAULT_SELECTION_STATES = [
  "ready",
  "paused",
  "unavailable",
  "no_selection",
] as const;

export type VaultSelectionState = (typeof VAULT_SELECTION_STATES)[number];

export const VAULT_NOT_AUTHORISED_ERROR_CODE = "vault_not_authorised" as const;

export const VAULT_NOT_AUTHORISED_MESSAGE =
  "That vault is not available on this connection. Call list_vaults to see authorised vaults.";

export interface VaultSummaryItem {
  vaultId: string;
  displayName: string;
  scope: VaultGrantScope;
  availability: VaultAvailability;
  reason?: string;
  active: boolean;
  expiresAt: number;
}

export interface ListVaultsResponse {
  vaults: VaultSummaryItem[];
  activeVaultId: string | null;
  selectionState: VaultSelectionState;
}

export interface GetActiveVaultResponse {
  selected: boolean;
  vaultId: string | null;
  displayName: string | null;
  scope: VaultGrantScope | null;
  state: VaultSelectionState;
  reason?: string;
}

export interface SwitchVaultInput {
  vaultId: string;
}

export interface SwitchVaultResponse {
  switched: true;
  vaultId: string;
  displayName: string | null;
  scope: VaultGrantScope;
  availability: VaultAvailability;
  selectionVersion: number;
  reason?: string;
}

export interface SwitchVaultErrorResponse {
  isError: true;
  status: "unavailable";
  errorCode: typeof VAULT_NOT_AUTHORISED_ERROR_CODE;
  message: string;
}

export interface VaultAvailabilityProbeRequest {
  vaultIds: string[];
}

export interface VaultAvailabilityProbeEntry {
  vaultId: string;
  displayName: string | null;
  availability: VaultAvailability;
  reason?: string;
}

export interface VaultAvailabilityProbeResponse {
  statuses: VaultAvailabilityProbeEntry[];
}

export const listVaultsTool = {
  name: "list_vaults",
  title: "List vaults",
  description:
    "List the Codex Cryptica vaults authorised for this connection, including each vault's access scope, current availability, and which vault is active in this session. Never reveals unshared or revoked vaults.",
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    destructiveHint: false,
  },
  inputSchema: {
    type: "object",
    properties: {},
    additionalProperties: false,
  },
} as const;

export const getActiveVaultTool = {
  name: "get_active_vault",
  title: "Get active vault",
  description:
    "Return the currently selected vault context for this MCP session, including its scope and availability, or no_selection if no vault is selected.",
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    destructiveHint: false,
  },
  inputSchema: {
    type: "object",
    properties: {},
    additionalProperties: false,
  },
} as const;

export const switchVaultTool = {
  name: "switch_vault",
  title: "Switch vault",
  description:
    "Switch this MCP session's active vault context to another authorised vault ID returned by list_vaults without changing the Codex Cryptica UI or reauthorising. Always inspect availability before reading or changing anything. While more than one vault is connected, every change must also name its vault in vaultId.",
  annotations: {
    readOnlyHint: false,
    openWorldHint: false,
    destructiveHint: false,
  },
  inputSchema: {
    type: "object",
    required: ["vaultId"],
    additionalProperties: false,
    properties: {
      vaultId: {
        type: "string",
        minLength: 1,
        maxLength: MAX_VAULT_ID_LENGTH,
        description: "Authorised vault ID from list_vaults.",
      },
    },
  },
} as const;

export const vaultContextTools = [
  listVaultsTool,
  getActiveVaultTool,
  switchVaultTool,
] as const;

export const VAULT_CONTEXT_TOOL_NAMES = new Set<string>([
  listVaultsTool.name,
  getActiveVaultTool.name,
  switchVaultTool.name,
]);

export const GET_VAULT_CONTEXT_TOOL_NAME = "get_vault_context" as const;

export const getVaultContextTool = {
  name: GET_VAULT_CONTEXT_TOOL_NAME,
  title: "Check vault and capabilities",
  description:
    "Inspect the active vault context, granted OAuth scopes, consent state, tab/background runtime readiness, and per-capability availability for this MCP session. Works in both single-vault and multi-vault sessions and never reveals unshared or revoked vaults.",
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    destructiveHint: false,
  },
  inputSchema: {
    type: "object",
    properties: {},
    additionalProperties: false,
  },
} as const;

export const CAPABILITY_GROUP_NAMES = [
  "reads",
  "diagnostics",
  "writes",
  "foregroundWrites",
  "directImageTransfer",
  "outboundImages",
  "vaultSwitching",
] as const;

export type CapabilityGroupName = (typeof CAPABILITY_GROUP_NAMES)[number];

export type CapabilityGroupStatus =
  | "ready"
  | "background_only"
  | "tab_offline"
  | "consent_required"
  | "outdated"
  | "paused"
  | "scope_required"
  | "disabled"
  | "unavailable"
  | "unknown";

export interface VaultContextCapabilityEntry {
  available: boolean;
  status: CapabilityGroupStatus;
  requires: string[];
  consented?: boolean;
  reason?: string;
}

export type VaultContextCapabilityMap = Record<
  CapabilityGroupName,
  VaultContextCapabilityEntry
>;

export interface GetVaultContextResponse {
  mode: "single_vault" | "multi_vault";
  multiVaultEnabled: boolean;
  grantsRegistered: boolean;
  authorisedVaultCount: number;
  selectionState: VaultSelectionState | "legacy_single_vault" | "single_vault";
  selectionVersion: number;
  grantVersion: number;
  selectedVaultId: string | null;
  activeVault: {
    vaultId: string;
    displayName: string | null;
    scope: VaultGrantScope;
    availability: VaultAvailability;
    expiresAt: number;
    reason?: string;
  } | null;
  oauth: {
    scopes: string[];
    canWrite: boolean;
    effectiveScope: VaultGrantScope | "none";
  };
  relay: {
    name: string;
    version: string;
    supportedMcpProtocolVersions: string[];
    expectedBridgeProtocolVersion: number;
  };
  clientRuntime: {
    tabOnline: boolean;
    socketCount: number;
    tabLive: boolean;
    tabVisible: boolean;
    paused: boolean;
    wrongVaultActive: boolean;
    foregroundMeta: {
      protocolVersion: number | null;
      clientVersion: string | null;
      capabilities: string[];
    } | null;
    backgroundMeta: {
      protocolVersion: number | null;
      clientVersion: string | null;
      capabilities: string[];
    } | null;
    backgroundWorker: {
      pushSubscribed: boolean;
      seenRecently: boolean;
    };
    compatibility: "current" | "outdated" | "offline" | "unknown";
    missingCapabilities: string[];
    reason?: string;
  };
  capabilities: VaultContextCapabilityMap;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function parseEmptyArgs(raw: unknown): Record<string, never> | null {
  if (raw === undefined) return {};
  if (!isPlainObject(raw) || Object.keys(raw).length > 0) return null;
  return {};
}

export function parseListVaultsArgs(
  raw: unknown,
): Record<string, never> | null {
  return parseEmptyArgs(raw);
}

export function parseGetActiveVaultArgs(
  raw: unknown,
): Record<string, never> | null {
  return parseEmptyArgs(raw);
}

export function parseGetVaultContextArgs(
  raw: unknown,
): Record<string, never> | null {
  return parseEmptyArgs(raw);
}

export function parseSwitchVaultArgs(raw: unknown): SwitchVaultInput | null {
  if (!isPlainObject(raw)) return null;
  const keys = Object.keys(raw);
  if (keys.length !== 1 || !Object.hasOwn(raw, "vaultId")) return null;
  const vaultId = parseExpectedVaultId(raw.vaultId);
  if (vaultId === null) return null;
  return { vaultId };
}

export function parseVaultAvailabilityProbeRequest(
  raw: unknown,
): VaultAvailabilityProbeRequest | null {
  if (!isPlainObject(raw)) return null;
  const keys = Object.keys(raw);
  if (keys.length !== 1 || !Object.hasOwn(raw, "vaultIds")) return null;
  if (!Array.isArray(raw.vaultIds) || raw.vaultIds.length > 64) return null;
  const vaultIds: string[] = [];
  const seen = new Set<string>();
  for (const item of raw.vaultIds) {
    const parsed = parseExpectedVaultId(item);
    if (parsed === null) return null;
    if (!seen.has(parsed)) {
      seen.add(parsed);
      vaultIds.push(parsed);
    }
  }
  return { vaultIds };
}

function sanitizeSafeLabel(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength || hasControlChars(trimmed)) {
    return null;
  }
  return trimmed;
}

function parseVaultAvailabilityState(
  rawAvailability: unknown,
): VaultAvailability {
  if (
    typeof rawAvailability === "string" &&
    (VAULT_AVAILABILITY_STATES as readonly string[]).includes(rawAvailability)
  ) {
    return rawAvailability as VaultAvailability;
  }
  return "unavailable";
}

function parseAvailabilityEntry(
  entry: unknown,
  seen: Set<string>,
  allowedVaultIds?: ReadonlySet<string>,
): VaultAvailabilityProbeEntry | null {
  if (!isPlainObject(entry)) return null;
  const vaultId = parseExpectedVaultId(entry.vaultId);
  if (!vaultId || seen.has(vaultId)) return null;
  if (allowedVaultIds && !allowedVaultIds.has(vaultId)) return null;
  seen.add(vaultId);

  const displayName =
    entry.displayName === null || entry.displayName === undefined
      ? null
      : sanitizeSafeLabel(entry.displayName, 256);
  const reason = sanitizeSafeLabel(entry.reason, 256) ?? undefined;

  return {
    vaultId,
    displayName,
    availability: parseVaultAvailabilityState(entry.availability),
    ...(reason ? { reason } : {}),
  };
}

export function parseVaultAvailabilityProbeResponse(
  raw: unknown,
  allowedVaultIds?: ReadonlySet<string>,
): VaultAvailabilityProbeResponse | null {
  if (!isPlainObject(raw) || !Array.isArray(raw.statuses)) return null;
  const statuses: VaultAvailabilityProbeEntry[] = [];
  const seen = new Set<string>();
  for (const entry of raw.statuses) {
    const parsed = parseAvailabilityEntry(entry, seen, allowedVaultIds);
    if (parsed) statuses.push(parsed);
  }
  return { statuses };
}
