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
export async function grantAccess(env, { request, name, code, scope }) {
  const client = { id: request.clientId, name, canWrite: true };
  const session = await claimSession(env, code, client);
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

export async function approveRequest(env, { request: ticket, code }, scope) {
  const taken = await askRequest(env, ticket, "/request/take");
  if (!taken) return gone();
  const redirectTo = await grantAccess(env, { ...taken, code, scope });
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
function handoff(env, ticket, nonce) {
  const literal = (value) => JSON.stringify(value).replace(/</g, "\\u003c");
  return (
    '<p><a class="main" target="_blank" rel="opener" href="' +
    env.APP_ORIGIN +
    "/#connect=" +
    ticket +
    '">Open Codex Cryptica to allow this</a></p>' +
    "<p>Keep this page open. It continues by itself when you click Allow there.</p>" +
    '<script nonce="' +
    nonce +
    '">addEventListener("message",(event)=>{' +
    "if(event.origin!==" +
    literal(env.APP_ORIGIN) +
    ")return;const to=event.data?.codexConnect;" +
    'if(typeof to==="string"&&to.startsWith(' +
    literal(env.CALLBACK + "?") +
    "))location.replace(to)})</script>"
  );
}

export const STYLE =
  ":root{color-scheme:light dark}" +
  "body{font:1rem/1.5 system-ui,sans-serif;max-width:36rem;margin:2rem auto;padding:0 1rem}" +
  "h1{font-size:1.25rem}h2{font-size:1rem}" +
  ".main{display:block;padding:.9rem 1rem;border-radius:.5rem;background:#1d4ed8;color:#fff;font-weight:600;text-align:center;text-decoration:none}" +
  ".main:focus-visible{outline:3px solid;outline-offset:3px}" +
  "summary{cursor:pointer;padding:.75rem 0}input,button{font:inherit;padding:.5rem}";

/** Folded away when the app can answer, so that nobody looks for a code. */
export function codeForm(hasButton) {
  const form =
    "<p>Get a pairing code in Codex Cryptica under Settings, AI, and enter it here.</p>" +
    '<form method="post"><label>Pairing code <input type="password" name="code" autocomplete="off" required></label> <button>Connect with this code</button></form>';
  return hasButton
    ? "<details><summary>Codex Cryptica is on another device or in another browser</summary>" +
        form +
        "</details>"
    : form;
}

/** Offers the app as the easy way. Empty when only the code can be used. */
export async function offerApp(env, request, name, nonce) {
  if (!env.APP_ORIGIN) return "";
  try {
    const ticket = await openRequest(env, request, name);
    return handoff(env, ticket, nonce);
  } catch {
    // The pairing code does not need the ticket, so the page must still open.
    return "";
  }
}
