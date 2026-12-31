import { RENEW_STEP_MS } from "./relay-protocol.js";
import { isMultiVaultEnabled } from "./grants.js";
import {
  UNPAIRED_MS,
  IDLE_MS,
  CODE_MS,
  hash,
  empty,
} from "./relay-protocol.js";

// Operations receive the owning Relay explicitly; transient state remains on the durable object.

export async function open(relay, { browser, code, session: sessionId }) {
  const now = Date.now();
  const session = {
    ...(typeof sessionId === "string" ? { id: sessionId } : {}),
    browser: await hash(browser),
    code: await hash(code),
    codeUntil: now + CODE_MS,
    until: now + UNPAIRED_MS,
    client: null,
  };
  await relay.ctx.storage.put("session", session);
  await relay.ctx.storage.setAlarm(session.until);
  return Response.json({
    codeExpiresAt: session.codeUntil,
    expiresAt: session.until,
  });
}

export async function live(relay) {
  const session = await relay.ctx.storage.get("session");
  return session && session.until > Date.now() ? session : null;
}

export async function claim(relay, { secret, client, initialGrant }) {
  const offered = await hash(secret);
  const session = await relay.live();
  if (!session || session.code !== offered || session.codeUntil < Date.now())
    return empty(403);
  const grantError = await applyInitialGrant(relay, initialGrant, client);
  if (grantError) return grantError;
  await relay.renew({ ...session, code: null, client });
  return empty(204);
}

export async function renew(relay, session) {
  await relay.ensureSelectionLoaded();
  const now = Date.now();
  const renewed = { ...session, until: now + IDLE_MS };
  await relay.ctx.storage.put("session", renewed);
  await relay.ctx.storage.setAlarm(renewed.until);
  if (isMultiVaultEnabled(relay.env)) {
    await relay.grants.renewActiveGrants(renewed.until, now);
  }
  for (const ws of relay.ctx.getWebSockets())
    if (ws.readyState === 1) relay.announce(ws, renewed);
}

export async function connect(relay, secret, clientMeta = null) {
  const offered = await hash(secret ?? "");
  const session = await relay.live();
  if (session && session.browser !== offered) return empty(403);
  if (session) {
    await relay.ensureGrantsLoaded();
    await relay.reconcileSelection();
  }
  const [client, server] = Object.values(new WebSocketPair());
  // A browser cannot see why a WebSocket was refused, so an ended session
  // says so in a message. Otherwise the tab would keep trying.
  if (!session) {
    server.accept();
    relay.dismiss(server, "Gone");
  } else relay.adopt(server, session, clientMeta);
  return new Response(null, {
    status: 101,
    webSocket: client,
    headers: { "Sec-WebSocket-Protocol": "cc-relay" },
  });
}

export async function revoke(relay, { secret }) {
  const offered = await hash(secret);
  if ((await relay.live())?.browser !== offered) return empty(403);
  await relay.end("Revoked");
  return empty(204);
}

export async function alarm(relay) {
  await relay.end("Expired");
}

export async function end(relay, reason) {
  await relay.ctx.storage.deleteAlarm();
  await relay.ctx.storage.deleteAll();
  relay.grants.reset();
  relay.activeVaultId = null;
  relay.selection = null;
  for (const controller of [...relay.activeDirectTransfers.keys()]) {
    controller.abort("gone");
  }
  relay.purgeAllTransfers();
  relay.outbound.purgeAll();
  for (const item of [...relay.pending.values()]) relay.fail(item, 410);
  relay.waker.release?.();
  for (const ws of relay.ctx.getWebSockets()) relay.dismiss(ws, reason);
}

export function renewIfNeeded(relay, session) {
  return Date.now() + IDLE_MS - session.until >= RENEW_STEP_MS
    ? relay.renew(session)
    : null;
}

async function applyInitialGrant(relay, initialGrant, client) {
  if (isMultiVaultEnabled(relay.env) && initialGrant !== undefined) {
    const result = await relay.grants.setInitialGrant(
      initialGrant,
      Date.now() + IDLE_MS,
      client?.canWrite === true,
    );
    if (!result.ok) return empty(result.status);
    await relay.setActiveVaultId(result.state.grants[0]?.vaultId ?? null);
  }
  return null;
}
