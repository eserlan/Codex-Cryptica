import {
  buildRelayGrantSyncPayload,
  isGrantActive,
  revokeVaultAcrossConnections,
  type SavedShare,
} from "chat-bridge-engine";
import { parseGrantRegistryState } from "schema";
import {
  CHAT_BRIDGE_AI_DISABLED_KEY,
  CHAT_BRIDGE_BACKGROUND_KEY,
  CHAT_BRIDGE_CHANGES_PREFIX,
  CHAT_BRIDGE_CHANNEL,
  CHAT_BRIDGE_GRANTS_KEY,
  CHAT_BRIDGE_RECEIPTS_PREFIX,
  CHAT_BRIDGE_RELAY_URL,
} from "#lib/config/chat-bridge.js";
import type { StoredBackgroundShare } from "#lib/service-worker/chat-answers.js";
import { entityDb, type AppSettingRecord } from "#lib/utils/entity-db.js";

// An awake tab answers at once. A frozen one does not, and may be replaced.
const REPLY_MS = 400;
const WORKER_MS = 5000;

export type BackgroundFailure = "blocked" | "unavailable";
type Visibility = StoredBackgroundShare["defaultVisibility"];
type Key = Pick<SavedShare, "key" | "grant" | "client"> & {
  paused?: boolean;
  canWrite?: boolean;
};

export interface ChatBridgeBackgroundDependencies {
  table: Pick<typeof entityDb.appSettings, "get" | "put" | "delete"> & {
    update?: typeof entityDb.appSettings.update;
    db?: {
      transaction: <T>(
        mode: "rw",
        table: any,
        scope: () => Promise<T>,
      ) => Promise<T>;
    };
  };
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  /** The browser's own permission, or null where it cannot be woken. */
  notifications: Pick<
    typeof Notification,
    "permission" | "requestPermission"
  > | null;
  /** The running service worker. Never settles when there is none. */
  worker: () => Promise<Pick<ServiceWorkerRegistration, "pushManager">>;
  openChannel: () => Pick<
    BroadcastChannel,
    "postMessage" | "onmessage" | "close"
  >;
  now: () => number;
}

const defaults = (): ChatBridgeBackgroundDependencies => ({
  table: entityDb.appSettings,
  fetch: (url, init) => fetch(url, init),
  notifications:
    typeof window !== "undefined" &&
    "PushManager" in window &&
    "serviceWorker" in navigator &&
    "Notification" in window
      ? Notification
      : null,
  worker: () => navigator.serviceWorker.ready,
  openChannel: () => new BroadcastChannel(CHAT_BRIDGE_CHANNEL),
  now: () => Date.now(),
});

const keyOf = (row: AppSettingRecord | undefined): string | undefined =>
  (row?.value as StoredBackgroundShare | undefined)?.key;

/**
 * Lets the service worker answer the chat app while the page sleeps or is closed.
 * The worker acts on the stored share, so removing that is what stops it.
 */
export class ChatBridgeBackground {
  private readonly deps: ChatBridgeBackgroundDependencies;
  private txTail: Promise<unknown> = Promise.resolve();

  constructor(deps: Partial<ChatBridgeBackgroundDependencies> = {}) {
    this.deps = { ...defaults(), ...deps };
  }

  private inTransaction<T>(fn: () => Promise<T>): Promise<T> {
    const { table } = this.deps;
    if (table.db) {
      return table.db.transaction("rw", table, fn);
    }
    const run = this.txTail.then(fn, fn);
    this.txTail = run.catch(() => undefined);
    return run;
  }

  get isSupported(): boolean {
    return this.deps.notifications !== null;
  }

  /** Whether it can start without asking the user anything. */
  get isAllowed(): boolean {
    return this.deps.notifications?.permission === "granted";
  }

  /** Call straight from a click, or the browser may refuse to ask. */
  async askPermission(): Promise<void> {
    await this.deps.notifications?.requestPermission();
  }

