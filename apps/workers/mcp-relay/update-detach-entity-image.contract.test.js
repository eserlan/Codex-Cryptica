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
  const writtenFiles = [];
  const undoActions = [];
  let activeVaultId = fixture.vaultId;
  let editingId = null;
  let persistError = null;
  let replaceSeq = 0;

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

  const cloneEntryImages = (entry) => ({
    image: entry.image,
    thumbnail: entry.thumbnail,
    imageFocus: entry.imageFocus,
    imageArtDirection: entry.imageArtDirection,
    images: entry.images
      ? entry.images.map((item) => ({
          ...item,
          ...(item.provenance ? { provenance: { ...item.provenance } } : {}),
        }))
      : undefined,
  });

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
          ...cloneEntryImages(entry),
          hidden: !isPlayerSafeEntity(entry, fixture.defaultVisibility),
        },
      };
    },
    commitAdd: async () => {
      throw new Error("commitAdd unused in #6596 contract test");
    },
    commitUpdate: async (snapshot, command, staged, current) => {
      if (!current()) {
        return {
          outcome: "unavailable",
          code: "persistence_failed",
          message: "Vault share inactive.",
        };
      }
      const entry = vault.entries.get(snapshot.id);
      const before = cloneEntryImages(entry);
      const newImagePath = staged
        ? `images/img_${snapshot.id}_${command.imageId}_r${++replaceSeq}.webp`
        : null;
      const newThumbPath = staged
        ? `images/img_${snapshot.id}_${command.imageId}_r${replaceSeq}_thumb.webp`
        : null;
      if (staged) {
        opfsFiles.set(newImagePath, new Uint8Array(staged.bytes));
        opfsFiles.set(newThumbPath, new Uint8Array([7, 8, 9]));
        writtenFiles.push(newImagePath, newThumbPath);
      }

      try {
        if (persistError === "return_false" || persistError instanceof Error) {
          throw new Error("Simulated updateEntity failure");
        }
        const now = Date.now();
        const baseImages = normalizeEntityImagesForWrite(entry, now);
        const idx = baseImages.findIndex((i) => i.id === command.imageId);
        if (idx === -1) {
          if (newImagePath) {
            opfsFiles.delete(newImagePath);
            opfsFiles.delete(newThumbPath);
            deletedFiles.push(newImagePath, newThumbPath);
          }
          return {
            outcome: "invalid",
            code: "image_not_found",
            message: "Attachment not found.",
          };
        }
        const prev = baseImages[idx];
        const wasPrimary = Boolean(entry.image && entry.image === prev.image);
        const isPrimary = wasPrimary || command.setAsPrimary === true;
        const isHidden = !isPlayerSafeEntity(entry, fixture.defaultVisibility);
        const visibility =
          command.visibility !== undefined
            ? isHidden
              ? "hidden"
              : command.visibility
            : (prev.visibility ?? "visible");

        let provenance = prev.provenance ? { ...prev.provenance } : undefined;
        let provenanceReset = false;
        if (staged) {
          if (command.provenance && !command.clearProvenance) {
            provenance = {
              ...command.provenance,
              sourceSha256: staged.asset.sourceSha256,
            };
          } else {
            provenance = {
              kind: "unknown",
              sourceSha256: staged.asset.sourceSha256,
            };
            provenanceReset = true;
          }
        } else if (command.clearProvenance) {
          if (prev.provenance) {
            provenance = {
              kind: "unknown",
              ...(prev.provenance.sourceSha256
                ? { sourceSha256: prev.provenance.sourceSha256 }
                : {}),
            };
            provenanceReset = true;
          }
        } else if (command.provenance) {
          provenance = {
            ...command.provenance,
            ...(prev.provenance?.sourceSha256
              ? { sourceSha256: prev.provenance.sourceSha256 }
              : {}),
            ...(command.provenance.kind === prev.provenance?.kind &&
            prev.provenance?.internalNotes
              ? { internalNotes: prev.provenance.internalNotes }
              : {}),
          };
        }

        const storedSha = staged ? "e".repeat(64) : prev.sha256;
        const nextAtt = {
          ...prev,
          image: newImagePath ?? prev.image,
          ...(newThumbPath
            ? { thumbnail: newThumbPath }
            : prev.thumbnail
              ? { thumbnail: prev.thumbnail }
              : {}),
          role: command.role ?? prev.role ?? "other",
          visibility,
          ...(command.label === null
            ? {}
            : command.label !== undefined
              ? { label: command.label }
              : prev.label !== undefined
                ? { label: prev.label }
                : {}),
          ...(command.caption === null
            ? {}
            : command.caption !== undefined
              ? { caption: command.caption }
              : prev.caption !== undefined
                ? { caption: prev.caption }
                : {}),
          ...(command.alt === null
            ? {}
            : command.alt !== undefined
              ? { alt: command.alt }
              : prev.alt !== undefined
                ? { alt: prev.alt }
                : {}),
          ...(provenance ? { provenance } : {}),
          ...(staged
            ? {
                mimeType: "image/webp",
                width: staged.asset.width,
                height: staged.asset.height,
                sha256: storedSha,
              }
            : {}),
          updatedAt: now,
        };
        if (command.label === null) delete nextAtt.label;
        if (command.caption === null) delete nextAtt.caption;
        if (command.alt === null) delete nextAtt.alt;

        entry.images = [...baseImages];
        entry.images[idx] = nextAtt;
        if (isPrimary && (staged || (!wasPrimary && command.setAsPrimary))) {
          entry.image = nextAtt.image;
          entry.thumbnail = nextAtt.thumbnail;
          entry.imageFocus = nextAtt.imageFocus;
          if (nextAtt.provenance?.kind !== "generated") {
            entry.imageArtDirection = undefined;
          }
        }
        const imageRevision = await computeImageRevision(entry);
        const writtenPath = nextAtt.image;
        undoActions.push({
          kind: "update",
          run: () => {
            const liveIdx = entry.images.findIndex(
              (i) => i.id === command.imageId,
            );
            if (liveIdx === -1 || entry.images[liveIdx].image !== writtenPath) {
              return false;
            }
            entry.images[liveIdx] = prev;
            if ((staged || !wasPrimary) && entry.image === writtenPath) {
              entry.image = before.image;
              entry.thumbnail = before.thumbnail;
              entry.imageFocus = before.imageFocus;
              entry.imageArtDirection = before.imageArtDirection;
            }
            return true;
          },
        });
        return {
          outcome: "saved",
          entityId: snapshot.id,
          imageId: command.imageId,
          imageRevision,
          replacedBytes: Boolean(staged),
          ...(provenanceReset ? { provenanceReset: true } : {}),
          isPrimary,
          role: nextAtt.role,
          visibility,
          ...(nextAtt.mimeType ? { mimeType: nextAtt.mimeType } : {}),
          ...(nextAtt.width !== undefined ? { width: nextAtt.width } : {}),
          ...(nextAtt.height !== undefined ? { height: nextAtt.height } : {}),
          ...(nextAtt.provenance?.sourceSha256
            ? { sourceSha256: nextAtt.provenance.sourceSha256 }
            : {}),
          ...(nextAtt.sha256 ? { sha256: nextAtt.sha256 } : {}),
          ...(staged && provenanceReset
            ? {
                message:
                  "Replaced image bytes; previous provenance was cleared and reset to 'unknown'.",
              }
            : {}),
        };
      } catch {
        if (newImagePath) {
          opfsFiles.delete(newImagePath);
          opfsFiles.delete(newThumbPath);
          deletedFiles.push(newImagePath, newThumbPath);
        }
        Object.assign(entry, before);
        return {
          outcome: "unavailable",
          code: "persistence_failed",
          message:
            "Could not save the image update. Newly written files were rolled back.",
        };
      }
    },
    commitDetach: async (snapshot, command, current) => {
      if (!current()) {
        return {
          outcome: "unavailable",
          code: "persistence_failed",
          message: "Vault share inactive.",
        };
      }
      const entry = vault.entries.get(snapshot.id);
      const before = cloneEntryImages(entry);
      const now = Date.now();
      const baseImages = normalizeEntityImagesForWrite(entry, now);
      const idx = baseImages.findIndex((i) => i.id === command.imageId);
      if (idx === -1) {
        return {
          outcome: "invalid",
          code: "image_not_found",
          message: "Attachment not found.",
        };
      }
      const detached = baseImages[idx];
      const wasPrimary = Boolean(entry.image && entry.image === detached.image);
      const remaining = baseImages.filter((_, i) => i !== idx);
      entry.images = remaining.length > 0 ? remaining : undefined;
      if (wasPrimary) {
        entry.image = undefined;
        entry.thumbnail = undefined;
        entry.imageFocus = undefined;
        entry.imageArtDirection = undefined;
      }
      const imageRevision = await computeImageRevision(entry);
      undoActions.push({
        kind: "detach",
        run: () => {
          const list = entry.images ? [...entry.images] : [];
          if (list.some((i) => i.id === detached.id)) return false;
          list.splice(Math.min(idx, list.length), 0, detached);
          entry.images = list;
          if (wasPrimary && !entry.image) {
            entry.image = before.image;
            entry.thumbnail = before.thumbnail;
            entry.imageFocus = before.imageFocus;
            entry.imageArtDirection = before.imageArtDirection;
          }
          return true;
        },
      });
      return {
        outcome: "saved",
        entityId: snapshot.id,
        detachedImageId: command.imageId,
        clearedPrimary: wasPrimary,
        imageRevision,
        remainingCount: remaining.length,
      };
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
      // Plain text error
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
    vault,
    transfers,
    opfsFiles,
    deletedFiles,
    writtenFiles,
    undoActions,
    pair,
    rpc,
    callTool,
    cleanup,
    setPersistError: (err) => (persistError = err),
  };
}

