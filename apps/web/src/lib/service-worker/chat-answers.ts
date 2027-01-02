import {
  answerInBackground,
  buildImageTransferHandoffUrl,
  isEnvelopeCurrent,
  matchesChangeIdentity,
  MAX_STORED_CHANGES,
  pruneReceipts,
  renewConnectionExpiry,
  verifyStoredChangeGrant,
  type AddResult,
  type BackgroundShare,
  type OpenedVault,
  type StoredChange,
} from "chat-bridge-engine";
import { openDB, type IDBPDatabase } from "idb";
import {
  isPlayerSafeEntity,
  parseGrantRegistryState,
  type Entity,
  type RequestEnvelope,
} from "schema";
import {
  CHAT_BRIDGE_AI_DISABLED_KEY,
  CHAT_BRIDGE_BACKGROUND_KEY,
  CHAT_BRIDGE_CHANGES_PREFIX,
  CHAT_BRIDGE_CHANNEL,
  CHAT_BRIDGE_GRANTS_CHANGED_CHANNEL,
  CHAT_BRIDGE_GRANTS_KEY,
  CHAT_BRIDGE_NEW_CHANGES,
  CHAT_BRIDGE_RECEIPTS_PREFIX,
  chatClientName,
} from "../config/chat-bridge";
import type {
  AppSettingRecord,
  EntityContentRecord,
  GraphEntityRecord,
} from "../utils/entity-db";
import { isVaultWriteLockTimeoutError } from "#lib/services/chat-bridge-vault-lock.js";
import {
  isCrossContextLockUnavailableError,
  withPendingChangesLock,
} from "#lib/stores/chat-bridge-changes-lock.js";
import { isVaultAppPath } from "./routing";

/** What the page stores while it lets this worker answer for it. */
export interface StoredBackgroundShare extends BackgroundShare {
  defaultVisibility: "visible" | "hidden";
  canWrite?: boolean;
}

export interface ChatAnswerDependencies {
  showNotification: ServiceWorkerRegistration["showNotification"];
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  multiVaultEnabled?: boolean;
  vaultExists?: (vaultId: string) => Promise<boolean>;
  getVaultVisibility?: (
    vaultId: string,
  ) => Promise<"visible" | "hidden" | undefined>;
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
  } catch {
    return null;
  } finally {
    db.close();
  }
}

interface PersistedBackgroundState {
  share: StoredBackgroundShare | null;
  aiDisabled: boolean;
}

function isBuildMultiVaultEnabled(): boolean {
  return (
    typeof import.meta !== "undefined" &&
    (import.meta as { env?: Record<string, unknown> }).env
      ?.VITE_CHAT_BRIDGE_MULTI_VAULT === "true"
  );
}

/** Opens the CodexCryptica DB at its current version without creating or upgrading it. */
async function withCodexDb<T>(
  use: (db: IDBPDatabase) => Promise<T>,
): Promise<T | null> {
  let db: IDBPDatabase;
  try {
    db = await openDB("CodexCryptica", undefined, {
      upgrade(_db, _old, _new, transaction) {
        transaction.done.catch(() => undefined);
        transaction.abort();
      },
    });
  } catch {
    return null;
  }
  db.addEventListener("versionchange", () => db.close());
  try {
    return await use(db);
  } catch {
    return null;
  } finally {
    db.close();
  }
}

async function defaultVaultExists(vaultId: string): Promise<boolean> {
  const exists = await withCodexDb(async (db) => {
    if (!db.objectStoreNames.contains("vaults")) return false;
    const record = await db.get("vaults", vaultId);
    return record !== undefined && record !== null;
  });
  return exists === true;
}

async function defaultGetVaultVisibility(
  vaultId: string,
): Promise<"visible" | "hidden" | undefined> {
  const vis = await withCodexDb(async (db) => {
    if (!db.objectStoreNames.contains("settings")) return undefined;
    const val = await db.get("settings", `defaultVisibility_${vaultId}`);
    return val === "visible" || val === "hidden" ? val : undefined;
  });
  return vis ?? undefined;
}

