// One synthetic vault for the entire pilot. No caller-supplied routing keys.
export function fixture(env) {
  return env.SESSIONS.get(env.SESSIONS.idFromName("synthetic-publishing"));
}

export class Relay {
  pending = new Map();
  constructor(ctx) {
    this.ctx = ctx;
  }

  // Called by the Workers runtime.
  // fallow-ignore-next-line unused-class-member
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/ticket") {
      const ticket = crypto.randomUUID();
      await this.ctx.storage.put("ticket", {
        ticket,
        until: Date.now() + 30000,
      });
      return new Response(ticket);
    }
    const ws = this.ctx.getWebSockets().find((s) => s.readyState === 1);
    if (path === "/connect") {
      const proof = request.headers.get("X-Ticket");
      const valid = await this.ctx.storage.transaction(async (txn) => {
        const entry = await txn.get("ticket");
        if (!entry || entry.until < Date.now() || entry.ticket !== proof)
          return false;
        await txn.delete("ticket");
        return true;
      });
      if (!valid) return new Response(null, { status: 403 });
      if (this.ctx.getWebSockets().some((s) => s.readyState === 1))
        return new Response(null, { status: 409 });
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server);
      return new Response(null, { status: 101, webSocket: client });
    }
    if (!ws || this.pending.size >= 8)
      return new Response(null, { status: 503 });
    const command = await request.json();
    const id = crypto.randomUUID();
    return new Promise((resolve) => {
      const done = (status, text) => {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve(new Response(text, { status }));
      };
      const timer = setTimeout(() => done(504), 5000);
      this.pending.set(id, { ws, done });
      try {
        ws.send(JSON.stringify({ id, ...command }));
      } catch {
        done(503);
      }
    });
  }
  // Called by the Workers runtime.
  // fallow-ignore-next-line unused-class-member
  webSocketMessage(ws, data) {
    if (typeof data !== "string" || data.length > 8192) return;
    let message;
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    const item = this.pending.get(message?.id);
    if (item?.ws === ws && typeof message.text === "string")
      item.done(200, message.text);
  }
  webSocketClose(ws) {
    for (const p of this.pending.values()) if (p.ws === ws) p.done(503);
  }
  // Called by the Workers runtime.
  // fallow-ignore-next-line unused-class-member
  webSocketError(ws) {
    this.webSocketClose(ws);
  }
}
