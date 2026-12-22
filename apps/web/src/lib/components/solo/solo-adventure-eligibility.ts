import { classifyApiError } from "@codex/ai-engine/api-error-classifier";
import { TURN_REJECTED_COPY } from "#lib/stores/oracle/adventure-turn-retry.js";

export interface SoloAiSettingsPort {
  readonly apiKey: string | null;
  readonly effectiveApiKey: string | null;
  readonly modelName: string;
  readonly connectionMode: "system-proxy" | "custom-key";
  init?: () => Promise<void>;
  setKey: (key: string) => Promise<void>;
  clearKey: () => Promise<void>;
}

export interface SoloAiPolicyPort {
  readonly aiDisabled: boolean;
  toggleAiDisabled: (enabled: boolean) => void;
}

export type SoloRecoveryKind =
  | "guest-mode"
  | "ai-disabled"
  | "settings-unavailable"
  | "credentials"
  | "rate-limit"
  | "quota"
  | "offline"
  | "safety"
  | "revision-conflict"
  | "storage-write-failed"
  | "turn-rejected"
  | "connection-lost"
  | "sources-unavailable"
  | "provider-failure";

export type SoloRecoveryTarget = "play" | "ooc" | "opening" | "roll";

export interface SoloRecoveryState {
  kind: SoloRecoveryKind;
  title: string;
  message: string;
  target: SoloRecoveryTarget;
  canEnableAi: boolean;
  canConfigureKey: boolean;
  canUseSharedAi: boolean;
  canRetry: boolean;
  canReload: boolean;
}

export interface SoloSessionIdentity {
  vaultId: string;
  sessionId: string;
}

export class SoloAiEligibilityError extends Error {
  constructor(readonly kind: SoloRecoveryKind) {
    super(kind);
    this.name = "SoloAiEligibilityError";
  }
}

const SAFE_IDENTITY_PATTERN = /^[a-zA-Z0-9_-]{1,160}$/;
const REVISION_CONFLICT_PATTERN =
  /revision-conflict|stale-adventure-context|control-lost/i;
const STORAGE_WRITE_PATTERN =
  /QuotaExceededError|NotAllowedError|SecurityError|storage-full|storage-permission|save-failed|unreadable-session-preserved|migration-recovery-read-only|write-failed/i;
const CREDENTIALS_PATTERN =
  /\b401\b|\b403\b|api[ _-]?key|invalid.?key|missing.?credential|unauthori[sz]ed|unauthenticated|credential/i;

const STORAGE_ERROR_NAMES = new Set([
  "QuotaExceededError",
  "NotAllowedError",
  "SecurityError",
]);
const STORAGE_ERROR_CODES = new Set([
  "storage-full",
  "storage-permission",
  "write-failed",
]);

function isStorageWriteError(error: unknown, rawText: string): boolean {
  if (error && typeof error === "object") {
    const rec = error as { name?: unknown; code?: unknown };
    if (
      STORAGE_ERROR_NAMES.has(String(rec.name ?? "")) ||
      STORAGE_ERROR_CODES.has(String(rec.code ?? ""))
    ) {
      return true;
    }
  }
  return STORAGE_WRITE_PATTERN.test(rawText);
}

/** Reads and validates a stable `(vault, session)` identity from URL search params. */
export function parseSoloSessionIdentity(
  params: Pick<URLSearchParams, "get">,
): SoloSessionIdentity | null {
  const vaultId = params.get("vault")?.trim() ?? "";
  const sessionId = params.get("session")?.trim() ?? "";
  if (
    !SAFE_IDENTITY_PATTERN.test(vaultId) ||
    !SAFE_IDENTITY_PATTERN.test(sessionId)
  ) {
    return null;
  }
  return { vaultId, sessionId };
}

/** Checks existing AI policy, connectivity, and credentials before dispatching a request. */
export function evaluateSoloAiEligibility(env: {
  isGuest?: boolean;
  aiDisabled: boolean;
  storageAiEnabled?: boolean;
  settingsReady?: boolean;
  online: boolean;
  connectionMode: "system-proxy" | "custom-key";
  effectiveApiKey: string | null;
  requireApiKey?: boolean;
}): SoloRecoveryKind | null {
  if (env.isGuest) {
    return "guest-mode";
  }
  if (env.aiDisabled || env.storageAiEnabled === false) {
    return "ai-disabled";
  }
  if (env.settingsReady === false) {
    return "settings-unavailable";
  }
  if (!env.online) {
    return "offline";
  }
  const hasKey = Boolean(env.effectiveApiKey?.trim());
  if ((env.connectionMode === "custom-key" || env.requireApiKey) && !hasKey) {
    return "credentials";
  }
  return null;
}