function hasValidLegacyShareGrant(
  share: StoredBackgroundShare,
  now: number,
  requireWrite: boolean,
  envelope: RequestEnvelope | undefined,
  multiVaultEnabled: boolean,
): boolean {
  if (envelope?.grantId !== undefined) return false;
  if (
    multiVaultEnabled &&
    envelope &&
    envelope.vaultId !== share.grant.vaultId
  ) {
    return false;
  }
  if (!(share.grant?.expiresAt > now)) return false;
  return requireWrite ? share.canWrite === true : true;
}

function hasValidRegistryGrant(
  grantsRow: AppSettingRecord,
  share: StoredBackgroundShare,
  now: number,
  requireWrite: boolean,
  envelope: RequestEnvelope | undefined,
  multiVaultEnabled: boolean,
): boolean {
  const registry = parseGrantRegistryState(grantsRow.value);
  if (!registry) return false;
  const targetVaultId =
    multiVaultEnabled && envelope
      ? envelope.vaultId
      : (envelope?.vaultId ?? share.grant.vaultId);
  const check = verifyStoredChangeGrant({
    registry,
    sessionKey: share.key,
    vaultId: targetVaultId,
    grantId: envelope?.grantId,
    now,
    requireWrite,
  });
  if (!check.ok) return false;
  if (envelope?.connectionId && envelope.grantId) {
    const grant = registry.grants[envelope.grantId];
    if (grant && grant.connectionId !== envelope.connectionId) return false;
  }
  return true;
}

function hasValidActiveGrant(
  grantsRow: AppSettingRecord | undefined,
  share: StoredBackgroundShare | null,
  now: number,
  requireWrite = false,
  envelope?: RequestEnvelope,
  multiVaultEnabled = false,
): boolean {
  if (!share) return false;
  if (envelope) {
    if (!isEnvelopeCurrent(envelope, now, requireWrite)) return false;
    if (!multiVaultEnabled && envelope.vaultId !== share.grant.vaultId) {
      return false;
    }
  }
  if (grantsRow === undefined) {
    return hasValidLegacyShareGrant(
      share,
      now,
      requireWrite,
      envelope,
      multiVaultEnabled,
    );
  }
  return hasValidRegistryGrant(
    grantsRow,
    share,
    now,
    requireWrite,
    envelope,
    multiVaultEnabled,
  );
}

const loadState = () =>
  withEntryDb<PersistedBackgroundState>(async (db) => {
    const store = db.transaction("appSettings").objectStore("appSettings");
    const [shareRow, disabledRow, grantsRow] = await Promise.all([
      store.get(CHAT_BRIDGE_BACKGROUND_KEY),
      store.get(CHAT_BRIDGE_AI_DISABLED_KEY),
      store.get(CHAT_BRIDGE_GRANTS_KEY),
    ]);
    const rawShare =
      (shareRow?.value as StoredBackgroundShare | undefined) ?? null;
    const grantValid = hasValidActiveGrant(grantsRow, rawShare, Date.now());
    return {
      share: grantValid ? rawShare : null,
      aiDisabled: disabledRow?.value !== false,
    };
  });

const loadShare = async (): Promise<StoredBackgroundShare | null> => {
  const state = await loadState();
  return !state || state.aiDisabled ? null : state.share;
};

const isAiDisabled = async (): Promise<boolean> =>
  (await withEntryDb<boolean>(
    async (db) =>
      (await db.get("appSettings", CHAT_BRIDGE_AI_DISABLED_KEY))?.value !==
      false,
  )) !== false;

async function forgetShare(key: string): Promise<void> {
  await withEntryDb(async (db) => {
    const { store, done } = db.transaction("appSettings", "readwrite");
    const saved = await store.get(CHAT_BRIDGE_BACKGROUND_KEY);
    if (saved?.value?.key === key)
      await store.delete(CHAT_BRIDGE_BACKGROUND_KEY);
    await done;
  });
}

