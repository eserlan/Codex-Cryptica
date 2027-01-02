const VAULT_GRANT_SCOPES = new Set(["read", "read_write"]);
const MAX_GRANTS = 64;
const MAX_ID_LENGTH = 128;

function hasControlChars(value) {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

const READ_COMMANDS = new Set([
  "get_entity",
  "list_relationships",
  "get_entity_field",
  "search_entities",
  "list_labels",
  "list_entity_images",
  "list_entity_maps",
  "get_map_preview",
  "export_map_image",
  "audit_vault",
  "analyze_graph",
  "get_subgraph",
  "get_image_transfer_status",
  "get_entity_image_preview",
  "export_entity_image",
]);

export const isMultiVaultEnabled = (env) => env?.MULTI_VAULT_ENABLED === "true";

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOnlyKeys(record, allowed) {
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) return false;
  }
  return true;
}

function isValidId(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_ID_LENGTH &&
    value.trim().length > 0 &&
    !hasControlChars(value)
  );
}

const SUMMARY_KEYS = new Set(["grantId", "vaultId", "scope", "expiresAt"]);
const PAYLOAD_KEYS = new Set(["version", "grants"]);

export function parseRelayGrantSummary(raw) {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, SUMMARY_KEYS)) {
    return null;
  }
  const { grantId, vaultId, scope, expiresAt } = raw;
  if (
    !isValidId(grantId) ||
    !isValidId(vaultId) ||
    typeof scope !== "string" ||
    !VAULT_GRANT_SCOPES.has(scope) ||
    typeof expiresAt !== "number" ||
    !Number.isFinite(expiresAt) ||
    expiresAt < 0
  ) {
    return null;
  }
  return { grantId, vaultId, scope, expiresAt };
}

function parseRelayGrantSyncPayload(raw) {
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!isPlainObject(value) || !hasOnlyKeys(value, PAYLOAD_KEYS)) {
    return null;
  }
  const { version, grants } = value;
  if (
    typeof version !== "number" ||
    !Number.isSafeInteger(version) ||
    version < 1 ||
    !Array.isArray(grants) ||
    grants.length > MAX_GRANTS
  ) {
    return null;
  }
  const parsedGrants = [];
  const seenVaultIds = new Set();
  for (const item of grants) {
    const parsed = parseRelayGrantSummary(item);
    if (!parsed || seenVaultIds.has(parsed.vaultId)) {
      return null;
    }
    seenVaultIds.add(parsed.vaultId);
    parsedGrants.push(parsed);
  }
  return { version, grants: parsedGrants };
}

/**
 * Stores minimal per-connection grant routing metadata inside the Relay DO:
 * `{ version, grants: [{ grantId, vaultId, scope, expiresAt }] }`.
 * Never stores vault names, lore, entity text, or images.
 */
export class GrantMetadataStore {
  cached = null;

  constructor(storage) {
    this.storage = storage;
  }

  get version() {
    return this.cached?.version ?? 0;
  }

  reset() {
    this.cached = null;
  }

  async load() {
    const stored = await this.storage.get("grants");
    if (
      stored &&
      typeof stored.version === "number" &&
      Array.isArray(stored.grants)
    ) {
      this.cached = stored;
    } else {
      this.cached = { version: 0, grants: [] };
    }
    return this.cached;
  }

  async ensureLoaded() {
    if (this.cached) return this.cached;
    return this.load();
  }

  async setInitialGrant(rawGrant, sessionUntil, canWrite = true) {
    const parsed = parseRelayGrantSummary(rawGrant);
    if (!parsed) {
      return { ok: false, status: 400 };
    }
    if (parsed.scope === "read_write" && !canWrite) {
      return { ok: false, status: 403 };
    }
    const clamped = {
      ...parsed,
      expiresAt: Math.min(parsed.expiresAt, sessionUntil),
    };
    const next = { version: 1, grants: [clamped] };
    await this.storage.put("grants", next);
    this.cached = next;
    return { ok: true, state: next };
  }

  async sync(rawPayload, session, { onBroadcast } = {}) {
    const payload = parseRelayGrantSyncPayload(rawPayload);
    if (!payload) {
      return Response.json(
        { error: "invalid_grant_payload" },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const current = await this.load();
    if (payload.version <= current.version) {
      return Response.json(
        { error: "stale_version", currentVersion: current.version },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }

    const canWrite = session.client?.canWrite === true;
    if (!canWrite && payload.grants.some((g) => g.scope === "read_write")) {
      return Response.json(
        { error: "scope_escalation" },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    const clampedGrants = payload.grants.map((grant) => ({
      ...grant,
      expiresAt: Math.min(grant.expiresAt, session.until),
    }));

    const next = { version: payload.version, grants: clampedGrants };
    await this.storage.put("grants", next);
    this.cached = next;
    onBroadcast?.(next.version);

    return Response.json(next, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  }

  async renewActiveGrants(sessionUntil, now = Date.now()) {
    const current = await this.ensureLoaded();
    if (current.grants.length === 0) return current;
    let changed = false;
    const nextGrants = current.grants.map((grant) => {
      if (grant.revokedAt !== undefined || grant.expiresAt <= now) {
        return grant;
      }
      if (sessionUntil <= grant.expiresAt) {
        return grant;
      }
      changed = true;
      return { ...grant, expiresAt: sessionUntil };
    });
    if (!changed) return current;
    const next = { ...current, grants: nextGrants };
    await this.storage.put("grants", next);
    this.cached = next;
    return next;
  }

  allowsSync(command, vaultId, now = Date.now()) {
    if (!this.cached) return true;
    const isRead = READ_COMMANDS.has(command?.name);
    if (this.cached.version === 0 && this.cached.grants.length === 0) {
      return vaultId ? false : true;
    }
    const active = this.cached.grants.filter((grant) => grant.expiresAt > now);
    if (vaultId) {
      const match = active.find((grant) => grant.vaultId === vaultId);
      if (!match) return false;
      return isRead || match.scope === "read_write";
    }
    if (active.length === 0) return false;
    // Current MCP tool calls do not carry vaultId. Do not let a write routed
    // to one vault borrow write consent from a sibling grant.
    if (!isRead && active.some((grant) => grant.scope !== active[0].scope))
      return false;
    return isRead || active[0].scope === "read_write";
  }
}
