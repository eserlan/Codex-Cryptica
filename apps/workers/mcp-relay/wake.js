const CURVE = { name: "ECDSA", namedCurve: "P-256" };
// Only real push services, so that nobody can point the relay at another site.
const PUSH_SERVICES =
  /^https:\/\/(?:fcm\.googleapis\.com|(?:[a-z0-9-]+\.)+(?:push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com))\//;
const MAX_ADDRESS_CHARS = 2048;
// A wake-up is useless once the held request has been given up.
const PUSH_TTL_SECONDS = 25;
// One wake-up covers every request that arrives while the phone wakes.
const PUSH_GAP_MS = 5000;
// Long enough for a follow-up question, short of the browser's own limit.
const LISTEN_MS = 20_000;
const RETRY_MS = 3000;

const base64url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
const encode = (value) =>
  base64url(new TextEncoder().encode(JSON.stringify(value)));

/** The signing key, a private JWK held as a secret, or null without one. */
async function signingKey(env) {
  try {
    const { kty, crv, x, y, d } = JSON.parse(env.PUSH_KEY);
    return await crypto.subtle.importKey(
      "jwk",
      { kty, crv, x, y, d },
      CURVE,
      true,
      ["sign"],
    );
  } catch {
    return null;
  }
}

/** What a browser needs to accept wake-ups from this relay, or null. */
export async function publicPushKey(env) {
  const key = await signingKey(env);
  if (!key) return null;
  const { x, y } = await crypto.subtle.exportKey("jwk", key);
  const bytes = (part) =>
    Uint8Array.from(
      atob(part.replaceAll("-", "+").replaceAll("_", "/")),
      (char) => char.charCodeAt(0),
    );
  return base64url(Uint8Array.of(4, ...bytes(x), ...bytes(y)));
}

export const isPushAddress = (value) =>
  typeof value === "string" &&
  value.length <= MAX_ADDRESS_CHARS &&
  PUSH_SERVICES.test(value);

/** Sends an empty wake-up. The push service learns the time and nothing else. */
async function sendPush(env, address) {
  const key = await signingKey(env);
  if (!key) return null;
  const token =
    encode({ typ: "JWT", alg: "ES256" }) +
    "." +
    encode({
      aud: new URL(address).origin,
      exp: Math.floor(Date.now() / 1000) + 600,
      sub: env.ORIGIN,
    });
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(token),
  );
  const jwt = token + "." + base64url(signature);
  return fetch(address, {
    method: "POST",
    redirect: "manual",
    headers: {
      TTL: String(PUSH_TTL_SECONDS),
      Urgency: "high",
      Authorization: `vapid t=${jwt}, k=${await publicPushKey(env)}`,
    },
  });
}

/** Reaches the service worker of one browser while its page is asleep. */
export class Waker {
  pushedAt = 0;
  /** For the log only: when a worker last came, and how the last push went. */
  arrivedAt = 0;
  lastPush = "none";
  /** Lets go of the service worker that is waiting for work, if any. */
  release = null;
  constructor(storage, env) {
    this.storage = storage;
    this.env = env;
  }

  /** Remembers where to send wake-ups. An empty address turns them off. */
  async subscribe(address) {
    if (address && !isPushAddress(address)) return false;
    if (address) await this.storage.put("push", address);
    else await this.storage.delete("push");
    return true;
  }

  /** Reports whether a wake-up subscription exists without exposing its address. */
  async hasSubscription() {
    return Boolean(await this.storage.get("push"));
  }

  /** Waits until there may be work, for as long as a worker should stay up. */
  listen() {
    // The newest worker wins. The old one asks again or has already stopped.
    this.release?.();
    return new Promise((resolve) => {
      const release = () => {
        clearTimeout(timer);
        if (this.release === release) this.release = null;
        resolve();
      };
      const timer = setTimeout(release, LISTEN_MS);
      this.release = release;
    });
  }

  /** A worker is here, so the next request needs a wake-up of its own. */
  arrived() {
    this.arrivedAt = Date.now();
    this.pushedAt = 0;
  }

  /** `retry` runs `call` later, because a waiting worker may have died. */
  async wake(retry) {
    if (this.release) {
      this.release();
      retry(() => this.push(), RETRY_MS);
    } else await this.push();
  }

  async push() {
    if (Date.now() - this.pushedAt < PUSH_GAP_MS) return;
    this.pushedAt = Date.now();
    const address = await this.storage.get("push");
    if (!address) {
      this.lastPush = "no address";
      return;
    }
    const response = await sendPush(this.env, address).catch(() => null);
    this.lastPush = response?.status ?? "failed";
    // The browser unsubscribed, or this address belongs to an older key.
    if ([403, 404, 410].includes(response?.status))
      await this.storage.delete("push");
  }
}