function computeRenewedRegistry(
  grantsRow: { value: unknown } | undefined,
  key: string,
  expiresAt: number,
  now: number,
): ReturnType<typeof renewConnectionExpiry> | null {
  if (grantsRow === undefined) return null;
  const registry = parseGrantRegistryState(grantsRow.value);
  if (!registry) return null;
  const connId = key.split(".")[0];
  const connection = Object.values(registry.connections).find(
    (c) => c.sessionKey === key || c.connectionId === connId,
  );
  if (!connection) return null;
  const renewed = renewConnectionExpiry(
    registry,
    connection.connectionId,
    expiresAt,
    now,
  );
  return renewed !== registry ? renewed : null;
}

async function renewShare(key: string, expiresAt: number): Promise<void> {
  let registryUpdated = false;
  await withEntryDb(async (db) => {
    const { store, done } = db.transaction("appSettings", "readwrite");
    const [saved, disabled, grantsRow] = await Promise.all([
      store.get(CHAT_BRIDGE_BACKGROUND_KEY),
      store.get(CHAT_BRIDGE_AI_DISABLED_KEY),
      store.get(CHAT_BRIDGE_GRANTS_KEY),
    ]);
    const now = Date.now();
    if (
      disabled?.value === false &&
      saved?.value?.key === key &&
      hasValidActiveGrant(grantsRow, saved.value, now)
    ) {
      const grant = { ...saved.value.grant, expiresAt };
      await store.put({ ...saved, value: { ...saved.value, grant } });
      const renewed = computeRenewedRegistry(grantsRow, key, expiresAt, now);
      if (renewed) {
        await store.put({
          key: CHAT_BRIDGE_GRANTS_KEY,
          value: renewed,
          updatedAt: now,
        });
        registryUpdated = true;
      }
    }
    await done;
  });
  if (registryUpdated && typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel(CHAT_BRIDGE_GRANTS_CHANGED_CHANNEL);
      channel.postMessage(null);
      channel.close();
    } catch {
      // Ignore BroadcastChannel errors in restricted contexts.
    }
  }
}

const changesIn = (row: AppSettingRecord | undefined): StoredChange[] =>
  row?.value ?? [];

const sameChanges = (a: StoredChange[], b: StoredChange[]) =>
  a.length === b.length &&
  a.every((c, i) => matchesChangeIdentity(b[i], c.requestId, c.grantId));

export type BackgroundVaultHandlersOptions = Pick<
  ChatAnswerDependencies,
  "multiVaultEnabled" | "vaultExists" | "getVaultVisibility"
>;

/**
 * Creates Service Worker vault read/store handlers. When `multiVaultEnabled` is
 * false, preserves exact single-vault behavior; when true, opens/stores against
 * any authorised `envelope.vaultId` while verifying `CHAT_BRIDGE_GRANTS_KEY`,
 * `aiDisabled === false`, and vault existence in `CodexCryptica.vaults`.
 */