describe("update_entity_image & detach_entity_image cross-layer contract (#6596)", () => {
  const cleanups = [];

  afterEach(async () => {
    vi.useRealTimers();
    while (cleanups.length > 0) {
      await cleanups.pop()();
    }
  });

  it("handles metadata edit, floorplan byte replacement with provenance reset, soft-detach, Undo, idempotency, and guards", async () => {
    const h = createContractHarness({ canWrite: true });
    cleanups.push(h.cleanup);
    const session = await h.pair();
    const ctx = {
      auth: { scope: ["vault:read", "vault:write"] },
      props: { session, client: "client-1", canWrite: true },
    };

    const copper = h.vault.entries.get("the-crooked-copper");
    const initialContent = copper.content;
    copper.image = "images/copper_cover.webp";
    copper.thumbnail = "images/copper_cover_thumb.webp";
    copper.imageFocus = "top";
    copper.imageArtDirection = {
      artDirectionVersion: 2,
      prompt: "Rain-slicked tavern",
      provider: "gemini",
    };
    copper.images = [
      {
        id: "img_cover",
        image: "images/copper_cover.webp",
        thumbnail: "images/copper_cover_thumb.webp",
        role: "exterior",
        label: "Harbour Front",
        visibility: "visible",
        imageFocus: "top",
        provenance: {
          kind: "generated",
          generator: "gemini",
          internalNotes: "Prompt: Rain-slicked tavern",
          sourceSha256: "1".repeat(64),
        },
        mimeType: "image/webp",
        width: 1024,
        height: 1024,
        sha256: "2".repeat(64),
        createdAt: 100,
        updatedAt: 100,
      },
      {
        id: "img_floor_1",
        image: "images/floor_1_old.webp",
        thumbnail: "images/floor_1_old_thumb.webp",
        role: "floorplan",
        label: "Ground Floor",
        caption: "Old taproom",
        visibility: "visible",
        provenance: {
          kind: "external",
          creator: "Old Mapper",
          license: "CC-BY-4.0",
          attribution: "By Old Mapper",
          sourceSha256: "3".repeat(64),
          internalNotes: "Secret GM note",
        },
        mimeType: "image/webp",
        width: 800,
        height: 600,
        sha256: "4".repeat(64),
        createdAt: 200,
        updatedAt: 200,
      },
    ];
    h.opfsFiles.set("images/copper_cover.webp", new Uint8Array([1, 2]));
    h.opfsFiles.set("images/floor_1_old.webp", new Uint8Array([3, 4]));

    const list1 = await h.callTool(
      "list_entity_images",
      { id: "the-crooked-copper" },
      ctx,
    );
    const rev1 = list1.body.imageRevision;

    // 1. Metadata-only edit: zero OPFS writes, no content/path leaks, list_entity_images reflects update, Undo restores
    const metaRes = await h.callTool(
      "update_entity_image",
      {
        entityId: "the-crooked-copper",
        imageId: "img_floor_1",
        expectedImageRevision: rev1,
        requestId: "req-meta-1",
        caption: "Updated taproom layout",
        visibility: "hidden",
      },
      ctx,
    );
    expect(metaRes.isError).toBe(false);
    expect(metaRes.body).toMatchObject({
      outcome: "saved",
      entityId: "the-crooked-copper",
      imageId: "img_floor_1",
      replacedBytes: false,
      visibility: "hidden",
    });
    expect(Object.hasOwn(metaRes.body, "content")).toBe(false);
    expect(metaRes.rawText).not.toContain("images/");
    expect(h.writtenFiles).toHaveLength(0);

    const listAfterMeta = await h.callTool(
      "list_entity_images",
      { id: "the-crooked-copper" },
      ctx,
    );
    expect(listAfterMeta.body.imageRevision).toBe(metaRes.body.imageRevision);
    expect(listAfterMeta.body.images[1]).toMatchObject({
      id: "img_floor_1",
      caption: "Updated taproom layout",
      visibility: "hidden",
      label: "Ground Floor",
    });

    // Undo metadata edit and verify restoration, then re-read revision
    expect(h.undoActions.pop().run()).toBe(true);
    expect(copper.images[1].caption).toBe("Old taproom");
    expect(copper.images[1].visibility).toBe("visible");

    // 4. Stale expectedImageRevision -> conflict, zero OPFS writes
    const staleRes = await h.callTool(
      "update_entity_image",
      {
        entityId: "the-crooked-copper",
        imageId: "img_floor_1",
        expectedImageRevision: "0".repeat(64),
        requestId: "req-stale-1",
        caption: "Should fail",
      },
      ctx,
    );
    expect(staleRes.isError).toBe(true);
    expect(staleRes.body.outcome).toBe("conflict");
    expect(h.writtenFiles).toHaveLength(0);

    // 5. Wrong vault/session, intent: "add", and targetImageId mismatch -> scope_mismatch / intent_mismatch
    const addIntentTransfer = h.transfers.create(
      {
        sessionKey:
          h.transfers.listActive(Date.now())[0]?.sessionKey ?? "unknown",
        vaultId: fixture.vaultId,
        entityId: "the-crooked-copper",
        intent: "add",
      },
      Date.now(),
    );
    // Request a proper add-intent transfer through MCP to capture exact sessionKey
    const addXferRes = await h.callTool(
      "request_image_transfer",
      {
        requestId: "req-xfer-add",
        entityId: "the-crooked-copper",
        intent: "add",
      },
      ctx,
    );
    await submitTransferBytes(
      h.transfers,
      addXferRes.body.transferId,
      makePng(),
    );
    const intentMismatch = await h.callTool(
      "update_entity_image",
      {
        entityId: "the-crooked-copper",
        imageId: "img_floor_1",
        expectedImageRevision: rev1,
        requestId: "req-bad-intent",
        transferId: addXferRes.body.transferId,
      },
      ctx,
    );
    expect(intentMismatch.isError).toBe(true);
    expect(intentMismatch.body).toMatchObject({
      outcome: "invalid",
      code: "intent_mismatch",
    });
    expect(h.transfers.get(addXferRes.body.transferId, Date.now())?.state).toBe(
      "ready",
    );

    const otherScope = h.transfers.create(
      {
        sessionKey: "other-session",
        vaultId: "other-vault",
        entityId: "the-crooked-copper",
        intent: "replace",
        targetImageId: "img_floor_1",
      },
      Date.now(),
    );
    await submitTransferBytes(h.transfers, otherScope.transferId, makePng());
    const scopeErr = await h.callTool(
      "update_entity_image",
      {
        entityId: "the-crooked-copper",
        imageId: "img_floor_1",
        expectedImageRevision: rev1,
        requestId: "req-bad-scope",
        transferId: otherScope.transferId,
      },
      ctx,
    );
    expect(scopeErr.isError).toBe(true);
    expect(scopeErr.body).toMatchObject({
      outcome: "unavailable",
      code: "scope_mismatch",
    });
    expect(h.transfers.get(otherScope.transferId, Date.now())?.state).toBe(
      "ready",
    );

    // 2. Floorplan byte replacement + targetImageId mismatch check + provenance reset + Undo
    const replaceXfer = await h.callTool(
      "request_image_transfer",
      {
        requestId: "req-xfer-replace-floor",
        entityId: "the-crooked-copper",
        intent: "replace",
        targetImageId: "img_floor_1",
      },
      ctx,
    );
    const stagedReplace = await submitTransferBytes(
      h.transfers,
      replaceXfer.body.transferId,
      makePng(1600, 1200),
    );
    expect(stagedReplace.ok).toBe(true);

    // Wrong targetImageId -> intent_mismatch, transfer remains ready
    const wrongTarget = await h.callTool(
      "update_entity_image",
      {
        entityId: "the-crooked-copper",
        imageId: "img_cover",
        expectedImageRevision: rev1,
        requestId: "req-wrong-target",
        transferId: replaceXfer.body.transferId,
      },
      ctx,
    );
    expect(wrongTarget.isError).toBe(true);
    expect(wrongTarget.body).toMatchObject({
      outcome: "invalid",
      code: "intent_mismatch",
    });
    expect(
      h.transfers.get(replaceXfer.body.transferId, Date.now())?.state,
    ).toBe("ready");

    // Happy-path floorplan replacement omitting provenance -> provenanceReset: true
    const replaceArgs = {
      entityId: "the-crooked-copper",
      imageId: "img_floor_1",
      expectedImageRevision: rev1,
      requestId: "req-replace-floor-1",
      transferId: replaceXfer.body.transferId,
    };
    const replaceRes = await h.callTool(
      "update_entity_image",
      replaceArgs,
      ctx,
    );
    expect(replaceRes.isError).toBe(false);
    expect(replaceRes.body).toMatchObject({
      outcome: "saved",
      entityId: "the-crooked-copper",
      imageId: "img_floor_1",
      replacedBytes: true,
      provenanceReset: true,
      isPrimary: false,
      width: 1600,
      height: 1200,
      sourceSha256: stagedReplace.record.asset.sourceSha256,
    });
    expect(h.opfsFiles.has("images/floor_1_old.webp")).toBe(true);
    expect(
      h.opfsFiles.has("images/img_the-crooked-copper_img_floor_1_r1.webp"),
    ).toBe(true);
    expect(copper.images[1].provenance).toEqual({
      kind: "unknown",
      sourceSha256: stagedReplace.record.asset.sourceSha256,
    });
    expect(copper.content).toBe(initialContent);

    // 7. Idempotent replay & conflicting requestId reuse
    const replayRes = await h.callTool("update_entity_image", replaceArgs, ctx);
    expect(replayRes).toEqual(replaceRes);
    const conflictReq = await h.callTool(
      "update_entity_image",
      { ...replaceArgs, role: "other" },
      ctx,
    );
    expect(conflictReq.isError).toBe(true);
    expect(conflictReq.body.outcome).toBe("conflict");

    // Undo replacement restores old attachment snapshot & leaves new file intact
    expect(h.undoActions.pop().run()).toBe(true);
    expect(copper.images[1].image).toBe("images/floor_1_old.webp");
    expect(copper.images[1].provenance.creator).toBe("Old Mapper");
    expect(
      h.opfsFiles.has("images/img_the-crooked-copper_img_floor_1_r1.webp"),
    ).toBe(true);

    // 3. Soft-detach primary & Undo (clears primary without promoting img_floor_1)
    const revBeforeDetach = (
      await h.callTool("list_entity_images", { id: "the-crooked-copper" }, ctx)
    ).body.imageRevision;
    const detachRes = await h.callTool(
      "detach_entity_image",
      {
        entityId: "the-crooked-copper",
        imageId: "img_cover",
        expectedImageRevision: revBeforeDetach,
        requestId: "req-detach-primary",
      },
      ctx,
    );
    expect(detachRes.isError).toBe(false);
    expect(detachRes.body).toEqual({
      outcome: "saved",
      entityId: "the-crooked-copper",
      detachedImageId: "img_cover",
      clearedPrimary: true,
      imageRevision: expect.stringMatching(/^[a-f0-9]{64}$/),
      remainingCount: 1,
    });
    expect(copper.image).toBeUndefined();
    expect(copper.thumbnail).toBeUndefined();
    expect(copper.imageFocus).toBeUndefined();
    expect(copper.imageArtDirection).toBeUndefined();
    expect(copper.images.map((i) => i.id)).toEqual(["img_floor_1"]);
    expect(h.opfsFiles.has("images/copper_cover.webp")).toBe(true);

    // Undo detach restores img_cover and primary mirror
    expect(h.undoActions.pop().run()).toBe(true);
    expect(copper.images.map((i) => i.id)).toEqual([
      "img_cover",
      "img_floor_1",
    ]);
    expect(copper.image).toBe("images/copper_cover.webp");
    expect(copper.imageArtDirection).toBeDefined();
    expect(
      h.transfers.get(addIntentTransfer.transferId, Date.now()),
    ).toBeDefined();
  });

  it("enforces read-only grant denial and rollback on updateEntity failure", async () => {
    // 6. Read-only denial
    const roHarness = createContractHarness({ canWrite: false });
    cleanups.push(roHarness.cleanup);
    const roSession = await roHarness.pair();
    const roCtx = {
      auth: { scope: ["vault:read"] },
      props: { session: roSession, client: "client-1", canWrite: false },
    };
    const roTools = (await roHarness.rpc("tools/list", {}, roCtx)).result.tools;
    expect(roTools.map((t) => t.name)).not.toContain("update_entity_image");
    expect(roTools.map((t) => t.name)).not.toContain("detach_entity_image");
    for (const [name, args] of [
      [
        "update_entity_image",
        {
          entityId: "the-crooked-copper",
          imageId: "img_1",
          expectedImageRevision: "a".repeat(64),
          requestId: "ro-upd",
          role: "other",
        },
      ],
      [
        "detach_entity_image",
        {
          entityId: "the-crooked-copper",
          imageId: "img_1",
          expectedImageRevision: "a".repeat(64),
          requestId: "ro-det",
        },
      ],
    ]) {
      const denied = await roHarness.callTool(name, args, roCtx);
      expect(denied.rpcError).toEqual({
        code: -32602,
        message: "Unknown tool",
      });
      const relayRes = await roHarness.env.SESSIONS.get(roSession).fetch(
        "https://relay.test/read",
        {
          method: "POST",
          body: JSON.stringify({
            client: "client-1",
            command: { name, value: "{}" },
          }),
        },
      );
      expect(relayRes.status).toBe(403);
    }

    // 8a. Rollback on persistence failure deletes ONLY newly written OPFS files
    const rwHarness = createContractHarness({ canWrite: true });
    cleanups.push(rwHarness.cleanup);
    const rwSession = await rwHarness.pair();
    const rwCtx = {
      auth: { scope: ["vault:read", "vault:write"] },
      props: { session: rwSession, client: "client-1", canWrite: true },
    };
    const copper = rwHarness.vault.entries.get("the-crooked-copper");
    copper.image = "images/keep_old.webp";
    copper.images = [
      {
        id: "img_1",
        image: "images/keep_old.webp",
        role: "exterior",
        visibility: "visible",
        createdAt: 100,
        updatedAt: 100,
      },
    ];
    rwHarness.opfsFiles.set("images/keep_old.webp", new Uint8Array([1]));

    const rev = (
      await rwHarness.callTool(
        "list_entity_images",
        { id: "the-crooked-copper" },
        rwCtx,
      )
    ).body.imageRevision;
    const xfer = await rwHarness.callTool(
      "request_image_transfer",
      {
        requestId: "req-rb-xfer",
        entityId: "the-crooked-copper",
        intent: "replace",
        targetImageId: "img_1",
      },
      rwCtx,
    );
    await submitTransferBytes(
      rwHarness.transfers,
      xfer.body.transferId,
      makePng(),
    );

    const beforeJson = JSON.stringify(copper);
    rwHarness.setPersistError("return_false");
    const failRes = await rwHarness.callTool(
      "update_entity_image",
      {
        entityId: "the-crooked-copper",
        imageId: "img_1",
        expectedImageRevision: rev,
        requestId: "req-rb-upd",
        transferId: xfer.body.transferId,
      },
      rwCtx,
    );
    expect(failRes.isError).toBe(true);
    expect(failRes.body).toMatchObject({
      outcome: "unavailable",
      code: "persistence_failed",
    });
    expect(rwHarness.opfsFiles.has("images/keep_old.webp")).toBe(true);
    expect(rwHarness.opfsFiles.size).toBe(1);
    expect(rwHarness.deletedFiles).toHaveLength(2);
    expect(JSON.stringify(copper)).toBe(beforeJson);
  });

  it("withholds image and map image changes from SW changes queue and returns tab_offline (503)", async () => {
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

    const pendingUpdate = h.callTool(
      "update_entity_image",
      {
        entityId: "the-crooked-copper",
        imageId: "img_1",
        expectedImageRevision: "a".repeat(64),
        requestId: "req-offline-upd",
        caption: "Offline edit",
      },
      ctx,
    );
    const pendingDetach = h.callTool(
      "detach_entity_image",
      {
        entityId: "the-crooked-copper",
        imageId: "img_1",
        expectedImageRevision: "a".repeat(64),
        requestId: "req-offline-det",
      },
      ctx,
    );
    const pendingMap = h.callTool(
      "set_entity_map_image",
      {
        entityId: "the-crooked-copper",
        imageId: "img_1",
        requestId: "req-offline-map",
      },
      ctx,
    );

    await vi.advanceTimersByTimeAsync(1);

    const takeRes = await (
      await askSession(h.env, cred, "/take", {
        changes: "true",
        asksAgain: "true",
      })
    ).json();
    expect(takeRes).toMatchObject({
      reads: [],
      writes: 3,
      changes: [],
    });

    await vi.advanceTimersByTimeAsync(25_000);
    for (const res of await Promise.all([
      pendingUpdate,
      pendingDetach,
      pendingMap,
    ])) {
      expect(res.isError).toBe(true);
      expect(res.body).toMatchObject({
        outcome: "unavailable",
        code: "tab_offline",
      });
    }
  });
});
