import { answerIfOutdated } from "./outdated-app";

/** Protocol version for capability advertisement and structured error replies. */
export const CHAT_BRIDGE_PROTOCOL_VERSION = 2;

/** Capability tokens advertised by this client build to the MCP relay. */
export const CLIENT_CAPABILITIES = [
  "structured_errors",
  "vault_wide_reads",
  "search_entities",
  "search_graph",
  "list_labels",
  "audit_vault",
  "analyze_graph",
  "get_entity_field",
  "get_subgraph",
  "patch_entity_field",
  "edit_relationships",
  "list_relationships",
  "tab_live_media",
] as const;

export type ClientCapability = (typeof CLIENT_CAPABILITIES)[number];
export type ClientResponder = "foreground" | "background";

const CLIENT_VERSION_RE = /^[0-9A-Za-z._+-]{1,64}$/;

const ALLOWLISTED_ERROR_NAMES: ReadonlySet<string> = new Set([
  "VaultGraphAnalysisLimitError",
  "TypeError",
  "RangeError",
  "SyntaxError",
  "ReferenceError",
  "AbortError",
  "Error",
]);

const APP_OUTDATED_MESSAGE =
  "Nothing was changed. The Codex Cryptica that answered is an older version without this tool. Ask the user to reload every open Codex Cryptica tab, and to accept the update if one is offered. Then try again.";

const INVALID_ARGUMENTS_MESSAGE =
  "The request arguments could not be parsed for this tool.";

const HANDLER_ERROR_MESSAGE =
  "Codex Cryptica hit an internal error while running this request. Try again, or ask the user to reload Codex Cryptica if it persists.";

export interface SafeClientDiagnostics {
  clientVersion?: string | null;
  protocolVersion: number;
  responder: ClientResponder;
  reason?: string;
  stage?: string;
}

export type StructuredErrorCode =
  | "app_outdated"
  | "invalid_arguments"
  | "handler_error";

/** Returns a length-bounded, safe build identifier or `null` if invalid. */
export function sanitizeClientVersion(version: unknown): string | null {
  if (typeof version !== "string") return null;
  const trimmed = version.trim();
  return CLIENT_VERSION_RE.test(trimmed) ? trimmed : null;
}

/** Builds safe, non-secret query string params (`pv`, `cv`, `caps`) for `/connect`. */
export function buildClientConnectQuery(clientVersion?: string | null): string {
  const params = new URLSearchParams();
  params.set("pv", String(CHAT_BRIDGE_PROTOCOL_VERSION));
  const safeVersion = sanitizeClientVersion(clientVersion);
  if (safeVersion) params.set("cv", safeVersion);
  params.set("caps", CLIENT_CAPABILITIES.join(","));
  return params.toString();
}

const WORKER_EXCLUDED_CAPABILITIES: ReadonlySet<ClientCapability> = new Set([
  "patch_entity_field",
  "tab_live_media",
]);

/** Capabilities supported by the background service worker responder. */
const WORKER_CAPABILITIES = CLIENT_CAPABILITIES.filter(
  (cap) => !WORKER_EXCLUDED_CAPABILITIES.has(cap),
);

/** Builds optional form fields (`protocolVersion`, `clientVersion`, `capabilities`) for `/take` and `/answer`. */
export function buildWorkerMetaFields(
  clientVersion?: string | null,
): Record<string, string> {
  const fields: Record<string, string> = {
    protocolVersion: String(CHAT_BRIDGE_PROTOCOL_VERSION),
    capabilities: WORKER_CAPABILITIES.join(","),
  };
  const safeVersion = sanitizeClientVersion(clientVersion);
  if (safeVersion) fields.clientVersion = safeVersion;
  return fields;
}

/** Builds base safe diagnostics metadata for replies produced by this client. */
export function makeClientDiagnostics(
  responder: ClientResponder,
  clientVersion?: string | null,
): SafeClientDiagnostics {
  const safeVersion = sanitizeClientVersion(clientVersion);
  return {
    ...(safeVersion ? { clientVersion: safeVersion } : {}),
    protocolVersion: CHAT_BRIDGE_PROTOCOL_VERSION,
    responder,
  };
}

/** Maps a thrown error to an allowlisted class name without leaking messages or stacks. */
export function classifySafeErrorReason(err: unknown): string {
  if (err && typeof err === "object" && "name" in err) {
    const name = (err as { name?: unknown }).name;
    if (typeof name === "string" && ALLOWLISTED_ERROR_NAMES.has(name)) {
      return name;
    }
  }
  if (err instanceof Error) return "Error";
  return "unknown_error";
}

function cleanDiagnostics(
  diagnostics: SafeClientDiagnostics | undefined,
  reason: string,
  stage?: string,
): SafeClientDiagnostics | undefined {
  if (!diagnostics) return undefined;
  const safeVersion = sanitizeClientVersion(diagnostics.clientVersion);
  return {
    ...(safeVersion ? { clientVersion: safeVersion } : {}),
    protocolVersion: diagnostics.protocolVersion,
    responder: diagnostics.responder,
    reason,
    ...(stage ? { stage } : {}),
  };
}

/** Builds a safe JSON string reply for `app_outdated`, `invalid_arguments`, or `handler_error`. */
export function buildStructuredErrorReply(
  errorCode: StructuredErrorCode,
  options?: {
    diagnostics?: SafeClientDiagnostics;
    reason?: string;
    stage?: string;
  },
): string {
  const status = errorCode === "invalid_arguments" ? "invalid" : "unavailable";
  const message =
    errorCode === "app_outdated"
      ? APP_OUTDATED_MESSAGE
      : errorCode === "invalid_arguments"
        ? INVALID_ARGUMENTS_MESSAGE
        : HANDLER_ERROR_MESSAGE;
  const defaultReason =
    errorCode === "app_outdated"
      ? "unsupported_command"
      : errorCode === "invalid_arguments"
        ? "argument_validation_failed"
        : "unknown_error";
  const diagnostics = cleanDiagnostics(
    options?.diagnostics,
    options?.reason ?? defaultReason,
    options?.stage,
  );
  return JSON.stringify({
    status,
    errorCode,
    message,
    ...(diagnostics ? { diagnostics } : {}),
  });
}

/** Builds a safe JSON string reply for a caught runtime error during command dispatch. */
export function buildHandlerErrorReply(
  err: unknown,
  diagnostics: SafeClientDiagnostics,
  stage = "dispatch",
): string {
  return buildStructuredErrorReply("handler_error", {
    diagnostics,
    reason: classifySafeErrorReason(err),
    stage,
  });
}

/** Builds an `app_outdated` reply when the command is unknown, optionally attaching safe diagnostics. */
export function buildOutdatedReply(
  commandName: string,
  diagnostics?: SafeClientDiagnostics,
): string | null {
  const outdated = answerIfOutdated(commandName);
  if (!outdated) return null;
  if (!diagnostics) return JSON.stringify(outdated);
  return buildStructuredErrorReply("app_outdated", {
    diagnostics,
    reason: "unsupported_command",
  });
}