function createChatAnswerVaultAccess(
  options: BackgroundVaultHandlersOptions = {},
) {
  const multiVaultEnabled =
    options.multiVaultEnabled ?? isBuildMultiVaultEnabled();
  const vaultExists = options.vaultExists ?? defaultVaultExists;
  const getVaultVisibility =
    options.getVaultVisibility ?? defaultGetVaultVisibility;

  const closedVault = (): OpenedVault => ({
    entries: [],
    texts: new Map(),
    changes: [],
    receipts: [],
    isSecret: () => true,
    aiDisabled: true,
  });

  async function openVault(
    { grant: { vaultId: shareVaultId } }: BackgroundShare,
    envelope?: RequestEnvelope,
  ): Promise<OpenedVault> {
    const targetVaultId =
      multiVaultEnabled && envelope?.vaultId ? envelope.vaultId : shareVaultId;

    if (multiVaultEnabled && !(await vaultExists(targetVaultId))) {
      return closedVault();
    }

    const stored = await withEntryDb(async (db) => {
      const transaction = db.transaction([
        "graphEntities",
        "entityContent",
        "appSettings",
      ]);
      const rows = (table: "graphEntities" | "entityContent") =>
        transaction.objectStore(table).index("vaultId").getAll(targetVaultId);
      const settings = transaction.objectStore("appSettings");
      // Together, so that a change the page saves meanwhile is seen once.
      const [entries, texts, share, changes, receiptsRow, disabled, grantsRow] =
        await Promise.all([
          rows("graphEntities") as Promise<GraphEntityRecord[]>,
          rows("entityContent") as Promise<EntityContentRecord[]>,
          settings.get(CHAT_BRIDGE_BACKGROUND_KEY),
          settings.get(CHAT_BRIDGE_CHANGES_PREFIX + targetVaultId),
          settings.get(CHAT_BRIDGE_RECEIPTS_PREFIX + targetVaultId),
          settings.get(CHAT_BRIDGE_AI_DISABLED_KEY),
          settings.get(CHAT_BRIDGE_GRANTS_KEY),
        ]);
      const shareValue =
        (share?.value as StoredBackgroundShare | undefined) ?? null;
      const grantValid = hasValidActiveGrant(
        grantsRow,
        shareValue,
        Date.now(),
        false,
        envelope,
        multiVaultEnabled,
      );
      if (disabled?.value !== false || !grantValid) return null;
      return {
        entries,
        texts,
        share: shareValue,
        changes: changesIn(changes),
        receipts: pruneReceipts(receiptsRow?.value),
      };
    });

    // Hiding too much is the safe mistake, so that is what a gap leads to.
    if (!stored) return closedVault();
    let visibility: "visible" | "hidden" = "hidden";
    if (targetVaultId === stored.share?.grant.vaultId) {
      visibility = stored.share.defaultVisibility ?? "hidden";
    } else if (multiVaultEnabled) {
      visibility = (await getVaultVisibility(targetVaultId)) ?? "hidden";
    }

    return {
      entries: stored.entries,
      texts: new Map(stored.texts.map((text) => [text.entityId, text])),
      changes: stored.changes,
      receipts: stored.receipts,
      isSecret: (entry) => !isPlayerSafeEntity(entry as Entity, visibility),
      aiDisabled: false,
    };
  }

  /** Serializes read, plan, and append across window and worker without fallback maps. */
  function withStoreLock<T>(
    vaultId: string,
    work: () => Promise<T>,
  ): Promise<T> {
    if (!vaultId?.trim()) {
      throw new Error("vaultId is required for pending-changes locking.");
    }
    return withPendingChangesLock(vaultId, work, {
      requireCrossContext: true,
    });
  }

  /** Must run while holding `withStoreLock(targetVaultId)` (Web Locks are not reentrant). */
  async function addChangeUnlocked(
    { key, grant: { vaultId: shareVaultId } }: BackgroundShare,
    change: StoredChange,
    seen: StoredChange[],
    envelope?: RequestEnvelope,
  ): Promise<AddResult> {
    const targetVaultId =
      multiVaultEnabled && envelope?.vaultId ? envelope.vaultId : shareVaultId;

    if (!targetVaultId?.trim()) {
      return "ended";
    }
    if (change.vaultId !== undefined && change.vaultId !== targetVaultId) {
      return "ended";
    }
    if (
      (multiVaultEnabled || options.vaultExists !== undefined) &&
      !(await vaultExists(targetVaultId))
    ) {
      return "ended";
    }

    const result = await withEntryDb(async (db): Promise<AddResult> => {
      const { store, done } = db.transaction("appSettings", "readwrite");
      const row = CHAT_BRIDGE_CHANGES_PREFIX + targetVaultId;
      const [share, saved, disabled, grantsRow] = await Promise.all([
        store.get(CHAT_BRIDGE_BACKGROUND_KEY),
        store.get(row),
        store.get(CHAT_BRIDGE_AI_DISABLED_KEY),
        store.get(CHAT_BRIDGE_GRANTS_KEY),
      ]);
      const waiting = changesIn(saved);
      if (
        disabled?.value !== false ||
        share?.value?.key !== key ||
        !hasValidActiveGrant(
          grantsRow,
          share.value,
          Date.now(),
          true,
          envelope,
          multiVaultEnabled,
        )
      )
        return "ended";
      // In single-vault mode, another vault being open pauses background writes.
      if (!multiVaultEnabled && share.value.paused) return "ended";
      if (!sameChanges(waiting, seen)) return "changed";
      if (waiting.length >= MAX_STORED_CHANGES) return "full";
      await store.put({
        key: row,
        value: [
          ...waiting,
          share.value.client
            ? { ...change, client: share.value.client }
            : change,
        ],
        updatedAt: Date.now(),
      });
      await done;
      return "added";
    });
    return result ?? "ended";
  }

  /** Locked single-call append for direct callers outside `BackgroundRun.store`. */
  async function addChange(
    share: BackgroundShare,
    change: StoredChange,
    seen: StoredChange[],
    envelope?: RequestEnvelope,
  ): Promise<AddResult> {
    const targetVaultId =
      multiVaultEnabled && envelope?.vaultId
        ? envelope.vaultId
        : share.grant.vaultId;
    if (!targetVaultId?.trim()) {
      return "ended";
    }
    if (change.vaultId !== undefined && change.vaultId !== targetVaultId) {
      return "ended";
    }
    try {
      return await withStoreLock(targetVaultId, () =>
        addChangeUnlocked(share, change, seen, envelope),
      );
    } catch (error) {
      if (
        isVaultWriteLockTimeoutError(error) ||
        isCrossContextLockUnavailableError(error)
      ) {
        return "ended";
      }
      throw error;
    }
  }

  return { openVault, addChange, addChangeUnlocked, withStoreLock };
}

