import { isMultiVaultEnabled, parseRelayGrantSummary } from "./grants.js";
import { newSecret } from "./outbound-export.js";
import { askSession, claimSession, parseCredential } from "./relay.js";

/** Remembers a checked sign-in. Returns the ticket that the app answers with. */
async function openRequest(env, request, name) {
  const credential = { session: crypto.randomUUID(), secret: newSecret() };
  const saved = await askSession(env, credential, "/request/open", {
    request,
    name,
  });
  if (!saved.ok) throw new Error("The sign-in could not be stored");
  return credential.session + "." + credential.secret;
}

async function askRequest(env, ticket, path) {
  const credential = parseCredential(ticket);
  const response = credential && (await askSession(env, credential, path, {}));
  return response?.ok ? response.json() : null;
}

/**
 * Ties a session to the client that asked, and finishes the sign-in. Returns
 * where the client's page goes next, or null when the code is refused.
 */
async function grantAccess(
  env,
  { request, name, code, scope, initialGrant = null },
) {
  const client = { id: request.clientId, name, canWrite: true };
  const session = await claimSession(env, code, client, initialGrant);
  if (!session) return null;
  const { redirectTo } = await env.OAUTH_PROVIDER.completeAuthorization({
    request,
    userId: session,
    metadata: {},
    scope,
    props: { session, client: client.id, canWrite: true },
  });
  return redirectTo;
}

const gone = () => new Response(null, { status: 410 });
const goTo = (redirectTo) =>
  Response.json({ redirectTo }, { headers: { "Cache-Control": "no-store" } });

export async function showRequest(env, { request: ticket }) {
  const shown = await askRequest(env, ticket, "/request/show");
  return shown
    ? Response.json(shown, { headers: { "Cache-Control": "no-store" } })
    : gone();
}

function parseInitialGrantField(raw) {
  if (typeof raw !== "string" || !raw) return { provided: false, value: null };
  try {
    const parsed = parseRelayGrantSummary(JSON.parse(raw));
    return parsed
      ? { provided: true, value: parsed }
      : { provided: true, value: null };
  } catch {
    return { provided: true, value: null };
  }
}

export async function approveRequest(
  env,
  { request: ticket, code, initialGrant },
  scope,
) {
  let parsedInitialGrant = null;
  if (isMultiVaultEnabled(env)) {
    const checked = parseInitialGrantField(initialGrant);
    if (checked.provided && !checked.value) {
      return new Response(null, { status: 400 });
    }
    parsedInitialGrant = checked.value;
  }
  const taken = await askRequest(env, ticket, "/request/take");
  if (!taken) return gone();
  const redirectTo = await grantAccess(env, {
    ...taken,
    code,
    scope,
    initialGrant: parsedInitialGrant,
  });
  return redirectTo ? goTo(redirectTo) : new Response(null, { status: 403 });
}

/** The client is told in the standard way that the user said no. */
export async function declineRequest(env, { request: ticket }) {
  const taken = await askRequest(env, ticket, "/request/take");
  if (!taken) return gone();
  const { redirectUri, state } = taken.request;
  const to = new URL(redirectUri);
  to.searchParams.set("error", "access_denied");
  if (state) to.searchParams.set("state", state);
  to.searchParams.set("iss", env.ORIGIN);
  return goTo(to.href);
}

/**
 * The link to the app, and the script that waits for its answer. The answer
 * reaches only a page open in the browser that approved, so a link sent to
 * somebody else gives the sender nothing. Never let this page poll for it.
 */
function handoff(env, ticket, callback, nonce) {
  const literal = (value) => JSON.stringify(value).replace(/</g, "\\u003c");
  return (
    '<a class="main" target="_blank" rel="opener" href="' +
    env.APP_ORIGIN +
    "/#connect=" +
    ticket +
    '">Open Codex Cryptica to allow this</a>' +
    '<p class="muted">Keep this page open. It continues by itself when you click Allow there.</p>' +
    '<script nonce="' +
    nonce +
    '">addEventListener("message",(event)=>{' +
    "if(event.origin!==" +
    literal(env.APP_ORIGIN) +
    ")return;const to=event.data?.codexConnect;" +
    'if(typeof to==="string"&&to.startsWith(' +
    literal(callback + "?") +
    "))location.replace(to)})</script>"
  );
}

/** The app's default theme, light and dark, see THEMES.workspace in `schema`. */
export const STYLE =
  ":root{color-scheme:light dark;--bg:#fafaf9;--surface:#fff;--border:#e7e5e4;--text:#1c1917;--muted:#57534e;--primary:#57534e;--on-primary:#fafaf9}" +
  "@media(prefers-color-scheme:dark){:root{--bg:#1c1917;--surface:#292524;--border:#44403c;--text:#f5f5f4;--muted:#d6d3d1;--primary:#d6d3d1;--on-primary:#1c1917}}" +
  "*{box-sizing:border-box}" +
  "body{margin:0;min-height:100vh;display:grid;place-items:center;padding:1.5rem 1rem;background:var(--bg);color:var(--text);font:1rem/1.6 Inter,system-ui,sans-serif}" +
  "main{width:100%;max-width:32rem;padding:2rem;background:var(--surface);border:1px solid var(--border);border-top:3px solid #c8973a;border-radius:8px}" +
  "header{display:flex;align-items:center;gap:.75rem;font:600 1.125rem Fraunces,Georgia,serif}header img{border-radius:8px}" +
  "h1{margin:1.5rem 0 .5rem;font:600 1.625rem/1.25 Fraunces,Georgia,serif}h2{margin:2rem 0 .5rem;font-size:1rem}" +
  "p{margin:.5rem 0}ul{margin:0;padding-left:1.25rem}li{margin:.375rem 0}.muted,ul{color:var(--muted);font-size:.875rem}" +
  ".main{display:block;margin:1.5rem 0 .75rem;padding:1.125rem 1.5rem;border-radius:8px;background:var(--primary);color:var(--on-primary);font-size:1.125rem;font-weight:700;text-align:center;text-decoration:none}" +
  ".main:hover{text-decoration:underline}.main:focus-visible{outline:3px solid var(--text);outline-offset:3px}" +
  "input,button{font:inherit;padding:.5rem}";

/** The button that opens the app, or null when the sign-in cannot be stored. */
export async function offerApp(env, request, name, nonce) {
  if (!env.APP_ORIGIN) return null;
  try {
    const ticket = await openRequest(env, request, name);
    return handoff(env, ticket, request.redirectUri, nonce);
  } catch {
    return null;
  }
}
