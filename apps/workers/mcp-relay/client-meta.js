// Standalone JS helper for relay client metadata, capability arbitration,
// and privacy-safe diagnostic headers. Keep free of runtime imports from
// packages/chat-bridge-engine to preserve the Worker bundle boundary.

const CLIENT_VERSION_RE = /^[0-9A-Za-z._+-]{1,64}$/;
const CAPABILITY_TOKEN_RE = /^[a-z0-9_]{1,48}$/;
const MAX_CAPABILITIES = 32;
const MAX_PROTOCOL_VERSION = 999;

export const LEGACY_CLIENT_META = Object.freeze({
  protocolVersion: 0,
  clientVersion: null,
  capabilities: Object.freeze([]),
});

const HEADER_CLIENT_PROTOCOL = "X-Client-Protocol";
const HEADER_CLIENT_VERSION = "X-Client-Version";
const HEADER_CLIENT_CAPABILITIES = "X-Client-Capabilities";

const HEADER_CC_RESPONDER = "X-CC-Responder";
const HEADER_CC_CLIENT_VERSION = "X-CC-Client-Version";
const HEADER_CC_PROTOCOL_VERSION = "X-CC-Protocol-Version";
const HEADER_CC_REASON = "X-CC-Reason";

const COMMAND_CAPABILITIES = Object.freeze({
  search_entities: Object.freeze(["search_entities", "search_graph"]),
  audit_vault: Object.freeze(["audit_vault"]),
  analyze_graph: Object.freeze(["analyze_graph"]),
  get_subgraph: Object.freeze(["get_subgraph"]),
  list_relationships: Object.freeze(["list_relationships"]),
  update_relationship: Object.freeze(["edit_relationships"]),
  delete_relationship: Object.freeze(["edit_relationships"]),
  list_labels: Object.freeze(["list_labels"]),
  get_entity_field: Object.freeze(["get_entity_field"]),
  patch_entity_field: Object.freeze(["patch_entity_field"]),
  outbound_image: Object.freeze(["tab_live_media"]),
  get_entity_image_preview: Object.freeze(["tab_live_media"]),
  get_map_preview: Object.freeze(["tab_live_media"]),
  export_map_image: Object.freeze(["tab_live_media"]),
  export_entity_image: Object.freeze(["tab_live_media"]),
});

const VALID_RESPONDERS = new Set(["foreground", "background", "none"]);
const VALID_REASONS = new Set([
  "legacy_refusal",
  "app_outdated",
  "timeout",
  "no_capable_responder",
]);

const socketMetaFallback = new WeakMap();
const socketConnSeqFallback = new WeakMap();
const workerMetaByRelay = new WeakMap();
let nextConnSeq = 1;

function parseProtocolVersion(raw) {
  if (typeof raw === "number") {
    if (!Number.isInteger(raw) || raw < 0 || raw > MAX_PROTOCOL_VERSION) {
      return 0;
    }
    return raw;
  }
  if (typeof raw !== "string") return 0;
  const trimmed = raw.trim();
  if (!/^\d{1,3}$/.test(trimmed)) return 0;
  const parsed = Number.parseInt(trimmed, 10);
  return parsed >= 0 && parsed <= MAX_PROTOCOL_VERSION ? parsed : 0;
}

function parseClientVersion(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return CLIENT_VERSION_RE.test(trimmed) ? trimmed : null;
}

function parseCapabilities(raw) {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(",")
      : [];
  if (list.length === 0) return [];
  const seen = new Set();
  for (const entry of list) {
    if (seen.size >= MAX_CAPABILITIES) break;
    if (typeof entry !== "string") continue;
    const token = entry.trim();
    if (CAPABILITY_TOKEN_RE.test(token)) seen.add(token);
  }
  return [...seen];
}

/**
 * Parse and sanitise client metadata from query params, headers, or form fields.
 * Unknown or malformed values silently degrade to LEGACY_CLIENT_META.
 */
