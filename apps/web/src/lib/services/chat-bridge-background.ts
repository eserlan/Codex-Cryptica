import type { SavedShare } from "chat-bridge-engine";
import {
  CHAT_BRIDGE_BACKGROUND_KEY,
  CHAT_BRIDGE_CHANNEL,
  CHAT_BRIDGE_RELAY_URL,
} from "#lib/config/chat-bridge.js";
import type { StoredBackgroundShare } from "#lib/service-worker/chat-answers.js";
import { entityDb } from "#lib/utils/entity-db.js";

// An awake tab answers at once. A frozen one does not, and may be replaced.
const REPLY_MS = 400;
const WORKER_MS = 5000;

export type BackgroundFailure = "blocked" | "unavailable";
type Visibility = StoredBackgroundShare["defaultVisibility"];
type Key = Pick<SavedShare, "key" | "grant">;

export interface ChatBridgeBackgroundDependencies {
  table: Pick<typeof entityDb.appSettings, "get" | "put" | "delete">;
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

/**
 * Lets the service worker answer ChatGPT while the page sleeps or is closed.
 * The worker acts on the stored share, so removing that is what stops it.
 */
export class ChatBridgeBackground {
  private readonly deps: ChatBridgeBackgroundDependencies;

  constructor(deps: Partial<ChatBridgeBackgroundDependencies> = {}) {
    this.deps = { ...defaults(), ...deps };
  }

  get isSupported(): boolean {
    return this.deps.notifications !== null;
  }

  /** Whether it can start without asking the user anything. */
  get isAllowed(): boolean {
    return this.deps.notifications?.permission === "granted";
  }

  /** Call straight from a click, because it may ask for permission. */
  async turnOn(
    share: Key,
    visibility: Visibility,
    isCurrent: () => boolean,
  ): Promise<BackgroundFailure | null> {
    const { notifications } = this.deps;
    if (!notifications) return "unavailable";
    if ((await notifications.requestPermission()) !== "granted")
      return "blocked";
    try {
      const address = await this.subscribe();
      // Stored first, so that a wake-up never finds the worker without it.
      if (!isCurrent()) return "unavailable";
      await this.save(share, visibility);
      const response = await this.post(share.key, address);
      if (response.ok && isCurrent()) return null;
    } catch {
      // Whatever went wrong, nothing may stay half switched on.
    }
    await this.forget(share.key);
    return "unavailable";
  }

  /**
   * Gives the relay the push address again. The relay drops one that the push
   * service refuses, and a browser can change it at any time.
   */
  async refreshAddress(key: string): Promise<void> {
    if (!this.isAllowed) return;
    const address = await this.subscribe();
    // The user may have turned it off meanwhile.
    if ((await this.load())?.key === key) await this.post(key, address);
  }

  async turnOff(key: string): Promise<void> {
    await this.forget(key);
    // The relay may be out of reach. A wake-up then finds nothing to do.
    await this.post(key, "").catch(() => undefined);
  }

  async save({ key, grant }: Key, defaultVisibility: Visibility) {
    const value: StoredBackgroundShare = {
      key,
      grant: { ...grant },
      relayUrl: CHAT_BRIDGE_RELAY_URL,
      defaultVisibility,
    };
    await this.deps.table.put({
      key: CHAT_BRIDGE_BACKGROUND_KEY,
      value,
      updatedAt: this.deps.now(),
    });
  }

  async load(): Promise<StoredBackgroundShare | null> {
    const row = await this.deps.table.get(CHAT_BRIDGE_BACKGROUND_KEY);
    return (row?.value as StoredBackgroundShare | undefined) ?? null;
  }

  /** Forgets this share, unless a newer one has taken its place. */
  async forget(key: string): Promise<void> {
    if ((await this.load())?.key === key)
      await this.deps.table.delete(CHAT_BRIDGE_BACKGROUND_KEY);
  }

  /** The share left by a closed page, unless an awake tab still holds it. */
  async findAbandoned(): Promise<SavedShare | null> {
    const saved = await this.load();
    if (!saved) return null;
    // Its pairing code is long used up.
    const { key, grant } = saved;
    if (this.deps.now() >= grant.expiresAt) {
      await this.forget(key);
      return null;
    }
    if (await this.isHeldElsewhere()) return null;
    return { key, grant, pairingCode: "", codeExpiresAt: 0 };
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

  private post(key: string, address: string) {
    return this.deps.fetch(CHAT_BRIDGE_RELAY_URL + "/subscribe", {
      method: "POST",
      body: new URLSearchParams({ key, address }),
      credentials: "omit",
    });
  }
}