/**
 * Forwards direct-key options when a personal API key is set, and omits both
 * fields in system-proxy mode so the proxy keeps its default model and
 * Interactions transport.
 */
export function resolveSoloAiRequestOptions(
  settings: Pick<SoloAiSettingsPort, "effectiveApiKey" | "modelName">,
): { apiKey?: string; modelName?: string } {
  const apiKey = settings.effectiveApiKey?.trim();
  if (!apiKey) return {};
  return { apiKey, modelName: settings.modelName };
}

function draftNote(target: SoloRecoveryTarget): string {
  if (target === "opening") {
    return "Your adventure is still saved and ready to open.";
  }
  if (target === "roll") {
    return "Your recorded roll is still saved.";
  }
  return "Your draft is still here.";
}

function withDraftNote(message: string, target: SoloRecoveryTarget): string {
  const trimmed = message.trim();
  if (!trimmed) return draftNote(target);
  if (/draft|recorded roll|ready to open/i.test(trimmed)) return trimmed;
  return `${trimmed} ${draftNote(target)}`;
}

/** Maps a typed recovery kind to fixed, player-friendly, non-workspace copy and actions. */
export function buildSoloRecoveryState(
  kind: SoloRecoveryKind,
  options: {
    target: SoloRecoveryTarget;
    hasPersonalKey: boolean;
    detailMessage?: string;
  },
): SoloRecoveryState {
  const base: SoloRecoveryState = {
    kind,
    title: "AI Game Master unavailable",
    message: `The AI Game Master couldn't respond right now. ${draftNote(options.target)} Try again in a moment.`,
    target: options.target,
    canEnableAi: false,
    canConfigureKey: false,
    canUseSharedAi: false,
    canRetry: false,
    canReload: false,
  };

  switch (kind) {
    case "guest-mode":
      return {
        ...base,
        title: "Solo adventures unavailable in guest mode",
        message:
          "Leave guest mode to play solo adventures with the AI Game Master.",
      };
    case "ai-disabled":
      return {
        ...base,
        title: "AI is turned off",
        message: `Turn AI back on to continue with the AI Game Master. ${draftNote(options.target)}`,
        canEnableAi: true,
      };
    case "settings-unavailable":
      return {
        ...base,
        title: "AI settings unavailable",
        message: `Could not load your saved AI settings, so requests are paused to protect your privacy choice. ${draftNote(options.target)} Try again.`,
        canRetry: true,
      };
    case "credentials":
      return {
        ...base,
        title: "AI access needs attention",
        message: options.hasPersonalKey
          ? `Your personal API key could not be used. Update it or switch to the free shared AI. ${draftNote(options.target)}`
          : `AI access could not be verified. Add a personal API key or try again. ${draftNote(options.target)}`,
        canConfigureKey: true,
        canUseSharedAi: options.hasPersonalKey,
        canRetry: true,
      };
    case "rate-limit":
      return {
        ...base,
        title: "Rate limit reached",
        message: withDraftNote(
          options.detailMessage ??
            "Too many requests right now. Wait a moment and try again.",
          options.target,
        ),
        canRetry: true,
        canConfigureKey: !options.hasPersonalKey,
        canUseSharedAi: options.hasPersonalKey,
      };
    case "quota":
      return {
        ...base,
        title: "Usage limit reached",
        message: withDraftNote(
          "The current AI usage quota has been reached. Try again later or change your connection.",
          options.target,
        ),
        canRetry: true,
        canConfigureKey: !options.hasPersonalKey,
        canUseSharedAi: options.hasPersonalKey,
      };
    case "offline":
      return {
        ...base,
        title: "You are offline",
        message: `Reconnect to the internet to continue. ${draftNote(options.target)}`,
        canRetry: true,
      };
    case "safety":
      return {
        ...base,
        title: "Request couldn't be completed",
        message: `The AI Game Master couldn't respond to that wording under safety policies. Edit it and try again. ${draftNote(options.target)}`,
        canRetry: true,
      };
    case "revision-conflict":
      return {
        ...base,
        title: "Adventure updated elsewhere",
        message: `This adventure changed in another tab or window. Reload the latest story to keep playing. ${draftNote(options.target)}`,
        canReload: true,
      };
    case "storage-write-failed":
      return {
        ...base,
        title: "Progress couldn't be saved",
        message: `Your latest turn couldn't be saved to this device. Check available storage space or site permissions and try again — nothing was overwritten. ${draftNote(options.target)}`,
        canRetry: true,
      };
    case "turn-rejected":
      return {
        ...base,
        title: "The GM lost the thread",
        message: `The AI Game Master's reply didn't fit the story, so it wasn't used. ${draftNote(options.target)} Try again, or put it another way.`,
        canRetry: true,
      };
    case "connection-lost":
      return {
        ...base,
        title: "Connection lost",
        message: `The connection dropped before the AI Game Master could answer. ${draftNote(options.target)} Check your signal and try again.`,
        canRetry: true,
      };
    case "sources-unavailable":
      return {
        ...base,
        title: "Couldn't prepare your turn",
        message: `Something this adventure relies on couldn't be loaded, so nothing was sent to the AI Game Master. ${draftNote(options.target)} Try again.`,
        canRetry: true,
      };
    case "provider-failure":
      return {
        ...base,
        title: "AI Game Master unavailable",
        message: `The AI Game Master couldn't respond right now. ${draftNote(options.target)} Try again in a moment.`,
        canRetry: true,
      };
  }
}