export function parseClientMeta(input) {
  if (!input || typeof input !== "object") return LEGACY_CLIENT_META;
  const protocolVersion = parseProtocolVersion(
    input.protocolVersion ?? input.pv,
  );
  const clientVersion = parseClientVersion(input.clientVersion ?? input.cv);
  const capabilities = parseCapabilities(input.capabilities ?? input.caps);
  if (
    protocolVersion === 0 &&
    clientVersion === null &&
    capabilities.length === 0
  ) {
    return LEGACY_CLIENT_META;
  }
  return { protocolVersion, clientVersion, capabilities };
}

export function clientMetaFromSearchParams(searchParams) {
  if (!searchParams || typeof searchParams.get !== "function") {
    return LEGACY_CLIENT_META;
  }
  return parseClientMeta({
    pv: searchParams.get("pv"),
    cv: searchParams.get("cv"),
    caps: searchParams.get("caps"),
  });
}

export function clientMetaFromHeaders(headers) {
  if (!headers || typeof headers.get !== "function") {
    return LEGACY_CLIENT_META;
  }
  return parseClientMeta({
    protocolVersion: headers.get(HEADER_CLIENT_PROTOCOL),
    clientVersion: headers.get(HEADER_CLIENT_VERSION),
    capabilities: headers.get(HEADER_CLIENT_CAPABILITIES),
  });
}

export function clientMetaToHeaders(meta) {
  const safe = parseClientMeta(meta);
  const headers = {};
  if (safe.protocolVersion > 0) {
    headers[HEADER_CLIENT_PROTOCOL] = String(safe.protocolVersion);
  }
  if (safe.clientVersion) {
    headers[HEADER_CLIENT_VERSION] = safe.clientVersion;
  }
  if (safe.capabilities.length > 0) {
    headers[HEADER_CLIENT_CAPABILITIES] = safe.capabilities.join(",");
  }
  return headers;
}

export function hasRequiredCapability(meta, commandName) {
  const required = COMMAND_CAPABILITIES[commandName];
  if (!required) return true;
  const safe = parseClientMeta(meta);
  if (safe.capabilities.length === 0) return false;
  const caps = new Set(safe.capabilities);
  return required.every((cap) => caps.has(cap));
}

export function socketSupportsCommand(ws, commandName) {
  if (!ws) return false;
  return hasRequiredCapability(getSocketMeta(ws), commandName);
}

/**
 * Returns 1 if `incoming` is strictly more capable than `existing`,
 * -1 if `existing` is strictly more capable than `incoming`,
 * and 0 if equal or incomparable (allowing newest-tab-wins semantics).
 */
export function compareClientCapability(incoming, existing) {
  const a = parseClientMeta(incoming);
  const b = parseClientMeta(existing);
  if (a.protocolVersion > b.protocolVersion) return 1;
  if (a.protocolVersion < b.protocolVersion) return -1;

  const setA = new Set(a.capabilities);
  const setB = new Set(b.capabilities);
  let aHasExtra = false;
  let bHasExtra = false;
  for (const cap of setA) {
    if (!setB.has(cap)) aHasExtra = true;
  }
  for (const cap of setB) {
    if (!setA.has(cap)) bHasExtra = true;
  }
  if (aHasExtra && !bHasExtra) return 1;
  if (bHasExtra && !aHasExtra) return -1;
  return 0;
}

export function setSocketMeta(ws, meta, options = {}) {
  const safe = parseClientMeta(meta);
  socketMetaFallback.set(ws, safe);
  const connSeq =
    Number.isInteger(options?.connSeq) && options.connSeq > 0
      ? options.connSeq
      : nextConnSeq++;
  if (connSeq >= nextConnSeq) nextConnSeq = connSeq + 1;
  socketConnSeqFallback.set(ws, connSeq);
  if (typeof ws?.serializeAttachment === "function") {
    try {
      const existing =
        typeof ws.deserializeAttachment === "function"
          ? ws.deserializeAttachment()
          : null;
      const base = existing && typeof existing === "object" ? existing : {};
      ws.serializeAttachment({ ...base, clientMeta: safe, connSeq });
    } catch {
      // Mock sockets or closed sockets may throw; WeakMap fallback remains valid.
    }
  }
  return safe;
}

