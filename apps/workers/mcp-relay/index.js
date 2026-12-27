import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { apiHandler } from "./mcp.js";
import { fixture } from "./relay.js";
import script from "./fixture.txt";
export { Relay } from "./relay.js";

const deny = () => new Response("Access denied", { status: 403 });
// One shared count per path: the pilot has a single operator, and a count per
// address would not stop many addresses filling the client store.
const LIMITED = new Set(["/register", "/authorize", "/fixture"]);
async function overLimit(r, env) {
  const { pathname } = new URL(r.url);
  if (!LIMITED.has(pathname)) return false;
  return !(await env.LIMITER.limit({ key: pathname })).success;
}
function page(body, nonce = crypto.randomUUID(), cookie) {
  const headers = new Headers({
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Referrer-Policy": "same-origin",
    "Content-Security-Policy":
      "default-src 'none'; script-src 'nonce-" +
      nonce +
      "'; connect-src 'self' " +
      (cookie?.origin.replace(/^http/, "ws") ?? "") +
      "; frame-ancestors 'none'; base-uri 'none'",
  });
  if (cookie)
    headers.set(
      "Set-Cookie",
      "__Host-relay=" +
        cookie.ticket +
        "; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=30",
    );
  return new Response(
    "<!doctype html><title>CC relay pilot</title><h1>CC staging · synthetic data only</h1>" +
      body,
    { headers },
  );
}
async function approved(r, env) {
  if (
    r.method !== "POST" ||
    r.headers.get("Origin") !== env.ORIGIN ||
    !r.headers
      .get("Content-Type")
      ?.startsWith("application/x-www-form-urlencoded")
  )
    return false;
  const value = (await r.formData()).get("secret");
  if (typeof value !== "string") return false;
  const bytes = new TextEncoder();
  const secret = bytes.encode(env.PILOT_SECRET);
  const provided = bytes.encode(value);
  return (
    secret.length === provided.length &&
    crypto.subtle.timingSafeEqual(secret, provided)
  );
}
function connect(r, env) {
  if (
    r.headers.get("Origin") !== env.ORIGIN ||
    r.headers.get("Upgrade") !== "websocket"
  )
    return deny();
  const ticket = r.headers
    .get("Cookie")
    ?.match(/(?:^|; *)__Host-relay=([a-f0-9-]+)/)?.[1];
  if (!ticket) return deny();
  return fixture(env).fetch("https://relay/connect", {
    headers: { Upgrade: "websocket", "X-Ticket": ticket },
  });
}
const form = (action) =>
  page(
    '<form method="post"><label>Pilot password <input type="password" name="secret" required></label> <button>' +
      action +
      "</button></form>",
  );
async function authRequest(r, env) {
  const request = await env.OAUTH_PROVIDER.parseAuthRequest(r).catch(
    () => null,
  );
  const allowed =
    request?.redirectUri === env.CALLBACK &&
    request.codeChallengeMethod === "S256" &&
    request.codeChallenge &&
    request.responseType === "code" &&
    request.scope.includes("vault:read");
  return allowed ? request : null;
}
async function authorize(r, env) {
  const request = await authRequest(r, env);
  if (!request) return deny();
  if (r.method === "GET")
    return form(
      "Allow ChatGPT to search and read the synthetic Writing Voice note",
    );
  if (!(await approved(r, env))) return deny();
  const { redirectTo } = await env.OAUTH_PROVIDER.completeAuthorization({
    request,
    userId: "pilot",
    metadata: {},
    scope: ["vault:read"],
    props: { fixture: true },
  });
  return Response.redirect(redirectTo, 303);
}
async function openFixture(r, env) {
  if (r.method === "GET")
    return form("Connect this tab to the synthetic vault");
  if (!(await approved(r, env))) return deny();
  const nonce = crypto.randomUUID();
  const ticket = await (
    await fixture(env).fetch("https://relay/ticket")
  ).text();
  return page(
    '<output>Connecting</output><script nonce="' +
      nonce +
      '">' +
      script +
      "</script>",
    nonce,
    { ticket, origin: env.ORIGIN },
  );
}
const routes = new Map([
  ["/connect", connect],
  ["/authorize", authorize],
  ["/fixture", openFixture],
]);
const defaultHandler = {
  async fetch(r, env) {
    const route = routes.get(new URL(r.url).pathname);
    return route ? route(r, env) : new Response(null, { status: 404 });
  },
};

export default {
  async fetch(r, env, ctx) {
    const origin = env.ORIGIN;
    if (
      !env.LIMITER ||
      !env.PILOT_SECRET ||
      env.PILOT_SECRET.length < 32 ||
      !env.CALLBACK ||
      !/^https:\/\/chatgpt\.com\/(?:connector_platform_oauth_redirect|connector\/oauth\/[a-zA-Z0-9_-]+)$/.test(
        env.CALLBACK,
      ) ||
      new URL(r.url).origin !== origin ||
      (!origin.startsWith("https://") && origin !== "http://127.0.0.1:8791")
    )
      return deny();
    if (
      new URL(r.url).pathname === "/mcp" &&
      r.headers.has("Origin") &&
      !["https://chatgpt.com", origin].includes(r.headers.get("Origin"))
    )
      return deny();
    if (await overLimit(r, env))
      return new Response("Too many requests", {
        status: 429,
        headers: { "Retry-After": "60" },
      });
    return new OAuthProvider({
      clientIdMetadataDocumentEnabled: false,
      apiRoute: "/mcp",
      apiHandler,
      defaultHandler,
      authorizeEndpoint: "/authorize",
      tokenEndpoint: "/token",
      clientRegistrationEndpoint: "/register",
      clientRegistrationCallback: ({ clientMetadata: m }) =>
        Array.isArray(m.redirect_uris) &&
        m.redirect_uris.length === 1 &&
        m.redirect_uris[0] === env.CALLBACK
          ? undefined
          : { description: "Unexpected pilot callback" },
      accessTokenTTL: 900,
      refreshTokenTTL: 3600,
      clientRegistrationTTL: 86400,
      scopesSupported: ["vault:read"],
      requiredScopes: ["vault:read"],
      resourceMetadata: {
        resource: origin + "/mcp",
        authorization_servers: [origin],
      },
    }).fetch(r, env, ctx);
  },
};
