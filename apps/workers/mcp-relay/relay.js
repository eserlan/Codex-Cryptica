const SESSION_MS = 4 * 60 * 60 * 1000;
// Keep above MAX_REPLY_CHARS in packages/chat-bridge-engine.
const MAX_MESSAGE_CHARS = 65_536;
const CODE_MS = 10 * 60 * 1000;
const CREDENTIAL =
  /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.([0-9a-f]{64})$/;

const newSecret = () =>
  [...crypto.getRandomValues(new Uint8Array(32))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
async function hash(value) {
  const bytes = new TextEncoder().encode(value);
  return [
    ...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
  ].join();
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

export function connectBrowser(env, { session, secret }) {
  return object(env, session).fetch("https://relay/connect", {
    headers: { Upgrade: "websocket", "X-Browser-Secret": secret },
  });
}

/** `props` come from the OAuth grant, never from the caller's arguments. */
export const readThrough = (env, props, command) =>
  ask(env, props.session, "/read", { client: props.client, command });

const empty = (status) => new Response(null, { status });

/** One object per pairing. It stores hashes and expiry, never note text. */
export class Relay {
  pending = new Map();
  constructor(ctx) {
    this.ctx = ctx;
  }

  // Called by the Workers runtime.
  // fallow-ignore-next-line unused-class-member
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/connect")
      return this.connect(request.headers.get("X-Browser-Secret"));
    const body = await request.json();
    if (path === "/open") return this.open(body);
    if (path === "/claim") return this.claim(body);
    if (path === "/revoke") return this.revoke(body);
    return this.read(body);
  }

  async open({ browser, code }) {
    const now = Date.now();
    const session = {
      browser: await hash(browser),
      code: await hash(code),
      codeUntil: now + CODE_MS,
      until: now + SESSION_MS,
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
    const paired = { ...session, code: null, client };
    await this.ctx.storage.put("session", paired);
    for (const ws of this.ctx.getWebSockets()) this.announce(ws, paired);
    return empty(204);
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
    } else {
      // The same tab coming back after a drop we have not noticed yet.
      for (const old of this.ctx.getWebSockets()) {
        this.failReads(old);
        this.dismiss(old, "Replaced");
      }
      this.ctx.acceptWebSocket(server);
      this.announce(server, session);
    }
    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: { "Sec-WebSocket-Protocol": "cc-relay" },
    });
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
    for (const { done } of [...this.pending.values()]) done(410);
    for (const ws of this.ctx.getWebSockets()) this.dismiss(ws, reason);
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
        client: client?.name ?? null,
        ...(client?.canWrite ? { canWrite: true } : {}),
        expiresAt: until,
      }),
    );
  }

  async read({ client, command }) {
    const session = await this.live();
    if (!session) return empty(410);
    if (!session.client || session.client.id !== client) return empty(403);
    if (
      !session.client.canWrite &&
      !["get_entity", "search_entities"].includes(command.name)
    )
      return empty(403);
    const ws = this.socket();
    if (!ws || this.pending.size >= 8) return empty(503);
    const id = crypto.randomUUID();
    return new Promise((resolve) => {
      const done = (status, text = null) => {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve(new Response(text, { status }));
      };
      const timer = setTimeout(() => done(504), 5000);
      this.pending.set(id, { ws, done });
      try {
        ws.send(JSON.stringify({ type: "read", id, ...command }));
      } catch {
        done(503);
      }
    });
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
    const item = this.pending.get(message?.id);
    if (item?.ws !== ws) return;
    if (typeof message.text === "string") item.done(200, message.text);
    else if (message.refused === true) item.done(404);
  }
  // fallow-ignore-next-line unused-class-member
  webSocketClose(ws) {
    this.failReads(ws);
    // Completes the closing handshake, so that the tab notices at once.
    ws.close();
  }
  failReads(ws) {
    for (const p of [...this.pending.values()]) if (p.ws === ws) p.done(503);
  }
  // Called by the Workers runtime.
  // fallow-ignore-next-line unused-class-member
  webSocketError(ws) {
    this.failReads(ws);
  }
}