export function getSocketConnSeq(ws) {
  if (!ws) return 0;
  if (typeof ws.deserializeAttachment === "function") {
    try {
      const attached = ws.deserializeAttachment();
      if (
        attached &&
        typeof attached === "object" &&
        Number.isInteger(attached.connSeq) &&
        attached.connSeq > 0
      ) {
        return attached.connSeq;
      }
    } catch {
      // Fall through to WeakMap.
    }
  }
  return socketConnSeqFallback.get(ws) ?? 0;
}

export function getSocketMeta(ws) {
  if (!ws) return LEGACY_CLIENT_META;
  if (typeof ws.deserializeAttachment === "function") {
    try {
      const attached = ws.deserializeAttachment();
      if (attached && typeof attached === "object" && attached.clientMeta) {
        return parseClientMeta(attached.clientMeta);
      }
    } catch {
      // Fall through to WeakMap.
    }
  }
  return socketMetaFallback.get(ws) ?? LEGACY_CLIENT_META;
}

export function setWorkerMeta(relay, meta) {
  if (!relay || typeof relay !== "object") return LEGACY_CLIENT_META;
  const safe = parseClientMeta(meta);
  workerMetaByRelay.set(relay, safe);
  return safe;
}

export function getWorkerMeta(relay) {
  if (!relay || typeof relay !== "object") return LEGACY_CLIENT_META;
  return workerMetaByRelay.get(relay) ?? LEGACY_CLIENT_META;
}

export function diagnosticHeaders({ responder, meta, reason } = {}) {
  const headers = {};
  if (VALID_RESPONDERS.has(responder)) {
    headers[HEADER_CC_RESPONDER] = responder;
  }
  if (meta) {
    const safe = parseClientMeta(meta);
    headers[HEADER_CC_PROTOCOL_VERSION] = String(safe.protocolVersion);
    if (safe.clientVersion) {
      headers[HEADER_CC_CLIENT_VERSION] = safe.clientVersion;
    }
  }
  if (VALID_REASONS.has(reason)) {
    headers[HEADER_CC_REASON] = reason;
  }
  return headers;
}

export function readDiagnosticHeaders(headers) {
  if (!headers || typeof headers.get !== "function") return null;
  const responder = headers.get(HEADER_CC_RESPONDER);
  const clientVersion = headers.get(HEADER_CC_CLIENT_VERSION);
  const protocolRaw = headers.get(HEADER_CC_PROTOCOL_VERSION);
  const reason = headers.get(HEADER_CC_REASON);
  if (
    responder === null &&
    clientVersion === null &&
    protocolRaw === null &&
    reason === null
  ) {
    return null;
  }
  const diagnostics = {};
  if (responder && VALID_RESPONDERS.has(responder)) {
    diagnostics.responder = responder;
  }
  if (clientVersion && CLIENT_VERSION_RE.test(clientVersion)) {
    diagnostics.clientVersion = clientVersion;
  }
  if (protocolRaw !== null && /^\d{1,3}$/.test(protocolRaw.trim())) {
    diagnostics.protocolVersion = Number.parseInt(protocolRaw.trim(), 10);
  }
  if (reason && VALID_REASONS.has(reason)) {
    diagnostics.reason = reason;
  }
  return Object.keys(diagnostics).length > 0 ? diagnostics : null;
}

export function isOutdatedReplyText(text) {
  if (typeof text !== "string" || !text.startsWith("{")) return false;
  try {
    const parsed = JSON.parse(text);
    return parsed?.errorCode === "app_outdated";
  } catch {
    return false;
  }
}

export function parseStructuredClientError(text) {
  if (typeof text !== "string" || !text.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    if (typeof parsed.errorCode !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}