export function createChatAnswerVaultHandlers(
  options: BackgroundVaultHandlersOptions = {},
) {
  const { openVault, addChange } = createChatAnswerVaultAccess(options);
  return { openVault, addChange };
}

const DONE = {
  edit: "changed",
  entry: "created",
  link: "linked",
  relationship: "changed a relationship of",
  labels: "updated labels on",
  aliases: "updated aliases on",
  move: "moved",
  "image-transfer": "requested an image for",
};
const describe = (change: StoredChange, client: string) => {
  if (change.kind === "edit" && change.edit.field === "title")
    return `${client} renamed ${change.title} to ${change.edit.body}`;
  if (change.kind === "image-transfer")
    return `${client} wants an image for ${change.title}`;
  if (
    change.kind === "relationship" &&
    change.command.name === "delete_relationship"
  )
    return `${client} removed a relationship of ${change.title}`;
  return `${client} ${DONE[change.kind]} ${change.title}`;
};

/** Answers the chat app after a wake-up from the relay. */
export async function handleChatPush({
  showNotification,
  fetch,
  multiVaultEnabled,
  vaultExists,
  getVaultVisibility,
}: ChatAnswerDependencies): Promise<void> {
  // Answering matters more, so a refused notification does not stop it.
  const notify = (
    title: string,
    body: string,
    urgent = false,
    data?: Record<string, unknown>,
  ) =>
    showNotification(title, {
      body,
      icon: "/logo.png",
      // One notification, replaced each time.
      tag: NOTIFICATION_TAG,
      silent: !urgent,
      renotify: urgent,
      ...(data ? { data } : {}),
      actions: [{ action: DISCONNECT, title: "Disconnect" }],
    } as NotificationOptions).catch(() => undefined);

  // Browsers demand a notification for every wake-up, whatever comes of it.
  const state = await loadState();
  const client = chatClientName(state?.share?.client);
  if (state?.aiDisabled)
    return showNotification(`${client} is paused`, {
      body: "AI features are disabled in Codex Cryptica.",
      icon: "/logo.png",
      tag: NOTIFICATION_TAG,
      silent: true,
    });
  if (!state?.share)
    return showNotification("Your chat app is not connected", {
      body: "Open Codex Cryptica to connect it again.",
      icon: "/logo.png",
      tag: NOTIFICATION_TAG,
      silent: true,
    });
  const isMultiVault = multiVaultEnabled ?? isBuildMultiVaultEnabled();
  let saysPaused = false;
  const notifyPaused = async () => {
    if (saysPaused) return;
    saysPaused = true;
    await notify(
      `${client} is paused`,
      "Another vault is open. Open the connected one to continue.",
    );
  };
  if (state.share.paused && !isMultiVault) await notifyPaused();
  else
    await notify(
      `${client} is reading your vault`,
      "Tap to open Codex Cryptica.",
    );
  const sw = globalThis as {
    registration?: { scope?: string };
    location?: { origin?: string };
  };
  const appOrigin = sw.registration?.scope ?? sw.location?.origin;

  const { openVault, addChangeUnlocked, withStoreLock } =
    createChatAnswerVaultAccess({
      multiVaultEnabled: isMultiVault,
      vaultExists,
      getVaultVisibility,
    });

  await answerInBackground({
    loadShare,
    isAiDisabled,
    forgetShare,
    renewShare,
    openVault,
    addChange: addChangeUnlocked,
    withStoreLock,
    fetch,
    appOrigin,
    clientVersion:
      typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "dev",
    multiVaultEnabled: isMultiVault,
    // A sound for the first one only, as a session can bring many.
    onStored: (change, waiting) => {
      // A page that was only slow to answer can save it right away.
      const channel = new BroadcastChannel(CHAT_BRIDGE_CHANNEL);
      channel.postMessage(CHAT_BRIDGE_NEW_CHANGES);
      channel.close();
      if (change.kind === "image-transfer") {
        return notify(
          describe(change, client),
          "Tap to open Codex Cryptica and choose a file.",
          true,
          {
            handoffUrl: buildImageTransferHandoffUrl(
              change.appOrigin ?? appOrigin,
              change.transferId,
            ),
          },
        );
      }
      return notify(
        describe(change, client),
        waiting === 1
          ? "Open Codex Cryptica to add this to your vault."
          : `Open Codex Cryptica to add ${waiting} changes to your vault.`,
        waiting === 1,
      );
    },
    // This worker may have been awake since before the other vault opened.
    onPaused: notifyPaused,
    onWaitingPicture: () =>
      notify(
        `${client} wants to see a picture`,
        "Tap now to open Codex Cryptica, and keep it open for a few seconds.",
        true,
      ),
    onWaitingWrite: () =>
      notify(
        `${client} wants to change your vault`,
        "Tap now to open Codex Cryptica and let it save.",
        true,
      ),
  });
}

