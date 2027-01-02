import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Relay } from "./relay.js";
import * as background from "./relay-background.js";
import * as buffer from "./relay-direct-buffer.js";
import * as direct from "./relay-direct-transfer.js";
import * as foreground from "./relay-foreground.js";
import * as exports from "./relay-outbound-export.js";
import * as page from "./relay-outbound-page.js";
import * as requests from "./relay-requests.js";
import * as router from "./relay-router.js";
import * as session from "./relay-session.js";
import * as sockets from "./relay-sockets.js";
import * as vaults from "./relay-vault-selection.js";
import { newExportId, newSecret, sha256Bytes } from "./outbound-export.js";
import { PAUSED } from "./paused.js";

function setup() {
  const stored = new Map();
  const connections = [];
  const ctx = {
    storage: {
      get: async (key) => stored.get(key),
      put: async (key, value) => void stored.set(key, value),
      setAlarm: vi.fn(),
      deleteAlarm: vi.fn(),
      deleteAll: async () => stored.clear(),
    },
    getWebSockets: () => connections,
    acceptWebSocket: (ws) => connections.push(ws),
  };
  return { relay: new Relay(ctx), stored, connections };
}
const client = { id: "client", canWrite: true };
async function pair(relay) {
  await session.open(relay, { browser: "browser", code: "code" });
  await session.claim(relay, { secret: "code", client });
}

