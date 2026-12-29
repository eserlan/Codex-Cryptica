/** Paths that only a browser calls, so its address tells callers apart. */
const BROWSER_PATHS = new Map([
  ["/pair", "LIMITER"],
  ["/authorize", "PAGE_LIMITER"],
  ["/request", "PAGE_LIMITER"],
  ["/approve", "PAGE_LIMITER"],
  ["/decline", "PAGE_LIMITER"],
  ["/connect", "CONNECTION_LIMITER"],
  ["/revoke", "CONNECTION_LIMITER"],
  ["/push-key", "CONNECTION_LIMITER"],
  ["/subscribe", "CONNECTION_LIMITER"],
  ["/take", "CONNECTION_LIMITER"],
  ["/answer", "CONNECTION_LIMITER"],
  ["/transfer", "CONNECTION_LIMITER"],
  ["/outbound", "CONNECTION_LIMITER"],
]);
/** One count for everybody: strangers could otherwise fill the client store. */
const SHARED_PATHS = new Set(["/register", "/fixture"]);
/** The start of a sign-in code or refresh token: the session it belongs to. */
const SESSION_RE = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}):/;

export const hasLimiters = (env) =>
  Boolean(env.LIMITER && env.PAGE_LIMITER && env.CONNECTION_LIMITER);

/** One home usually has a whole IPv6 /64, so that counts as one caller. */
export function callerOf(address) {
  if (!address) return "unknown";
  if (!address.includes(":")) return address;
  const [head, tail] = address
    .split("::")
    .map((part) => part.split(":").filter(Boolean));
  const gap = tail ? Array(Math.max(0, 8 - head.length - tail.length)) : [];
  return [...head, ...gap.fill("0"), ...(tail ?? [])]
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(":");
}

/**
 * ChatGPT's servers call /token for all users, from shared addresses and with
 * one client ID, so only the session in the token tells callers apart.
 */
async function tokenCaller(r) {
  const type = r.headers.get("Content-Type") ?? "";
  if (!type.startsWith("application/x-www-form-urlencoded")) return "none";
  const form = await r
    .clone()
    .formData()
    .catch(() => null);
  const token = form?.get("refresh_token") ?? form?.get("code");
  return SESSION_RE.exec(typeof token === "string" ? token : "")?.[1] ?? "none";
}

const isOver = async (limiter, key) => !(await limiter.limit({ key })).success;

export async function overLimit(r, env) {
  const { pathname } = new URL(r.url);
  if (SHARED_PATHS.has(pathname)) return isOver(env.LIMITER, pathname);
  if (pathname === "/token")
    return isOver(env.LIMITER, "/token " + (await tokenCaller(r)));
  // /transfer/<id> and /outbound/<id> count without their ID.
  const route = /^\/[^/]*/.exec(pathname)[0];
  const limiter = BROWSER_PATHS.get(route);
  if (!limiter) return false;
  const caller = callerOf(r.headers.get("CF-Connecting-IP"));
  return isOver(env[limiter], route + " " + caller);
}

/** Tool calls, for one connection. index.js never runs without the limiter. */
export const overToolLimit = async (env, session) =>
  Boolean(env.CONNECTION_LIMITER) &&
  (await isOver(env.CONNECTION_LIMITER, "/mcp " + session));

/** Not a session ID, so no key or ticket can reach this object. */
const COUNTER = "new-connections";

/**
 * Counts one more connection. Returns why it may not start, or null. The
 * limiters above count per Cloudflare location, but one object counts for the
 * whole world.
 */
export async function refuseNewConnection(env) {
  if (env.ACCEPT_NEW === "false") return "closed";
  const counter = env.SESSIONS.get(env.SESSIONS.idFromName(COUNTER));
  const response = await counter.fetch("https://relay/count", {
    method: "POST",
    body: JSON.stringify({ max: Number(env.MAX_NEW_PER_DAY) }),
  });
  return response.ok ? null : "full";
}

/** Part of `Relay` rather than a class of its own: a new class needs a
 * migration, and Cloudflare cannot roll a Worker back past one. */
export async function countToday(storage, { max }) {
  const day = new Date().toISOString().slice(0, 10);
  const saved = await storage.get("started");
  const count = saved?.day === day ? saved.count : 0;
  // Also refuses when `max` is missing or not a number.
  if (!(count < max)) return new Response(null, { status: 503 });
  await storage.put("started", { day, count: count + 1 });
  return new Response(null, { status: 204 });
}
