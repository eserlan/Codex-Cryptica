import type {
  ConnectionDiscoveryMode,
  EntityDiscoveryMode,
  OracleAutomationPolicy,
} from "@codex/oracle-engine";
import {
  CHAT_BRIDGE_AI_DISABLED_KEY,
  CHAT_BRIDGE_BACKGROUND_KEY,
} from "#lib/config/chat-bridge.js";
import type { ActivityEvent } from "#lib/types/activity.js";
import { entityDb } from "#lib/utils/entity-db.js";
import type { UIPersistence } from "./persistence";
import {
  UIPersistence as DefaultPersistence,
  UI_STORAGE_KEYS,
} from "./persistence";

async function syncAiDisabledToIndexedDb(enabled: boolean): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  try {
    await entityDb.transaction("rw", entityDb.appSettings, async () => {
      await entityDb.appSettings.put({
        key: CHAT_BRIDGE_AI_DISABLED_KEY,
        value: enabled,
        updatedAt: Date.now(),
      });
      if (enabled) {
        await entityDb.appSettings.delete(CHAT_BRIDGE_BACKGROUND_KEY);
      }
    });
  } catch {
    // IndexedDB may be unavailable or restricted; localStorage remains authoritative in the page.
  }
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

export class DiscoveryPolicyStore {
  private persistence: UIPersistence;
  private syncAiDisabled: (enabled: boolean) => Promise<void>;

  aiDisabled = $state(false);
  autoArchive = $state(false);
  entityDiscoveryMode = $state<EntityDiscoveryMode>("suggest");
  connectionDiscoveryMode = $state<ConnectionDiscoveryMode>("suggest");
  archiveActivityLog = $state<ActivityEvent[]>([]);

  constructor(
    persistence?: UIPersistence,
    syncAiDisabled?: (enabled: boolean) => Promise<void>,
  ) {
    this.persistence = persistence ?? new DefaultPersistence();
    this.syncAiDisabled =
      syncAiDisabled ??
      (persistence ? async () => {} : syncAiDisabledToIndexedDb);
    this.loadFromPersistence();
  }

  private loadFromPersistence() {
    const aiDisabled = this.persistence.read(
      UI_STORAGE_KEYS.AI_DISABLED,
      (v) => v === "true",
      null,
    );
    if (aiDisabled !== null) {
      this.aiDisabled = aiDisabled;
      void this.syncAiDisabled(aiDisabled);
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
        void this.syncAiDisabled(lite);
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

  toggleAiDisabled(enabled: boolean): Promise<void> {
    this.aiDisabled = enabled;
    this.persistence.write(UI_STORAGE_KEYS.AI_DISABLED, enabled, String);
    return this.syncAiDisabled(enabled);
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