describe("extracted relay operations", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  describe("session lifecycle", () => {
    it("uses a pairing code once and keeps expiry in storage", async () => {
      const { relay, stored } = setup();
      await pair(relay);
      expect((await session.live(relay)).client).toEqual(client);
      expect(stored.get("session").code).toBeNull();
      expect(
        (await session.claim(relay, { secret: "code", client })).status,
      ).toBe(403);
    });
    it("expires sessions without requiring the alarm to run", async () => {
      const { relay, stored } = setup();
      await pair(relay);
      vi.setSystemTime(stored.get("session").until);
      expect(await session.live(relay)).toBeNull();
    });
  });

  describe("router", () => {
    it("routes transfer credentials without parsing a JSON body", async () => {
      const pullTransfer = vi.fn(() => new Response("bytes"));
      const result = router.fetchHttpBinaryRoute(
        { pullTransfer },
        new Request("https://relay/transfer/tr_id", {
          headers: {
            "X-Browser-Secret": "secret",
            "X-Relay-Transfer-Token": "token",
          },
        }),
        "/transfer/tr_id",
      );
      expect(await result.text()).toBe("bytes");
      expect(pullTransfer).toHaveBeenCalledWith("tr_id", "secret", "token");
    });
    it("retains the read fallback for unrecognised JSON routes", async () => {
      const read = vi.fn(() => new Response(null, { status: 403 }));
      expect(
        (
          await router.dispatchJsonRoute({ read }, "/unknown", {
            client: "other",
          })
        ).status,
      ).toBe(403);
      expect(read).toHaveBeenCalledWith({ client: "other" });
    });
  });

  describe("vault selection", () => {
    it("loads legacy selection and serializes subsequent changes", async () => {
      const { relay, stored } = setup();
      stored.set("activeVaultId", "legacy");
      expect(await vaults.ensureSelectionLoaded(relay)).toEqual({
        selectedVaultId: "legacy",
        selectionVersion: 0,
      });
      await Promise.all([
        vaults.setActiveVaultId(relay, "first"),
        vaults.setActiveVaultId(relay, "second"),
      ]);
      expect(stored.get("selection")).toEqual({
        selectedVaultId: "second",
        selectionVersion: 2,
      });
    });
    it("continues serialized operations after an earlier failure", async () => {
      const { relay } = setup();
      await expect(
        vaults.runSelectionSerialized(relay, () =>
          Promise.reject(new Error("failed")),
        ),
      ).rejects.toThrow("failed");
      expect(await vaults.runSelectionSerialized(relay, () => "next")).toBe(
        "next",
      );
    });
  });

  describe("background delivery", () => {
    it("accepts an asleep read and validates the reply size", async () => {
      const { relay } = setup();
      await pair(relay);
      const done = vi.fn();
      relay.pending.set("id", {
        asleep: true,
        client: client.id,
        command: { name: "get_entity" },
        done,
      });
      expect(
        (
          await background.accept(relay, await relay.live(), {
            id: "id",
            text: "x".repeat(65537),
          })
        ).status,
      ).toBe(400);
      expect(done).not.toHaveBeenCalled();
      expect(
        (
          await background.accept(relay, await relay.live(), {
            id: "id",
            text: "reply",
          })
        ).status,
      ).toBe(204);
      expect(done).toHaveBeenCalledWith(200, "reply");
    });
    it("does not accept foreground writes from the background worker", async () => {
      const { relay } = setup();
      const done = vi.fn();
      relay.pending.set("id", {
        asleep: true,
        command: { name: "add_entity_image" },
        done,
      });
      expect(
        (await background.accept(relay, {}, { id: "id", text: "reply" }))
          .status,
      ).toBe(404);
      expect(done).not.toHaveBeenCalled();
    });
  });

  describe("request delivery", () => {
    it("delivers a live read and clears its pending timers", async () => {
      const { relay, connections } = setup();
      await pair(relay);
      const ws = {
        readyState: 1,
        send(data) {
          const message = JSON.parse(data);
          relay.webSocketMessage(
            ws,
            JSON.stringify({ id: message.id, text: "reply" }),
          );
        },
      };
      connections.push(ws);
      const response = await requests.read(relay, {
        client: client.id,
        command: { name: "get_entity", value: "x" },
      });
      expect(await response.text()).toBe("reply");
      expect(relay.pending.size).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    });
    it("uses an uncertain-write status only for writes that may have run", () => {
      const done = vi.fn();
      requests.fail({}, { sent: true, done }, 503);
      expect(done).toHaveBeenLastCalledWith(504);
      requests.fail({}, { sent: true, isDirectTransfer: true, done }, 503);
      expect(done).toHaveBeenLastCalledWith(503);
    });
  });

  describe("socket ownership", () => {
    it("accepts pending replies only from their owning socket", () => {
      const handlePendingReply = vi.fn();
      const ws = {};
      const item = { ws };
      const relay = { pending: new Map([["id", item]]), handlePendingReply };
      sockets.webSocketMessage(
        relay,
        {},
        JSON.stringify({ id: "id", text: "wrong owner" }),
      );
      sockets.webSocketMessage(relay, ws, "{");
      expect(handlePendingReply).not.toHaveBeenCalled();
      sockets.webSocketMessage(
        relay,
        ws,
        JSON.stringify({ id: "id", text: "reply" }),
      );
      expect(handlePendingReply).toHaveBeenCalledWith(item, {
        id: "id",
        text: "reply",
      });
    });
    it("fails sent work on release while retaining unsent writes", () => {
      const { relay } = setup();
      const ws = {};
      const sent = { ws, sent: true, done: vi.fn() };
      const waiting = { ws, sent: false, done: vi.fn() };
      relay.pending.set("sent", sent);
      relay.pending.set("waiting", waiting);
      sockets.release(relay, ws);
      expect(sent.done).toHaveBeenCalledWith(504);
      expect(waiting.ws).toBeNull();
      expect(waiting.done).not.toHaveBeenCalled();
    });
    it("does not purge a newer live socket's exports or bump revocationEpoch when an older replaced socket closes", async () => {
      const { relay, connections } = setup();
      await pair(relay);
      const liveSession = await relay.live();
      const oldWs = { readyState: 1, send: vi.fn(), close: vi.fn() };
      const newWs = { readyState: 1, send: vi.fn(), close: vi.fn() };
      sockets.adopt(relay, oldWs, liveSession, {
        protocolVersion: 2,
        capabilities: ["tab_live_media"],
      });
      sockets.adopt(relay, newWs, liveSession, {
        protocolVersion: 2,
        capabilities: ["tab_live_media"],
      });
      oldWs.readyState = 3;

      relay.outbound.reservePendingUpload({
        exportId: "ex_old_pending",
        uploadTokenHash: new Uint8Array([1]),
        downloadTokenHash: new Uint8Array([2]),
        mode: "url",
        ws: oldWs,
      });
      relay.outbound.reservePendingUpload({
        exportId: "ex_new_pending",
        uploadTokenHash: new Uint8Array([3]),
        downloadTokenHash: new Uint8Array([4]),
        mode: "url",
        ws: newWs,
      });
      const newBytes = new Uint8Array([9, 8, 7]);
      relay.outbound.stagedExports.set("ex_new_staged", {
        bytes: newBytes,
        byteLength: 3,
        ownerWs: newWs,
        timer: setTimeout(() => {}, 60_000),
      });
      relay.outbound.stagedExportBytes = 3;

      const epochBefore = relay.outbound.revocationEpoch;
      sockets.release(relay, oldWs);

      expect(relay.outbound.revocationEpoch).toBe(epochBefore);
      expect(relay.outbound.pendingExportUploads.has("ex_old_pending")).toBe(
        false,
      );
      expect(relay.outbound.pendingExportUploads.has("ex_new_pending")).toBe(
        true,
      );
      expect(relay.outbound.stagedExports.has("ex_new_staged")).toBe(true);
      expect([...newBytes]).toEqual([9, 8, 7]);

      // When the active (sole remaining live) socket closes, its exports purge and epoch bumps.
      connections.splice(connections.indexOf(oldWs), 1);
      sockets.release(relay, newWs);
      expect(relay.outbound.revocationEpoch).toBe(epochBefore + 1);
      expect(relay.outbound.pendingExportUploads.size).toBe(0);
      expect(relay.outbound.stagedExports.size).toBe(0);
      expect([...newBytes]).toEqual([0, 0, 0]);
    });
    it("prefers the newest open tab_live_media socket and falls back to the newest open legacy socket", async () => {
      const { relay, connections } = setup();
      await pair(relay);
      const liveSession = await relay.live();
      const legacy1 = { readyState: 1, send: vi.fn(), close: vi.fn() };
      const legacy2 = { readyState: 1, send: vi.fn(), close: vi.fn() };
      sockets.adopt(relay, legacy1, liveSession, { protocolVersion: 0 });
      // Simulate legacy1 still present in list while legacy2 connects.
      connections.push(legacy1);
      legacy1.readyState = 1;
      sockets.adopt(relay, legacy2, liveSession, { protocolVersion: 0 });
      connections.push(legacy1);
      legacy1.readyState = 1;
      expect(sockets.socket(relay, "outbound_image")).toBe(legacy2);

      const mediaWs = { readyState: 1, send: vi.fn(), close: vi.fn() };
      sockets.adopt(relay, mediaWs, liveSession, {
        protocolVersion: 2,
        capabilities: ["tab_live_media"],
      });
      connections.push(legacy2);
      legacy2.readyState = 1;
      expect(sockets.socket(relay, "outbound_image")).toBe(mediaWs);
      expect(sockets.socket(relay)).toBe(mediaWs);
    });
  });

  describe("direct buffers", () => {
    it("stages bytes in memory and clears their timer on purge", async () => {
      const { relay } = setup();
      const bytes = new Uint8Array([1, 2, 3]);
      const staged = await buffer.stageAndDispatchDirectTransfer(
        relay,
        { ws: {}, command: {}, fetched: { bytes, mimeType: "image/png" } },
        vi.fn(),
      );
      expect(staged.ok).toBe(true);
      expect(relay.stagedTransferBytes).toBe(3);
      expect(buffer.purgeTransfer(relay, staged.transferId)).toBe(true);
      expect(relay.stagedTransferBytes).toBe(0);
      expect(buffer.purgeTransfer(relay, staged.transferId)).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    });
    it("does not stage bytes after cancellation", async () => {
      const { relay } = setup();
      const controller = new AbortController();
      controller.abort("gone");
      const result = await buffer.stageAndDispatchDirectTransfer(
        relay,
        { signal: controller.signal, fetched: { bytes: new Uint8Array(1) } },
        vi.fn(),
      );
      expect(result.status).toBe(410);
      expect(relay.stagedTransfers.size).toBe(0);
    });
  });

  describe("foreground operations", () => {
    it("requires affirmative consent and removes completed probes", async () => {
      const { relay } = setup();
      const ws = {
        send(data) {
          const message = JSON.parse(data);
          relay.webSocketMessage(
            ws,
            JSON.stringify({
              id: message.id,
              text: JSON.stringify({
                visible: true,
                directTransferConsented: true,
              }),
            }),
          );
        },
      };
      expect((await foreground.probeSocket(relay, ws, client.id)).ok).toBe(
        true,
      );
      expect(relay.pending.size).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    });
    it("ends probes with distinct reasons for send failure, closed socket, and timeout", async () => {
      const { relay } = setup();
      const sendFailed = await foreground.probeSocket(
        relay,
        {
          send() {
            throw new Error("closed");
          },
        },
        client.id,
      );
      expect(sendFailed.status).toBe(503);
      expect(sendFailed.reason).toBe("probe_send_failed");
      expect(relay.pending.size).toBe(0);

      const closedWs = await foreground.probeSocket(
        relay,
        { readyState: 3, send: vi.fn() },
        client.id,
      );
      expect(closedWs.status).toBe(503);
      expect(closedWs.reason).toBe("probe_socket_closed");

      const slowWs = { readyState: 1, send: vi.fn() };
      const probePromise = foreground.probeSocket(
        relay,
        slowWs,
        client.id,
        undefined,
        undefined,
        "isOutboundProbe",
        { timeoutMs: 400, envelope: { contractVersion: 2, vaultId: "v-1" } },
      );
      expect(JSON.parse(slowWs.send.mock.calls[0][0]).envelope).toEqual({
        contractVersion: 2,
        vaultId: "v-1",
      });
      await vi.advanceTimersByTimeAsync(400);
      const timedOut = await probePromise;
      expect(timedOut.status).toBe(503);
      expect(timedOut.reason).toBe("probe_timeout");
      expect(relay.pending.size).toBe(0);

      const midCloseWs = { readyState: 1, send: vi.fn() };
      const midClosePromise = foreground.probeSocket(
        relay,
        midCloseWs,
        client.id,
        undefined,
        undefined,
        "isOutboundProbe",
      );
      sockets.release(relay, midCloseWs);
      const midClosed = await midClosePromise;
      expect(midClosed.status).toBe(503);
      expect(midClosed.reason).toBe("probe_socket_closed");
    });
  });

  describe("outbound page readiness", () => {
    it("returns the browser reply and records its size", async () => {
      const telemetry = vi.fn();
      const text = JSON.stringify({ status: "ok", byteLength: 17 });
      const response = page.finishOutboundOutcome(
        {},
        { status: 200, text },
        telemetry,
        "resource",
      );
      expect(await response.text()).toBe(text);
      expect(telemetry).toHaveBeenCalledWith(200, true, 17, "resource");
    });
    it("keeps paused vault details and maps browser failures", async () => {
      const paused = page.finishOutboundOutcome(
        {},
        { status: PAUSED },
        vi.fn(),
        "url",
        { contractVersion: 2, vaultId: "vault" },
      );
      expect((await paused.json()).vaultId).toBe("vault");
      expect(
        page.finishOutboundOutcome(
          {},
          { status: 200, text: JSON.stringify({ errorCode: "too_large" }) },
          vi.fn(),
        ).status,
      ).toBe(422);
      expect(
        page.finishOutboundOutcome({}, { status: 200, text: "{" }, vi.fn())
          .status,
      ).toBe(503);
    });
    it("labels 15s upload/operation timeouts with operation_timeout and hadSocket: true", async () => {
      const { relay, connections } = setup();
      connections.push({ readyState: 1 });
      const telemetry = vi.fn();
      const res = page.finishOutboundOutcome(
        relay,
        { status: 503, text: null, reason: "operation_timeout" },
        telemetry,
        "url",
        null,
        { startedAt: Date.now() - 15_000 },
      );
      expect(res.status).toBe(503);
      const body = await res.json();
      expect(body.reason).toBe("operation_timeout");
      expect(body.diagnostics.hadSocket).toBe(true);
      expect(body.diagnostics.waitedMs).toBe(15_000);
      expect(body.message).not.toContain("was not open");
      expect(telemetry).toHaveBeenCalledWith(
        503,
        true,
        0,
        "url",
        "operation_timeout",
      );
    });
  });

  describe("outbound export finalization", () => {
    it("embeds a staged resource and zeros its bytes after use", async () => {
      const { relay } = setup();
      const bytes = new Uint8Array([1, 2, 3]);
      vi.spyOn(relay.outbound, "takeStagedExport").mockReturnValue({
        bytes,
        byteLength: 3,
        sha256: "hash",
        mimeType: "image/png",
      });
      const response = exports.finalizeResourceExport(
        relay,
        "id",
        { entityId: "entity", imageId: "image" },
        { width: 1, height: 1 },
        { logTelemetry: vi.fn(), failJson: vi.fn() },
      );
      expect((await response.json()).blob).toBe("AQID");
      expect([...bytes]).toEqual([0, 0, 0]);
    });
    it("wipes bytes, invokes cancel, and keeps capacity bounded until in-flight cleanup settles", async () => {
      const { relay } = setup();
      const oldWs = { readyState: 1 };
      const newWs = { readyState: 1 };
      const cancelSpy = vi.fn();
      const entry = { ownerWs: oldWs, invalidated: false, cancel: cancelSpy };
      relay.outbound.inFlightUploads.set("ex_stale", entry);
      relay.outbound.inFlightUploads.set("ex_active", {
        ownerWs: newWs,
        invalidated: false,
        cancel: null,
      });
      expect(relay.outbound.hasCapacity()).toBe(false);

      // Purging oldWs invalidates and cancels oldWs's upload, keeping it counted until cleanup settles.
      relay.outbound.purgeForSocket(oldWs, true);
      expect(entry.invalidated).toBe(true);
      expect(cancelSpy).toHaveBeenCalledTimes(1);
      expect(relay.outbound.inFlightUploads.has("ex_stale")).toBe(true);
      expect(relay.outbound.inFlightUploads.has("ex_active")).toBe(true);
      expect(relay.outbound.hasCapacity()).toBe(false);

      const bytes = new Uint8Array([9, 8, 7, 6]);
      const res = await relay.outbound.stageValidatedUpload(
        "ex_stale",
        {
          mode: "url",
          downloadTokenHash: new Uint8Array([1]),
          ownerWs: oldWs,
        },
        { bytes, mimeType: "image/png", sha256: "hash" },
        relay.outbound.revocationEpoch,
        {
          liveSession: async () => ({ id: "s1" }),
          hasSocket: () => true,
          inFlightEntry: entry,
        },
      );
      expect(res.status).toBe(503);
      expect([...bytes]).toEqual([0, 0, 0, 0]);
      expect(relay.outbound.stagedExports.size).toBe(0);
      expect(relay.outbound.stagedExportBytes).toBe(0);

      // Once cleanup settles and deletes the entry, capacity is freed.
      relay.outbound.inFlightUploads.delete("ex_stale");
      expect(relay.outbound.hasCapacity()).toBe(true);
    });
    it("wipes assembled bytes synchronously on purge during gated liveSession and post-read revalidateScope", async () => {
      const { relay } = setup();
      const ws = { readyState: 1 };
      const browserSecret = "b-secret";
      const browserHash = (await sha256Bytes(browserSecret)).join(",");
      const png = new Uint8Array(24);
      png.set([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48,
        0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1,
      ]);
      const pngHex = [...(await sha256Bytes(png))]
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");

      const reserve = async (mode, envelope) => {
        const exportId = newExportId("11111111-2222-3333-4444-555555555555");
        const uploadToken = newSecret();
        relay.outbound.reservePendingUpload({
          exportId,
          uploadTokenHash: await sha256Bytes(uploadToken),
          downloadTokenHash: await sha256Bytes(newSecret()),
          mode,
          ws,
          envelope,
        });
        return { exportId, uploadToken };
      };

      // Case 1: purgeForSocket during gated liveSession in stageValidatedUpload
      const c1 = await reserve("url");
      let releaseLive;
      const liveGate = new Promise((resolve) => {
        releaseLive = resolve;
      });
      let signalLiveEntered;
      const liveEntered = new Promise((resolve) => {
        signalLiveEntered = resolve;
      });
      let liveCalls = 0;
      const up1 = relay.outbound.handleUpload(
        new Request(`https://relay/outbound/${c1.exportId}`, {
          method: "POST",
          headers: {
            "X-Browser-Secret": browserSecret,
            "X-Relay-Export-Upload-Token": c1.uploadToken,
            "X-Export-Sha256": pngHex,
          },
          body: png.slice(),
        }),
        c1.exportId,
        {
          liveSession: async () => {
            liveCalls++;
            if (liveCalls === 2) {
              signalLiveEntered();
              await liveGate;
            }
            return { browser: browserHash };
          },
          hasSocket: () => true,
        },
      );
      await liveEntered;
      const bytes1 = relay.outbound.inFlightUploads.get(c1.exportId).bytes;
      expect(bytes1).toEqual(png);
      relay.outbound.purgeForSocket(ws, true);
      expect([...bytes1].every((b) => b === 0)).toBe(true);
      expect(relay.outbound.inFlightUploads.get(c1.exportId).bytes).toBeNull();
      releaseLive();
      expect((await up1).status).toBe(503);
      expect(relay.outbound.stagedExports.size).toBe(0);
      expect(relay.outbound.inFlightUploads.size).toBe(0);

      // Case 2: purgeAll during gated post-read revalidateScope returns 403 without calling liveSession again
      const c2 = await reserve("url", { grantId: "g1", vaultId: "v1" });
      let releaseScope;
      const scopeGate = new Promise((resolve) => {
        releaseScope = resolve;
      });
      let signalScopeEntered;
      const scopeEntered = new Promise((resolve) => {
        signalScopeEntered = resolve;
      });
      let scopeCalls = 0;
      const liveSession2 = vi.fn(async () => ({ browser: browserHash }));
      const up2 = relay.outbound.handleUpload(
        {
          headers: new Headers({
            "X-Browser-Secret": browserSecret,
            "X-Relay-Export-Upload-Token": c2.uploadToken,
            "X-Export-Sha256": pngHex,
          }),
          body: null,
          arrayBuffer: async () => png.slice().buffer,
        },
        c2.exportId,
        {
          liveSession: liveSession2,
          hasSocket: () => true,
          revalidateScope: async () => {
            scopeCalls++;
            if (scopeCalls === 2) {
              signalScopeEntered();
              await scopeGate;
            }
            return { ok: true };
          },
        },
      );
      await scopeEntered;
      const bytes2 = relay.outbound.inFlightUploads.get(c2.exportId).bytes;
      expect(bytes2).toEqual(png);
      relay.outbound.purgeAll();
      expect([...bytes2].every((b) => b === 0)).toBe(true);
      releaseScope();
      const res2 = await up2;
      expect(res2.status).toBe(403);
      expect((await res2.json()).errorCode).toBe("consent_required");
      expect(liveSession2).toHaveBeenCalledTimes(1);
      expect(relay.outbound.inFlightUploads.size).toBe(0);

      // Case 3: oversize !request.body buffer is wiped before returning 422
      const c3 = await reserve("url");
      const oversize = new Uint8Array(10 * 1024 * 1024 + 1);
      oversize[0] = 0x89;
      oversize[oversize.length - 1] = 0x42;
      const res3 = await relay.outbound.handleUpload(
        {
          headers: new Headers({
            "X-Browser-Secret": browserSecret,
            "X-Relay-Export-Upload-Token": c3.uploadToken,
            "X-Export-Sha256": pngHex,
          }),
          body: null,
          arrayBuffer: async () => oversize.buffer,
        },
        c3.exportId,
        {
          liveSession: async () => ({ browser: browserHash }),
          hasSocket: () => true,
        },
      );
      expect(res3.status).toBe(422);
      expect(oversize[0]).toBe(0);
      expect(oversize[oversize.length - 1]).toBe(0);
      expect(relay.outbound.inFlightUploads.size).toBe(0);

      // Case 4: synchronous reader.cancel throw does not block purgeAll from wiping staged exports
      const c4 = await reserve("url");
      let readerStarted;
      const started = new Promise((resolve) => {
        readerStarted = resolve;
      });
      let finishRead;
      const readGate = new Promise((resolve) => {
        finishRead = resolve;
      });
      const stagedBytes = new Uint8Array([1, 2, 3, 4]);
      relay.outbound.stagedExports.set("ex_sibling", {
        bytes: stagedBytes,
        byteLength: 4,
        ownerWs: ws,
        timer: setTimeout(() => {}, 60_000),
      });
      relay.outbound.stagedExportBytes = 4;
      const up4 = relay.outbound.handleUpload(
        {
          headers: new Headers({
            "X-Browser-Secret": browserSecret,
            "X-Relay-Export-Upload-Token": c4.uploadToken,
            "X-Export-Sha256": pngHex,
          }),
          body: {
            getReader: () => ({
              read: () => {
                readerStarted();
                return readGate;
              },
              cancel: () => {
                throw new Error("sync cancel boom");
              },
            }),
          },
        },
        c4.exportId,
        {
          liveSession: async () => ({ browser: browserHash }),
          hasSocket: () => true,
        },
      );
      await started;
      expect(() => relay.outbound.purgeAll()).not.toThrow();
      expect([...stagedBytes]).toEqual([0, 0, 0, 0]);
      expect(relay.outbound.stagedExports.size).toBe(0);
      finishRead({ done: true, value: undefined });
      expect((await up4).status).toBe(503);
      expect(relay.outbound.inFlightUploads.size).toBe(0);
    });
    it("refuses a missing staged export with no_socket when offline and export_purged when a socket is live", () => {
      const { relay, connections } = setup();
      const failJson = vi.fn(() => new Response(null, { status: 503 }));
      expect(
        exports.finalizeResourceExport(
          relay,
          "missing",
          {},
          {},
          { logTelemetry: vi.fn(), failJson },
        ).status,
      ).toBe(503);
      expect(failJson).toHaveBeenCalledWith(
        503,
        "tab_offline",
        expect.any(String),
        false,
        "resource",
        expect.objectContaining({
          reason: "no_socket",
          diagnostics: expect.objectContaining({
            hadSocket: false,
            socketCount: 0,
          }),
        }),
      );

      connections.push({ readyState: 1 });
      failJson.mockClear();
      expect(
        exports.finalizeUrlExport(
          relay,
          "purged",
          "tok",
          {},
          {},
          { logTelemetry: vi.fn(), failJson },
        ).status,
      ).toBe(503);
      expect(failJson).toHaveBeenCalledWith(
        503,
        "tab_offline",
        expect.any(String),
        true,
        "url",
        expect.objectContaining({
          reason: "export_purged",
          diagnostics: expect.objectContaining({
            hadSocket: true,
            socketCount: 1,
          }),
        }),
      );
    });
  });

  describe("direct transfer orchestration", () => {
    it("passes a successful transfer outcome through unchanged", async () => {
      const response = direct.formatDirectOutcome(
        {},
        { status: 200, text: "reply" },
      );
      expect(await response.text()).toBe("reply");
    });
    it("cleans active fetch ownership when a probe fails", async () => {
      const { relay } = setup();
      vi.spyOn(relay, "probeAndFetchDirectImage").mockResolvedValue({
        ok: false,
        status: 410,
        hadPage: true,
      });
      const telemetry = vi.fn();
      const response = await direct.runAuthorizedDirectTransfer(
        relay,
        { initialWs: {}, client: client.id },
        { logTelemetry: telemetry, failJson: vi.fn() },
      );
      expect(response.status).toBe(410);
      expect(relay.activeDirectTransfers.size).toBe(0);
      expect(relay.inFlightDirectFetches).toBe(0);
      expect(telemetry).toHaveBeenCalledWith(410, true);
    });
  });
});

