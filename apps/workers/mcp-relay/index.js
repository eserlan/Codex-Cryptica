import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { isForeignClient } from "./client.js";
import {
  approveRequest,
  declineRequest,
  offerApp,
  STYLE,
  showRequest,
} from "./consent.js";
import { hasLimiters, overLimit, refuseNewConnection } from "./limits.js";
import { apiHandler } from "./mcp.js";
import {
  askSession,
  connectBrowser,
  IDLE_MS,
  openSession,
  parseCredential,
  pullOutboundExport,
  pullRelayTransfer,
  pushOutboundExport,
  revokeSession,
} from "./relay.js";
import { parseExportSession } from "./outbound-export.js";
import { passesTurnstile } from "./turnstile.js";
import { publicPushKey } from "./wake.js";
import script from "./fixture.txt";
export { Relay } from "./relay.js";

const ACCESS_TOKEN_S = 900;
// Outlasts the session, which is what decides: a token is refreshed up to one
// token lifetime before the request that keeps the session alive.
const GRANT_S = IDLE_MS / 1000 + ACCESS_TOKEN_S;

const deny = () => new Response("Access denied", { status: 403 });
const isLocalHttpOrigin = (origin) => {
  try {
    const url = new URL(origin);
    return url.protocol === "http:" && url.hostname === "127.0.0.1";
  } catch {
    return false;
  }
};
const escapeHtml = (value) =>
  value.replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
function page(body, env, nonce = crypto.randomUUID(), status = 200) {
  const logo = env.APP_ORIGIN
    ? '<img src="' +
      env.APP_ORIGIN +
      '/logo.png" alt="" width="40" height="40">'
    : "";
  return new Response(
    '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Connect to Codex Cryptica</title><style nonce="' +
      nonce +
      '">' +
      STYLE +
      "</style><main><header>" +
      logo +
      "Codex Cryptica</header>" +
      body +
      "</main>",
    {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Referrer-Policy": "same-origin",
        "Content-Security-Policy":
          "default-src 'none'; script-src 'nonce-" +
          nonce +
          "'; style-src 'nonce-" +
          nonce +
          "'; img-src " +
          (env.APP_ORIGIN || "'none'") +
          "; connect-src 'self' " +
          env.ORIGIN.replace(/^http/, "ws") +
          "; frame-ancestors 'none'; base-uri 'none'",
      },
    },
  );
}
const form = (env, intro, label, name, action, nonce) =>
  page(
    "<p>" +
      intro +
      '</p><form method="post"><label>' +
      label +
      ' <input type="password" name="' +
      name +
      '" autocomplete="off" required></label> <button>' +
      action +
      "</button></form>",
    env,
    nonce,
  );

// The CC app may call /pair, /request, /approve, /decline, /revoke, /connect and
// the service worker routes.
// Only our own page may post to /fixture.
const fromApp = (r, env) =>
  Boolean(env.APP_ORIGIN) && r.headers.get("Origin") === env.APP_ORIGIN;
const fromSelf = (r, env) => r.headers.get("Origin") === env.ORIGIN;
function shareWithApp(r, env, response) {
  if (!fromApp(r, env)) return response;
  const shared = new Response(response.body, response);
  shared.headers.set("Access-Control-Allow-Origin", env.APP_ORIGIN);
  // Nothing here uses cookies. The app's service worker switches this on to get
  // away from a dead connection, see `post` in packages/chat-bridge-engine.
  shared.headers.set("Access-Control-Allow-Credentials", "true");
  shared.headers.set("Vary", "Origin");
  return shared;
}
async function fields(r) {
  const type = r.headers.get("Content-Type");
  if (
    r.method !== "POST" ||
    !type?.startsWith("application/x-www-form-urlencoded")
  )
    return null;
  // Files are never expected, so only text fields are kept.
  return Object.fromEntries(
    [...(await r.formData())].filter(([, value]) => typeof value === "string"),
  );
}
const field = async (r, name) => (await fields(r))?.[name] ?? null;
/** Only the staging trial has a password, even if one was set by mistake. */
const isTrial = (env) => env.TRIAL === "true";
const hasPassword = (env) => isTrial(env) && Boolean(env.PILOT_SECRET);

function isPassword(value, env) {
  if (!value || !hasPassword(env)) return false;
  const bytes = new TextEncoder();
  const secret = bytes.encode(env.PILOT_SECRET);
  const provided = bytes.encode(value);
  return (
    secret.length === provided.length &&
    crypto.subtle.timingSafeEqual(secret, provided)
  );
}

