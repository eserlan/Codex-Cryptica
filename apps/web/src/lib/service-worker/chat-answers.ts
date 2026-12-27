import {
  answerInBackground,
  storedVault,
  type BackgroundShare,
} from "chat-bridge-engine";
import { openDB, type IDBPDatabase } from "idb";
import { isPlayerSafeEntity } from "schema";
import { CHAT_BRIDGE_BACKGROUND_KEY } from "../config/chat-bridge";
import type {
  EntityContentRecord,
  GraphEntityRecord,
} from "../utils/entity-db";
import { isVaultAppPath } from "./routing";

/** What the page stores while it lets this worker answer for it. */
export interface StoredBackgroundShare extends BackgroundShare {
  defaultVisibility: "visible" | "hidden";
}

export interface ChatAnswerDependencies {
  showNotification: ServiceWorkerRegistration["showNotification"];
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
}

const NOTIFICATION_TAG = "chat-bridge";
const DISCONNECT = "disconnect";

/** Opens the entry database at its current version, and never creates it. */
async function withEntryDb<T>(
  use: (db: IDBPDatabase) => Promise<T>,
): Promise<T | null> {
  let db: IDBPDatabase;
  try {
    db = await openDB("CodexEntityDb", undefined, {
      // It does not exist. Creating it here would break the app's own setup.
      upgrade(_db, _old, _new, transaction) {
        transaction.done.catch(() => undefined);
        transaction.abort();
      },
    });
  } catch {
    return null;
  }
  // The app must never wait for this worker to upgrade the database.
  db.addEventListener("versionchange", () => db.close());
  try {
    return await use(db);
  } finally {
    db.close();
  }
}

const loadShare = () =>
  withEntryDb<StoredBackgroundShare | null>(
    async (db) =>
      (await db.get("appSettings", CHAT_BRIDGE_BACKGROUND_KEY))?.value ?? null,
  );

async function forgetShare(key: string): Promise<void> {
  await withEntryDb(async (db) => {
    const { store, done } = db.transaction("appSettings", "readwrite");
    const saved = await store.get(CHAT_BRIDGE_BACKGROUND_KEY);
    if (saved?.value?.key === key)
      await store.delete(CHAT_BRIDGE_BACKGROUND_KEY);
    await done;
  });
}

async function openVault({ grant: { vaultId } }: BackgroundShare) {
  const stored = await withEntryDb(async (db) => {
    const transaction = db.transaction([
      "graphEntities",
      "entityContent",
      "appSettings",
    ]);
    const rows = (table: "graphEntities" | "entityContent") =>
      transaction.objectStore(table).index("vaultId").getAll(vaultId);
    const [entries, texts, share] = await Promise.all([
      rows("graphEntities") as Promise<GraphEntityRecord[]>,
      rows("entityContent") as Promise<EntityContentRecord[]>,
      transaction.objectStore("appSettings").get(CHAT_BRIDGE_BACKGROUND_KEY),
    ]);
    return { entries, texts, share: share?.value as StoredBackgroundShare };
  });
  // Hiding too much is the safe mistake, so that is what a gap leads to.
  const visibility = stored?.share?.defaultVisibility ?? "hidden";
  return storedVault(
    vaultId,
    stored?.entries ?? [],
    new Map(stored?.texts.map((text) => [text.entityId, text])),
    (entry) => !isPlayerSafeEntity(entry, visibility),
  );
}

/** Answers ChatGPT after a wake-up from the relay. */
export async function handleChatPush({
  showNotification,
  fetch,
}: ChatAnswerDependencies): Promise<void> {
  // Answering matters more, so a refused notification does not stop it.
  const notify = (title: string, body: string, urgent = false) =>
    showNotification(title, {
      body,
      icon: "/logo.png",
      // One notification, replaced each time.
      tag: NOTIFICATION_TAG,
      silent: !urgent,
      renotify: urgent,
      actions: [{ action: DISCONNECT, title: "Disconnect" }],
    } as NotificationOptions).catch(() => undefined);

  // Browsers demand a notification for every wake-up, whatever comes of it.
  const share = await loadShare();
  if (!share)
    return showNotification("ChatGPT is not connected", {
      body: "Open Codex Cryptica to connect it again.",
      icon: "/logo.png",
      tag: NOTIFICATION_TAG,
      silent: true,
    });
  await notify("ChatGPT is reading your vault", "Tap to open Codex Cryptica.");
  await answerInBackground({
    loadShare,
    forgetShare,
    openVault,
    fetch,
    onWaitingWrite: () =>
      notify(
        "ChatGPT wants to change your vault",
        "Tap now to open Codex Cryptica and let it save.",
        true,
      ),
  });
}

/** Ends the share, for this device first and then for the relay. */
async function disconnect(send: typeof fetch): Promise<void> {
  const share = await loadShare();
  if (!share) return;
  await forgetShare(share.key);
  await send(share.relayUrl + "/revoke", {
    method: "POST",
    body: new URLSearchParams({ key: share.key }),
    credentials: "omit",
  });
}

export interface NotificationClickDependencies {
  notification: Pick<Notification, "tag" | "close">;
  action: string;
  clients: Pick<Clients, "matchAll" | "openWindow">;
  fetch: typeof fetch;
}

export async function handleChatNotificationClick({
  notification,
  action,
  clients,
  fetch,
}: NotificationClickDependencies): Promise<void> {
  if (notification.tag !== NOTIFICATION_TAG) return;
  notification.close();
  if (action === DISCONNECT) return disconnect(fetch);
  const open = await clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  const page = open.find(({ url }) => isVaultAppPath(new URL(url).pathname));
  if (page) await page.focus();
  else await clients.openWindow("/");
}
