import type {
  ConnectionDiscoveryMode,
  EntityDiscoveryMode,
  OracleAutomationPolicy,
} from "@codex/oracle-engine";
import { createEmptyGrantRegistry, revokeAllGrants } from "chat-bridge-engine";
import { parseGrantRegistryState } from "schema";
import {
  CHAT_BRIDGE_AI_DISABLED_KEY,
  CHAT_BRIDGE_BACKGROUND_KEY,
  CHAT_BRIDGE_GRANTS_CHANGED_CHANNEL,
  CHAT_BRIDGE_GRANTS_KEY,
  CHAT_BRIDGE_RELAY_URL,
  CHAT_BRIDGE_SHARE_KEY,
} from "#lib/config/chat-bridge.js";
import type { ActivityEvent } from "#lib/types/activity.js";
import type { UIPersistence } from "./persistence";
import {
  UIPersistence as DefaultPersistence,
  UI_STORAGE_KEYS,
} from "./persistence";

// Uses raw IndexedDB instead of Dexie/entityDb because marketing routes import this store.
function writeAiDisabledSetting(
  db: IDBDatabase,
  enabled: boolean,
  resolve: (synced: boolean) => void,
): void {
  db.onversionchange = () => db.close();
  if (!db.objectStoreNames.contains("appSettings")) {
    db.close();
    resolve(true);
    return;
  }
  const finish = (synced: boolean) => {
    db.close();
    resolve(synced);
  };
  try {
    const tx = db.transaction("appSettings", "readwrite");
    const store = tx.objectStore("appSettings");
    const now = Date.now();
    store.put({
      key: CHAT_BRIDGE_AI_DISABLED_KEY,
      value: enabled,
      updatedAt: now,
    });
    if (enabled) {
      store.delete(CHAT_BRIDGE_BACKGROUND_KEY);
      const grantsReq = store.get(CHAT_BRIDGE_GRANTS_KEY);
      grantsReq.onsuccess = () => {
        const raw = grantsReq.result?.value;
        if (raw === undefined) return;
        const parsed = parseGrantRegistryState(raw);
        if (!parsed) {
          store.put({
            key: CHAT_BRIDGE_GRANTS_KEY,
            value: createEmptyGrantRegistry(true),
            updatedAt: now,
          });
          return;
        }
        store.put({
          key: CHAT_BRIDGE_GRANTS_KEY,
          value: revokeAllGrants(parsed, "ai_disabled", now),
          updatedAt: now,
        });
      };
    }
    tx.oncomplete = () => {
      if (enabled && typeof BroadcastChannel !== "undefined") {
        try {
          const channel = new BroadcastChannel(
            CHAT_BRIDGE_GRANTS_CHANGED_CHANNEL,
          );
          channel.postMessage(null);
          channel.close();
        } catch {
          // Ignore BroadcastChannel errors in restricted contexts.
        }
      }
      finish(true);
    };
    tx.onerror = () => finish(false);
    tx.onabort = () => finish(false);
  } catch {
    finish(false);
  }
}

export function syncAiDisabledToIndexedDb(enabled: boolean): Promise<boolean> {
  if (typeof indexedDB === "undefined") return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open("CodexEntityDb");
    } catch {
      resolve(false);
      return;
    }
    let upgradeAborted = false;
    request.onupgradeneeded = () => {
      upgradeAborted = true;
      // Never create CodexEntityDb with an empty schema; wait until the app initializes it.
      request.transaction?.abort();
    };
    request.onerror = () => resolve(upgradeAborted);
    request.onblocked = () => resolve(false);
    request.onsuccess = () =>
      writeAiDisabledSetting(request.result, enabled, resolve);
  });
}

function isEntityDiscoveryMode(
  value: string | null,
): value is EntityDiscoveryMode {
  return value === "off" || value === "suggest";
}

function isConnectionDiscoveryMode(
  value: string | null,
): value is ConnectionDiscoveryMode {
  return value === "off" || value === "suggest";
}