/** The app proves itself with Turnstile. A password works where one is set. */
async function pair(r, env) {
  const body = fromApp(r, env) ? await fields(r) : null;
  const address = r.headers.get("CF-Connecting-IP");
  const allowed =
    body &&
    (body.turnstile
      ? await passesTurnstile(env, body.turnstile, address)
      : isPassword(body.secret, env));
  if (!allowed) return shareWithApp(r, env, deny());
  const reason = await refuseNewConnection(env);
  if (reason)
    return shareWithApp(r, env, Response.json({ reason }, { status: 503 }));
  const session = Response.json(await openSession(env), {
    headers: { "Cache-Control": "no-store" },
  });
  return shareWithApp(r, env, session);
}
async function revoke(r, env) {
  const allowed = fromApp(r, env) || fromSelf(r, env);
  const done = allowed && (await revokeSession(env, await field(r, "key")));
  return shareWithApp(
    r,
    env,
    done ? new Response(null, { status: 204 }) : deny(),
  );
}
/** A call from the app's service worker, passed on to its own session. */
const fromWorker = (path) => async (r, env) => {
  const { key, ...body } = (fromApp(r, env) && (await fields(r))) || {};
  const credential = parseCredential(key);
  const response = credential
    ? await askSession(env, credential, path, body)
    : deny();
  const reply = new Response(response.body, response);
  reply.headers.set("Cache-Control", "no-store");
  return shareWithApp(r, env, reply);
};
async function pushKey(r, env) {
  const key = fromApp(r, env) ? await publicPushKey(env) : null;
  return shareWithApp(r, env, new Response(key, { status: key ? 200 : 404 }));
}
// Browsers cannot set headers on a WebSocket, so the key travels as a second
// subprotocol. That keeps it out of the URL.
function connect(r, env) {
  const [protocol, key] = (r.headers.get("Sec-WebSocket-Protocol") ?? "")
    .split(",")
    .map((part) => part.trim());
  const credential = parseCredential(key);
  if (
    !(fromApp(r, env) || fromSelf(r, env)) ||
    r.headers.get("Upgrade") !== "websocket" ||
    protocol !== "cc-relay" ||
    !credential
  )
    return deny();
  return connectBrowser(env, credential);
}

const pairingScopes = ["vault:read", "vault:write"];

async function authRequest(r, env) {
  const request = await env.OAUTH_PROVIDER.parseAuthRequest(r).catch(
    () => null,
  );
  const allowed =
    request?.redirectUri === env.CALLBACK &&
    request.codeChallengeMethod === "S256" &&
    request.codeChallenge &&
    request.responseType === "code" &&
    pairingScopes.every((scope) => request.scope.includes(scope));
  return allowed ? request : null;
}
async function authorize(r, env) {
  if (r.method !== "GET") return deny();
  const request = await authRequest(r, env);
  if (!request) return deny();
  const { clientName } =
    (await env.OAUTH_PROVIDER.lookupClient(request.clientId)) ?? {};
  // The client chooses its own name, so it is a label and not proof.
  const name = (clientName || "Unnamed client").slice(0, 80);
  const nonce = crypto.randomUUID();
  const button = await offerApp(env, request, name, nonce);
  if (!button)
    return page(
      "<h1>Something went wrong</h1><p>The sign-in could not be prepared, and nothing is shared. Go back to ChatGPT and connect again.</p>",
      env,
      nonce,
      503,
    );
  return page(
    "<h1>Connect " +
      escapeHtml(name) +
      "</h1><p>It wants to read and edit your vault. Continue only if you started this from your own ChatGPT.</p>" +
      button +
      "<h2>What this allows</h2><ul>" +
      "<li>It can read this vault, create entries and relationships, and rename or move entries and change their text and GM lore immediately without individual review.</li>" +
      "<li>This lasts until you disconnect it in Codex Cryptica or delete the vault, or until it goes unused for 30 days. It pauses while another vault is open there.</li>" +
      "<li>If you also turn on direct image transfers in Codex Cryptica, images sent from ChatGPT pass temporarily through our Cloudflare relay in memory for up to 120 seconds.</li>" +
      "<li>If you turn on outbound image previews or exports in Codex Cryptica, selected vault images also pass temporarily through our Cloudflare relay in memory (for up to 120 seconds for exports) to the connected client.</li></ul>",
    env,
    nonce,
  );
}
/** The app's answer to a sign-in that is waiting for the user. */
const answerRequest = (answer) => async (r, env) => {
  const body = fromApp(r, env) ? await fields(r) : null;
  return shareWithApp(
    r,
    env,
    body ? await answer(env, body, pairingScopes) : deny(),
  );
};
async function openFixture(r, env) {
  if (!hasPassword(env)) return new Response(null, { status: 404 });
  if (r.method === "GET")
    return form(
      env,
      "Connect this tab to the synthetic vault",
      "Pilot password",
      "secret",
      "Connect",
    );
  if (!fromSelf(r, env) || !isPassword(await field(r, "secret"), env))
    return deny();
  const reason = await refuseNewConnection(env);
  if (reason)
    return new Response("No new connections: " + reason, { status: 503 });
  const nonce = crypto.randomUUID();
  const { browserKey, pairingCode } = await openSession(env);
  return page(
    "<output>Connecting</output><p>Pairing code, valid once for 10 minutes: <code>" +
      pairingCode +
      '</code></p><script nonce="' +
      nonce +
      '">const BROWSER_KEY="' +
      browserKey +
      '";\n' +
      script +
      "</script>",
    env,
    nonce,
  );
}
const TRANSFER_PATH_RE = /^\/transfer\/(tr_[0-9a-f]{32})$/;
const OUTBOUND_UPLOAD_PATH_RE = /^\/outbound\/(ex_[0-9a-f]{32}_[0-9a-f]{32})$/;
const EXPORT_DOWNLOAD_PATH_RE = /^\/export\/(ex_[0-9a-f]{32}_[0-9a-f]{32})$/;

