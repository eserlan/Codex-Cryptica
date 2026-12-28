import { fetchBoundedImage } from "./image-fetch.js";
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

function partitionTakeItems(items, wantsChanges) {
  const reads = [];
  const workerWrites = [];
  const pageWrites = [];
  for (const item of items) {
    if (READS.has(item.command.name)) reads.push(item);
    else if (wantsChanges && !FOREGROUND_WRITES.has(item.command.name))
      workerWrites.push(item);
    else pageWrites.push(item);
  }
  return { reads, workerWrites, pageWrites };
}
// No tab knows this name, so an awake one refuses it and changes nothing.
const PROBE = { name: "awake", value: "" };
// Direct image transfers require an affirmative visible-tab + consent probe reply.
const DIRECT_IMAGE_PROBE = { name: "awake", value: "direct_image" };
const TAB_OFFLINE_MESSAGE =
  "Codex Cryptica is not open in front, so the image could not be transferred directly. No bytes were stored. Ask the user to open Codex Cryptica and retry, or call request_image_transfer without file for a manual handoff.";
const CONSENT_REQUIRED_MESSAGE =
  "Direct ChatGPT image transfer is turned off in Codex Cryptica. Ask the user to enable Allow direct image transfers from ChatGPT in Settings -> AI (transfers temporarily pass through the Cloudflare relay in memory for up to 120 seconds), or call request_image_transfer without file for a browser-local handoff.";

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