const AI_DISABLED_SYNC_FAIL_MESSAGE =
  "Could not save AI Disabled to background storage. Background chat sharing may remain active until storage is available or disconnected.";
const AI_ENABLED_SYNC_FAIL_MESSAGE =
  "Could not update background storage for AI Disabled.";

export interface RevokeShareFallbackDependencies {
  storage?: Pick<Storage, "getItem"> | null;
  fetch?: typeof fetch | null;
}

function defaultTabStorage(): Pick<Storage, "getItem"> | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Best-effort relay revocation when persisting `aiDisabled = true` to
 * IndexedDB fails, so any active background relay session is severed.
 */
export async function revokeActiveChatBridgeShare(
  deps: RevokeShareFallbackDependencies = {},
): Promise<void> {
  const storage =
    deps.storage !== undefined ? deps.storage : defaultTabStorage();
  const fetchImpl =
    deps.fetch !== undefined
      ? deps.fetch
      : typeof fetch === "undefined"
        ? null
        : fetch;
  if (!storage || !fetchImpl) return;

  let key: string | undefined;
  try {
    const raw = storage.getItem(CHAT_BRIDGE_SHARE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { key?: unknown } | null;
    if (typeof parsed?.key === "string" && parsed.key.length > 0) {
      key = parsed.key;
    }
  } catch {
    return;
  }
  if (!key) return;

  try {
    await fetchImpl(CHAT_BRIDGE_RELAY_URL + "/revoke", {
      method: "POST",
      body: new URLSearchParams({ key }),
      credentials: "omit",
      keepalive: true,
    });
  } catch {
    // Best-effort fallback; never surface network errors.
  }
}

export class DiscoveryPolicyStore {
  private persistence: UIPersistence;
  private syncAiDisabled: (enabled: boolean) => Promise<boolean | void>;
  private revokeActiveShare: () => Promise<void> | void;
  private aiDisabledSyncSeq = 0;

  aiDisabled = $state(false);
  aiDisabledSyncError = $state<string | null>(null);
  autoArchive = $state(false);
  entityDiscoveryMode = $state<EntityDiscoveryMode>("suggest");
  connectionDiscoveryMode = $state<ConnectionDiscoveryMode>("suggest");
  archiveActivityLog = $state<ActivityEvent[]>([]);

  constructor(
    persistence?: UIPersistence,
    syncAiDisabled?: (enabled: boolean) => Promise<boolean | void>,
    revokeActiveShare?: () => Promise<void> | void,
  ) {
    this.persistence = persistence ?? new DefaultPersistence();
    this.syncAiDisabled =
      syncAiDisabled ??
      (persistence ? async () => true : syncAiDisabledToIndexedDb);
    this.revokeActiveShare =
      revokeActiveShare ?? (() => revokeActiveChatBridgeShare());
    this.loadFromPersistence();
  }

  private async runAiDisabledSync(enabled: boolean): Promise<boolean> {
    const seq = ++this.aiDisabledSyncSeq;
    let ok: boolean;
    try {
      ok = (await this.syncAiDisabled(enabled)) !== false;
    } catch {
      ok = false;
    }
    if (seq === this.aiDisabledSyncSeq) {
      this.aiDisabledSyncError = ok
        ? null
        : enabled
          ? AI_DISABLED_SYNC_FAIL_MESSAGE
          : AI_ENABLED_SYNC_FAIL_MESSAGE;
      if (!ok && enabled) {
        try {
          await this.revokeActiveShare();
        } catch {
          // Best-effort fallback; never fail toggleAiDisabled.
        }
      }
    }
    return ok;
  }

  private loadFromPersistence() {
    const aiDisabled = this.persistence.read(
      UI_STORAGE_KEYS.AI_DISABLED,
      (v) => v === "true",
      null,
    );
    if (aiDisabled !== null) {
      this.aiDisabled = aiDisabled;
      void this.runAiDisabledSync(aiDisabled);
    } else {
      const lite = this.persistence.read(
        UI_STORAGE_KEYS.LITE_MODE,
        (v) => v === "true",
        null,
      );
      if (lite !== null) {
        this.aiDisabled = lite;
        this.persistence.write(UI_STORAGE_KEYS.AI_DISABLED, lite, String);
        this.persistence.remove(UI_STORAGE_KEYS.LITE_MODE);
        void this.runAiDisabledSync(lite);
      }
    }

    const savedEntityMode = this.persistence.read(
      UI_STORAGE_KEYS.ENTITY_DISCOVERY_MODE,
      (v) => v,
      null,
    );
    if (isEntityDiscoveryMode(savedEntityMode)) {
      this.entityDiscoveryMode = savedEntityMode;
      this.autoArchive = false;
    } else {
      const autoArchive = this.persistence.read(
        UI_STORAGE_KEYS.AUTO_ARCHIVE,
        (v) => v === "true",
        null,
      );
      if (savedEntityMode === "auto-create" || autoArchive === true) {
        this.entityDiscoveryMode = "suggest";
        this.persistence.write(
          UI_STORAGE_KEYS.ENTITY_DISCOVERY_MODE,
          this.entityDiscoveryMode,
          String,
        );
      }
      this.autoArchive = false;
      this.persistence.write(UI_STORAGE_KEYS.AUTO_ARCHIVE, false, String);
    }

    const savedConnectionMode = this.persistence.read(
      UI_STORAGE_KEYS.CONNECTION_DISCOVERY_MODE,
      (v) => v,
      null,
    );
    if (isConnectionDiscoveryMode(savedConnectionMode)) {
      this.connectionDiscoveryMode = savedConnectionMode;
    } else if (savedConnectionMode === "auto-apply") {
      this.connectionDiscoveryMode = "suggest";
      this.persistence.write(
        UI_STORAGE_KEYS.CONNECTION_DISCOVERY_MODE,
        this.connectionDiscoveryMode,
        String,
      );
    }
  }

  // fallow-ignore-next-line unused-class-member -- Read dynamically via oracle context-manager store reference.
  get oracleAutomationPolicy(): OracleAutomationPolicy {
    return {
      entityDiscovery: this.entityDiscoveryMode,
      connectionDiscovery: this.connectionDiscoveryMode,
    };
  }

  toggleAiDisabled(enabled: boolean): Promise<boolean> {
    this.aiDisabled = enabled;
    this.persistence.write(UI_STORAGE_KEYS.AI_DISABLED, enabled, String);
    return this.runAiDisabledSync(enabled);
  }

  // fallow-ignore-next-line unused-class-member -- Pre-existing legacy helper retained on DiscoveryPolicyStore.
  toggleAutoArchive(enabled: boolean) {
    this.setEntityDiscoveryMode(enabled ? "suggest" : "off");
  }

  setEntityDiscoveryMode(mode: EntityDiscoveryMode) {
    this.entityDiscoveryMode = mode === "auto-create" ? "suggest" : mode;
    this.autoArchive = false;
    this.persistence.write(
      UI_STORAGE_KEYS.ENTITY_DISCOVERY_MODE,
      this.entityDiscoveryMode,
      String,
    );
    this.persistence.write(UI_STORAGE_KEYS.AUTO_ARCHIVE, false, String);
  }

  setConnectionDiscoveryMode(mode: ConnectionDiscoveryMode) {
    this.connectionDiscoveryMode = mode === "auto-apply" ? "suggest" : mode;
    this.persistence.write(
      UI_STORAGE_KEYS.CONNECTION_DISCOVERY_MODE,
      this.connectionDiscoveryMode,
      String,
    );
  }
}

const KEY = "__codex_discovery_policy_store__";
export const discoveryPolicyStore: DiscoveryPolicyStore =
  (globalThis as any)[KEY] ??
  ((globalThis as any)[KEY] = new DiscoveryPolicyStore());