  /**
   * Call straight from a click, because it may ask for permission.
   *
   * A browser answers for one share, so the one that held the slot is ended.
   */
  async turnOn(
    share: Key,
    visibility: Visibility,
    isCurrent: () => boolean,
  ): Promise<BackgroundFailure | null> {
    const { notifications } = this.deps;
    if (!notifications || (await this.isAiDisabled())) return "unavailable";
    if ((await notifications.requestPermission()) !== "granted")
      return "blocked";
    let previous: AppSettingRecord | undefined;
    try {
      const address = await this.subscribe();
      // Stored first, so that a wake-up never finds the worker without it.
      if (!isCurrent() || (await this.isAiDisabled())) return "unavailable";
      const saved = await this.saveWithPrevious(share, visibility);
      if (!saved.allowed) return "unavailable";
      previous = saved.previous;
      const response = await this.post(share.key, address);
      if (response.ok && isCurrent() && !(await this.isAiDisabled())) {
        // Only now, so that a failed attempt costs the old one nothing.
        const old = keyOf(previous);
        if (old && old !== share.key) this.revoke(old);
        return null;
      }
    } catch {
      // Whatever went wrong, nothing may stay half switched on.
    }
    await this.undo(share.key, previous);
    return "unavailable";
  }

  /**
   * Gives the relay the push address again. The relay drops one that the push
   * service refuses, and a browser can change it at any time.
   */
  async refreshAddress(key: string): Promise<void> {
    if (!this.isAllowed || (await this.isAiDisabled())) return;
    const address = await this.subscribe();
    // The user may have disconnected or disabled AI meanwhile.
    if (!(await this.isAiDisabled()) && (await this.load())?.key === key)
      await this.post(key, address);
  }

  /** Takes the slot, whoever holds it. Returns false when AI is disabled. */
  async save(share: Key, defaultVisibility: Visibility): Promise<boolean> {
    return (await this.saveWithPrevious(share, defaultVisibility)).allowed;
  }

  private saveWithPrevious(
    share: Key,
    defaultVisibility: Visibility,
  ): Promise<{ allowed: boolean; previous: AppSettingRecord | undefined }> {
    return this.inTransaction(async () => {
      if (await this.isAiDisabled()) {
        return { allowed: false, previous: undefined };
      }
      const previous = await this.deps.table.get(CHAT_BRIDGE_BACKGROUND_KEY);
      await Promise.all([
        this.deps.table.put(this.row(share, defaultVisibility)),
        this.deps.table.put(this.aiEnabledRow()),
      ]);
      return { allowed: true, previous };
    });
  }

  /** Brings the stored copy up to date, unless another share has the slot. */
  async renew(share: Key, defaultVisibility: Visibility) {
    await this.inTransaction(async () => {
      if (await this.isAiDisabled()) return;
      const existing = await this.deps.table.get(CHAT_BRIDGE_BACKGROUND_KEY);
      if (keyOf(existing) !== share.key) return;
      await Promise.all([
        this.deps.table.put(this.row(share, defaultVisibility)),
        this.deps.table.put(this.aiEnabledRow()),
      ]);
    });
  }

  async load(): Promise<StoredBackgroundShare | null> {
    const row = await this.deps.table.get(CHAT_BRIDGE_BACKGROUND_KEY);
    return (row?.value as StoredBackgroundShare | undefined) ?? null;
  }

  /** Forgets this share, unless a newer one has taken its place. */
  async forget(key: string): Promise<void> {
    await this.inTransaction(async () => {
      if ((await this.load())?.key === key)
        await this.deps.table.delete(CHAT_BRIDGE_BACKGROUND_KEY);
    });
  }

