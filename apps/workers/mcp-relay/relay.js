import { ConnectRequest } from "./connect-request.js";
import { GrantMetadataStore, isMultiVaultEnabled } from "./grants.js";
import { fetchBoundedImage } from "./image-fetch.js";
import { countToday } from "./limits.js";
import {
  byteLengthBucket,
  bytesToBase64,
  EXPORT_UPLOAD_HOLD_MS,
  hashesMatch,
  MAX_RESOURCE_EXPORT_RAW_BYTES,
  newExportId,
  newSecret,
  OUTBOUND_CONSENT_REQUIRED_MESSAGE,
  OUTBOUND_IMAGE_PROBE,
  OUTBOUND_TAB_OFFLINE_MESSAGE,
  OutboundExportStore,
  parseOutboundProbeAck,
  sanitiseExportFilename,
  sha256Bytes,
} from "./outbound-export.js";
import { isPausedReply, PAUSED, PAUSED_MESSAGE, pausedJson } from "./paused.js";
import { resolveRelayScope, revalidateEnvelope } from "./scope.js";
import {
  normalizeSelectionRecord,
  reconcileSelectionRecord,
  resolveEffectiveSelection,
} from "./vaults.js";
import { Waker } from "./wake.js";

// Until a client pairs. Nothing is shared yet.
const UNPAIRED_MS = 4 * 60 * 60 * 1000;
/** A pairing ends after this long without a request from its client. */
export const IDLE_MS = 30 * 24 * 60 * 60 * 1000;
// Moves the end at most this often, so that a busy hour costs one write.
const RENEW_STEP_MS = 60 * 60 * 1000;
// Keep above MAX_REPLY_CHARS in packages/chat-bridge-engine.
const MAX_MESSAGE_CHARS = 65_536;
const CODE_MS = 10 * 60 * 1000;
// Long enough for the user to switch to a tab that the phone has frozen.
const HOLD_MS = 25_000;
// Short awake probe before fetching OpenAI signed URLs into DO RAM.
const PROBE_MS = 2_000;
// How often a waiting picture request asks whether the app is in front yet.
const FRONT_CHECK_MS = 500;
// Maximum time to wait for the paired tab to pull and validate staged bytes.
const PULL_HOLD_MS = 15_000;
// Hard safety ceiling for any orphaned in-memory staged buffer.
const STAGED_TRANSFER_TTL_MS = 120_000;
const MAX_STAGED_TRANSFERS_PER_SESSION = 2;
const MAX_STAGED_TRANSFER_BYTES_PER_SESSION = 15 * 1024 * 1024;
const DIRECT_TRANSFER_ID_RE = /^tr_[0-9a-f]{32}$/;
const DIRECT_TRANSFER_TOKEN_RE = /^[0-9a-f]{64}$/;
// An awake page answers well within this. After it, the phone is woken.
const GRACE_MS = 1500;
// ChatGPT may ask for a whole batch at once. A page answers them in order.
const MAX_WAITING = 40;
const READS = new Set([
  "get_entity",
  "search_entities",
  "list_labels",
  "list_entity_images",
  "get_image_transfer_status",
]);
// Binary image commits require live tab memory (`InMemoryTransferSessionStore`)
// and must never be queued into the service worker's `changes` store.
const FOREGROUND_WRITES = new Set([
  "add_entity_image",
  "update_entity_image",
  "detach_entity_image",
]);
// Outbound image probes/exports are read-scoped (`vault:read` allowed) and
// strictly foreground-only (never queued to background service-worker `/take` or `/answer`).
const FOREGROUND_READS = new Set([
  "get_entity_image_preview",
  "export_entity_image",
]);

function partitionTakeItems(items, wantsChanges) {
  const reads = [];
  const workerWrites = [];
  const pageWrites = [];
  const pictures = [];
  for (const item of items) {
    if (FOREGROUND_READS.has(item.command.name)) pictures.push(item);
    else if (READS.has(item.command.name)) reads.push(item);
    else if (wantsChanges && !FOREGROUND_WRITES.has(item.command.name))
      workerWrites.push(item);
    else pageWrites.push(item);
  }
  return { reads, workerWrites, pageWrites, pictures };
}
// No tab knows this name, so an awake one refuses it and changes nothing.
const PROBE = { name: "awake", value: "" };
// Direct image transfers require an affirmative visible-tab + consent probe reply.
const DIRECT_IMAGE_PROBE = { name: "awake", value: "direct_image" };
const TAB_OFFLINE_MESSAGE =
  "Codex Cryptica is not open in front, so the image could not be transferred directly. No bytes were stored. Ask the user to open Codex Cryptica and retry, or call request_image_transfer without file for a manual handoff.";
const CONSENT_REQUIRED_MESSAGE =
  "Images are not included in this connection. Ask the user to choose Disconnect in Settings -> AI in Codex Cryptica and connect again, or call request_image_transfer without file for a browser-local handoff.";

function parseDirectProbeAck(message) {
  if (typeof message?.text !== "string") {
    return { ok: false, status: 503, errorCode: "tab_offline" };
  }
  try {
    const parsed = JSON.parse(message.text);
    if (!parsed || typeof parsed !== "object") {
      return { ok: false, status: 503, errorCode: "tab_offline" };
    }
    if (parsed.visible !== true) {
      return { ok: false, status: 503, errorCode: "tab_offline" };
    }
    if (parsed.directTransferConsented !== true) {
      return { ok: false, status: 403, errorCode: "consent_required" };
    }
    return { ok: true, status: 200 };
  } catch {
    return { ok: false, status: 503, errorCode: "tab_offline" };
  }
}
const CREDENTIAL =
  /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.([0-9a-f]{64})$/;