function withExportSecurityHeaders(response) {
  const reply = new Response(response.body, response);
  reply.headers.set("Cache-Control", "no-store");
  reply.headers.set("X-Content-Type-Options", "nosniff");
  reply.headers.set("Referrer-Policy", "no-referrer");
  return reply;
}

async function handleOutboundUpload(r, env, exportId) {
  if (r.method === "OPTIONS") {
    if (!fromApp(r, env)) return deny();
    const reply = new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers":
          "Content-Type, X-Browser-Secret, X-Relay-Export-Upload-Token, X-Export-Sha256",
        "Access-Control-Max-Age": "600",
        "Cache-Control": "no-store",
      },
    });
    return shareWithApp(r, env, reply);
  }
  if (r.method !== "POST") {
    return new Response(null, {
      status: 405,
      headers: { Allow: "POST, OPTIONS" },
    });
  }
  if (!fromApp(r, env)) return deny();
  const credential = parseCredential(r.headers.get("X-Browser-Secret"));
  const exportSession = parseExportSession(exportId);
  if (!credential || !exportSession || credential.session !== exportSession) {
    return shareWithApp(r, env, deny());
  }
  const response = await pushOutboundExport(env, credential, exportId, r);
  return shareWithApp(r, env, withExportSecurityHeaders(response));
}

async function handleExportDownload(r, env, pathname) {
  if (r.method !== "GET") {
    return withExportSecurityHeaders(
      new Response(null, {
        status: 405,
        headers: { Allow: "GET" },
      }),
    );
  }
  const match = EXPORT_DOWNLOAD_PATH_RE.exec(pathname);
  if (!match) {
    return withExportSecurityHeaders(new Response(null, { status: 404 }));
  }
  const exportId = match[1];
  const session = parseExportSession(exportId);
  if (!session) {
    return withExportSecurityHeaders(new Response(null, { status: 404 }));
  }
  const token = new URL(r.url).searchParams.get("token") ?? "";
  const response = await pullOutboundExport(env, session, exportId, token);
  return withExportSecurityHeaders(response);
}

