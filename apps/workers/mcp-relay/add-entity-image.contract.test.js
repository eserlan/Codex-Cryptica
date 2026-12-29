import { afterEach, describe, expect, it, vi } from "vitest";
import {
  computeImageRevision,
  isPlayerSafeEntity,
  normalizeEntityImagesForWrite,
} from "schema";
// Test only: exercises the real app bridge engine against the Worker handler & Relay.
// fallow-ignore-next-line boundary-violation
import * as engine from "chat-bridge-engine";
import { apiHandler } from "./mcp.js";
import {
  createRelayHarness,
  publishingFixture as fixture,
} from "./publishing-vault.harness.js";
import {
  askSession,
  claimSession,
  openSession,
  parseCredential,
  Relay,
} from "./relay.js";

const {
  ChatBridgeConnection,
  InMemoryTransferSessionStore,
  submitTransferBytes,
  toEntityImageDiscoverySource,
} = engine;

function makePng(width = 800, height = 600) {
  const buf = new Uint8Array(64);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(buf.buffer);
  view.setUint32(8, 13, false);
  buf.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return buf;
}

function createContractHarness({ canWrite = true } = {}) {
  const baseHarness = createRelayHarness();
  const vault = baseHarness.createVaultState();
  const relays = new Map();
  const env = {
    SESSIONS: {
      idFromName: (name) => name,
      get: (id) => ({
        fetch: (input, init = {}) => {
          const url = typeof input === "string" ? input : input.url;
          let entry = relays.get(id);
          if (!entry) {
            const stored = new Map();
            const sockets = [];
            const relay = new Relay(
              {
                storage: {
                  get: async (key) => stored.get(key),
                  put: async (key, value) => void stored.set(key, value),
                  deleteAll: async () => stored.clear(),
                  setAlarm: () => {},
                  deleteAlarm: () => {},
                },
                getWebSockets: () => sockets,
                acceptWebSocket: (ws) => sockets.push(ws),
              },
              env,
            );
            entry = { relay, stored, sockets };
            relays.set(id, entry);
          }
          return entry.relay.fetch(
            input instanceof Request ? input : new Request(url, init),
          );
        },
      }),
    },
  };

  const transfers = new InMemoryTransferSessionStore();
  const opfsFiles = new Map();
  const deletedFiles = [];
  let activeVaultId = fixture.vaultId;
  let editingId = null;
  let persistError = null;
  let nextImageNum = 1;

  const source = {
    ...vault.source,
    activeVaultId: () => activeVaultId,
    readEntityImages: async (id) => {
      const entry = vault.entries.get(id);
      return entry
        ? toEntityImageDiscoverySource(
            entry,
            !isPlayerSafeEntity(entry, fixture.defaultVisibility),
          )
        : null;
    },
  };

  const commitEntityImage = {
    prepareEntity: async (entityId, current) => {
      if (!current()) {
        return {
          ok: false,
          outcome: "unavailable",
          message: "Vault share inactive.",
        };
      }
      const entry = vault.entries.get(entityId);
      if (!entry) {
        return { ok: false, outcome: "invalid", message: "Entity not found." };
      }
      if (editingId === entityId) {
        return {
          ok: false,
          outcome: "editing",
          message: "Entity is open for editing.",
        };
      }
      return {
        ok: true,
        snapshot: {
          ...entry,
          images: entry.images
            ? entry.images.map((item) => ({ ...item }))
            : undefined,
          hidden: !isPlayerSafeEntity(entry, fixture.defaultVisibility),
        },
      };
    },
    commitAdd: async (snapshot, command, staged, current) => {
      if (!current()) {
        return {
          outcome: "unavailable",
          code: "persistence_failed",
          message: "Vault share inactive.",
        };
      }
      const imageId = `img_contract_${nextImageNum++}`;
      const imagePath = `images/img_${snapshot.id}_${imageId}.webp`;
      const thumbPath = `images/img_${snapshot.id}_${imageId}_thumb.webp`;
      opfsFiles.set(imagePath, new Uint8Array(staged.bytes));
      opfsFiles.set(thumbPath, new Uint8Array([9, 8, 7]));

      const entry = vault.entries.get(snapshot.id);
      const before = {
        image: entry.image,
        thumbnail: entry.thumbnail,
        imageFocus: entry.imageFocus,
        imageArtDirection: entry.imageArtDirection,
        images: entry.images
          ? entry.images.map((item) => ({ ...item }))
          : undefined,
      };
      try {
        if (persistError === "return_false" || persistError instanceof Error) {
          throw new Error("Simulated updateEntity failure");
        }
        const now = Date.now();
        const baseImages = normalizeEntityImagesForWrite(entry, now);
        const isHidden = !isPlayerSafeEntity(entry, fixture.defaultVisibility);
        const visibility = isHidden
          ? "hidden"
          : (command.visibility ?? fixture.defaultVisibility);
        const storedSha = "d".repeat(64);
        const attachment = {
          id: imageId,
          image: imagePath,
          thumbnail: thumbPath,
          role: command.role,
          ...(command.label !== undefined ? { label: command.label } : {}),
          ...(command.caption !== undefined
            ? { caption: command.caption }
            : {}),
          ...(command.alt !== undefined ? { alt: command.alt } : {}),
          visibility,
          provenance: {
            ...(command.provenance ?? { kind: "unknown" }),
            sourceSha256: staged.asset.sourceSha256,
          },
          mimeType: "image/webp",
          width: staged.asset.width,
          height: staged.asset.height,
          sha256: storedSha,
          createdAt: now,
          updatedAt: now,
        };
        entry.images = [...baseImages, attachment];
        if (command.setAsPrimary === true) {
          entry.image = imagePath;
          entry.thumbnail = thumbPath;
          entry.imageFocus = undefined;
          if (attachment.provenance.kind !== "generated") {
            entry.imageArtDirection = undefined;
          }
        }
        const imageRevision = await computeImageRevision(entry);
        return {
          outcome: "saved",
          entityId: snapshot.id,
          imageId,
          imageRevision,
          isPrimary: command.setAsPrimary === true,
          role: command.role,
          visibility,
          mimeType: "image/webp",
          width: staged.asset.width,
          height: staged.asset.height,
          sourceSha256: staged.asset.sourceSha256,
          sha256: storedSha,
        };
      } catch {
        opfsFiles.delete(imagePath);
        opfsFiles.delete(thumbPath);
        deletedFiles.push(imagePath, thumbPath);
        Object.assign(entry, before);
        return {
          outcome: "unavailable",
          code: "persistence_failed",
          message:
            "Could not save the image attachment to the entry. Newly written files were rolled back; stage a new transfer to retry.",
        };
      }
    },
  };

  const bridge = new ChatBridgeConnection({
    relayUrl: "https://relay.test",
    source,
    transfers,
    commitNote: vault.commitNote,
    commitLabels: vault.commitLabels,
    createRecord: vault.createRecord,
    commitEntityImage,
    fetch: async (url, init) => {
      if (url.endsWith("/pair")) return Response.json(await openSession(env));
      const key = new URLSearchParams(init.body).get("key");
      const cred = parseCredential(key);
      if (cred) {
        await env.SESSIONS.get(cred.session).fetch(
          "https://relay.test/revoke",
          {
            method: "POST",
            body: JSON.stringify({ secret: cred.secret }),
          },
        );
      }
      return new Response(null, { status: 204 });
    },
    createSocket: (_url, [, browserKey]) => {
      const cred = parseCredential(browserKey);
      const serverSocket = {
        readyState: 1,
        send: (data) =>
          queueMicrotask(() => clientSocket.onmessage?.({ data })),
        close: () => {
          serverSocket.readyState = 3;
          queueMicrotask(() => clientSocket.onclose?.());
        },
      };
      const clientSocket = {
        onmessage: null,
        onclose: null,
        send: (data) => {
          if (data === "ping") {
            queueMicrotask(() => clientSocket.onmessage?.({ data: "pong" }));
            return;
          }
          relays.get(cred.session)?.relay.webSocketMessage(serverSocket, data);
        },
        close: () => {
          serverSocket.readyState = 3;
          relays.get(cred.session)?.relay.webSocketClose(serverSocket);
        },
      };
      queueMicrotask(async () => {
        const entry = relays.get(cred.session);
        const live = await entry?.relay.live();
        if (live) entry.relay.adopt(serverSocket, live);
      });
      return clientSocket;
    },
  });

  const rpc = async (method, params, ctx) => {
    const request = new Request("https://relay.test/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    return (await apiHandler.fetch(request, env, ctx)).json();
  };

  const callTool = async (name, args, ctx) => {
    const reply = await rpc("tools/call", { name, arguments: args }, ctx);
    if (reply.error) return { rpcError: reply.error };
    const text = reply.result.content[0].text;
    let body = text;
    try {
      body = JSON.parse(text);
    } catch {
      // Plain error string
    }
    return { isError: Boolean(reply.result.isError), body, rawText: text };
  };

  async function pair() {
    await bridge.start(async () => ({ secret: "secret" }));
    await new Promise((r) => setTimeout(r, 0));
    const session = await claimSession(env, bridge.state.pairingCode, {
      id: "client-1",
      name: "ChatGPT",
      canWrite,
    });
    await new Promise((r) => setTimeout(r, 0));
    return session;
  }

  async function cleanup() {
    bridge.disconnect();
    for (const { relay } of relays.values()) {
      await relay.end("Revoked");
    }
    relays.clear();
  }

  return {
    env,
    relays,
    vault,
    transfers,
    opfsFiles,
    deletedFiles,
    bridge,
    pair,
    rpc,
    callTool,
    cleanup,
    setEditingId: (id) => (editingId = id),
    setPersistError: (err) => (persistError = err),
    setActiveVaultId: (v) => (activeVaultId = v),
  };
}

describe("add_entity_image cross-layer contract (#6594)", () => {
  const cleanups = [];

  afterEach(async () => {
    vi.useRealTimers();
    while (cleanups.length > 0) {
      await cleanups.pop()();
    }
  });

  it("attaches staged PNG end-to-end, reads back via list_entity_images, and enforces idempotency & guards", async () => {
    const h = createContractHarness({ canWrite: true });
    cleanups.push(h.cleanup);
    const session = await h.pair();
    const ctx = {
      auth: { scope: ["vault:read", "vault:write"] },
      props: { session, client: "client-1", canWrite: true },
    };

    const copper = h.vault.entries.get("the-crooked-copper");
    copper.image = "images/copper_cover.webp";
    copper.thumbnail = "images/copper_cover_thumb.webp";
    const initialContent = copper.content;

    const initialList = await h.callTool(
      "list_entity_images",
      { id: "the-crooked-copper" },
      ctx,
    );
    expect(initialList.isError).toBe(false);
    const initialRevision = initialList.body.imageRevision;

    // 1. Stage PNG via request_image_transfer -> submitTransferBytes -> get_image_transfer_status
    const transferReq = await h.callTool(
      "request_image_transfer",
      {
        requestId: "req-xfer-1",
        entityId: "the-crooked-copper",
        intent: "add",
        roleHint: "floorplan",
      },
      ctx,
    );
    expect(transferReq.isError).toBe(false);
    const transferId = transferReq.body.transferId;

    const staged = await submitTransferBytes(
      h.transfers,
      transferId,
      makePng(1200, 900),
    );
    expect(staged.ok).toBe(true);

    const statusRes = await h.callTool(
      "get_image_transfer_status",
      { transferId },
      ctx,
    );
    expect(statusRes.isError).toBe(false);
    expect(statusRes.body.transferState).toBe("ready");

    // 2. Stale expectedImageRevision -> conflict, zero OPFS writes, transfer remains ready
    const staleRes = await h.callTool(
      "add_entity_image",
      {
        entityId: "the-crooked-copper",
        transferId,
        expectedImageRevision: "0".repeat(64),
        requestId: "req-add-stale",
        role: "floorplan",
      },
      ctx,
    );
    expect(staleRes.isError).toBe(true);
    expect(staleRes.body.outcome).toBe("conflict");
    expect(h.opfsFiles.size).toBe(0);
    expect(
      (await h.callTool("get_image_transfer_status", { transferId }, ctx)).body
        .transferState,
    ).toBe("ready");

    // 3. Wrong vault / session mismatch -> unavailable + scope_mismatch, transfer untouched
    const otherTransfer = h.transfers.create(
      {
        sessionKey: "other-session",
        vaultId: "other-vault",
        entityId: "the-crooked-copper",
        intent: "add",
      },
      Date.now(),
    );
    await submitTransferBytes(h.transfers, otherTransfer.transferId, makePng());
    const wrongScopeRes = await h.callTool(
      "add_entity_image",
      {
        entityId: "the-crooked-copper",
        transferId: otherTransfer.transferId,
        expectedImageRevision: initialRevision,
        requestId: "req-wrong-scope",
        role: "floorplan",
      },
      ctx,
    );
    expect(wrongScopeRes.isError).toBe(true);
    expect(wrongScopeRes.body).toMatchObject({
      outcome: "unavailable",
      code: "scope_mismatch",
    });
    expect(h.transfers.get(otherTransfer.transferId, Date.now())?.state).toBe(
      "ready",
    );

    // 4. Happy path attach (non-primary)
    const addArgs = {
      entityId: "the-crooked-copper",
      transferId,
      expectedImageRevision: initialRevision,
      requestId: "req-add-1",
      role: "floorplan",
      label: "Taproom Plan",
      caption: "Secret cellar stairs behind the kegs.",
      alt: "Floorplan of the Crooked Copper taproom",
      setAsPrimary: false,
      provenance: {
        kind: "external",
        sourceUrl: "https://example.org/maps/copper.png",
        creator: "Mapmaker",
      },
    };
    const savedRes = await h.callTool("add_entity_image", addArgs, ctx);
    expect(savedRes.isError).toBe(false);
    expect(savedRes.body).toMatchObject({
      outcome: "saved",
      entityId: "the-crooked-copper",
      isPrimary: false,
      role: "floorplan",
      visibility: fixture.defaultVisibility,
      mimeType: "image/webp",
      width: 1200,
      height: 900,
      sourceSha256: staged.record.asset.sourceSha256,
      sha256: "d".repeat(64),
    });
    expect(Object.hasOwn(savedRes.body, "content")).toBe(false);
    expect(savedRes.rawText).not.toContain("images/img_");
    expect(savedRes.body.imageRevision).not.toBe(initialRevision);

    // Transfer is consumed & purged
    expect(h.transfers.get(transferId, Date.now())?.state).toBe("consumed");
    expect(h.transfers.get(transferId, Date.now())?.hasStagedBytes).toBe(false);

    // Legacy primary & prose stayed untouched
    expect(copper.image).toBe("images/copper_cover.webp");
    expect(copper.content).toBe(initialContent);

    // 5. list_entity_images read-back confirms new imageId & imageRevision
    const afterList = await h.callTool(
      "list_entity_images",
      { id: "the-crooked-copper" },
      ctx,
    );
    expect(afterList.isError).toBe(false);
    expect(afterList.body.imageRevision).toBe(savedRes.body.imageRevision);
    expect(afterList.body.images.map((i) => i.id)).toEqual([
      "legacy-primary",
      savedRes.body.imageId,
    ]);
    expect(afterList.body.images[1]).toMatchObject({
      id: savedRes.body.imageId,
      role: "floorplan",
      label: "Taproom Plan",
      isPrimary: false,
      provenance: {
        kind: "external",
        sourceUrl: "https://example.org/maps/copper.png",
        creator: "Mapmaker",
        sourceSha256: staged.record.asset.sourceSha256,
      },
    });

    // 6. Idempotent replay (same requestId + payload) & conflict on changed payload
    const replayRes = await h.callTool("add_entity_image", addArgs, ctx);
    expect(replayRes).toEqual(savedRes);
    expect(copper.images).toHaveLength(2);

    const conflictReplay = await h.callTool(
      "add_entity_image",
      { ...addArgs, role: "interior" },
      ctx,
    );
    expect(conflictReplay.isError).toBe(true);
    expect(conflictReplay.body.outcome).toBe("conflict");
  });

  it("enforces read-only grant denial and rollback on updateEntity failure", async () => {
    // Read-only grant denial
    const roHarness = createContractHarness({ canWrite: false });
    cleanups.push(roHarness.cleanup);
    const roSession = await roHarness.pair();
    const roCtx = {
      auth: { scope: ["vault:read"] },
      props: { session: roSession, client: "client-1", canWrite: false },
    };
    const roTools = (await roHarness.rpc("tools/list", {}, roCtx)).result.tools;
    expect(roTools.map((t) => t.name)).not.toContain("add_entity_image");
    const roCall = await roHarness.callTool(
      "add_entity_image",
      {
        entityId: "the-crooked-copper",
        transferId: "tr_1",
        expectedImageRevision: "a".repeat(64),
        requestId: "ro-1",
        role: "other",
      },
      roCtx,
    );
    expect(roCall.rpcError).toEqual({ code: -32602, message: "Unknown tool" });
    const relayRes = await roHarness.env.SESSIONS.get(roSession).fetch(
      "https://relay.test/read",
      {
        method: "POST",
        body: JSON.stringify({
          client: "client-1",
          command: { name: "add_entity_image", value: "{}" },
        }),
      },
    );
    expect(relayRes.status).toBe(403);

    // Rollback on persistence failure
    const rwHarness = createContractHarness({ canWrite: true });
    cleanups.push(rwHarness.cleanup);
    const rwSession = await rwHarness.pair();
    const rwCtx = {
      auth: { scope: ["vault:read", "vault:write"] },
      props: { session: rwSession, client: "client-1", canWrite: true },
    };
    const initialList = await rwHarness.callTool(
      "list_entity_images",
      { id: "the-crooked-copper" },
      rwCtx,
    );
    const transferReq = await rwHarness.callTool(
      "request_image_transfer",
      {
        requestId: "req-rb-xfer",
        entityId: "the-crooked-copper",
        intent: "add",
      },
      rwCtx,
    );
    await submitTransferBytes(
      rwHarness.transfers,
      transferReq.body.transferId,
      makePng(),
    );

    const copperBefore = JSON.stringify(
      rwHarness.vault.entries.get("the-crooked-copper"),
    );
    rwHarness.setPersistError("return_false");

    const failedRes = await rwHarness.callTool(
      "add_entity_image",
      {
        entityId: "the-crooked-copper",
        transferId: transferReq.body.transferId,
        expectedImageRevision: initialList.body.imageRevision,
        requestId: "req-rb-1",
        role: "exterior",
        setAsPrimary: true,
      },
      rwCtx,
    );
    expect(failedRes.isError).toBe(true);
    expect(failedRes.body).toMatchObject({
      outcome: "unavailable",
      code: "persistence_failed",
    });
    expect(rwHarness.opfsFiles.size).toBe(0);
    expect(rwHarness.deletedFiles).toHaveLength(2);
    expect(
      JSON.stringify(rwHarness.vault.entries.get("the-crooked-copper")),
    ).toBe(copperBefore);
  });

  it("withholds add_entity_image from SW changes queue and returns tab_offline (503) when foreground is asleep", async () => {
    vi.useFakeTimers();
    const h = createContractHarness({ canWrite: true });
    cleanups.push(h.cleanup);

    const opened = await openSession(h.env);
    const session = await claimSession(h.env, opened.pairingCode, {
      id: "client-1",
      name: "ChatGPT",
      canWrite: true,
    });
    const cred = parseCredential(opened.browserKey);
    const ctx = {
      auth: { scope: ["vault:read", "vault:write"] },
      props: { session, client: "client-1", canWrite: true },
    };

    const record = h.transfers.create(
      {
        sessionKey: opened.browserKey,
        vaultId: fixture.vaultId,
        entityId: "the-crooked-copper",
        intent: "add",
      },
      Date.now(),
    );
    await submitTransferBytes(h.transfers, record.transferId, makePng());

    const pending = h.callTool(
      "add_entity_image",
      {
        entityId: "the-crooked-copper",
        transferId: record.transferId,
        expectedImageRevision: "a".repeat(64),
        requestId: "req-offline-1",
        role: "portrait",
      },
      ctx,
    );

    // Let Relay mark the waiting foreground write as asleep (ws ? GRACE_MS : 0).
    await vi.advanceTimersByTimeAsync(1);

    // Service worker polls /take with changes: "true": add_entity_image must NOT enter `changes`.
    const takeRes = await (
      await askSession(h.env, cred, "/take", {
        changes: "true",
        asksAgain: "true",
      })
    ).json();
    expect(takeRes).toMatchObject({
      reads: [],
      writes: 1,
      changes: [],
    });

    // Advance past HOLD_MS (25_000 ms): resolves to 503 -> tab_offline, never 504.
    await vi.advanceTimersByTimeAsync(25_000);
    const offlineRes = await pending;
    expect(offlineRes.isError).toBe(true);
    expect(offlineRes.body).toMatchObject({
      outcome: "unavailable",
      code: "tab_offline",
    });
    expect(h.transfers.get(record.transferId, Date.now())?.state).toBe("ready");
  });
});
