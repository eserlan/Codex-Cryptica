import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Relay } from "./relay.js";
import { isPushAddress, publicPushKey, Waker } from "./wake.js";

// The worker stores this, so that it knows when a renewed share ends.
const expiresAt = expect.any(Number);

const address = "https://fcm.googleapis.com/fcm/send/abc";
const curve = { name: "ECDSA", namedCurve: "P-256" };
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const decode = (part) => Buffer.from(part, "base64url");

async function newKey() {
  const pair = await crypto.subtle.generateKey(curve, true, ["sign", "verify"]);
  return JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey));
}

async function setup({ PUSH_KEY, pushStatus = 201 } = {}) {
  const env = {
    ORIGIN: "https://relay.example",
    PUSH_KEY: PUSH_KEY ?? (await newKey()),
  };
  const stored = new Map();
  const sockets = [];
  const relay = new Relay(
    {
      storage: {
        get: async (key) => stored.get(key),
        put: async (key, value) => void stored.set(key, value),
        delete: async (key) => stored.delete(key),
        deleteAll: async () => stored.clear(),
        setAlarm: vi.fn(),
        deleteAlarm: vi.fn(),
      },
      getWebSockets: () => sockets,
    },
    env,
  );
  const pushes = [];
  vi.stubGlobal("fetch", async (url, init) => {
    pushes.push({ url, ...init });
    return new Response(null, { status: pushStatus });
  });
  const send = (path, body) =>
    relay.fetch(
      new Request("https://relay" + path, {
        method: "POST",
        body: JSON.stringify({ secret: "b", ...body }),
      }),
    );
  const request = (name) =>
    relay.read({ client: "c1", command: { name, value: "x" } });
  /** A page whose socket is open. A frozen one never answers. */
  const addPage = (awake) => {
    const page = {
      readyState: 1,
      close: vi.fn(),
      send(data) {
        const { id, type } = JSON.parse(data);
        if (awake && type === "read")
          relay.webSocketMessage(page, JSON.stringify({ id, text: "page" }));
      },
    };
    sockets.push(page);
  };
  await send("/open", { browser: "b", code: "c" });
  await send("/claim", {
    secret: "c",
    client: { id: "c1", name: "ChatGPT", canWrite: true },
  });
  await send("/subscribe", { address });
  const take = async (body) => (await send("/take", body)).json();
  // Hashing the key takes real time, which fake timers do not wait for.
  const listening = () =>
    vi.waitFor(() => expect(relay.waker.release).not.toBeNull());
  return {
    env,
    stored,
    relay,
    pushes,
    send,
    request,
    addPage,
    take,
    listening,
  };
}

/** Real signing takes real time, which fake timers do not wait for. */
const pushed = (pushes, count) =>
  vi.waitFor(() => expect(pushes).toHaveLength(count));