async function pullTransfer(r, env, transferId) {
  if (r.method === "OPTIONS") {
    if (!fromApp(r, env)) return deny();
    const reply = new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Methods": "GET, OPTIONS",
        "Access-Control-Allow-Headers":
          "X-Browser-Secret, X-Relay-Transfer-Token",
        "Access-Control-Max-Age": "600",
        "Cache-Control": "no-store",
      },
    });
    return shareWithApp(r, env, reply);
  }
  if (r.method !== "GET") {
    return new Response(null, {
      status: 405,
      headers: { Allow: "GET, OPTIONS" },
    });
  }
  if (!fromApp(r, env)) return deny();
  const credential = parseCredential(r.headers.get("X-Browser-Secret"));
  const token = r.headers.get("X-Relay-Transfer-Token") ?? "";
  const response = credential
    ? await pullRelayTransfer(env, credential, transferId, token)
    : deny();
  const reply = new Response(response.body, response);
  reply.headers.set("Cache-Control", "no-store");
  reply.headers.set("X-Content-Type-Options", "nosniff");
  reply.headers.set("Referrer-Policy", "no-referrer");
  return shareWithApp(r, env, reply);
}
const routes = new Map([
  ["/connect", connect],
  ["/authorize", authorize],
  ["/request", answerRequest(showRequest)],
  ["/approve", answerRequest(approveRequest)],
  ["/decline", answerRequest(declineRequest)],
  ["/fixture", openFixture],
  ["/pair", pair],
  ["/revoke", revoke],
  ["/push-key", pushKey],
  ["/subscribe", fromWorker("/subscribe")],
  ["/take", fromWorker("/take")],
  ["/answer", fromWorker("/answer")],
]);
const defaultHandler = {
  async fetch(r, env) {
    const pathname = new URL(r.url).pathname;
    const transferMatch = TRANSFER_PATH_RE.exec(pathname);
    if (transferMatch) return pullTransfer(r, env, transferMatch[1]);
    const outboundMatch = OUTBOUND_UPLOAD_PATH_RE.exec(pathname);
    if (outboundMatch) return handleOutboundUpload(r, env, outboundMatch[1]);
    if (pathname.startsWith("/export/")) {
      return handleExportDownload(r, env, pathname);
    }
    const route = routes.get(pathname);
    return route ? route(r, env) : new Response(null, { status: 404 });
  },
};

const providers = new WeakMap();
/** Kept between requests, because it remembers ChatGPT's signing keys. */
function providerFor(env) {
  const known = providers.get(env);
  if (known) return known;
  const provider = new OAuthProvider({
    // ChatGPT names itself with a document. See isForeignClient.
    clientIdMetadataDocumentEnabled: true,
    apiRoute: "/mcp",
    apiHandler,
    defaultHandler,
    authorizeEndpoint: "/authorize",
    tokenEndpoint: "/token",
    // Strangers could fill the client store, so only the trial registers.
    ...(isTrial(env) && { clientRegistrationEndpoint: "/register" }),
    clientRegistrationCallback: ({ clientMetadata: m }) =>
      Array.isArray(m.redirect_uris) &&
      m.redirect_uris.length === 1 &&
      m.redirect_uris[0] === env.CALLBACK
        ? undefined
        : { description: "Unexpected pilot callback" },
    accessTokenTTL: ACCESS_TOKEN_S,
    refreshTokenTTL: GRANT_S,
    // Each refresh starts the full time again.
    refreshTokenIdleTTL: GRANT_S,
    // The provider renews this too, once half of it has passed.
    clientRegistrationTTL: 2 * GRANT_S,
    scopesSupported: pairingScopes,
    requiredScopes: pairingScopes,
    resourceMetadata: {
      resource: env.ORIGIN + "/mcp",
      authorization_servers: [env.ORIGIN],
    },
  });
  providers.set(env, provider);
  return provider;
}

/** Turnstile, a long password, or both. A short password is a mistake. */
const hasWayIn = (env) =>
  hasPassword(env)
    ? env.PILOT_SECRET.length >= 32
    : Boolean(env.TURNSTILE_SECRET_KEY);

export default {
  async fetch(r, env, ctx) {
    const origin = env.ORIGIN;
    if (
      !hasLimiters(env) ||
      !hasWayIn(env) ||
      !env.CALLBACK ||
      !/^https:\/\/chatgpt\.com\/(?:connector_platform_oauth_redirect|connector\/oauth\/[a-zA-Z0-9_-]+)$/.test(
        env.CALLBACK,
      ) ||
      new URL(r.url).origin !== origin ||
      (!origin.startsWith("https://") && !isLocalHttpOrigin(origin))
    )
      return deny();
    if (
      new URL(r.url).pathname === "/mcp" &&
      r.headers.has("Origin") &&
      !["https://chatgpt.com", origin].includes(r.headers.get("Origin"))
    )
      return deny();
    if (await overLimit(r, env))
      return shareWithApp(
        r,
        env,
        new Response("Too many requests", {
          status: 429,
          headers: { "Retry-After": "60" },
        }),
      );
    if (await isForeignClient(r)) return deny();
    return providerFor(env).fetch(r, env, ctx);
  },
};
