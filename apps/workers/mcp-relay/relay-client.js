import { clientMetaToHeaders } from "./client-meta.js";
import { newSecret } from "./outbound-export.js";
import { READS, CREDENTIAL, empty } from "./relay-protocol.js";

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

export function connectBrowser(env, { session, secret }, clientMeta = null) {
  return object(env, session).fetch("https://relay/connect", {
    headers: {
      Upgrade: "websocket",
      "X-Browser-Secret": secret,
      ...(clientMeta ? clientMetaToHeaders(clientMeta) : {}),
    },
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