  private async revokeDeletedVaultGrants(
    vaultId: string,
    now: number,
    saved: StoredBackgroundShare | null,
    pendingSyncs: Array<{ key: string; payload: string }>,
    keysToRevoke: Set<string>,
  ): Promise<string | null> {
    const grantsRow = await this.deps.table.get(CHAT_BRIDGE_GRANTS_KEY);
    if (grantsRow?.value === undefined) return null;
    const registry = parseGrantRegistryState(grantsRow.value);
    if (!registry) return null;

    const { state: nextRegistry, affectedConnectionIds } =
      revokeVaultAcrossConnections(registry, vaultId, "vault_deleted", now);
    if (affectedConnectionIds.length === 0) return null;
    await this.deps.table.put({
      key: CHAT_BRIDGE_GRANTS_KEY,
      value: nextRegistry,
      updatedAt: now,
    });

    let savedMatchKey: string | null = null;
    for (const connectionId of affectedConnectionIds) {
      const connection = nextRegistry.connections[connectionId];
      if (!connection) continue;
      const payload = buildRelayGrantSyncPayload(
        nextRegistry,
        connectionId,
        now,
      );
      if (payload.grants.length > 0) {
        pendingSyncs.push({
          key: connection.sessionKey,
          payload: JSON.stringify(payload),
        });
        continue;
      }
      keysToRevoke.add(connection.sessionKey);
      if (saved?.key === connection.sessionKey) {
        savedMatchKey = saved.key;
      }
    }
    return savedMatchKey;
  }

  /** Ends a share of this vault, also when another tab or no tab holds it. */
  async vaultDeleted(vaultId: string): Promise<void> {
    const pendingSyncs: Array<{ key: string; payload: string }> = [];
    const keysToRevoke = new Set<string>();
    let savedMatchKey: string | null = null;

    await this.inTransaction(async () => {
      const now = this.deps.now();
      const savedRow = await this.deps.table.get(CHAT_BRIDGE_BACKGROUND_KEY);
      const saved =
        (savedRow?.value as StoredBackgroundShare | undefined) ?? null;
      savedMatchKey = await this.revokeDeletedVaultGrants(
        vaultId,
        now,
        saved,
        pendingSyncs,
        keysToRevoke,
      );

      if (saved?.grant.vaultId === vaultId) {
        const hasRemainingGrants = pendingSyncs.some(
          ({ key }) => key === saved.key,
        );
        if (!hasRemainingGrants) {
          savedMatchKey = saved.key;
          keysToRevoke.add(saved.key);
        }
      }

      if (savedMatchKey) {
        await this.deps.table.delete(CHAT_BRIDGE_BACKGROUND_KEY);
      }
      // Remove any waiting chat-bridge changes and receipts for this vault, even if it had no share.
      await this.deps.table.delete(CHAT_BRIDGE_CHANGES_PREFIX + vaultId);
      await this.deps.table.delete(CHAT_BRIDGE_RECEIPTS_PREFIX + vaultId);
    });

    for (const sync of pendingSyncs) {
      void this.deps
        .fetch(CHAT_BRIDGE_RELAY_URL + "/grants/sync", {
          method: "POST",
          body: new URLSearchParams(sync),
          credentials: "omit",
          keepalive: true,
        })
        .catch(() => undefined);
    }
    for (const key of keysToRevoke) {
      this.revoke(key);
    }
  }

  private async isAiDisabled(): Promise<boolean> {
    const row = await this.deps.table.get(CHAT_BRIDGE_AI_DISABLED_KEY);
    return row?.value === true;
  }

  /** Takes back a share that could not be set up. */
  private async undo(key: string, previous: AppSettingRecord | undefined) {
    await this.inTransaction(async () => {
      const held = (await this.load())?.key;
      if ((await this.isAiDisabled()) || !previous || keyOf(previous) === key) {
        if (held === key)
          await this.deps.table.delete(CHAT_BRIDGE_BACKGROUND_KEY);
        return;
      }
      // The slot is empty when the new share was disconnected meanwhile.
      if (!held || held === key) await this.deps.table.put(previous);
    });
  }