const newTransferId = () =>
  "tr_" +
  [...crypto.getRandomValues(new Uint8Array(16))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
async function hash(value) {
  return [...(await sha256Bytes(value))].join();
}

const object = (env, session) =>
  env.SESSIONS.get(env.SESSIONS.idFromName(session));
const ask = (env, session, path, body) =>
  object(env, session).fetch("https://relay" + path, {
    method: "POST",
    body: JSON.stringify(body),
  });

/** The session and secret in a browser key or pairing code, or null. */
export function parseCredential(value) {
  const match = typeof value === "string" && CREDENTIAL.exec(value.trim());
  return match ? { session: match[1], secret: match[2] } : null;
}

/** Starts one private session: a key for the browser, a code for the client. */
export async function openSession(env) {
  const session = crypto.randomUUID();
  const browser = newSecret();
  const code = newSecret();
  const response = await ask(env, session, "/open", { browser, code, session });
  return {
    browserKey: session + "." + browser,
    pairingCode: session + "." + code,
    ...(await response.json()),
  };
}

/** Uses up a pairing code. Returns its session, or null when refused. */
export async function claimSession(env, value, client, initialGrant = null) {
  const credential = parseCredential(value);
  if (!credential) return null;
  const { session, secret } = credential;
  const response = await ask(env, session, "/claim", {
    secret,
    client,
    ...(initialGrant ? { initialGrant } : {}),
  });
  return response.ok ? session : null;
}

export async function revokeSession(env, value) {
  const credential = parseCredential(value);
  if (!credential) return false;
  const { session, secret } = credential;
  return (await ask(env, session, "/revoke", { secret })).ok;
}

/** One call from the browser that holds this session's key. */
export const askSession = (env, { session, secret }, path, body) =>
  ask(env, session, path, { ...body, secret });

export function connectBrowser(env, { session, secret }) {
  return object(env, session).fetch("https://relay/connect", {
    headers: { Upgrade: "websocket", "X-Browser-Secret": secret },
  });
}

export function pullRelayTransfer(
  env,
  { session, secret },
  transferId,
  relayTransferToken,
) {
  return object(env, session).fetch(`https://relay/transfer/${transferId}`, {
    method: "GET",
    headers: {
      "X-Browser-Secret": secret,
      "X-Relay-Transfer-Token": relayTransferToken,
    },
  });
}

/** `props` come from the OAuth grant, never from the caller's arguments. */
export const resolveScopeThrough = async (env, props, payload) => {
  const response = await ask(env, props.session, "/resolve-scope", {
    sessionId: props.session,
    client: props.client,
    canWrite: props.canWrite === true,
    ...payload,
  });
  return response.json();
};
export const readThrough = (env, props, command) =>
  sendRead(env, props, command).catch(() =>
    // A new version of the relay restarts the object, which forgets what it
    // was doing. A read can simply be asked again. A write may have run.
    READS.has(command.name)
      ? sendRead(env, props, command).catch(() => empty(503))
      : empty(504),
  );
export const directTransferThrough = (env, props, payload) =>
  ask(env, props.session, "/direct-transfer", {
    client: props.client,
    vaultId: payload.envelope?.vaultId,
    ...payload,
  }).catch(() => empty(503));
export const outboundPreviewThrough = (env, props, command) =>
  ask(env, props.session, "/outbound-preview", {
    client: props.client,
    vaultId: command.envelope?.vaultId,
    command,
  }).catch(() => empty(503));
export const outboundExportThrough = (env, props, command) =>
  ask(env, props.session, "/outbound-export", {
    client: props.client,
    session: props.session,
    vaultId: command.envelope?.vaultId,
    command,
  }).catch(() => empty(503));
export function pushOutboundExport(
  env,
  { session, secret },
  exportId,
  request,
) {
  const headers = new Headers();
  headers.set("X-Browser-Secret", secret);
  for (const key of [
    "X-Relay-Export-Upload-Token",
    "X-Export-Sha256",
    "Content-Type",
    "Content-Length",
  ]) {
    const value = request.headers.get(key);
    if (value !== null) headers.set(key, value);
  }
  return object(env, session).fetch(`https://relay/outbound/${exportId}`, {
    method: "POST",
    headers,
    body: request.body,
  });
}
export function pullOutboundExport(env, session, exportId, token) {
  return object(env, session).fetch(`https://relay/export/${exportId}`, {
    method: "GET",
    headers: { "X-Relay-Export-Download-Token": token },
  });
}
const sendRead = (env, props, command) =>
  ask(env, props.session, "/read", {
    client: props.client,
    vaultId: command.envelope?.vaultId,
    envelope: command.envelope,
    command: { name: command.name, value: command.value },
  });

const empty = (status) => new Response(null, { status });

/** Why this client may not run this command now, as a status, or null. */
function refusal(
  session,
  { client, command, vaultId, envelope },
  grants = null,
) {
  if (!session) return 410;
  if (!session.client || session.client.id !== client) return 403;
  if (
    !(
      session.client.canWrite ||
      READS.has(command.name) ||
      FOREGROUND_READS.has(command.name)
    )
  ) {
    return 403;
  }
  const targetVaultId = envelope?.vaultId ?? vaultId;
  if (grants && !grants.allowsSync(command, targetVaultId)) {
    return 403;
  }
  if (envelope) {
    const check = revalidateEnvelope({
      envelope,
      session,
      grantsState: grants?.cached,
      toolName: command.name,
    });
    if (!check.ok) return check.status;
  }
  return null;
}

function abortedDirectResponse(signal, failJson, hasSocket) {
  if (!signal?.aborted) return null;
  if (signal.reason === "gone") {
    return { ok: false, status: 410, hadPage: hasSocket };
  }
  if (signal.reason === "consent_revoked") {
    return {
      ok: false,
      response: failJson(
        403,
        "consent_required",
        CONSENT_REQUIRED_MESSAGE,
        hasSocket,
      ),
    };
  }
  return {
    ok: false,
    response: failJson(503, "tab_offline", TAB_OFFLINE_MESSAGE, false),
  };
}

/** One object per pairing. It stores hashes and expiry, never note text. */
export class Relay {
  pending = new Map();
  stagedTransfers = new Map();
  activeDirectTransfers = new Map();
  stagedTransferBytes = 0;
  inFlightDirectFetches = 0;
  activeVaultId = null;
  selection = null;
  selectionQueue = Promise.resolve();
  outbound = new OutboundExportStore();
  get stagedExports() {
    return this.outbound.stagedExports;
  }
  get stagedExportBytes() {
    return this.outbound.stagedExportBytes;
  }
  constructor(ctx, env = {}) {
    this.ctx = ctx;
    this.env = env;
    // The runtime answers these itself, so an idle session costs nothing.
    ctx.setWebSocketAutoResponse?.(
      new WebSocketRequestResponsePair("ping", "pong"),
    );
    this.waker = new Waker(ctx.storage, env);
    this.connectRequest = new ConnectRequest(ctx.storage);
    this.grants = new GrantMetadataStore(ctx.storage);
  }

  activeGrants() {
    return isMultiVaultEnabled(this.env) ? this.grants : null;
  }

  async ensureGrantsLoaded() {
    if (isMultiVaultEnabled(this.env)) {
      await this.grants.ensureLoaded();
    }
    return this.activeGrants();
  }

  runSelectionSerialized(fn) {
    const next = this.selectionQueue.then(fn, fn);
    this.selectionQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async ensureSelectionLoaded() {
    if (this.selection !== null) return this.selection;
    const stored = await this.ctx.storage.get("selection");
    if (stored !== undefined) {
      this.selection = normalizeSelectionRecord(stored);
    } else {
      const legacy = await this.ctx.storage.get("activeVaultId");
      this.selection = {
        selectedVaultId: typeof legacy === "string" && legacy ? legacy : null,
        selectionVersion: 0,
      };
    }
    this.activeVaultId = this.selection.selectedVaultId;
    return this.selection;
  }

  async reconcileSelection(now = Date.now()) {
    return this.runSelectionSerialized(async () => {
      const current = await this.ensureSelectionLoaded();
      if (!isMultiVaultEnabled(this.env)) {
        return { selection: current, changed: false };
      }
      await this.grants.ensureLoaded();
      const result = reconcileSelectionRecord(current, this.grants.cached, now);
      if (result.changed) {
        this.selection = result.selection;
        this.activeVaultId = result.selection.selectedVaultId;
        await this.ctx.storage.put("selection", result.selection);
      }
      return result;
    });
  }

  async ensureActiveVaultId() {
    await this.reconcileSelection();
    if (isMultiVaultEnabled(this.env) && this.grants.version > 0) {
      const { effectiveGrant } = resolveEffectiveSelection(
        this.selection,
        this.grants.cached,
      );
      return effectiveGrant?.vaultId ?? null;
    }
    return this.selection?.selectedVaultId ?? this.activeVaultId;
  }

  async setActiveVaultId(vaultId) {
    return this.runSelectionSerialized(async () => {
      const prev = await this.ensureSelectionLoaded();
      const next = {
        selectedVaultId: vaultId ?? null,
        selectionVersion: prev.selectionVersion + 1,
      };
      this.selection = next;
      this.activeVaultId = next.selectedVaultId;
      await this.ctx.storage.put("selection", next);
      if (next.selectedVaultId) {
        await this.ctx.storage.put("activeVaultId", next.selectedVaultId);
      }
      return this.activeVaultId;
    });
  }

  broadcastState(session) {
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState === 1) this.announce(ws, session);
    }
  }

  fetchHttpBinaryRoute(request, path) {
    if (path === "/connect")
      return this.connect(request.headers.get("X-Browser-Secret"));
    if (request.method === "GET" && path.startsWith("/transfer/")) {
      return this.pullTransfer(
        path.slice("/transfer/".length),
        request.headers.get("X-Browser-Secret"),
        request.headers.get("X-Relay-Transfer-Token"),
      );
    }
    if (request.method === "POST" && path.startsWith("/outbound/")) {
      return this.outbound.handleUpload(
        request,
        path.slice("/outbound/".length),
        {
          liveSession: () => this.live(),
          hasSocket: () => !!this.socket(),
          revalidateScope: async (envelope) => {
            const session = await this.live();
            const grants = await this.ensureGrantsLoaded();
            return revalidateEnvelope({
              envelope,
              session,
              grantsState: grants?.cached,
              toolName: "export_entity_image",
            });
          },
        },
      );
    }
    if (request.method === "GET" && path.startsWith("/export/")) {
      return this.outbound.handleDownload(
        path.slice("/export/".length),
        request.headers.get("X-Relay-Export-Download-Token") ?? "",
        () => this.live(),
        async (envelope) => {
          const session = await this.live();
          const grants = await this.ensureGrantsLoaded();
          return revalidateEnvelope({
            envelope,
            session,
            grantsState: grants?.cached,
            toolName: "export_entity_image",
          });
        },
      );
    }
    return null;
  }

  // Called by the Workers runtime.
  // fallow-ignore-next-line unused-class-member
  async fetch(request) {
    const path = new URL(request.url).pathname;
    const binary = this.fetchHttpBinaryRoute(request, path);
    if (binary) return binary;
    const body = await request.json();
    return this.dispatchJsonRoute(path, body);
  }

  async dispatchJsonRoute(path, body) {
    const servePaths = new Set([
      "/subscribe",
      "/take",
      "/answer",
      "/grants/sync",
    ]);
    if (servePaths.has(path)) return this.serve(path, body);
    const routes = {
      "/count": () => countToday(this.ctx.storage, body),
      "/open": () => this.open(body),
      "/claim": () => this.claim(body),
      "/revoke": () => this.revoke(body),
      "/request/open": () => this.connectRequest.open(body),
      "/request/show": () => this.connectRequest.show(body),
      "/request/take": () => this.connectRequest.take(body),
      "/resolve-scope": () => this.resolveScopeRoute(body),
      "/vault-context": () => this.vaultContextRoute(body),
      "/select-vault": () => this.selectVaultRoute(body),
      "/vault-availability": () => this.vaultAvailabilityRoute(body),
      "/active-vault": async () => {
        await this.setActiveVaultId(body.vaultId ?? null);
        return Response.json({ activeVaultId: this.activeVaultId });
      },
      "/direct-transfer": () => this.directTransfer(body),
      "/outbound-preview": () => this.outboundPreview(body),
      "/outbound-export": () => this.outboundExport(body),
    };
    const handler = routes[path];
    return handler ? handler() : this.read(body);
  }

  async resolveScopeRoute(body) {
    const session = await this.live();
    const grants = await this.ensureGrantsLoaded();
    await this.reconcileSelection();
    let activeVaultId = this.selection?.selectedVaultId ?? null;
    if (isMultiVaultEnabled(this.env) && grants?.version > 0) {
      const { activeGrants, effectiveGrant, isNoSelection } =
        resolveEffectiveSelection(this.selection, grants.cached);
      if (isNoSelection && activeGrants.length > 0) {
        return Response.json({
          ok: false,
          status: 403,
          errorCode: "no_active_vault",
          message:
            "No vault is currently selected. Call list_vaults then switch_vault to select an authorised vault.",
        });
      }
      activeVaultId =
        activeGrants.length === 0
          ? (body.expectedVaultId ?? null)
          : (effectiveGrant?.vaultId ?? null);
    } else {
      activeVaultId = await this.ensureActiveVaultId();
    }
    const resolved = resolveRelayScope({
      env: this.env,
      session,
      grantsState: grants?.cached ?? null,
      activeVaultId,
      sessionId: body.sessionId ?? session?.id ?? "",
      clientId: body.client,
      canWrite: body.canWrite === true,
      toolName: body.toolName,
      expectedVaultId: body.expectedVaultId,
      protocolContractVersion: body.protocolContractVersion,
    });
    return Response.json(resolved);
  }

  async vaultContextRoute({ client }) {
    const session = await this.live();
    if (!session) return empty(410);
    if (!session.client || session.client.id !== client) return empty(403);
    if (Date.now() + IDLE_MS - session.until >= RENEW_STEP_MS) {
      await this.renew(session);
    }
    await this.ensureGrantsLoaded();
    await this.reconcileSelection();
    const { activeGrants, effectiveGrant } = resolveEffectiveSelection(
      this.selection,
      this.grants.cached,
    );
    return Response.json({
      activeGrants,
      effectiveVaultId: effectiveGrant?.vaultId ?? null,
      selection: this.selection,
      hasSocket: !!this.socket(),
    });
  }

  async selectVaultRoute({ client, vaultId }) {
    const session = await this.live();
    if (!session) return empty(410);
    if (!session.client || session.client.id !== client) return empty(403);
    if (Date.now() + IDLE_MS - session.until >= RENEW_STEP_MS) {
      await this.renew(session);
    }
    return this.runSelectionSerialized(async () => {
      const now = Date.now();
      await this.ensureGrantsLoaded();
      const prev = await this.ensureSelectionLoaded();
      const reconciled = reconcileSelectionRecord(
        prev,
        this.grants.cached,
        now,
      );
      if (reconciled.changed) {
        this.selection = reconciled.selection;
        this.activeVaultId = reconciled.selection.selectedVaultId;
        await this.ctx.storage.put("selection", reconciled.selection);
      }
      const allGrants = Array.isArray(this.grants.cached?.grants)
        ? this.grants.cached.grants
        : [];
      const activeGrants = allGrants.filter((g) => g.expiresAt > now);
      const targetGrant = activeGrants.find((g) => g.vaultId === vaultId);
      if (!targetGrant) {
        return Response.json(
          { ok: false, errorCode: "vault_not_authorised" },
          { status: 403 },
        );
      }
      const next = {
        selectedVaultId: targetGrant.vaultId,
        selectionVersion: this.selection.selectionVersion + 1,
      };
      this.selection = next;
      this.activeVaultId = next.selectedVaultId;
      await this.ctx.storage.put("selection", next);
      await this.ctx.storage.put("activeVaultId", next.selectedVaultId);
      this.broadcastState(session);
      return Response.json({
        ok: true,
        grant: targetGrant,
        selection: next,
        hasSocket: !!this.socket(),
      });
    });
  }

  async vaultAvailabilityRoute({ client, vaultIds }) {
    const session = await this.live();
    if (!session) return empty(410);
    if (!session.client || session.client.id !== client) return empty(403);
    await this.ensureGrantsLoaded();
    const now = Date.now();
    const activeSet = new Set(
      (this.grants.cached?.grants ?? [])
        .filter((g) => g.expiresAt > now)
        .map((g) => g.vaultId),
    );
    const filtered = Array.isArray(vaultIds)
      ? [...new Set(vaultIds)].filter((id) => activeSet.has(id))
      : [];
    const ws = this.socket();
    if (!ws || filtered.length === 0) {
      return Response.json({ online: !!ws, statuses: [] });
    }
    const result = await new Promise((resolve) => {
      const id = crypto.randomUUID();
      let settled = false;
      const finish = (payload) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.pending.delete(id);
        resolve(payload);
      };
      const timer = setTimeout(
        () => finish({ online: false, statuses: [] }),
        PROBE_MS,
      );
      const item = {
        id,
        client,
        command: {
          name: "vault_availability",
          value: JSON.stringify({ vaultIds: filtered }),
        },
        ws,
        sent: false,
        isAvailabilityProbe: true,
        done: () => finish({ online: false, statuses: [] }),
        onAvailabilityAck: (message) => {
          if (isPausedReply(message)) {
            return finish({ online: true, paused: true, statuses: [] });
          }
          if (message?.refused === true) {
            return finish({ online: true, unsupported: true, statuses: [] });
          }
          if (typeof message?.text === "string") {
            try {
              const parsed = JSON.parse(message.text);
              return finish({
                online: true,
                statuses: Array.isArray(parsed?.statuses)
                  ? parsed.statuses
                  : [],
              });
            } catch {
              return finish({ online: true, unsupported: true, statuses: [] });
            }
          }
          return finish({ online: false, statuses: [] });
        },
      };
      this.pending.set(id, item);
      try {
        ws.send(
          JSON.stringify({
            type: "read",
            id,
            name: item.command.name,
            value: item.command.value,
          }),
        );
      } catch {
        finish({ online: false, statuses: [] });
      }
    });
    return Response.json(result);
  }

  async open({ browser, code, session: sessionId }) {
    const now = Date.now();
    const session = {
      ...(typeof sessionId === "string" ? { id: sessionId } : {}),
      browser: await hash(browser),
      code: await hash(code),
      codeUntil: now + CODE_MS,
      until: now + UNPAIRED_MS,
      client: null,
    };
    await this.ctx.storage.put("session", session);
    await this.ctx.storage.setAlarm(session.until);
    return Response.json({
      codeExpiresAt: session.codeUntil,
      expiresAt: session.until,
    });
  }

  async live() {
    const session = await this.ctx.storage.get("session");
    return session && session.until > Date.now() ? session : null;
  }

  async claim({ secret, client, initialGrant }) {
    const offered = await hash(secret);
    const session = await this.live();
    if (!session || session.code !== offered || session.codeUntil < Date.now())
      return empty(403);
    if (isMultiVaultEnabled(this.env) && initialGrant !== undefined) {
      const result = await this.grants.setInitialGrant(
        initialGrant,
        Date.now() + IDLE_MS,
        client?.canWrite === true,
      );
      if (!result.ok) return empty(result.status);
      await this.setActiveVaultId(result.state.grants[0]?.vaultId ?? null);
    }
    await this.renew({ ...session, code: null, client });
    return empty(204);
  }

  /** Moves the end of a session, and tells the browser. */
  async renew(session) {
    await this.ensureSelectionLoaded();
    const now = Date.now();
    const renewed = { ...session, until: now + IDLE_MS };
    await this.ctx.storage.put("session", renewed);
    await this.ctx.storage.setAlarm(renewed.until);
    if (isMultiVaultEnabled(this.env)) {
      await this.grants.renewActiveGrants(renewed.until, now);
    }
    for (const ws of this.ctx.getWebSockets())
      if (ws.readyState === 1) this.announce(ws, renewed);
  }

  async connect(secret) {
    const offered = await hash(secret ?? "");
    const session = await this.live();
    if (session && session.browser !== offered) return empty(403);
    if (session) {
      await this.ensureGrantsLoaded();
      await this.reconcileSelection();
    }
    const [client, server] = Object.values(new WebSocketPair());
    // A browser cannot see why a WebSocket was refused, so an ended session
    // says so in a message. Otherwise the tab would keep trying.
    if (!session) {
      server.accept();
      this.dismiss(server, "Gone");
    } else this.adopt(server, session);
    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: { "Sec-WebSocket-Protocol": "cc-relay" },
    });
  }

  /** Makes this the session's only socket and offers it what is waiting. */
  adopt(server, session) {
    // The same tab coming back after a drop we have not noticed yet.
    for (const [controller, ownerWs] of [...this.activeDirectTransfers]) {
      if (ownerWs !== server) controller.abort("tab_offline");
    }
    for (const old of this.ctx.getWebSockets()) this.dismiss(old, "Replaced");
    this.ctx.acceptWebSocket(server);
    this.announce(server, session);
    for (const item of [...this.pending.values()]) {
      const status = refusal(session, item, this.activeGrants());
      // It asks the new socket by itself.
      if (item.waitsForFront) continue;
      // The service worker is storing this one, and will answer for it.
      if (item.taken && !status) continue;
      // A write that went out may have run, so it is never sent again.
      if (
        status ||
        item.sent ||
        item.isDirectProbe ||
        item.isDirectTransfer ||
        item.isOutboundProbe ||
        item.isOutboundOp ||
        item.isAvailabilityProbe
      )
        this.fail(item, status ?? 503);
      else this.offer(item, server);
    }
  }

  async revoke({ secret }) {
    const offered = await hash(secret);
    if ((await this.live())?.browser !== offered) return empty(403);
    await this.end("Revoked");
    return empty(204);
  }

  // Called by the Workers runtime when the session expires.
  // fallow-ignore-next-line unused-class-member
  async alarm() {
    await this.end("Expired");
  }

  async end(reason) {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.grants.reset();
    this.activeVaultId = null;
    this.selection = null;
    for (const controller of [...this.activeDirectTransfers.keys()]) {
      controller.abort("gone");
    }
    this.purgeAllTransfers();
    this.outbound.purgeAll();
    for (const item of [...this.pending.values()]) this.fail(item, 410);
    this.waker.release?.();
    for (const ws of this.ctx.getWebSockets()) this.dismiss(ws, reason);
  }

  /** Calls from the browser's service worker, which works without the page. */
  async serve(path, body) {
    const offered = await hash(body.secret);
    const session = await this.live();
    if (!session) return empty(410);
    if (session.browser !== offered) return empty(403);
    if (path === "/grants/sync") {
      if (!isMultiVaultEnabled(this.env)) return empty(404);
      await this.ensureSelectionLoaded();
      const res = await this.grants.sync(body.payload, session, {
        onBroadcast: () => {},
      });
      if (res.status === 200) {
        const reconciled = await this.reconcileSelection();
        if (
          !reconciled.changed &&
          this.grants.cached?.grants?.length === 0 &&
          this.selection.selectionVersion === 0
        ) {
          await this.runSelectionSerialized(async () => {
            this.selection = {
              selectedVaultId: null,
              selectionVersion: 1,
            };
            this.activeVaultId = null;
            await this.ctx.storage.put("selection", this.selection);
          });
        }
        this.broadcastState(session);
      }
      return res;
    }
    if (path === "/take") return this.take(body);
    if (path === "/answer") return this.accept(session, body);
    return empty((await this.waker.subscribe(body.address)) ? 204 : 400);
  }

  /**
   * What the page left unanswered. Waits a while when there is nothing.
   * A worker that can store changes asks for them, and others get a count.
   */
  async take({ changes, asksAgain }) {
    const wantsChanges = changes === "true";
    this.waker.arrived();
    const waited = this.asleep().length === 0;
    if (waited) await this.waker.listen();
    const session = await this.live();
    if (!session) return empty(410);
    const grants = await this.ensureGrantsLoaded();
    const items = this.asleep().filter(
      (item) => !refusal(session, item, grants),
    );
    const { reads, workerWrites, pageWrites, pictures } = partitionTakeItems(
      items,
      wantsChanges,
    );
    const describe = ({ id, command, envelope }) => ({
      id,
      ...command,
      ...(envelope ? { envelope } : {}),
    });
    // The line may have died while the worker waited. A change that is handed
    // over is never sent again, so first let it show that it is still there.
    if (
      waited &&
      wantsChanges &&
      asksAgain === "true" &&
      workerWrites.length > 0
    )
      return Response.json({
        reads: reads.map(describe),
        writes: 0,
        changes: [],
        again: true,
        expiresAt: session.until,
      });
    for (const item of [...pageWrites, ...pictures]) item.told = true;
    for (const item of workerWrites) {
      // From here it may be stored, so the page must never get it as well.
      item.sent = item.taken = true;
      item.ws = null;
    }
    return Response.json({
      reads: reads.map(describe),
      // Counted once and no more, for writes that must wait for the page.
      writes: pageWrites.length,
      // Told once too. The worker asks the user to open the app, and never
      // answers these itself.
      ...(pictures.length > 0 ? { pictures: pictures.length } : {}),
      ...(wantsChanges ? { changes: workerWrites.map(describe) } : {}),
      expiresAt: session.until,
    });
  }

  asleep() {
    return [...this.pending.values()].filter(
      (item) => item.asleep && !item.sent && !item.told,
    );
  }

  /** An answer from the service worker, for something it was handed. */
  async accept(session, { id, text, refused, paused }) {
    const item = this.pending.get(id);
    const isTheirs = item?.taken || READS.has(item?.command.name);
    if (!item?.asleep || !isTheirs) return empty(404);
    const grants = await this.ensureGrantsLoaded();
    const status = refusal(session, item, grants);
    const usable = typeof text === "string" && text.length <= MAX_MESSAGE_CHARS;
    if (!status && !refused && !usable) return empty(400);
    // For the log. A worker that was already waiting did not arrive since.
    item.answered = true;
    if (status) {
      item.done(status);
      return empty(status === 403 ? 403 : 204);
    }
    if (refused) item.done(paused === "true" ? PAUSED : 404);
    else item.done(200, text);
    return empty(204);
  }

  dismiss(ws, reason) {
    // Clients can report a close late, so say it in a message first.
    if (ws.readyState === 1) ws.send(JSON.stringify({ type: "ended", reason }));
    ws.close(4001, reason);
  }

  socket() {
    return this.ctx.getWebSockets().find((ws) => ws.readyState === 1);
  }

  /** Tells the browser which client holds the grant, and until when. */
  announce(ws, { client, until }) {
    ws.send(
      JSON.stringify({
        type: "state",
        pings: true,
        client: client?.name ?? null,
        ...(client?.canWrite ? { canWrite: true } : {}),
        ...(isMultiVaultEnabled(this.env)
          ? {
              grantVersion: this.grants.version,
              selectedVaultId: this.selection?.selectedVaultId ?? null,
            }
          : {}),
        expiresAt: until,
      }),
    );
  }

  async read({ client, command, vaultId, envelope = null }) {
    const session = await this.live();
    const grants = await this.ensureGrantsLoaded();
    let effectiveEnvelope = envelope;
    if (
      !effectiveEnvelope &&
      isMultiVaultEnabled(this.env) &&
      grants?.version > 0
    ) {
      await this.reconcileSelection();
      const { activeGrants, effectiveGrant, isNoSelection } =
        resolveEffectiveSelection(this.selection, grants.cached);
      if (isNoSelection && activeGrants.length > 0 && !vaultId) {
        return empty(403);
      }
      const activeVaultId = effectiveGrant?.vaultId ?? null;
      const resolved = resolveRelayScope({
        env: this.env,
        session,
        grantsState: grants.cached,
        activeVaultId: vaultId ?? activeVaultId,
        sessionId: session?.id ?? "",
        clientId: client,
        canWrite: session?.client?.canWrite === true,
        toolName: command.name,
        expectedVaultId: vaultId,
      });
      if (!resolved.ok) return empty(resolved.status);
      effectiveEnvelope = resolved.envelope;
    }
    const status = refusal(
      session,
      {
        client,
        command,
        vaultId: effectiveEnvelope?.vaultId ?? vaultId,
        envelope: effectiveEnvelope,
      },
      grants,
    );
    if (status) return empty(status);
    // Only the paired client's own requests keep a session alive.
    if (Date.now() + IDLE_MS - session.until >= RENEW_STEP_MS)
      await this.renew(session);
    if (this.pending.size >= MAX_WAITING) return empty(429);
    return new Promise((resolve) => {
      const id = crypto.randomUUID();
      // `sent` means a write has gone out, so it may have run.
      const item = {
        id,
        client,
        command,
        vaultId: effectiveEnvelope?.vaultId ?? vaultId,
        envelope: effectiveEnvelope,
        ws: null,
        sent: false,
      };
      const timers = [];
      const later = (run, ms) => timers.push(setTimeout(run, ms));
      later(() => this.fail(item, 503), HOLD_MS);
      const askedAt = Date.now();
      const hadPage = !!this.socket();
      item.done = (status, text = null) => {
        // For `wrangler tail` only, which stores nothing. Never add names,
        // entry IDs or text: this may show how it went, not what it was.
        console.log({
          request: id,
          kind: READS.has(command.name) ? "read" : "write",
          status,
          ms: Date.now() - askedAt,
          hadPage,
          neededWorker: item.asleep === true,
          // Tells a lost wake-up from a worker that came but could not answer.
          ...(item.asleep
            ? {
                push: this.waker.lastPush,
                workerCame:
                  item.answered === true || this.waker.arrivedAt >= askedAt,
              }
            : {}),
        });
        timers.forEach(clearTimeout);
        this.pending.delete(id);
        resolve(new Response(text, { status }));
      };
      this.pending.set(id, item);
      const ws = this.socket();
      // Before the offer, because an answer clears the timers.
      later(
        () => {
          // The page is awake and saving, so there is nobody to wake.
          if (item.sent) return;
          item.asleep = true;
          void this.waker.wake(later);
        },
        ws ? GRACE_MS : 0,
      );
      if (ws) this.offer(item, ws);
    });
  }

  /** 504 means a write may have run. Any other status means it did not. */
  fail(item, status) {
    item.done(
      item.sent && !item.isDirectTransfer && !item.isOutboundOp ? 504 : status,
    );
  }

  purgeTransfer(transferId) {
    const entry = this.stagedTransfers.get(transferId);
    if (!entry) return false;
    clearTimeout(entry.timer);
    this.stagedTransfers.delete(transferId);
    this.stagedTransferBytes = Math.max(
      0,
      this.stagedTransferBytes - entry.byteLength,
    );
    entry.bytes = null;
    return true;
  }

  purgeAllTransfers() {
    for (const transferId of [...this.stagedTransfers.keys()]) {
      this.purgeTransfer(transferId);
    }
  }

  revokeDirectTransfers() {
    for (const controller of [...this.activeDirectTransfers.keys()]) {
      controller.abort("consent_revoked");
    }
    for (const item of [...this.pending.values()]) {
      if (item.isDirectProbe) {
        item.onProbeAck?.({
          text: JSON.stringify({
            visible: true,
            directTransferConsented: false,
          }),
        });
      } else if (item.isDirectTransfer) {
        item.done(
          403,
          JSON.stringify({
            status: "unavailable",
            transferState: "failed",
            errorCode: "consent_required",
            message: CONSENT_REQUIRED_MESSAGE,
          }),
        );
      }
    }
    this.purgeAllTransfers();
  }

  notifyCancelDirectTransfer(ws, transferId) {
    if (ws?.readyState !== 1) return;
    try {
      ws.send(JSON.stringify({ type: "cancel_direct_transfer", transferId }));
    } catch {
      // Best effort: browser enforces a matching deadline locally too.
    }
  }

  async verifyTransferCredentials(transferId, entry, secret, token) {
    const session = await this.live();
    if (!session) {
      this.purgeTransfer(transferId);
      return 410;
    }
    if (typeof secret !== "string" || !secret) return 403;
    const expectedSecret = Uint8Array.from(
      session.browser.split(",").map(Number),
    );
    if (!hashesMatch(expectedSecret, await sha256Bytes(secret))) return 403;

    const validToken =
      typeof token === "string" &&
      DIRECT_TRANSFER_TOKEN_RE.test(token) &&
      hashesMatch(entry.tokenHash, await sha256Bytes(token));
    if (!validToken) {
      this.purgeTransfer(transferId);
      return 403;
    }
    return null;
  }

  async pullTransfer(transferId, secret, token) {
    if (!DIRECT_TRANSFER_ID_RE.test(transferId)) return empty(404);
    const entry = this.stagedTransfers.get(transferId);
    if (!entry) return empty(404);
    if (Date.now() >= entry.expiresAt) {
      this.purgeTransfer(transferId);
      return empty(404);
    }
    const denied = await this.verifyTransferCredentials(
      transferId,
      entry,
      secret,
      token,
    );
    if (denied) return empty(denied);

    // Re-check after async credential awaits so concurrent pulls fail closed with 404.
    if (this.stagedTransfers.get(transferId) !== entry || !entry.bytes) {
      return empty(404);
    }
    if (entry.envelope && isMultiVaultEnabled(this.env)) {
      const session = await this.live();
      const grants = await this.ensureGrantsLoaded();
      const check = revalidateEnvelope({
        envelope: entry.envelope,
        session,
        grantsState: grants?.cached,
        toolName: "request_image_transfer",
      });
      if (!check.ok) {
        this.purgeTransfer(transferId);
        return empty(check.status);
      }
    }

    // Delete buffer synchronously before returning bytes (single-use guarantee).
    const bytes = entry.bytes;
    this.purgeTransfer(transferId);
    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      },
    });
  }

  probeSocket(
    ws,
    client,
    probeCommand = DIRECT_IMAGE_PROBE,
    parseAck = parseDirectProbeAck,
    flagName = "isDirectProbe",
  ) {
    return new Promise((resolve) => {
      const id = crypto.randomUUID();
      let settled = false;
      const finish = (ok, status = 503, errorCode = "tab_offline") => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.pending.delete(id);
        resolve({ ok, status, errorCode });
      };
      const timer = setTimeout(() => finish(false, 503), PROBE_MS);
      const item = {
        id,
        client,
        command: probeCommand,
        ws,
        sent: false,
        [flagName]: true,
        done: (status) => finish(false, status),
        onProbeAck: (message) => {
          const ack = isPausedReply(message)
            ? { ok: false, status: PAUSED, errorCode: "vault_paused" }
            : parseAck(message);
          finish(ack.ok, ack.status, ack.errorCode);
        },
      };
      this.pending.set(id, item);
      try {
        ws.send(JSON.stringify({ type: "read", id, ...probeCommand }));
      } catch {
        finish(false, 503);
      }
    });
  }

  revokeOutboundExports() {
    this.outbound.purgeAll();
    for (const item of [...this.pending.values()]) {
      if (item.isOutboundProbe) {
        item.onProbeAck?.({
          text: JSON.stringify({
            visible: true,
            outboundImageConsented: false,
          }),
        });
      } else if (item.isOutboundOp) {
        item.done(
          403,
          JSON.stringify({
            status: "unavailable",
            errorCode: "consent_required",
            message: OUTBOUND_CONSENT_REQUIRED_MESSAGE,
          }),
        );
      }
    }
  }

  notifyCancelOutboundExport(ws, exportId) {
    if (ws?.readyState !== 1) return;
    try {
      ws.send(JSON.stringify({ type: "cancel_outbound_export", exportId }));
    } catch {
      // Best effort: browser enforces matching deadline locally.
    }
  }

  sendOutboundOp(
    ws,
    client,
    command,
    { exportId = null, envelope = null } = {},
  ) {
    return new Promise((resolve) => {
      const id = crypto.randomUUID();
      let settled = false;
      const item = {
        id,
        client,
        command,
        envelope,
        ws,
        sent: true,
        isOutboundOp: true,
        done: (status, text = null) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          this.pending.delete(id);
          if (exportId) this.outbound.purgePendingUpload(exportId);
          resolve({ status, text });
        },
      };
      const timer = setTimeout(() => {
        if (exportId) this.notifyCancelOutboundExport(ws, exportId);
        this.fail(item, 503);
      }, EXPORT_UPLOAD_HOLD_MS);
      this.pending.set(id, item);
      try {
        ws.send(
          JSON.stringify({
            type: "read",
            id,
            ...command,
            ...(envelope ? { envelope } : {}),
          }),
        );
      } catch {
        this.fail(item, 503);
      }
    });
  }

  async prepareOutboundCall(
    { client, command, vaultId, envelope = null },
    kind,
  ) {
    const askedAt = Date.now();
    const requestId = crypto.randomUUID();
    const logTelemetry = (status, hadPage, byteLength = 0, mode) => {
      console.log({
        request: requestId,
        kind,
        status,
        ms: Date.now() - askedAt,
        hadPage,
        byteLengthBucket: byteLengthBucket(byteLength),
        ...(mode ? { mode } : {}),
      });
    };
    const failJson = (status, errorCode, message, hadPage, mode) => {
      logTelemetry(status, hadPage, 0, mode);
      return Response.json(
        {
          status: "unavailable",
          errorCode,
          ...(envelope?.contractVersion === 2
            ? { vaultId: envelope.vaultId }
            : {}),
          message,
        },
        { status },
      );
    };

    const session = await this.live();
    const grants = await this.ensureGrantsLoaded();
    const authErr = refusal(
      session,
      { client, command, vaultId: envelope?.vaultId ?? vaultId, envelope },
      grants,
    );
    if (authErr) {
      logTelemetry(authErr, false);
      return { ok: false, response: empty(authErr) };
    }
    if (Date.now() + IDLE_MS - session.until >= RENEW_STEP_MS) {
      await this.renew(session);
    }
    return { ok: true, session, logTelemetry, failJson };
  }

  /** Asks the page, if there is one, whether it could send a picture now. */
  async probeOutbound(client) {
    const ws = this.socket();
    return ws
      ? this.probeSocket(
          ws,
          client,
          OUTBOUND_IMAGE_PROBE,
          parseOutboundProbeAck,
          "isOutboundProbe",
        )
      : { ok: false, status: 503, errorCode: "tab_offline" };
  }

  /**
   * Waits until the app is open in front, as only then a picture may leave it.
   * On a phone it cannot be in front while the user is in ChatGPT, so this
   * gives them the same time to switch as any other request, and wakes the
   * browser so that it can ask them to.
   */
  async waitForFront(client, command) {
    const item = {
      id: crypto.randomUUID(),
      client,
      command,
      ws: null,
      waitsForFront: true,
      done: (status) => {
        item.ended ??= status;
        item.wakeUp?.();
      },
    };
    const timers = [];
    const later = (run, ms) => timers.push(setTimeout(run, ms));
    const until = Date.now() + HOLD_MS;
    this.pending.set(item.id, item);
    try {
      for (;;) {
        const probe = await this.probeOutbound(client);
        if (item.ended) return { ok: false, status: item.ended };
        const isAway = !probe.ok && probe.errorCode === "tab_offline";
        const isOver = probe.status === 410 || probe.status === PAUSED;
        if (!isAway || isOver || Date.now() >= until) return probe;
        if (!item.asleep) {
          item.asleep = true;
          void this.waker.wake(later);
        }
        await new Promise((resolve) => {
          item.wakeUp = resolve;
          later(resolve, FRONT_CHECK_MS);
        });
        if (item.ended) return { ok: false, status: item.ended };
      }
    } finally {
      timers.forEach(clearTimeout);
      this.pending.delete(item.id);
    }
  }

  async readyOutboundPage({ client, command }, failJson, mode) {
    if (this.pending.size >= MAX_WAITING)
      return {
        ok: false,
        response: failJson(
          429,
          "transfer_busy",
          "Too many requests are waiting for Codex Cryptica. Wait a moment and try again.",
          !!this.socket(),
          mode,
        ),
      };
    const probe = await this.waitForFront(client, command);
    if (probe.ok) return { ok: true };
    if (probe.status === 410) return { ok: false, response: empty(410) };
    if (probe.status === PAUSED)
      return {
        ok: false,
        response: failJson(PAUSED, "vault_paused", PAUSED_MESSAGE, true, mode),
      };
    return {
      ok: false,
      response:
        probe.errorCode === "consent_required"
          ? failJson(
              403,
              "consent_required",
              OUTBOUND_CONSENT_REQUIRED_MESSAGE,
              true,
              mode,
            )
          : failJson(
              503,
              "tab_offline",
              OUTBOUND_TAB_OFFLINE_MESSAGE,
              !!this.socket(),
              mode,
            ),
    };
  }

  async outboundPreview({ client, command, vaultId }) {
    const envelope = command?.envelope ?? null;
    const cmdPayload = { name: command.name, value: command.value };
    const prep = await this.prepareOutboundCall(
      { client, command: cmdPayload, vaultId, envelope },
      "outbound_preview",
    );
    if (!prep.ok) return prep.response;
    const { logTelemetry, failJson } = prep;
    const probed = await this.readyOutboundPage(
      { client, command: cmdPayload },
      failJson,
    );
    if (!probed.ok) return probed.response;
    const liveSession = await this.live();
    if (!liveSession) return empty(410);
    if (envelope) {
      const grants = await this.ensureGrantsLoaded();
      const check = revalidateEnvelope({
        envelope,
        session: liveSession,
        grantsState: grants?.cached,
        toolName: cmdPayload.name,
      });
      if (!check.ok) {
        return failJson(
          check.status,
          check.errorCode,
          "Grant is no longer active.",
          true,
        );
      }
    }
    const liveWs = this.socket();
    if (!liveWs) {
      return failJson(503, "tab_offline", OUTBOUND_TAB_OFFLINE_MESSAGE, false);
    }
    const outcome = await this.sendOutboundOp(liveWs, client, cmdPayload, {
      envelope,
    });
    return this.finishOutboundOutcome(
      outcome,
      logTelemetry,
      undefined,
      envelope,
    );
  }

  async reserveAndDispatchExport({
    liveWs,
    client,
    sessionUuid,
    parsedCmd,
    mode,
    envelope = null,
  }) {
    const exportId = newExportId(sessionUuid);
    const uploadToken = newSecret();
    const downloadToken = newSecret();
    const [uploadTokenHash, downloadTokenHash] = await Promise.all([
      sha256Bytes(uploadToken),
      sha256Bytes(downloadToken),
    ]);
    const startEpoch = this.outbound.revocationEpoch;
    this.outbound.reservePendingUpload({
      exportId,
      uploadTokenHash,
      downloadTokenHash,
      mode,
      ws: liveWs,
      vaultId: envelope?.vaultId,
      grantId: envelope?.grantId,
      envelope,
    });
    const outcome = await this.sendOutboundOp(
      liveWs,
      client,
      {
        name: "stage_entity_image_export",
        value: JSON.stringify({
          entityId: parsedCmd.entityId,
          imageId: parsedCmd.imageId,
          exportId,
          uploadToken,
          mode,
          ...(envelope?.vaultId ? { vaultId: envelope.vaultId } : {}),
          ...(envelope?.grantId ? { grantId: envelope.grantId } : {}),
        }),
      },
      { exportId, envelope },
    );
    return { exportId, downloadToken, startEpoch, outcome };
  }

  finalizeResourceExport(
    exportId,
    parsedCmd,
    reply,
    { failJson, logTelemetry, envelope = null },
  ) {
    const taken = this.outbound.takeStagedExport(exportId);
    if (!taken) {
      return failJson(
        503,
        "tab_offline",
        OUTBOUND_TAB_OFFLINE_MESSAGE,
        !!this.socket(),
        "resource",
      );
    }
    if (taken.byteLength > MAX_RESOURCE_EXPORT_RAW_BYTES) {
      taken.bytes.fill(0);
      return failJson(
        422,
        "too_large_for_resource",
        'Image exceeds the 48 KiB limit for embedded resource mode. Retry export_entity_image with mode: "url".',
        true,
        "resource",
      );
    }
    logTelemetry(200, true, taken.byteLength, "resource");
    const blob = bytesToBase64(taken.bytes);
    taken.bytes.fill(0);
    return Response.json({
      status: "ok",
      ...(envelope?.contractVersion === 2 ? { vaultId: envelope.vaultId } : {}),
      mode: "resource",
      exportId,
      entityId: parsedCmd.entityId,
      imageId: parsedCmd.imageId,
      sha256: taken.sha256,
      mimeType: taken.mimeType,
      width: reply.width,
      height: reply.height,
      byteLength: taken.byteLength,
      ...(reply.hiddenFromPlayers ? { hiddenFromPlayers: true } : {}),
      blob,
    });
  }

  finalizeUrlExport(
    exportId,
    downloadToken,
    parsedCmd,
    reply,
    { failJson, logTelemetry, envelope = null },
  ) {
    const staged = this.outbound.stagedExports.get(exportId);
    if (!staged) {
      return failJson(
        503,
        "tab_offline",
        OUTBOUND_TAB_OFFLINE_MESSAGE,
        !!this.socket(),
        "url",
      );
    }
    staged.fileName = sanitiseExportFilename(reply.fileName, staged.mimeType);
    logTelemetry(200, true, staged.byteLength, "url");
    return Response.json({
      status: "ok",
      ...(envelope?.contractVersion === 2 ? { vaultId: envelope.vaultId } : {}),
      exportId,
      entityId: parsedCmd.entityId,
      imageId: parsedCmd.imageId,
      sha256: staged.sha256,
      mimeType: staged.mimeType,
      width: reply.width,
      height: reply.height,
      byteLength: staged.byteLength,
      fileName: staged.fileName,
      expiresAt: staged.expiresAt,
      downloadUrl: `${this.env.ORIGIN}/export/${exportId}?token=${downloadToken}`,
      ...(reply.hiddenFromPlayers ? { hiddenFromPlayers: true } : {}),
    });
  }

  parseStagedReply(text) {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  async verifyReadyForExport(client, command, mode, vaultId, envelope = null) {
    const prep = await this.prepareOutboundCall(
      { client, command, vaultId, envelope },
      "outbound_export",
    );
    if (!prep.ok) return prep;
    const { failJson } = prep;
    if (!this.outbound.hasCapacity()) {
      return {
        ok: false,
        response: failJson(
          429,
          "transfer_busy",
          "Too many outbound image exports are currently in progress. Wait a moment and try again.",
          true,
          mode,
        ),
      };
    }
    const probed = await this.readyOutboundPage(
      { client, command },
      failJson,
      mode,
    );
    if (!probed.ok) return probed;
    const liveSession = await this.live();
    if (!liveSession) return { ok: false, response: empty(410) };
    if (envelope) {
      const grants = await this.ensureGrantsLoaded();
      const check = revalidateEnvelope({
        envelope,
        session: liveSession,
        grantsState: grants?.cached,
        toolName: command.name,
      });
      if (!check.ok) {
        return {
          ok: false,
          response: failJson(
            check.status,
            check.errorCode,
            "Grant is no longer active.",
            true,
            mode,
          ),
        };
      }
    }
    const liveWs = this.socket();
    if (!liveWs) {
      return {
        ok: false,
        response: failJson(
          503,
          "tab_offline",
          OUTBOUND_TAB_OFFLINE_MESSAGE,
          false,
          mode,
        ),
      };
    }
    if (!this.outbound.hasCapacity()) {
      return {
        ok: false,
        response: failJson(
          429,
          "transfer_busy",
          "Too many outbound image exports are currently in progress. Wait a moment and try again.",
          true,
          mode,
        ),
      };
    }
    return { ...prep, liveWs };
  }

  async revalidateExportEnvelope(envelope, toolName, exportId, mode, failJson) {
    if (!envelope) return null;
    const grants = await this.ensureGrantsLoaded();
    const check = revalidateEnvelope({
      envelope,
      session: await this.live(),
      grantsState: grants?.cached,
      toolName,
    });
    if (check.ok) return null;
    this.outbound.purgeStagedExport(exportId);
    return failJson(
      check.status,
      check.errorCode,
      "Grant is no longer active.",
      true,
      mode,
    );
  }

  async verifyStagedExportOutcome({
    exportId,
    startEpoch,
    outcome,
    mode,
    envelope,
    toolName,
    logTelemetry,
    failJson,
  }) {
    if (outcome.status !== 200 || !outcome.text) {
      this.outbound.purgeStagedExport(exportId);
      return {
        ok: false,
        response: this.finishOutboundOutcome(
          outcome,
          logTelemetry,
          mode,
          envelope,
        ),
      };
    }
    const reply = this.parseStagedReply(outcome.text);
    if (!reply || reply.status !== "staged") {
      this.outbound.purgeStagedExport(exportId);
      return {
        ok: false,
        response: reply
          ? this.finishOutboundOutcome(outcome, logTelemetry, mode, envelope)
          : (logTelemetry(503, true, 0, mode), empty(503)),
      };
    }
    if (this.outbound.revocationEpoch !== startEpoch) {
      this.outbound.purgeStagedExport(exportId);
      return {
        ok: false,
        response: failJson(
          403,
          "consent_required",
          OUTBOUND_CONSENT_REQUIRED_MESSAGE,
          true,
          mode,
        ),
      };
    }
    const envelopeError = await this.revalidateExportEnvelope(
      envelope,
      toolName,
      exportId,
      mode,
      failJson,
    );
    if (envelopeError) return { ok: false, response: envelopeError };
    return { ok: true, reply };
  }

  async outboundExport({ client, session: reqSession, command, vaultId }) {
    const envelope = command?.envelope ?? null;
    const cmdPayload = { name: command.name, value: command.value };
    const parsedCmd = this.parseStagedReply(cmdPayload.value);
    if (!parsedCmd) return empty(400);
    const mode = parsedCmd.mode === "resource" ? "resource" : "url";
    const ready = await this.verifyReadyForExport(
      client,
      cmdPayload,
      mode,
      vaultId,
      envelope,
    );
    if (!ready.ok) return ready.response;

    const { session, liveWs, logTelemetry, failJson } = ready;
    const sessionUuid =
      typeof reqSession === "string" && reqSession
        ? reqSession
        : (session.id ?? crypto.randomUUID());
    const { exportId, downloadToken, startEpoch, outcome } =
      await this.reserveAndDispatchExport({
        liveWs,
        client,
        sessionUuid,
        parsedCmd,
        mode,
        envelope,
      });
    const verified = await this.verifyStagedExportOutcome({
      exportId,
      startEpoch,
      outcome,
      mode,
      envelope,
      toolName: cmdPayload.name,
      logTelemetry,
      failJson,
    });
    if (!verified.ok) return verified.response;

    const opts = { failJson, logTelemetry, envelope };
    return mode === "resource"
      ? this.finalizeResourceExport(exportId, parsedCmd, verified.reply, opts)
      : this.finalizeUrlExport(
          exportId,
          downloadToken,
          parsedCmd,
          verified.reply,
          opts,
        );
  }

  finishOutboundOutcome(outcome, logTelemetry, mode, envelope = null) {
    if (outcome.status === 410) {
      logTelemetry(410, true, 0, mode);
      return empty(410);
    }
    if (outcome.status === PAUSED) {
      logTelemetry(PAUSED, true, 0, mode);
      return envelope?.contractVersion === 2
        ? Response.json(
            {
              status: "unavailable",
              errorCode: "vault_paused",
              vaultId: envelope.vaultId,
              message: PAUSED_MESSAGE,
            },
            { status: PAUSED },
          )
        : pausedJson();
    }
    if (outcome.status === 503 && outcome.text === null) {
      logTelemetry(503, !!this.socket(), 0, mode);
      return Response.json(
        {
          status: "unavailable",
          errorCode: "tab_offline",
          message: OUTBOUND_TAB_OFFLINE_MESSAGE,
        },
        { status: 503 },
      );
    }
    let status = outcome.status;
    let byteLength = 0;
    try {
      const parsed = JSON.parse(outcome.text ?? "");
      if (parsed?.status === "ok") {
        byteLength = Number(parsed.byteLength) || 0;
      } else if (parsed?.errorCode) {
        const map = {
          consent_required: 403,
          tab_offline: 503,
          not_found: 404,
          transfer_busy: 429,
          invalid_image_source: 422,
          unsupported_mime: 422,
          invalid_magic_bytes: 422,
          too_large: 422,
          too_large_for_resource: 422,
          preview_too_large: 422,
        };
        status = map[parsed.errorCode] ?? 503;
      }
    } catch {
      status = 503;
    }
    logTelemetry(status, true, byteLength, mode);
    return new Response(outcome.text, { status });
  }

  sendDirectTransfer(ws, client, transferId, payloadValue, envelope = null) {
    return new Promise((resolve) => {
      const id = crypto.randomUUID();
      let settled = false;
      const item = {
        id,
        client,
        command: { name: "ingest_image_transfer", value: payloadValue },
        envelope,
        ws,
        sent: true,
        isDirectTransfer: true,
        transferId,
        done: (status, text = null) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          this.pending.delete(id);
          this.purgeTransfer(transferId);
          resolve({ status, text });
        },
      };
      const timer = setTimeout(() => {
        this.notifyCancelDirectTransfer(ws, transferId);
        this.fail(item, 503);
      }, PULL_HOLD_MS);
      this.pending.set(id, item);
      try {
        ws.send(
          JSON.stringify({
            type: "read",
            id,
            ...item.command,
            ...(envelope ? { envelope } : {}),
          }),
        );
      } catch {
        this.fail(item, 503);
      }
    });
  }

  hasTransferCapacity(extraBytes = 0) {
    return (
      this.pending.size < MAX_WAITING &&
      this.stagedTransfers.size + this.inFlightDirectFetches <
        MAX_STAGED_TRANSFERS_PER_SESSION &&
      this.stagedTransferBytes + extraBytes <=
        MAX_STAGED_TRANSFER_BYTES_PER_SESSION
    );
  }

  async stageAndDispatchDirectTransfer(
    { ws, command, fetched, fileName, signal, envelope = null },
    failJson,
  ) {
    const abortedBefore = abortedDirectResponse(signal, failJson, !!ws);
    if (abortedBefore) return abortedBefore;
    if (
      this.stagedTransfers.size >= MAX_STAGED_TRANSFERS_PER_SESSION ||
      this.stagedTransferBytes + fetched.bytes.byteLength >
        MAX_STAGED_TRANSFER_BYTES_PER_SESSION
    ) {
      return {
        ok: false,
        response: failJson(
          429,
          "transfer_busy",
          "Too many direct image transfers are currently in progress. Wait a moment and try again.",
          !!ws,
        ),
      };
    }

    const transferId = newTransferId();
    const relayTransferToken = newSecret();
    const tokenHash = await sha256Bytes(relayTransferToken);
    const abortedAfterHash = abortedDirectResponse(signal, failJson, !!ws);
    if (abortedAfterHash) return abortedAfterHash;
    const byteLength = fetched.bytes.byteLength;
    const timer = setTimeout(
      () => this.purgeTransfer(transferId),
      STAGED_TRANSFER_TTL_MS,
    );
    this.stagedTransfers.set(transferId, {
      bytes: fetched.bytes,
      byteLength,
      tokenHash,
      ...(envelope?.vaultId ? { vaultId: envelope.vaultId } : {}),
      ...(envelope?.grantId ? { grantId: envelope.grantId } : {}),
      ...(envelope ? { envelope } : {}),
      expiresAt: Date.now() + STAGED_TRANSFER_TTL_MS,
      timer,
    });
    this.stagedTransferBytes += byteLength;

    const payloadValue = JSON.stringify({
      ...command,
      transferId,
      relayTransferToken,
      byteLength,
      mimeType: fetched.mimeType,
      ...(fileName ? { fileName } : {}),
      ...(envelope?.vaultId ? { vaultId: envelope.vaultId } : {}),
      ...(envelope?.grantId ? { grantId: envelope.grantId } : {}),
    });
    return { ok: true, transferId, byteLength, payloadValue };
  }

  async probeAndFetchDirectImage(
    initialWs,
    client,
    downloadUrl,
    failJson,
    signal,
  ) {
    const probe = await this.probeSocket(initialWs, client);
    const abortedAfterProbe = abortedDirectResponse(
      signal,
      failJson,
      !!this.socket(),
    );
    if (abortedAfterProbe) return abortedAfterProbe;
    if (!probe.ok) {
      if (probe.status === 410) {
        return { ok: false, status: 410, hadPage: true };
      }
      if (probe.status === PAUSED)
        return {
          ok: false,
          response: failJson(PAUSED, "vault_paused", PAUSED_MESSAGE, true),
        };
      return {
        ok: false,
        response:
          probe.errorCode === "consent_required"
            ? failJson(403, "consent_required", CONSENT_REQUIRED_MESSAGE, true)
            : failJson(503, "tab_offline", TAB_OFFLINE_MESSAGE, true),
      };
    }
    if (!(await this.live())) return { ok: false, status: 410, hadPage: true };
    const abortedAfterLive = abortedDirectResponse(
      signal,
      failJson,
      !!this.socket(),
    );
    if (abortedAfterLive) return abortedAfterLive;
    if (!this.socket()) {
      return {
        ok: false,
        response: failJson(503, "tab_offline", TAB_OFFLINE_MESSAGE, false),
      };
    }
    const fetched = await fetchBoundedImage(downloadUrl, this.env, fetch, {
      signal,
    });
    const abortedAfterFetch = abortedDirectResponse(
      signal,
      failJson,
      !!this.socket(),
    );
    if (abortedAfterFetch) return abortedAfterFetch;
    if (!fetched.ok) {
      return {
        ok: false,
        response: failJson(422, fetched.errorCode, fetched.message, true),
      };
    }
    return { ok: true, fetched };
  }

  unwrapDirectFailure(step, logTelemetry) {
    if (step.response) return step.response;
    logTelemetry(step.status, step.hadPage);
    return empty(step.status);
  }

  formatDirectOutcome(outcome) {
    if (outcome.status === 410) return empty(410);
    if (outcome.status === PAUSED) return pausedJson();
    if (outcome.status === 503 && outcome.text === null) {
      return Response.json(
        {
          status: "unavailable",
          transferState: "failed",
          errorCode: "tab_offline",
          message: TAB_OFFLINE_MESSAGE,
        },
        { status: 503 },
      );
    }
    return new Response(outcome.text, { status: outcome.status });
  }

  async runAuthorizedDirectTransfer(
    { initialWs, client, command, downloadUrl, fileName, envelope = null },
    { failJson, logTelemetry },
  ) {
    let inFlightHeld = true;
    const abortController = new AbortController();
    this.activeDirectTransfers.set(abortController, initialWs);
    this.inFlightDirectFetches++;
    try {
      const fetchStep = await this.probeAndFetchDirectImage(
        initialWs,
        client,
        downloadUrl,
        failJson,
        abortController.signal,
      );
      if (!fetchStep.ok)
        return this.unwrapDirectFailure(fetchStep, logTelemetry);

      const liveSession = await this.live();
      const liveWs = this.socket();
      if (!liveSession) {
        logTelemetry(410, !!liveWs);
        return empty(410);
      }
      if (envelope) {
        const grants = await this.ensureGrantsLoaded();
        const check = revalidateEnvelope({
          envelope,
          session: liveSession,
          grantsState: grants?.cached,
          toolName: "request_image_transfer",
        });
        if (!check.ok) {
          return failJson(
            check.status,
            check.errorCode,
            "Nothing was changed. The vault grant is no longer active.",
            !!liveWs,
          );
        }
      }
      const aborted = abortedDirectResponse(
        abortController.signal,
        failJson,
        !!liveWs,
      );
      if (aborted) return this.unwrapDirectFailure(aborted, logTelemetry);
      if (!liveWs) {
        return failJson(503, "tab_offline", TAB_OFFLINE_MESSAGE, false);
      }

      const staged = await this.stageAndDispatchDirectTransfer(
        {
          ws: liveWs,
          command,
          fetched: fetchStep.fetched,
          fileName,
          signal: abortController.signal,
          envelope,
        },
        failJson,
      );
      fetchStep.fetched = null;
      if (!staged.ok) return this.unwrapDirectFailure(staged, logTelemetry);

      this.inFlightDirectFetches--;
      inFlightHeld = false;
      this.activeDirectTransfers.delete(abortController);

      const outcome = await this.sendDirectTransfer(
        liveWs,
        client,
        staged.transferId,
        staged.payloadValue,
        envelope,
      );
      logTelemetry(outcome.status, true, staged.byteLength);
      return this.formatDirectOutcome(outcome);
    } finally {
      this.activeDirectTransfers.delete(abortController);
      if (inFlightHeld) this.inFlightDirectFetches--;
    }
  }

  async directTransfer({
    client,
    command,
    downloadUrl,
    fileName,
    vaultId,
    envelope = null,
  }) {
    const askedAt = Date.now();
    const requestId = crypto.randomUUID();
    const logTelemetry = (status, hadPage, byteLength = 0) => {
      console.log({
        request: requestId,
        kind: "direct_image",
        status,
        ms: Date.now() - askedAt,
        hadPage,
        byteLengthBucket: byteLengthBucket(byteLength),
      });
    };
    const failJson = (status, errorCode, message, hadPage) => {
      logTelemetry(status, hadPage);
      return Response.json(
        {
          status: "unavailable",
          transferState: "failed",
          errorCode,
          ...(envelope?.contractVersion === 2
            ? { vaultId: envelope.vaultId }
            : {}),
          message,
        },
        { status },
      );
    };

    const session = await this.live();
    const grants = await this.ensureGrantsLoaded();
    const authErr = refusal(
      session,
      {
        client,
        command,
        vaultId: envelope?.vaultId ?? vaultId,
        envelope,
      },
      grants,
    );
    if (authErr) {
      logTelemetry(authErr, false);
      return empty(authErr);
    }
    if (Date.now() + IDLE_MS - session.until >= RENEW_STEP_MS) {
      await this.renew(session);
    }
    if (!this.hasTransferCapacity()) {
      return failJson(
        429,
        "transfer_busy",
        "Too many direct image transfers are currently in progress. Wait a moment and try again.",
        !!this.socket(),
      );
    }

    const initialWs = this.socket();
    if (!initialWs) {
      return failJson(503, "tab_offline", TAB_OFFLINE_MESSAGE, false);
    }

    return this.runAuthorizedDirectTransfer(
      { initialWs, client, command, downloadUrl, fileName, envelope },
      { failJson, logTelemetry },
    );
  }

  /** Sends a read, or asks whether the tab is awake before a write. */
  offer(item, ws) {
    item.ws = ws;
    const isRead = READS.has(item.command.name);
    const command = isRead ? item.command : PROBE;
    try {
      ws.send(
        JSON.stringify({
          type: "read",
          id: item.id,
          ...command,
          ...(isRead && item.envelope ? { envelope: item.envelope } : {}),
        }),
      );
    } catch {
      item.ws = null;
    }
  }

  /** The tab is awake, so a held write goes out, once. */
  async sendWrite(item) {
    // Set before waiting, so that nothing can send it a second time.
    item.sent = true;
    const grants = await this.ensureGrantsLoaded();
    const status = refusal(await this.live(), item, grants);
    if (!this.pending.has(item.id)) return;
    if (status) return item.done(status);
    try {
      item.ws.send(
        JSON.stringify({
          type: "read",
          id: item.id,
          ...item.command,
          ...(item.envelope ? { envelope: item.envelope } : {}),
        }),
      );
    } catch {
      this.fail(item, 503);
    }
  }

  handlePendingReply(item, message) {
    if (item.isAvailabilityProbe) return item.onAvailabilityAck(message);
    if (item.isDirectProbe || item.isOutboundProbe)
      return item.onProbeAck(message);
    // The app says this only when it is certain that nothing was changed.
    if (isPausedReply(message)) return item.done(PAUSED);
    if (!item.sent && !READS.has(item.command.name))
      return this.sendWrite(item);
    if (typeof message.text === "string") item.done(200, message.text);
    else if (message.refused === true) item.done(404);
  }

  // Called by the Workers runtime.
  // fallow-ignore-next-line unused-class-member
  webSocketMessage(ws, data) {
    if (typeof data !== "string" || data.length > MAX_MESSAGE_CHARS) return;
    let message;
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    if (message?.type === "revoke_direct_image_transfer") {
      if (this.socket() === ws) this.revokeDirectTransfers();
      return;
    }
    if (message?.type === "revoke_outbound_image_export") {
      if (this.socket() === ws) this.revokeOutboundExports();
      return;
    }
    const item = this.pending.get(message?.id);
    if (item?.ws === ws) this.handlePendingReply(item, message);
  }
  // fallow-ignore-next-line unused-class-member
  webSocketClose(ws) {
    this.release(ws);
    // Completes the closing handshake, so that the tab notices at once.
    ws.close();
  }
  /** Reads and unsent writes wait for the next socket. */
  release(ws) {
    for (const [controller, ownerWs] of [...this.activeDirectTransfers]) {
      if (ownerWs === ws) controller.abort("tab_offline");
    }
    this.outbound.purgeAll();
    for (const item of [...this.pending.values()]) {
      if (item.ws !== ws) continue;
      if (
        item.sent ||
        item.isDirectProbe ||
        item.isDirectTransfer ||
        item.isOutboundProbe ||
        item.isOutboundOp ||
        item.isAvailabilityProbe
      )
        this.fail(item, 503);
      else item.ws = null;
    }
  }
  // Called by the Workers runtime.
  // fallow-ignore-next-line unused-class-member
  webSocketError(ws) {
    this.release(ws);
  }
}