const newSecret = () =>
  [...crypto.getRandomValues(new Uint8Array(32))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
const newTransferId = () =>
  "tr_" +
  [...crypto.getRandomValues(new Uint8Array(16))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
async function sha256Bytes(value) {
  const bytes = new TextEncoder().encode(value);
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}
async function hash(value) {
  return [...(await sha256Bytes(value))].join();
}
function hashesMatch(expected, offered) {
  if (expected.byteLength !== offered.byteLength) return false;
  if (typeof crypto.subtle?.timingSafeEqual === "function") {
    return crypto.subtle.timingSafeEqual(expected, offered);
  }
  let diff = 0;
  for (let i = 0; i < expected.byteLength; i++) {
    diff |= expected[i] ^ offered[i];
  }
  return diff === 0;
}
function byteLengthBucket(byteLength) {
  if (!byteLength) return "0";
  if (byteLength <= 256 * 1024) return "<=256KiB";
  if (byteLength <= 1024 * 1024) return "<=1MiB";
  if (byteLength <= 5 * 1024 * 1024) return "<=5MiB";
  return "<=10MiB";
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
  const response = await ask(env, session, "/open", { browser, code });
  return {
    browserKey: session + "." + browser,
    pairingCode: session + "." + code,
    ...(await response.json()),
  };
}

/** Uses up a pairing code. Returns its session, or null when refused. */
export async function claimSession(env, value, client) {
  const credential = parseCredential(value);
  if (!credential) return null;
  const { session, secret } = credential;
  const response = await ask(env, session, "/claim", { secret, client });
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
    ...payload,
  }).catch(() => empty(503));
const sendRead = (env, props, command) =>
  ask(env, props.session, "/read", { client: props.client, command });

const empty = (status) => new Response(null, { status });

/** Why this client may not run this command now, as a status, or null. */
function refusal(session, { client, command }) {
  if (!session) return 410;
  if (!session.client || session.client.id !== client) return 403;
  return session.client.canWrite || READS.has(command.name) ? null : 403;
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
  constructor(ctx, env = {}) {
    this.ctx = ctx;
    this.env = env;
    // The runtime answers these itself, so an idle session costs nothing.
    ctx.setWebSocketAutoResponse?.(
      new WebSocketRequestResponsePair("ping", "pong"),
    );
    this.waker = new Waker(ctx.storage, env);
  }

  // Called by the Workers runtime.
  // fallow-ignore-next-line unused-class-member
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/connect")
      return this.connect(request.headers.get("X-Browser-Secret"));
    if (request.method === "GET" && path.startsWith("/transfer/")) {
      return this.pullTransfer(
        path.slice("/transfer/".length),
        request.headers.get("X-Browser-Secret"),
        request.headers.get("X-Relay-Transfer-Token"),
      );
    }
    const body = await request.json();
    if (path === "/open") return this.open(body);
    if (path === "/claim") return this.claim(body);
    if (path === "/revoke") return this.revoke(body);
    if (path === "/subscribe" || path === "/take" || path === "/answer")
      return this.serve(path, body);
    if (path === "/direct-transfer") return this.directTransfer(body);
    return this.read(body);
  }

  async open({ browser, code }) {
    const now = Date.now();
    const session = {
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

  async claim({ secret, client }) {
    const offered = await hash(secret);
    const session = await this.live();
    if (!session || session.code !== offered || session.codeUntil < Date.now())
      return empty(403);
    await this.renew({ ...session, code: null, client });
    return empty(204);
  }

  /** Moves the end of a session, and tells the browser. */
  async renew(session) {
    const renewed = { ...session, until: Date.now() + IDLE_MS };
    await this.ctx.storage.put("session", renewed);
    await this.ctx.storage.setAlarm(renewed.until);
    for (const ws of this.ctx.getWebSockets())
      if (ws.readyState === 1) this.announce(ws, renewed);
  }

  async connect(secret) {
    const offered = await hash(secret ?? "");
    const session = await this.live();
    if (session && session.browser !== offered) return empty(403);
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
      const status = refusal(session, item);
      // The service worker is storing this one, and will answer for it.
      if (item.taken && !status) continue;
      // A write that went out may have run, so it is never sent again.
      if (status || item.sent || item.isDirectProbe || item.isDirectTransfer)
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
    for (const controller of [...this.activeDirectTransfers.keys()]) {
      controller.abort("gone");
    }
    this.purgeAllTransfers();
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
    const items = this.asleep().filter((item) => !refusal(session, item));
    const { reads, workerWrites, pageWrites } = partitionTakeItems(
      items,
      wantsChanges,
    );
    const describe = ({ id, command }) => ({ id, ...command });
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
    for (const item of pageWrites) item.told = true;
    for (const item of workerWrites) {
      // From here it may be stored, so the page must never get it as well.
      item.sent = item.taken = true;
      item.ws = null;
    }
    return Response.json({
      reads: reads.map(describe),
      // Counted once and no more, for writes that must wait for the page.
      writes: pageWrites.length,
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
  accept(session, { id, text, refused }) {
    const item = this.pending.get(id);
    const isTheirs = item?.taken || READS.has(item?.command.name);
    if (!item?.asleep || !isTheirs) return empty(404);
    const status = refusal(session, item);
    const usable = typeof text === "string" && text.length <= MAX_MESSAGE_CHARS;
    if (!status && !refused && !usable) return empty(400);
    // For the log. A worker that was already waiting did not arrive since.
    item.answered = true;
    if (status) item.done(status);
    else if (refused) item.done(404);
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
        expiresAt: until,
      }),
    );
  }

  async read({ client, command }) {
    const session = await this.live();
    const status = refusal(session, { client, command });
    if (status) return empty(status);
    // Only the paired client's own requests keep a session alive.
    if (Date.now() + IDLE_MS - session.until >= RENEW_STEP_MS)
      await this.renew(session);
    if (this.pending.size >= MAX_WAITING) return empty(429);
    return new Promise((resolve) => {
      const id = crypto.randomUUID();
      // `sent` means a write has gone out, so it may have run.
      const item = { id, client, command, ws: null, sent: false };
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
    item.done(item.sent && !item.isDirectTransfer ? 504 : status);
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

  probeSocket(ws, client) {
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
        command: DIRECT_IMAGE_PROBE,
        ws,
        sent: false,
        isDirectProbe: true,
        done: (status) => finish(false, status),
        onProbeAck: (message) => {
          const ack = parseDirectProbeAck(message);
          finish(ack.ok, ack.status, ack.errorCode);
        },
      };
      this.pending.set(id, item);
      try {
        ws.send(JSON.stringify({ type: "read", id, ...DIRECT_IMAGE_PROBE }));
      } catch {
        finish(false, 503);
      }
    });
  }

  sendDirectTransfer(ws, client, transferId, payloadValue) {
    return new Promise((resolve) => {
      const id = crypto.randomUUID();
      let settled = false;
      const item = {
        id,
        client,
        command: { name: "ingest_image_transfer", value: payloadValue },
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
        ws.send(JSON.stringify({ type: "read", id, ...item.command }));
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
    { ws, command, fetched, fileName, signal },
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
    { initialWs, client, command, downloadUrl, fileName },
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
      );
      logTelemetry(outcome.status, true, staged.byteLength);
      return this.formatDirectOutcome(outcome);
    } finally {
      this.activeDirectTransfers.delete(abortController);
      if (inFlightHeld) this.inFlightDirectFetches--;
    }
  }

  async directTransfer({ client, command, downloadUrl, fileName }) {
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
        { status: "unavailable", transferState: "failed", errorCode, message },
        { status },
      );
    };

    const session = await this.live();
    const authErr = refusal(session, { client, command });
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
      { initialWs, client, command, downloadUrl, fileName },
      { failJson, logTelemetry },
    );
  }

  /** Sends a read, or asks whether the tab is awake before a write. */
  offer(item, ws) {
    item.ws = ws;
    const command = READS.has(item.command.name) ? item.command : PROBE;
    try {
      ws.send(JSON.stringify({ type: "read", id: item.id, ...command }));
    } catch {
      item.ws = null;
    }
  }

  /** The tab is awake, so a held write goes out, once. */
  async sendWrite(item) {
    // Set before waiting, so that nothing can send it a second time.
    item.sent = true;
    const status = refusal(await this.live(), item);
    if (!this.pending.has(item.id)) return;
    if (status) return item.done(status);
    try {
      item.ws.send(
        JSON.stringify({ type: "read", id: item.id, ...item.command }),
      );
    } catch {
      this.fail(item, 503);
    }
  }

  handlePendingReply(item, message) {
    if (item.isDirectProbe) return item.onProbeAck(message);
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
    for (const item of [...this.pending.values()]) {
      if (item.ws !== ws) continue;
      if (item.sent || item.isDirectProbe || item.isDirectTransfer)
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