/** What browsers say when a request or a reply is cut off part-way. */
const CONNECTION_PATTERN =
  /failed to fetch|fetch failed|load failed|networkerror|network error|network connection was lost|interaction-stream-incomplete/i;

function extractRawErrorText(
  error: unknown,
  rawMessage?: string | null,
): string {
  const errorText =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  return `${errorText}\n${rawMessage ?? ""}`.trim();
}

/** Failures that are not the AI's: a refused reply, a source that won't load, a cut connection. */
function turnFailureKind(
  error: unknown,
  rawMessage: string | null | undefined,
  rawText: string,
): SoloRecoveryKind | null {
  if (rawMessage === TURN_REJECTED_COPY) return "turn-rejected";
  if (error instanceof Error && error.name === "AdventureGroundingError")
    return "sources-unavailable";
  return CONNECTION_PATTERN.test(rawText) ? "connection-lost" : null;
}

/** Classifies runtime, policy, and provider errors into safe in-shell recovery states. */
export function classifySoloAdventureError(input: {
  error: unknown;
  rawMessage?: string | null;
  aiDisabled: boolean;
  storageAiEnabled?: boolean;
  online: boolean;
  hasPersonalKey: boolean;
  target: SoloRecoveryTarget;
}): SoloRecoveryState {
  const opts = {
    target: input.target,
    hasPersonalKey: input.hasPersonalKey,
  };

  if (input.error instanceof SoloAiEligibilityError) {
    return buildSoloRecoveryState(input.error.kind, opts);
  }
  if (input.aiDisabled || input.storageAiEnabled === false) {
    return buildSoloRecoveryState("ai-disabled", opts);
  }

  const rawText = extractRawErrorText(input.error, input.rawMessage);
  if (REVISION_CONFLICT_PATTERN.test(rawText)) {
    return buildSoloRecoveryState("revision-conflict", opts);
  }
  if (isStorageWriteError(input.error, rawText)) {
    return buildSoloRecoveryState("storage-write-failed", opts);
  }
  if (!input.online || /^offline$/i.test(rawText)) {
    return buildSoloRecoveryState("offline", opts);
  }

  const turnFailure = turnFailureKind(input.error, input.rawMessage, rawText);
  if (turnFailure) return buildSoloRecoveryState(turnFailure, opts);

  const classified = classifyApiError(input.error ?? input.rawMessage ?? "");
  if (classified.type === "offline") {
    return buildSoloRecoveryState("offline", opts);
  }
  if (classified.type === "verification") {
    return buildSoloRecoveryState("credentials", opts);
  }
  if (classified.type === "rate-limit") {
    return buildSoloRecoveryState("rate-limit", {
      ...opts,
      detailMessage: classified.message,
    });
  }
  if (classified.type === "quota") {
    return buildSoloRecoveryState("quota", opts);
  }
  if (classified.type === "safety") {
    return buildSoloRecoveryState("safety", opts);
  }
  if (CREDENTIALS_PATTERN.test(rawText)) {
    return buildSoloRecoveryState("credentials", opts);
  }
  return buildSoloRecoveryState("provider-failure", opts);
}
