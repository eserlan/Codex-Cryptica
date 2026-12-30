import { hashesMatch, sha256Bytes } from "./outbound-export.js";

/** How long the user has to click Allow in Codex Cryptica. */
const REQUEST_MS = 10 * 60 * 1000;

/**
 * One sign-in that waits for the user's answer in the app, kept in a Durable
 * Object of its own. It is used up by the first approval or refusal.
 */
export class ConnectRequest {
  used = false;
  constructor(storage) {
    this.storage = storage;
  }

  async open({ secret, request, name }) {
    const until = Date.now() + REQUEST_MS;
    await this.storage.put("request", {
      secret: await sha256Bytes(secret),
      request,
      name,
      until,
    });
    await this.storage.setAlarm(until);
    return new Response(null, { status: 204 });
  }

  async show({ secret }) {
    const saved = await this.find(secret);
    return saved
      ? Response.json({ client: saved.name, expiresAt: saved.until })
      : new Response(null, { status: 410 });
  }

  async take({ secret }) {
    const saved = await this.find(secret);
    // Set without waiting, so that of two answers only the first one counts.
    if (!saved || this.used) return new Response(null, { status: 410 });
    this.used = true;
    await this.storage.deleteAlarm();
    await this.storage.deleteAll();
    return Response.json({ request: saved.request, name: saved.name });
  }

  async find(secret) {
    const offered = await sha256Bytes(secret);
    const saved = await this.storage.get("request");
    return saved &&
      saved.until > Date.now() &&
      hashesMatch(saved.secret, offered)
      ? saved
      : null;
  }
}