describe("waking a phone", () => {
  beforeEach(() =>
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] }),
  );
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("reports whether a push subscription exists without exposing its address", async () => {
    let storedAddress;
    const waker = new Waker({ get: async () => storedAddress }, {});
    expect(await waker.hasSubscription()).toBe(false);
    storedAddress = address;
    expect(await waker.hasSubscription()).toBe(true);
  });

  describe("a change that only the page can make, while paused (#6658)", () => {
    const paused = { refused: "true", paused: "true" };
    async function handedOver(more = {}) {
      const h = await setup();
      const answer = h.request("detach_entity_image");
      await tick();
      await pushed(h.pushes, 1);
      const { forPage } = await h.take({ changes: "true", ...more });
      const reply = async (fields) =>
        (await h.send("/answer", { id: forPage[0], ...fields })).status;
      return { ...h, answer, reply };
    }

    it("is refused at once by the worker, and only once", async () => {
      const { answer, reply, relay } = await handedOver();
      expect(await reply(paused)).toBe(204);
      expect((await answer).status).toBe(409);
      expect(relay.pending.size).toBe(0);
      expect(await reply(paused)).toBe(404);
    });

    it("takes no other answer from the worker", async () => {
      const { answer, reply } = await handedOver();
      expect(await reply({ text: "saved" })).toBe(404);
      expect(await reply({ refused: "true" })).toBe(404);
      expect(await reply({ paused: "true", text: "saved" })).toBe(404);
      await tick(25_000);
      expect((await answer).status).toBe(503);
    });

    it("is not refused once the page has it, as it may be saved", async () => {
      const { answer, reply, relay } = await handedOver();
      const [item] = relay.pending.values();
      const page = { readyState: 1, send: vi.fn(), close: vi.fn() };
      relay.ctx.getWebSockets().push(page);
      relay.offer(item, page);
      // The page is awake, so the relay sends it the change itself.
      await relay.webSocketMessage(
        page,
        JSON.stringify({ id: item.id, refused: true }),
      );
      await vi.waitFor(() => expect(page.send).toHaveBeenCalledTimes(2));
      expect(await reply(paused)).toBe(404);
      await relay.webSocketMessage(
        page,
        JSON.stringify({ id: item.id, text: "saved" }),
      );
      expect((await answer).status).toBe(200);
    });

    it("is not refused if the page gets it during the worker's answer", async () => {
      const { reply, relay } = await handedOver();
      const [item] = relay.pending.values();
      const load = relay.ensureGrantsLoaded.bind(relay);
      vi.spyOn(relay, "ensureGrantsLoaded").mockImplementationOnce(async () => {
        item.sent = true;
        return load();
      });
      expect(await reply(paused)).toBe(404);
      expect(relay.pending.has(item.id)).toBe(true);
    });
  });

  it("accepts push services only", () => {
    for (const good of [
      address,
      "https://updates.push.services.mozilla.com/wpush/v2/x",
      "https://web.push.apple.com/x",
    ])
      expect(isPushAddress(good)).toBe(true);
    for (const bad of [
      "http://fcm.googleapis.com/x",
      "https://fcm.googleapis.com.evil.example/x",
      "https://evil.example/fcm.googleapis.com/x",
      "https://fcm.googleapis.com@evil.example/x",
      "https://evilpush.apple.com/x",
      address + "x".repeat(2048),
      null,
    ])
      expect(isPushAddress(bad)).toBe(false);
  });

  it("sends a signed wake-up that says nothing about the request", async () => {
    const { env, pushes, request, addPage } = await setup();
    addPage(false);
    void request("get_entity");
    await tick(1499);
    expect(pushes).toHaveLength(0);
    await tick(1);
    await pushed(pushes, 1);

    const [push] = pushes;
    expect(push).toMatchObject({ url: address, method: "POST" });
    expect(push.body).toBeUndefined();
    const [, jwt, key] = /^vapid t=(.+), k=(.+)$/.exec(
      push.headers.Authorization,
    );
    expect(key).toBe(await publicPushKey(env));
    const [head, claims, signature] = jwt.split(".");
    expect(JSON.parse(decode(claims))).toMatchObject({
      aud: "https://fcm.googleapis.com",
      sub: env.ORIGIN,
    });
    const verifier = await crypto.subtle.importKey(
      "raw",
      decode(key),
      curve,
      false,
      ["verify"],
    );
    const valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      verifier,
      decode(signature),
      Buffer.from(head + "." + claims),
    );
    expect(valid).toBe(true);
  });

  it("leaves the phone alone while the page answers", async () => {
    const { pushes, request, addPage, send } = await setup();
    addPage(true);
    expect(await (await request("get_entity")).text()).toBe("page");
    // Counted, because a stray push would only show up some time later.
    expect(vi.getTimerCount()).toBe(0);
    await tick(5000);
    expect(pushes).toHaveLength(0);
    // Nothing is waiting, so a worker cannot answer either.
    expect((await send("/answer", { id: "x", text: "y" })).status).toBe(404);
  });

  it("wakes at once without a page, and only once for a burst", async () => {
    const { pushes, request, take, send } = await setup();
    const held = [request("get_entity"), request("search_entities")];
    await tick();
    await pushed(pushes, 1);
    const { reads } = await take();
    expect(reads.map((read) => read.name)).toEqual([
      "get_entity",
      "search_entities",
    ]);
    await send("/answer", { id: reads[0].id, text: "from the phone" });
    await send("/answer", { id: reads[1].id, refused: "true" });
    const [first, second] = await Promise.all(held);
    expect(await first.text()).toBe("from the phone");
    expect(second.status).toBe(404);
    expect(pushes).toHaveLength(1);
  });

  it("hands a follow-up to the waiting worker, and pushes if it died", async () => {
    const { pushes, request, take, listening } = await setup();
    const waiting = take();
    await listening();
    await tick(10_000);
    void request("get_entity");
    await tick();
    expect((await waiting).reads).toHaveLength(1);
    await tick(2999);
    expect(pushes).toHaveLength(0);
    await tick(1);
    await pushed(pushes, 1);
  });

  it("lets a worker go after 20 seconds without work", async () => {
    const { take, listening } = await setup();
    const waiting = take();
    await listening();
    await tick(20_000);
    expect(await waiting).toEqual({ reads: [], writes: 0, expiresAt });
  });

  it("reports a write once, and never hands it over", async () => {
    const { request, take, send, relay, listening } = await setup();
    const held = request("update_entity");
    await tick();
    expect(await take()).toEqual({
      reads: [],
      writes: 1,
      forPage: [expect.any(String)],
      expiresAt,
    });
    const [id] = relay.pending.keys();
    expect((await send("/answer", { id, text: "saved" })).status).toBe(404);
    // Told already, so the worker waits instead of asking in a loop.
    let again = null;
    void take().then((work) => (again = work));
    await listening();
    await tick(1000);
    expect(again).toBeNull();
    // A follow-up question does not announce the same change again.
    void request("get_entity");
    await tick(1);
    await vi.waitFor(() => expect(again).not.toBeNull());
    expect([again.reads.length, again.writes]).toEqual([1, 0]);
    await tick(24_000);
    expect((await held).status).toBe(503);
  });

  const changes = { changes: "true" };

  it("hands a change once to a worker that can store it", async () => {
    const { request, take, send, relay, addPage } = await setup();
    addPage(false);
    const held = request("update_entity");
    await tick(1500);
    const work = await take(changes);
    const [{ id }] = work.changes;
    expect(work).toEqual({
      reads: [],
      writes: 0,
      changes: [{ id, name: "update_entity", value: "x" }],
      expiresAt,
    });
    // The page wakes up and refuses the question it was asked earlier.
    const [page] = relay.ctx.getWebSockets();
    page.send = vi.fn();
    relay.webSocketMessage(page, JSON.stringify({ id, refused: true }));
    expect(page.send).not.toHaveBeenCalled();
    // Even a page that connects again leaves the change to the worker.
    relay.ctx.acceptWebSocket = vi.fn();
    relay.adopt(page, await relay.live());
    expect(page.send).not.toHaveBeenCalledWith(expect.stringContaining(id));
    await send("/answer", { id, text: "stored" });
    expect(await (await held).text()).toBe("stored");
    expect((await send("/answer", { id, text: "again" })).status).toBe(404);
  });

  it("keeps a change when the waiting worker has lost its line", async () => {
    const { request, take, send, pushes, listening } = await setup();
    const asking = { ...changes, asksAgain: "true" };
    const lost = take(asking);
    await listening();
    const held = request("update_entity");
    await tick();
    // This never arrives, as the line died while the worker waited.
    expect(await lost).toMatchObject({ changes: [], again: true });
    await tick(3000);
    await pushed(pushes, 1);
    // The next worker has only just connected, so it gets the change at once.
    const work = await take(asking);
    expect(work.again).toBeUndefined();
    expect(work.changes).toHaveLength(1);
    await send("/answer", { id: work.changes[0].id, text: "stored" });
    expect(await (await held).text()).toBe("stored");
  });

  it("calls a change unknown when the worker dies with it", async () => {
    const { request, take } = await setup();
    const held = request("create_entity");
    await tick();
    expect((await take(changes)).changes).toHaveLength(1);
    await tick(25_000);
    expect((await held).status).toBe(504);
  });

  it("does not hand over a change that the page is saving", async () => {
    const { request, take, relay, addPage, send, listening } = await setup();
    addPage(false);
    const held = request("update_entity");
    await tick(1500);
    const [page] = relay.ctx.getWebSockets();
    const [id] = relay.pending.keys();
    relay.webSocketMessage(page, JSON.stringify({ id, refused: true }));
    const waiting = take(changes);
    await listening();
    await tick(20_000);
    expect(await waiting).toEqual({
      reads: [],
      writes: 0,
      changes: [],
      expiresAt,
    });
    expect((await send("/answer", { id, text: "stored" })).status).toBe(404);
    relay.webSocketMessage(page, JSON.stringify({ id, text: "saved" }));
    expect(await (await held).text()).toBe("saved");
  });

  it("refuses other keys, bad answers and an ended session", async () => {
    const { request, take, send, stored, listening } = await setup();
    const held = request("get_entity");
    await tick();
    for (const path of ["/take", "/answer", "/subscribe"])
      expect((await send(path, { secret: "c", address })).status).toBe(403);
    const { reads } = await take();
    const { id } = reads[0];
    for (const text of [undefined, "x".repeat(65_537)])
      expect((await send("/answer", { id, text })).status).toBe(400);

    await send("/answer", { id, text: "ok" });
    expect((await held).status).toBe(200);
    const waiting = send("/take");
    await listening();
    await send("/revoke");
    expect((await waiting).status).toBe(410);
    expect(stored.size).toBe(0);
    expect((await send("/subscribe", { address })).status).toBe(410);
    expect(stored.size).toBe(0);
  });

  it("forgets an address that no longer works, or on request", async () => {
    const gone = await setup({ pushStatus: 410 });
    void gone.request("get_entity");
    await tick();
    await vi.waitFor(() => expect(gone.stored.has("push")).toBe(false));

    const off = await setup();
    await off.send("/subscribe", { address: "" });
    void off.request("get_entity");
    await tick(3000);
    expect(off.pushes).toHaveLength(0);
  });

  it("logs which step failed, without the entry or the address", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const outcome = async (options, use = async () => {}) => {
      const phone = await setup(options);
      const held = phone.request("get_entity");
      await tick();
      await pushed(phone.pushes, 1);
      await use(phone);
      await tick(25_000);
      await held;
      return log.mock.lastCall[0];
    };
    expect(await outcome()).toEqual({
      request: expect.any(String),
      kind: "read",
      status: 503,
      ms: expect.any(Number),
      hadPage: false,
      neededWorker: true,
      push: 201,
      workerCame: false,
    });
    expect(await outcome({ pushStatus: 410 })).toMatchObject({ push: 410 });
    const came = await outcome({}, ({ take }) => take());
    expect(came).toMatchObject({ status: 503, workerCame: true });
    log.mockRestore();
  });

  it("counts a worker that was already waiting, once it answers", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const outcome = async (answer) => {
      const phone = await setup();
      const waiting = phone.take();
      await phone.listening();
      await tick(10);
      const held = phone.request("get_entity");
      await tick();
      const [{ id }] = (await waiting).reads;
      if (answer) await phone.send("/answer", { id, ...answer });
      else {
        // The waiting worker may have died, so a push follows. Signing it takes
        // real time, and it must not reach the next test.
        await tick(3000);
        await pushed(phone.pushes, 1);
      }
      await tick(25_000);
      await held;
      return log.mock.lastCall[0];
    };
    expect(await outcome({ text: "y" })).toMatchObject({
      status: 200,
      workerCame: true,
    });
    expect(await outcome({ refused: "true" })).toMatchObject({
      status: 404,
      workerCame: true,
    });
    expect(await outcome()).toMatchObject({ status: 503, workerCame: false });
    log.mockRestore();
  });

  it("works as before without a push key", async () => {
    const { env, pushes, request } = await setup({ PUSH_KEY: "" });
    expect(await publicPushKey(env)).toBeNull();
    const held = request("get_entity");
    await tick(25_000);
    expect((await held).status).toBe(503);
    expect(pushes).toHaveLength(0);
  });

  describe("for a picture", () => {
    const image = {
      name: "get_entity_image_preview",
      value: JSON.stringify({ entityId: "e1", imageId: "i1" }),
    };
    const ask = (h) =>
      h.relay.outboundPreview({ client: "c1", command: image });
    /** The app, as it answers a probe and a preview. */
    const addApp = (h, app) => {
      const sent = [];
      const page = {
        readyState: 1,
        close: vi.fn(),
        send(data) {
          const { id, type, name } = JSON.parse(data);
          if (type !== "read" || app.frozen) return;
          sent.push(name);
          const answer =
            name === "awake"
              ? app.paused
                ? { refused: true, paused: true }
                : {
                    text: JSON.stringify({
                      visible: app.visible,
                      outboundImageConsented: app.consented ?? true,
                    }),
                  }
              : { text: JSON.stringify({ status: "ok", byteLength: 3 }) };
          h.relay.webSocketMessage(page, JSON.stringify({ id, ...answer }));
        },
      };
      h.relay.ctx.getWebSockets().push(page);
      return { page, sent };
    };

    it("wakes the browser and sends it once the app is in front", async () => {
      const h = await setup();
      const app = { visible: false };
      const { sent } = addApp(h, app);
      const answer = ask(h);
      await tick(10);
      await pushed(h.pushes, 1);
      // The worker learns how many are wanted, and nothing about them but a
      // random ID.
      const work = await h.take({ changes: "true" });
      expect(work).toEqual({
        reads: [],
        writes: 0,
        pictures: 1,
        forPage: [expect.any(String)],
        changes: [],
        expiresAt,
      });
      await tick(8000);
      expect(sent).not.toContain(image.name);
      app.visible = true;
      await tick(600);
      expect((await answer).status).toBe(200);
      expect(sent.filter((name) => name === image.name)).toHaveLength(1);
      expect(h.pushes).toHaveLength(1);
      expect(h.relay.pending.size).toBe(0);
    });

    it("waits for a page that the phone had closed", async () => {
      const h = await setup();
      const answer = ask(h);
      await tick(12_000);
      addApp(h, { visible: true });
      await tick(600);
      expect((await answer).status).toBe(200);
    });

    it("carries on when a frozen page thaws", async () => {
      const h = await setup();
      const app = { visible: true, frozen: true };
      addApp(h, app);
      const answer = ask(h);
      await tick(9000);
      app.frozen = false;
      await tick(2600);
      expect((await answer).status).toBe(200);
    });

    it("gives up after a while, and works again on the next try", async () => {
      const h = await setup();
      const app = { visible: false };
      const { sent } = addApp(h, app);
      const answer = ask(h);
      await tick(26_000);
      const response = await answer;
      expect(response.status).toBe(503);
      expect((await response.json()).errorCode).toBe("tab_offline");
      expect(sent).not.toContain(image.name);
      expect(h.relay.pending.size).toBe(0);
      app.visible = true;
      const again = ask(h);
      await tick(10);
      expect((await again).status).toBe(200);
    });

    it.each([
      ["consent is off", { consented: false }, 403, "consent_required"],
      ["another vault is open", { paused: true }, 409, "vault_paused"],
    ])(
      "says at once that %s, even in the background",
      async (_, state, status, code) => {
        const h = await setup();
        addApp(h, { visible: false, ...state });
        const answer = ask(h);
        await tick(10);
        const response = await answer;
        expect(response.status).toBe(status);
        expect((await response.json()).errorCode).toBe(code);
        expect(h.pushes).toHaveLength(0);
      },
    );

    it("stops waiting when the user disconnects", async () => {
      const h = await setup();
      addApp(h, { visible: false });
      const answer = ask(h);
      await tick(1000);
      await h.send("/revoke", {});
      await tick(10);
      expect((await answer).status).toBe(410);
      expect(h.relay.pending.size).toBe(0);
    });

    it("caps waitForFront strictly within HOLD_MS for frozen sockets and reports probe_timeout", async () => {
      const h = await setup();
      addApp(h, { visible: true, frozen: true });
      const answer = ask(h);
      await vi.waitFor(() => expect(h.relay.pending.size).toBeGreaterThan(0));
      const startedAt = Date.now();
      await tick(25_000);
      const res = await answer;
      expect(Date.now() - startedAt).toBe(25_000);
      expect(res.status).toBe(503);
      const body = await res.json();
      expect(body.errorCode).toBe("tab_offline");
      expect(body.reason).toBe("probe_timeout");
      expect(body.diagnostics.hadSocket).toBe(true);
      expect(body.diagnostics.socketCount).toBe(1);
      expect(body.diagnostics.waitedMs).toBeLessThanOrEqual(25_000);
      expect(h.relay.pending.size).toBe(0);
    });

    it("caps the final probe timeout inside waitForFront so it never overshoots HOLD_MS by PROBE_MS", async () => {
      const h = await setup();
      let calls = 0;
      const probeTimeouts = [];
      vi.spyOn(h.relay, "probeOutbound").mockImplementation(
        async (_client, opts) => {
          calls++;
          probeTimeouts.push(opts?.timeoutMs);
          if (calls === 1) {
            await new Promise((r) => setTimeout(r, 24_200));
          } else {
            await new Promise((r) => setTimeout(r, opts.timeoutMs));
          }
          return {
            ok: false,
            status: 503,
            errorCode: "tab_offline",
            reason: "probe_timeout",
            hadSocket: true,
            socketCount: 1,
          };
        },
      );
      const startedAt = Date.now();
      const waited = h.relay.waitForFront("c1", image);
      await tick(25_000);
      const result = await waited;
      expect(Date.now() - startedAt).toBe(25_000);
      expect(result.waitedMs).toBeLessThanOrEqual(25_000);
      expect(probeTimeouts).toEqual([2000, 300]);
    });

    it("reports no_socket when zero sockets connect within HOLD_MS", async () => {
      const h = await setup();
      const answer = ask(h);
      await tick(25_000);
      const response = await answer;
      expect(response.status).toBe(503);
      const body = await response.json();
      expect(body.errorCode).toBe("tab_offline");
      expect(body.reason).toBe("no_socket");
      expect(body.diagnostics).toMatchObject({
        hadSocket: false,
        socketCount: 0,
      });
      expect(body.diagnostics.waitedMs).toBeLessThanOrEqual(25_000);
    });

    it("reports legacy_background_tab when pre-#6818 tab stays hidden", async () => {
      const h = await setup();
      addApp(h, { visible: false });
      const answer = ask(h);
      await tick(25_000);
      const response = await answer;
      expect(response.status).toBe(503);
      const body = await response.json();
      expect(body.errorCode).toBe("tab_offline");
      expect(body.reason).toBe("legacy_background_tab");
      expect(body.diagnostics).toMatchObject({
        hadSocket: true,
        socketCount: 1,
        tabVisible: false,
      });
      expect(body.message).toContain("reload every open Codex Cryptica tab");
    });

    it("returns wrong_vault_active immediately with zero pushes", async () => {
      const h = await setup();
      const page = {
        readyState: 1,
        close: vi.fn(),
        send(data) {
          const { id, type } = JSON.parse(data);
          if (type !== "read") return;
          h.relay.webSocketMessage(
            page,
            JSON.stringify({
              id,
              text: JSON.stringify({
                wrongVaultActive: true,
                outboundImageConsented: true,
              }),
            }),
          );
        },
      };
      h.relay.ctx.getWebSockets().push(page);
      const answer = ask(h);
      await tick(10);
      const response = await answer;
      expect(response.status).toBe(503);
      const body = await response.json();
      expect(body.errorCode).toBe("tab_offline");
      expect(body.reason).toBe("wrong_vault_active");
      expect(body.diagnostics.hadSocket).toBe(true);
      expect(h.pushes).toHaveLength(0);
    });

    it.each(["url", "resource"])(
      "reports operation_timeout for %s export when upload stalls for 15s and leaves zero staged bytes",
      async (mode) => {
        const h = await setup();
        let dispatched = false;
        const page = {
          readyState: 1,
          close: vi.fn(),
          send(data) {
            const { id, type, name } = JSON.parse(data);
            if (type !== "read") return;
            if (name === "awake") {
              h.relay.webSocketMessage(
                page,
                JSON.stringify({
                  id,
                  text: JSON.stringify({
                    tabLive: true,
                    tabVisible: false,
                    outboundImageConsented: true,
                  }),
                }),
              );
            } else if (name === "stage_entity_image_export") {
              dispatched = true;
            }
          },
        };
        h.relay.ctx.getWebSockets().push(page);
        const answer = h.relay.outboundExport({
          client: "c1",
          session: "11111111-2222-3333-4444-555555555555",
          command: {
            name: "export_entity_image",
            value: JSON.stringify({ entityId: "e1", imageId: "i1", mode }),
          },
        });
        await vi.waitFor(() => expect(dispatched).toBe(true));
        await tick(15_000);
        const response = await answer;
        expect(response.status).toBe(503);
        const body = await response.json();
        expect(body.errorCode).toBe("tab_offline");
        expect(body.reason).toBe("operation_timeout");
        expect(body.diagnostics.hadSocket).toBe(true);
        expect(body.blob).toBeUndefined();
        expect(body.downloadUrl).toBeUndefined();
        expect(h.relay.outbound.pendingExportUploads.size).toBe(0);
        expect(h.relay.stagedExports.size).toBe(0);
        expect(h.relay.stagedExportBytes).toBe(0);
      },
    );

    it("shares diagnostics and reason propagation for get_map_preview", async () => {
      const h = await setup();
      addApp(h, { visible: false });
      const answer = h.relay.outboundPreview({
        client: "c1",
        command: {
          name: "get_map_preview",
          value: JSON.stringify({ mapId: "m1" }),
        },
      });
      await tick(25_000);
      const response = await answer;
      expect(response.status).toBe(503);
      const body = await response.json();
      expect(body.errorCode).toBe("tab_offline");
      expect(body.reason).toBe("legacy_background_tab");
      expect(body.diagnostics).toMatchObject({
        hadSocket: true,
        socketCount: 1,
        tabVisible: false,
      });
    });
  });
});