describe.each(["direct", "outbound"])(
  "shared %s foreground operation lifecycle",
  (kind) => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
      vi.clearAllTimers();
      vi.useRealTimers();
    });
    function start(relay, ws) {
      return kind === "direct"
        ? foreground.sendDirectTransfer(
            relay,
            ws,
            client.id,
            "transfer",
            "payload",
          )
        : foreground.sendOutboundOp(
            relay,
            ws,
            client.id,
            { name: "stage_entity_image_export", value: "payload" },
            { exportId: "export" },
          );
    }
    it("cleans up exactly once when the page answers synchronously", async () => {
      const { relay } = setup();
      const directCleanup = vi.spyOn(relay, "purgeTransfer");
      const outboundCleanup = vi.spyOn(relay.outbound, "purgePendingUpload");
      const ws = {
        send(data) {
          const { id } = JSON.parse(data);
          const item = relay.pending.get(id);
          item.done(200, "reply");
          item.done(503);
        },
      };
      expect(await start(relay, ws)).toEqual({ status: 200, text: "reply" });
      expect(relay.pending.size).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
      expect(
        kind === "direct" ? directCleanup : outboundCleanup,
      ).toHaveBeenCalledTimes(1);
    });
    it("cancels a timed-out operation and clears its pending state", async () => {
      const { relay } = setup();
      const ws = { readyState: 1, send: vi.fn() };
      const result = start(relay, ws);
      await vi.runAllTimersAsync();
      expect(await result).toEqual({
        status: 503,
        text: null,
        reason: "operation_timeout",
      });
      expect(relay.pending.size).toBe(0);
      expect(JSON.parse(ws.send.mock.calls[1][0]).type).toBe(
        kind === "direct" ? "cancel_direct_transfer" : "cancel_outbound_export",
      );
      expect(vi.getTimerCount()).toBe(0);
    });
  },
);