  /** The share left by a closed page, unless an awake tab still holds it. */
  async findAbandoned(): Promise<SavedShare | null> {
    const saved = await this.load();
    if (!saved) return null;
    if (await this.isAiDisabled()) {
      await this.forget(saved.key);
      return null;
    }
    const now = this.deps.now();
    const grantsRow = await this.deps.table.get(CHAT_BRIDGE_GRANTS_KEY);
    if (grantsRow !== undefined) {
      const registry = parseGrantRegistryState(grantsRow.value);
      if (!registry) return null;
      const connId = saved.key.split(".")[0];
      const connection =
        Object.values(registry.connections).find(
          (c) => c.sessionKey === saved.key || c.connectionId === connId,
        ) ?? undefined;
      const grant = Object.values(registry.grants).find(
        (g) =>
          g.connectionId === connection?.connectionId &&
          g.vaultId === saved.grant.vaultId &&
          g.revokedAt === undefined,
      );
      if (!grant || !isGrantActive(grant, connection, now)) {
        await this.forget(saved.key);
        return null;
      }
    }
    // Its pairing code is long used up.
    const { key, grant, client } = saved;
    if (now >= grant.expiresAt) {
      await this.forget(key);
      return null;
    }
    if (await this.isHeldElsewhere()) return null;
    return {
      key,
      grant,
      pairingCode: "",
      codeExpiresAt: 0,
      ...(client ? { client } : {}),
    };
  }

  /** Tells other tabs that this one holds the share. Returns a stop. */
  hold(): () => void {
    const channel = this.deps.openChannel();
    channel.onmessage = ({ data }) => {
      if (data === "who") channel.postMessage("me");
    };
    return () => channel.close();
  }

  private async isHeldElsewhere(): Promise<boolean> {
    const channel = this.deps.openChannel();
    try {
      return await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => resolve(false), REPLY_MS);
        channel.onmessage = ({ data }) => {
          if (data !== "me") return;
          clearTimeout(timer);
          resolve(true);
        };
        channel.postMessage("who");
      });
    } finally {
      channel.close();
    }
  }

  /** The address the relay sends wake-ups to. */
  private async subscribe(): Promise<string> {
    const response = await this.deps.fetch(CHAT_BRIDGE_RELAY_URL + "/push-key");
    if (!response.ok) throw new Error("The relay cannot wake a browser.");
    const applicationServerKey = await response.text();
    const { pushManager } = await this.readyWorker();
    const options = { userVisibleOnly: true, applicationServerKey };
    try {
      return (await pushManager.subscribe(options)).endpoint;
    } catch (error) {
      // An old subscription, made with a key the relay no longer uses.
      const old = await pushManager.getSubscription();
      if (!old) throw error;
      await old.unsubscribe();
      return (await pushManager.subscribe(options)).endpoint;
    }
  }

  private async readyWorker() {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error("There is no service worker.")),
        WORKER_MS,
      );
    });
    try {
      return await Promise.race([this.deps.worker(), late]);
    } finally {
      clearTimeout(timer);
    }
  }

  private aiEnabledRow(): AppSettingRecord {
    return {
      key: CHAT_BRIDGE_AI_DISABLED_KEY,
      value: false,
      updatedAt: this.deps.now(),
    };
  }

  private row(
    { key, grant, paused, client, canWrite }: Key,
    defaultVisibility: Visibility,
  ): AppSettingRecord {
    const value: StoredBackgroundShare = {
      key,
      grant: { ...grant },
      relayUrl: CHAT_BRIDGE_RELAY_URL,
      defaultVisibility,
      ...(paused ? { paused } : {}),
      ...(client ? { client } : {}),
      ...(typeof canWrite === "boolean" ? { canWrite } : {}),
    };
    return {
      key: CHAT_BRIDGE_BACKGROUND_KEY,
      value,
      updatedAt: this.deps.now(),
    };
  }

  /** Best effort, and not waited for. Unused, a share expires by itself. */
  private revoke(key: string): void {
    void this.deps
      .fetch(CHAT_BRIDGE_RELAY_URL + "/revoke", {
        method: "POST",
        body: new URLSearchParams({ key }),
        credentials: "omit",
        // Lets it finish while the page is closing.
        keepalive: true,
      })
      .catch(() => undefined);
  }

  private post(key: string, address: string) {
    return this.deps.fetch(CHAT_BRIDGE_RELAY_URL + "/subscribe", {
      method: "POST",
      body: new URLSearchParams({ key, address }),
      credentials: "omit",
    });
  }
}