/** Ends the share, for this device first and then for the relay. */
async function disconnect(send: typeof fetch): Promise<void> {
  const share = (await loadState())?.share ?? null;
  if (!share) return;
  await forgetShare(share.key);
  await send(share.relayUrl + "/revoke", {
    method: "POST",
    body: new URLSearchParams({ key: share.key }),
    credentials: "omit",
  });
}

export interface NotificationClickDependencies {
  notification: Pick<Notification, "tag" | "close"> & { data?: unknown };
  action: string;
  clients: Pick<Clients, "matchAll" | "openWindow">;
  fetch: typeof fetch;
}

function appScopeUrl(): string | undefined {
  return (globalThis as { registration?: { scope?: string } }).registration
    ?.scope;
}

function relativeClientPathname(
  clientUrl: string,
  scopeUrl: string | undefined,
): string | null {
  let client: URL;
  try {
    client = new URL(clientUrl);
  } catch {
    return null;
  }
  if (!scopeUrl) return client.pathname;
  const scope = new URL(scopeUrl, client.origin);
  if (client.origin !== scope.origin) return null;
  const base = scope.pathname.replace(/\/+$/, "");
  if (!base) return client.pathname;
  if (client.pathname === base) return "/";
  return client.pathname.startsWith(`${base}/`)
    ? client.pathname.slice(base.length)
    : null;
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
  const scopeUrl = appScopeUrl();
  const open = await clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  const page = open.find(({ url }) => {
    const pathname = relativeClientPathname(url, scopeUrl);
    return pathname !== null && isVaultAppPath(pathname);
  });
  if (page) {
    await page.focus();
    return;
  }
  const handoff = (notification.data as { handoffUrl?: unknown } | undefined)
    ?.handoffUrl;
  const targetUrl =
    typeof handoff === "string" && handoff ? handoff : (scopeUrl ?? "/");
  await clients.openWindow(targetUrl);
}
