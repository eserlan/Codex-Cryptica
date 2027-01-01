import type { BridgeStatus } from "chat-bridge-engine";
import { CHAT_BRIDGE_RELAY_URL, relayUrlFor } from "./chat-bridge";
import { IS_STAGING, isStagingLocation, type StagingLocation } from "./index";

export type ChatBridgeEnvironment = "production" | "staging" | "development";

export interface ChatBridgeDiagnosticsInput {
  activeVaultId?: string | null;
  activeVaultName?: string | null;
  sessionStatus?: BridgeStatus | string | null;
  paused?: boolean;
  relayUrl?: string;
  relayOverrideUrl?: string | null;
  isDev?: boolean;
  isStagingEnv?: boolean;
  location?: StagingLocation;
}

export interface ChatBridgeDiagnostics {
  activeVaultId: string | null;
  activeVaultName: string | null;
  environment: ChatBridgeEnvironment;
  expectedRelayOrigin: string;
  relayOrigin: string;
  sessionStatus: string;
  mismatchWarning: string | null;
}

function toSafeOrigin(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" || parsed.protocol === "http:"
      ? parsed.origin
      : "(invalid URL)";
  } catch {
    return "(invalid URL)";
  }
}

function normalizeLabel(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed || null;
}

function resolveEnvironment(input: ChatBridgeDiagnosticsInput): {
  isDev: boolean;
  isStaging: boolean;
  environment: ChatBridgeEnvironment;
} {
  const isDev = input.isDev ?? Boolean(import.meta.env?.DEV);
  const isStaging =
    input.isStagingEnv ??
    (input.location ? isStagingLocation(input.location) : IS_STAGING);
  const environment: ChatBridgeEnvironment = isStaging
    ? "staging"
    : isDev
      ? "development"
      : "production";
  return { isDev, isStaging, environment };
}

function resolveRelayUrl(
  input: ChatBridgeDiagnosticsInput,
  fallbackStagingRelay: boolean,
): string {
  const explicitRelay = normalizeLabel(input.relayUrl);
  if (explicitRelay) return explicitRelay;

  const override =
    input.relayOverrideUrl !== undefined
      ? normalizeLabel(input.relayOverrideUrl)
      : normalizeLabel(import.meta.env?.VITE_CHAT_BRIDGE_URL);
  if (override) return override;

  const hasExplicitEnv =
    input.isDev !== undefined ||
    input.isStagingEnv !== undefined ||
    input.location !== undefined;
  return hasExplicitEnv
    ? relayUrlFor(fallbackStagingRelay)
    : CHAT_BRIDGE_RELAY_URL;
}

function formatSessionStatus(
  sessionStatus: BridgeStatus | string | null | undefined,
  paused: boolean | undefined,
): string {
  const status = normalizeLabel(sessionStatus) ?? "off";
  return paused && status === "paired" ? "paired (paused)" : status;
}

/**
 * Builds a non-secret connection and environment diagnostics snapshot for
 * Settings -> AI. Never reads or returns vault contents, pairing codes,
 * session keys, or relay tokens.
 */
export function buildChatBridgeDiagnostics(
  input: ChatBridgeDiagnosticsInput = {},
): ChatBridgeDiagnostics {
  const { isDev, isStaging, environment } = resolveEnvironment(input);
  const expectedRelayOrigin = toSafeOrigin(relayUrlFor(isStaging || isDev));
  const relayOrigin = toSafeOrigin(resolveRelayUrl(input, isStaging || isDev));
  const mismatchWarning =
    relayOrigin !== expectedRelayOrigin
      ? `Relay endpoint (${relayOrigin}) does not match the ${environment} environment (expected ${expectedRelayOrigin}).`
      : null;

  return {
    activeVaultId: normalizeLabel(input.activeVaultId),
    activeVaultName: normalizeLabel(input.activeVaultName),
    environment,
    expectedRelayOrigin,
    relayOrigin,
    sessionStatus: formatSessionStatus(input.sessionStatus, input.paused),
    mismatchWarning,
  };
}
