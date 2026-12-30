import { describe, expect, it, vi } from "bun:test";
import {
  IMAGE_TRANSFER_TTL_MS,
  MAX_CONCURRENT_IMAGE_TRANSFERS,
  MAX_IMAGE_TRANSFER_INPUT_BYTES,
  MAX_IMAGE_TRANSFER_STORED_BYTES,
} from "schema";
import { answerInBackground } from "../src/background";
import { storeChange, type StoredChange } from "../src/changes";
import { ChatBridgeConnection } from "../src/connection";
import {
  buildImageTransferHandoffUrl,
  ImageTransfers,
  InMemoryTransferSessionStore,
  submitTransferBytes,
} from "../src/image-transfers";
import {
  computeSha256Hex,
  sniffImageMagicBytes,
  validateImageIntakeBytes,
} from "../src/image-validation";
import type { BridgeSocket, NoteSource, SavedShare } from "../src/types";

function makePng(width: number, height: number, extra = 16): Uint8Array {
  const buf = new Uint8Array(24 + extra);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(buf.buffer);
  view.setUint32(8, 13, false); // IHDR length
  buf.set([0x49, 0x48, 0x44, 0x52], 12); // "IHDR"
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return buf;
}

function makeJpeg(width: number, height: number, sofMarker = 0xc0): Uint8Array {
  // SOI + APP0 (length 16) + SOF (length 11) + EOI
  const buf = new Uint8Array(2 + 2 + 16 + 2 + 11 + 2);
  const view = new DataView(buf.buffer);
  let p = 0;
  buf[p++] = 0xff;
  buf[p++] = 0xd8; // SOI
  buf[p++] = 0xff;
  buf[p++] = 0xe0; // APP0
  view.setUint16(p, 16, false);
  p += 16;
  buf[p++] = 0xff;
  buf[p++] = sofMarker;
  view.setUint16(p, 11, false);
  buf[p + 2] = 8; // precision
  view.setUint16(p + 3, height, false);
  view.setUint16(p + 5, width, false);
  p += 11;
  buf[p++] = 0xff;
  buf[p] = 0xd9; // EOI
  return buf;
}

function makeWebpVp8(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(30);
  const view = new DataView(buf.buffer);
  buf.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  view.setUint32(4, 22, true);
  buf.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  buf.set([0x56, 0x50, 0x38, 0x20], 12); // "VP8 "
  view.setUint32(16, 10, true);
  buf[20] = 0x00; // keyframe
  buf[23] = 0x9d;
  buf[24] = 0x01;
  buf[25] = 0x2a;
  view.setUint16(26, width & 0x3fff, true);
  view.setUint16(28, height & 0x3fff, true);
  return buf;
}

function makeWebpVp8l(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(25);
  const view = new DataView(buf.buffer);
  buf.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  view.setUint32(4, 17, true);
  buf.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  buf.set([0x56, 0x50, 0x38, 0x4c], 12); // "VP8L"
  view.setUint32(16, 5, true);
  buf[20] = 0x2f; // signature
  const packed = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
  view.setUint32(21, packed >>> 0, true);
  return buf;
}

function makeWebpVp8x(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(30);
  const view = new DataView(buf.buffer);
  buf.set([0x52, 0x49, 0x46, 0x46], 0);
  view.setUint32(4, 22, true);
  buf.set([0x57, 0x45, 0x42, 0x50], 8);
  buf.set([0x56, 0x50, 0x38, 0x58], 12); // "VP8X"
  view.setUint32(16, 10, true);
  const w = width - 1;
  const h = height - 1;
  buf[24] = w & 0xff;
  buf[25] = (w >> 8) & 0xff;
  buf[26] = (w >> 16) & 0xff;
  buf[27] = h & 0xff;
  buf[28] = (h >> 8) & 0xff;
  buf[29] = (h >> 16) & 0xff;
  return buf;
}

function makeNoteSource(
  vaultId = "vault-1",
  notes: Record<string, string> = { "crooked-copper": "The Crooked Copper" },
): NoteSource {
  return {
    activeVaultId: () => vaultId,
    findNotes: async () => [],
    connectionsOf: () => [],
    readNote: async (id) =>
      notes[id]
        ? {
            id,
            title: notes[id],
            type: "location",
            aliases: [],
            labels: [],
            content: "Body",
            lore: "",
            hidden: false,
          }
        : null,
  };
}

describe("image-validation (#6593)", () => {
  it("accepts valid PNG, JPEG, and WebP headers and computes sourceSha256", async () => {
    const png = makePng(1600, 1000);
    const pngRes = await validateImageIntakeBytes(png);
    expect(pngRes).toEqual({
      ok: true,
      mimeType: "image/png",
      bytes: png.byteLength,
      width: 1600,
      height: 1000,
      sourceSha256: await computeSha256Hex(png),
    });

    const jpg = makeJpeg(2048, 1536, 0xc2);
    expect(await validateImageIntakeBytes(jpg)).toMatchObject({
      ok: true,
      mimeType: "image/jpeg",
      width: 2048,
      height: 1536,
    });

    for (const [label, bytes] of [
      ["VP8", makeWebpVp8(1024, 768)],
      ["VP8L", makeWebpVp8l(800, 600)],
      ["VP8X", makeWebpVp8x(4096, 2048)],
    ] as const) {
      const res = await validateImageIntakeBytes(bytes);
      expect(res.ok, label).toBe(true);
      if (res.ok) expect(res.mimeType).toBe("image/webp");
    }
  });

  it("rejects SVG, HTML, GIF, BMP, TIFF, PDF, and spoofed bytes", async () => {
    const enc = new TextEncoder();
    for (const sample of [
      enc.encode('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'),
      enc.encode('<?xml version="1.0"?><svg></svg>'),
      enc.encode("<!doctype html><html></html>"),
      enc.encode("GIF89a\x01\x00\x01\x00"),
      enc.encode("BM\x00\x00"),
      enc.encode("%PDF-1.7"),
    ]) {
      expect(sniffImageMagicBytes(sample)).toBeNull();
      const res = await validateImageIntakeBytes(sample);
      expect(res).toMatchObject({ ok: false, errorCode: "unsupported_mime" });
    }

    expect(await validateImageIntakeBytes(new Uint8Array(0))).toMatchObject({
      ok: false,
      errorCode: "invalid_magic_bytes",
    });
    expect(
      await validateImageIntakeBytes(enc.encode("not an image")),
    ).toMatchObject({
      ok: false,
      errorCode: "invalid_magic_bytes",
    });
  });

  it("rejects oversized raw payloads, decompression bombs (>25 MP or >8192 px), and corrupt headers", async () => {
    const tooBig = new Uint8Array(MAX_IMAGE_TRANSFER_INPUT_BYTES + 1);
    tooBig.set(makePng(100, 100), 0);
    expect(await validateImageIntakeBytes(tooBig)).toMatchObject({
      ok: false,
      errorCode: "too_large",
    });

    // 6000 x 5000 = 30 MP (> 25 MP)
    expect(await validateImageIntakeBytes(makePng(6000, 5000))).toMatchObject({
      ok: false,
      errorCode: "too_many_pixels",
    });

    // 9000 x 100 > 8192 edge cap
    expect(await validateImageIntakeBytes(makeJpeg(9000, 100))).toMatchObject({
      ok: false,
      errorCode: "too_many_pixels",
    });

    // Truncated PNG header
    expect(
      await validateImageIntakeBytes(
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      ),
    ).toMatchObject({
      ok: false,
      errorCode: "decode_failed",
    });
  });
});

describe("TransferSessionStore & ImageTransfers (#6593)", () => {
  it("enforces TTL, max 8 concurrent transfers, scope binding, single-use consumption, and byte purging", async () => {
    let clock = 1_000_000;
    const store = new InMemoryTransferSessionStore();

    // Fill 8 concurrent transfers for session-1
    const createdIds: string[] = [];
    for (let i = 0; i < MAX_CONCURRENT_IMAGE_TRANSFERS; i++) {
      const rec = store.create(
        {
          sessionKey: "session-1",
          vaultId: "vault-1",
          entityId: "crooked-copper",
          intent: "add",
        },
        clock,
      );
      expect(rec).not.toBeNull();
      createdIds.push(rec!.transferId);
    }
    // 9th concurrent transfer is refused
    expect(
      store.create(
        {
          sessionKey: "session-1",
          vaultId: "vault-1",
          entityId: "crooked-copper",
          intent: "add",
        },
        clock,
      ),
    ).toBeNull();

    // Submit valid PNG to first transfer
    const png = makePng(640, 480);
    const submitRes = await submitTransferBytes(store, createdIds[0], png, {
      now: clock,
    });
    expect(submitRes.ok).toBe(true);
    expect(store.get(createdIds[0], clock)?.hasStagedBytes).toBe(true);

    // Wrong vault / wrong entity / wrong session cannot consume
    expect(
      store.consume(
        createdIds[0],
        {
          sessionKey: "session-1",
          vaultId: "vault-2",
          entityId: "crooked-copper",
        },
        clock,
      ),
    ).toEqual({ ok: false, reason: "scope_mismatch", state: "ready" });
    expect(
      store.consume(
        createdIds[0],
        {
          sessionKey: "session-1",
          vaultId: "vault-1",
          entityId: "other-entity",
        },
        clock,
      ),
    ).toEqual({ ok: false, reason: "scope_mismatch", state: "ready" });

    // Single-use consume succeeds once and purges bytes
    const consumed = store.consume(
      createdIds[0],
      {
        sessionKey: "session-1",
        vaultId: "vault-1",
        entityId: "crooked-copper",
      },
      clock,
    );
    expect(consumed.ok).toBe(true);
    if (consumed.ok) {
      expect(consumed.payload.bytes).toEqual(png);
      expect(consumed.payload.asset.width).toBe(640);
    }
    expect(store.get(createdIds[0], clock)?.state).toBe("consumed");
    expect(store.get(createdIds[0], clock)?.hasStagedBytes).toBe(false);
    expect(
      store.consume(
        createdIds[0],
        {
          sessionKey: "session-1",
          vaultId: "vault-1",
          entityId: "crooked-copper",
        },
        clock,
      ),
    ).toEqual({ ok: false, reason: "not_ready", state: "consumed" });

    // Cancel purges staged bytes on second transfer
    await submitTransferBytes(store, createdIds[1], png, { now: clock });
    expect(store.cancel(createdIds[1], clock)?.state).toBe("cancelled");
    expect(store.get(createdIds[1], clock)?.hasStagedBytes).toBe(false);

    // Advance past 10-min TTL -> remaining active transfers expire
    clock += IMAGE_TRANSFER_TTL_MS + 1;
    expect(store.get(createdIds[2], clock)?.state).toBe("expired");
    expect(
      store.consume(
        createdIds[2],
        {
          sessionKey: "session-1",
          vaultId: "vault-1",
          entityId: "crooked-copper",
        },
        clock,
      ),
    ).toEqual({ ok: false, reason: "expired", state: "expired" });
  });

  it("replays requestId idempotently, rejects mismatched reuse, and isolates cross-vault status", async () => {
    let vaultId = "vault-1";
    const store = new InMemoryTransferSessionStore();
    const requested: string[] = [];
    const manager = new ImageTransfers({
      store,
      source: {
        ...makeNoteSource("vault-1"),
        activeVaultId: () => vaultId,
      },
      grant: { vaultId: "vault-1", expiresAt: 9_999_999 },
      sessionKey: "session-a",
      appOrigin: "https://staging.codexcryptica.com",
      now: () => 1_000,
      onTransferRequested: (t) => requested.push(t.transferId),
    });

    const first = JSON.parse(
      await manager.request(
        JSON.stringify({
          requestId: "req-1",
          entityId: "crooked-copper",
          intent: "add",
          roleHint: "floorplan",
        }),
        () => true,
      ),
    );
    expect(first.status).toBe("saved");
    expect(first.transferState).toBe("awaiting_upload");
    expect(first.handoffUrl).toBe(
      `https://staging.codexcryptica.com/?imageTransfer=${first.transferId}`,
    );
    expect(first.content).toBeUndefined();
    expect(requested).toEqual([first.transferId]);

    // Same requestId + same payload replays without opening a second transfer
    const replay = JSON.parse(
      await manager.request(
        JSON.stringify({
          intent: "add",
          entityId: "crooked-copper",
          requestId: "req-1",
          roleHint: "floorplan",
        }),
        () => true,
      ),
    );
    expect(replay.transferId).toBe(first.transferId);
    expect(requested).toHaveLength(1);

    // Same requestId + different payload returns conflict
    const conflict = JSON.parse(
      await manager.request(
        JSON.stringify({
          requestId: "req-1",
          entityId: "crooked-copper",
          intent: "replace",
          targetImageId: "img_1",
        }),
        () => true,
      ),
    );
    expect(conflict.status).toBe("conflict");

    // Submit valid image -> status is ready with metadata and zero base64
    await submitTransferBytes(store, first.transferId, makePng(1200, 900), {
      now: 1_500,
    });
    const readyStatus = JSON.parse(
      manager.status(JSON.stringify({ transferId: first.transferId }))!,
    );
    expect(readyStatus).toEqual({
      transferId: first.transferId,
      transferState: "ready",
      entityId: "crooked-copper",
      intent: "add",
      expiresAt: 1_000 + IMAGE_TRANSFER_TTL_MS,
      asset: {
        mimeType: "image/png",
        bytes: 40,
        width: 1200,
        height: 900,
        sourceSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
      },
    });
    expect(JSON.stringify(readyStatus)).not.toContain("content");

    // Vault switch refuses status reads
    vaultId = "vault-2";
    expect(
      manager.status(JSON.stringify({ transferId: first.transferId })),
    ).toBeNull();
  });

  it("wires request_image_transfer & get_image_transfer_status through ChatBridgeConnection and cleans up on vault switch", async () => {
    let activeVault = "vault-1";
    const store = new InMemoryTransferSessionStore();
    const sockets: BridgeSocket[] = [];
    const share: SavedShare = {
      key: "session-key-1",
      grant: { vaultId: "vault-1", expiresAt: 10_000_000 },
      pairingCode: "code-1",
      codeExpiresAt: 10_000,
    };

    const sentMessages: string[] = [];
    const bridge = new ChatBridgeConnection({
      relayUrl: "https://relay.example",
      source: {
        ...makeNoteSource("vault-1"),
        activeVaultId: () => activeVault,
      },
      transfers: store,
      appOrigin: "https://staging.codexcryptica.com",
      now: () => 5_000,
      createSocket: () => {
        const ws: BridgeSocket = {
          onmessage: null,
          onclose: null,
          send: (data) => sentMessages.push(data),
          close: vi.fn(),
        };
        sockets.push(ws);
        return ws;
      },
      fetch: async () => new Response(null, { status: 204 }),
    });

    bridge.resume(share);
    const ws = sockets[0];
    ws.onmessage?.({
      data: JSON.stringify({
        type: "state",
        client: "ChatGPT",
        canWrite: true,
        expiresAt: 10_000_000,
      }),
    });

    ws.onmessage?.({
      data: JSON.stringify({
        type: "read",
        id: "msg-1",
        name: "request_image_transfer",
        value: JSON.stringify({
          requestId: "req-ws-1",
          entityId: "crooked-copper",
          intent: "add",
        }),
      }),
    });
    await new Promise((r) => setTimeout(r, 10));
    const reqReply = JSON.parse(JSON.parse(sentMessages[0]).text);
    expect(reqReply.status).toBe("saved");
    expect(reqReply.transferState).toBe("awaiting_upload");

    await submitTransferBytes(store, reqReply.transferId, makePng(800, 600), {
      now: 5_100,
    });

    ws.onmessage?.({
      data: JSON.stringify({
        type: "read",
        id: "msg-2",
        name: "get_image_transfer_status",
        value: JSON.stringify({ transferId: reqReply.transferId }),
      }),
    });
    await new Promise((r) => setTimeout(r, 10));
    const statusReply = JSON.parse(JSON.parse(sentMessages[1]).text);
    expect(statusReply.transferState).toBe("ready");
    expect(statusReply.asset.width).toBe(800);

    // A vault switch pauses the share and purges staged bytes
    activeVault = "vault-2";
    bridge.checkVault("vault-2");
    const afterSwitch = store.get(reqReply.transferId, 5_200);
    expect(afterSwitch?.state).toBe("cancelled");
    expect(afterSwitch?.hasStagedBytes).toBe(false);
  });

  it("handles request_image_transfer and get_image_transfer_status when the tab is asleep", async () => {
    const changes: StoredChange[] = [];
    const noteSource = makeNoteSource("vault-1");
    const share = {
      key: "bg-key",
      relayUrl: "https://relay.example",
      grant: { vaultId: "vault-1", expiresAt: 10_000_000 },
    };

    const stored = await storeChange(
      {
        name: "request_image_transfer",
        value: JSON.stringify({
          requestId: "bg-req-1",
          entityId: "crooked-copper",
          intent: "add",
        }),
      },
      {
        open: async () => ({
          entries: [
            {
              id: "crooked-copper",
              title: "The Crooked Copper",
              type: "location",
            },
          ],
          texts: new Map([["crooked-copper", { content: "Body", lore: "" }]]),
          changes,
        }),
        add: async (change) => {
          changes.push(change);
          return "added";
        },
      },
      { now: () => 2_000, appOrigin: "https://staging.codexcryptica.com" },
    );

    expect(stored).not.toBeNull();
    const parsedStored = JSON.parse(stored!.text);
    expect(parsedStored.status).toBe("stored");
    expect(parsedStored.transferState).toBe("awaiting_upload");
    expect(changes).toHaveLength(1);

    // Polling status while still asleep returns awaiting_upload for the pending intent
    const sent: Record<string, string>[] = [];
    let polled = false;
    await answerInBackground({
      loadShare: async () => share,
      forgetShare: async () => {},
      renewShare: async () => {},
      openVault: async () => ({
        entries: [
          {
            id: "crooked-copper",
            title: "The Crooked Copper",
            type: "location",
          },
        ],
        texts: new Map([["crooked-copper", { content: "Body", lore: "" }]]),
        changes,
        isSecret: () => false,
      }),
      addChange: async () => "added",
      onStored: async () => {},
      onWaitingWrite: async () => {},
      now: () => 3_000,
      fetch: async (url, init) => {
        if (url.endsWith("/take")) {
          const reads = polled
            ? []
            : [
                {
                  id: "r1",
                  name: "get_image_transfer_status",
                  value: JSON.stringify({
                    transferId: parsedStored.transferId,
                  }),
                },
              ];
          polled = true;
          return Response.json({ reads, writes: 0, changes: [] });
        }
        sent.push(Object.fromEntries(init.body as URLSearchParams));
        return new Response(null, { status: 204 });
      },
    });

    expect(sent).toHaveLength(1);
    expect(JSON.parse(sent[0].text)).toMatchObject({
      transferId: parsedStored.transferId,
      transferState: "awaiting_upload",
      entityId: "crooked-copper",
      intent: "add",
    });
    expect(noteSource.activeVaultId()).toBe("vault-1");
  });

  it("stages converted WebP bytes, checks post-await expiry, replays adopted requestId, and preserves base paths", async () => {
    // 1. Base-path handoff URL
    expect(
      buildImageTransferHandoffUrl("https://host.example/codex/", "tr_1"),
    ).toBe("https://host.example/codex/?imageTransfer=tr_1");

    // 2. Stages converted bytes & digest from verifyPrepared, and rejects raw > 5 MiB without prepared bytes
    const store = new InMemoryTransferSessionStore();
    let clock = 10_000;
    const t1 = store.create(
      {
        sessionKey: "s1",
        vaultId: "vault-1",
        entityId: "crooked-copper",
        intent: "add",
      },
      clock,
    )!;
    const rawPng = makePng(640, 480, 64);
    const convertedWebp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);
    const res1 = await submitTransferBytes(store, t1.transferId, rawPng, {
      now: () => clock,
      verifyPrepared: async () => ({
        ok: true,
        prepared: { bytes: convertedWebp, mimeType: "image/webp" },
      }),
    });
    expect(res1.ok).toBe(true);
    const consumed = store.consume(
      t1.transferId,
      { sessionKey: "s1", vaultId: "vault-1", entityId: "crooked-copper" },
      clock,
    );
    expect(consumed.ok).toBe(true);
    if (consumed.ok) {
      expect(consumed.payload.bytes).toEqual(convertedWebp);
      expect(consumed.payload.asset.mimeType).toBe("image/webp");
      expect(consumed.payload.asset.bytes).toBe(convertedWebp.byteLength);
      expect(consumed.payload.asset.sourceSha256).toBe(
        await computeSha256Hex(convertedWebp),
      );
    }

    // Raw > 5 MiB without verifyPrepared conversion is rejected
    const tRaw = store.create(
      {
        sessionKey: "s1",
        vaultId: "vault-1",
        entityId: "crooked-copper",
        intent: "add",
      },
      clock,
    )!;
    const oversizedRaw = new Uint8Array(MAX_IMAGE_TRANSFER_STORED_BYTES + 1);
    oversizedRaw.set(makePng(100, 100), 0);
    const resRaw = await submitTransferBytes(
      store,
      tRaw.transferId,
      oversizedRaw,
      {
        now: () => clock,
      },
    );
    expect(resRaw).toMatchObject({
      ok: false,
      errorCode: "converted_exceeds_backup_limit",
    });

    // 3. Post-await expiry check refuses to mark ready when clock advances past expiresAt during verification
    const tExpire = store.create(
      {
        sessionKey: "s1",
        vaultId: "vault-1",
        entityId: "crooked-copper",
        intent: "add",
      },
      clock,
    )!;
    const resExpired = await submitTransferBytes(
      store,
      tExpire.transferId,
      rawPng,
      {
        now: () => clock,
        verifyPrepared: async () => {
          clock += IMAGE_TRANSFER_TTL_MS + 1;
          return { ok: true };
        },
      },
    );
    expect(resExpired).toMatchObject({
      ok: false,
      errorCode: "unavailable",
    });
    expect(store.get(tExpire.transferId, clock)?.state).toBe("expired");

    // 4. Adopted transfer replays requestId idempotently and rejects mismatched reuse
    const canonical = JSON.stringify({
      entityId: "crooked-copper",
      intent: "add",
      requestId: "bg-adopted-1",
    });
    const adopted = store.adopt(
      {
        transferId: "tr_adopted_1",
        requestId: "bg-adopted-1",
        requestPayload: canonical,
        sessionKey: "s1",
        vaultId: "vault-1",
        entityId: "crooked-copper",
        intent: "add",
        state: "awaiting_upload",
        createdAt: clock,
        expiresAt: clock + IMAGE_TRANSFER_TTL_MS,
      },
      clock,
    );
    expect(adopted?.transferId).toBe("tr_adopted_1");

    const manager = new ImageTransfers({
      store,
      source: makeNoteSource("vault-1"),
      grant: { vaultId: "vault-1", expiresAt: clock + 9_999_999 },
      sessionKey: "s1",
      appOrigin: "https://host.example/codex",
      now: () => clock,
    });
    const replay = JSON.parse(
      await manager.request(
        JSON.stringify({
          requestId: "bg-adopted-1",
          entityId: "crooked-copper",
          intent: "add",
        }),
        () => true,
      ),
    );
    expect(replay.status).toBe("saved");
    expect(replay.transferId).toBe("tr_adopted_1");
    expect(replay.handoffUrl).toBe(
      "https://host.example/codex/?imageTransfer=tr_adopted_1",
    );

    const conflict = JSON.parse(
      await manager.request(
        JSON.stringify({
          requestId: "bg-adopted-1",
          entityId: "crooked-copper",
          intent: "replace",
          targetImageId: "img-1",
        }),
        () => true,
      ),
    );
    expect(conflict.status).toBe("conflict");

    // 5. Request-index retains replay across >64 terminal history trims within TTL, and prunes on expiry/purge
    for (let i = 0; i < 70; i++) {
      const extra = store.create(
        {
          sessionKey: "s1",
          vaultId: "vault-1",
          entityId: "crooked-copper",
          intent: "add",
        },
        clock,
      )!;
      store.cancel(extra.transferId, clock);
    }
    const afterTrim = JSON.parse(
      await manager.request(
        JSON.stringify({
          requestId: "bg-adopted-1",
          entityId: "crooked-copper",
          intent: "add",
        }),
        () => true,
      ),
    );
    expect(afterTrim.transferId).toBe("tr_adopted_1");

    // Advancing past TTL prunes the request index (returns fresh transfer on new ImageTransfers)
    clock += IMAGE_TRANSFER_TTL_MS + 1;
    expect(
      store.findByRequestId("s1", "vault-1", "bg-adopted-1", clock),
    ).toBeNull();
  });

  it("preserves active TTL replay records when requestIndex is full and updates snapshots on terminal transitions (#6601 carryover)", async () => {
    const store = new InMemoryTransferSessionStore({
      maxConcurrentPerSession: 200,
    });
    let clock = 50_000;

    // 1. Update requestIndex snapshot on terminal transitions so trimTerminalHistory eviction never leaves stale awaiting_upload
    const tracked = store.create(
      {
        sessionKey: "s-snap",
        vaultId: "v1",
        entityId: "crooked-copper",
        intent: "add",
        requestId: "req-tracked",
        requestPayload: "p-tracked",
      },
      clock,
    )!;
    const png = makePng(320, 240);
    await submitTransferBytes(store, tracked.transferId, png, { now: clock });
    const consumed = store.consume(
      tracked.transferId,
      { sessionKey: "s-snap", vaultId: "v1", entityId: "crooked-copper" },
      clock,
    );
    expect(consumed.ok).toBe(true);

    // Trigger >64 terminal entries so tracked is evicted from entries Map
    for (let i = 0; i < 70; i++) {
      const extra = store.create(
        {
          sessionKey: "s-other",
          vaultId: "v1",
          entityId: "crooked-copper",
          intent: "add",
        },
        clock,
      )!;
      store.cancel(extra.transferId, clock);
    }
    expect(store.get(tracked.transferId, clock)).toBeNull();
    const replayed = store.findByRequestId(
      "s-snap",
      "v1",
      "req-tracked",
      clock,
    );
    expect(replayed?.record.state).toBe("consumed");
    expect(replayed?.record.hasStagedBytes).toBe(false);

    // 2. When requestIndex hits MAX_REQUEST_INDEX (128), new unique requests are rejected cleanly without evicting active records
    for (let i = 1; i < 128; i++) {
      const rec = store.create(
        {
          sessionKey: "s-fill",
          vaultId: "v1",
          entityId: "crooked-copper",
          intent: "add",
          requestId: `fill-${i}`,
          requestPayload: `p-${i}`,
        },
        clock,
      );
      expect(rec).not.toBeNull();
      store.cancel(rec!.transferId, clock);
    }
    expect(
      store.create(
        {
          sessionKey: "s-fill",
          vaultId: "v1",
          entityId: "crooked-copper",
          intent: "add",
          requestId: "overflow-req",
          requestPayload: "p-overflow",
        },
        clock,
      ),
    ).toBeNull();
    expect(
      store.findByRequestId("s-snap", "v1", "req-tracked", clock)?.record
        .transferId,
    ).toBe(tracked.transferId);

    // Once TTL expires, expired index entries are pruned and new unique requests succeed again
    clock += IMAGE_TRANSFER_TTL_MS + 1;
    expect(
      store.create(
        {
          sessionKey: "s-fill",
          vaultId: "v1",
          entityId: "crooked-copper",
          intent: "add",
          requestId: "after-expiry-req",
          requestPayload: "p-after",
        },
        clock,
      ),
    ).not.toBeNull();
  });

  it("replays a consumed direct transfer after readyReceipts eviction without creating a duplicate transfer", async () => {
    const store = new InMemoryTransferSessionStore();
    const png = makePng(200, 150);
    const clock = 100_000;
    let fetchCount = 0;
    const readyEvents: string[] = [];

    const manager = new ImageTransfers({
      store,
      source: makeNoteSource("vault-1"),
      grant: { vaultId: "vault-1", expiresAt: clock + 9_999_999 },
      sessionKey: "s-direct-replay",
      now: () => clock,
    });

    const ingest = async (index: number) => {
      const hex = index.toString(16).padStart(4, "0");
      return JSON.parse(
        await manager.ingestFromRelay(
          JSON.stringify({
            requestId: `direct-req-${index}`,
            entityId: "crooked-copper",
            intent: "add",
            transferId: `tr_${hex}${"0".repeat(28)}`,
            relayTransferToken: "a".repeat(64),
            byteLength: png.byteLength,
            mimeType: "image/png",
          }),
          () => true,
          {
            relayUrl: "https://relay.example",
            fetch: async () => {
              fetchCount++;
              return new Response(png, { status: 200 });
            },
            onTransferReady: (record) => readyEvents.push(record.transferId),
          },
        ),
      );
    };

    // 1. Ingest and consume request 0
    const first = await ingest(0);
    expect(first.status).toBe("ready");
    expect(
      store.consume(
        first.transferId,
        {
          sessionKey: "s-direct-replay",
          vaultId: "vault-1",
          entityId: "crooked-copper",
        },
        clock,
      ).ok,
    ).toBe(true);

    // 2. Ingest & consume 35 more distinct requests to evict direct-req-0 from the 32-entry readyReceipts cache
    for (let i = 1; i <= 35; i++) {
      const next = await ingest(i);
      expect(next.status).toBe("ready");
      expect(
        store.consume(
          next.transferId,
          {
            sessionKey: "s-direct-replay",
            vaultId: "vault-1",
            entityId: "crooked-copper",
          },
          clock,
        ).ok,
      ).toBe(true);
    }

    const fetchesBeforeReplay = fetchCount;
    const readyBeforeReplay = readyEvents.length;

    // 3. Replaying direct-req-0 after cache eviction & consumption returns the original ready receipt
    const replay = await ingest(0);
    expect(replay).toEqual(first);
    expect(fetchCount).toBe(fetchesBeforeReplay);
    expect(readyEvents).toHaveLength(readyBeforeReplay);

    // 4. Mismatched args with the same requestId still return conflict
    const conflict = JSON.parse(
      await manager.ingestFromRelay(
        JSON.stringify({
          requestId: "direct-req-0",
          entityId: "crooked-copper",
          intent: "replace",
          targetImageId: "img_1",
          transferId: `tr_9999${"0".repeat(28)}`,
          relayTransferToken: "b".repeat(64),
          byteLength: png.byteLength,
          mimeType: "image/png",
        }),
        () => true,
        {
          relayUrl: "https://relay.example",
          fetch: async () => {
            fetchCount++;
            return new Response(png, { status: 200 });
          },
        },
      ),
    );
    expect(conflict.status).toBe("conflict");
    expect(fetchCount).toBe(fetchesBeforeReplay);
  });

  it("cancels local direct transfer on deadline timeout so late validation cannot mark ready or toast", async () => {
    const store = new InMemoryTransferSessionStore();
    const png = makePng(200, 150);
    const clock = 100_000;
    const onTransferReady = vi.fn();
    let resolveVerify = (_: { ok: true }) => {};
    let verifyStarted = () => {};
    const started = new Promise<void>((r) => {
      verifyStarted = r;
    });

    const manager = new ImageTransfers({
      store,
      source: makeNoteSource("vault-1"),
      grant: { vaultId: "vault-1", expiresAt: clock + 9_999_999 },
      sessionKey: "s-timeout",
      now: () => clock,
    });

    const transferId = `tr_${"1".repeat(32)}`;
    const reply = JSON.parse(
      await manager.ingestFromRelay(
        JSON.stringify({
          requestId: "req-timeout-1",
          entityId: "crooked-copper",
          intent: "add",
          transferId,
          relayTransferToken: "a".repeat(64),
          byteLength: png.byteLength,
          mimeType: "image/png",
        }),
        () => true,
        {
          relayUrl: "https://relay.example",
          timeoutMs: 25,
          fetch: async () => new Response(png, { status: 200 }),
          verifyPreparedImage: () => {
            verifyStarted();
            return new Promise((resolve) => {
              resolveVerify = resolve;
            });
          },
          onTransferReady,
        },
      ),
    );

    await started;
    expect(reply).toMatchObject({
      status: "unavailable",
      transferState: "failed",
      errorCode: "fetch_timeout",
      transferId,
    });
    expect(store.get(transferId, clock)?.state).toBe("cancelled");
    expect(onTransferReady).not.toHaveBeenCalled();

    // Late completion must never flip the cancelled session to ready or trigger a success toast
    resolveVerify({ ok: true });
    await new Promise((r) => setTimeout(r, 15));
    expect(store.get(transferId, clock)?.state).toBe("cancelled");
    expect(onTransferReady).not.toHaveBeenCalled();
  });

  it("re-checks consent before pulling relay bytes and before marking ready", async () => {
    const store = new InMemoryTransferSessionStore();
    const png = makePng(200, 150);
    const clock = 100_000;
    const onTransferReady = vi.fn();
    let consented = true;
    const fetchSpy = vi.fn(async () => new Response(png, { status: 200 }));

    const manager = new ImageTransfers({
      store,
      source: {
        activeVaultId: () => "vault-1",
        readNote: async (id) => {
          consented = false;
          return {
            id,
            title: "The Crooked Copper",
            type: "location",
            aliases: [],
            labels: [],
            content: "Body",
            lore: "",
            hidden: false,
          };
        },
      },
      grant: { vaultId: "vault-1", expiresAt: clock + 9_999_999 },
      sessionKey: "s-consent",
      now: () => clock,
    });

    const deniedBeforePull = JSON.parse(
      await manager.ingestFromRelay(
        JSON.stringify({
          requestId: "req-consent-pull",
          entityId: "crooked-copper",
          intent: "add",
          transferId: `tr_${"2".repeat(32)}`,
          relayTransferToken: "a".repeat(64),
          byteLength: png.byteLength,
          mimeType: "image/png",
        }),
        () => true,
        {
          relayUrl: "https://relay.example",
          fetch: fetchSpy,
          isConsentAllowed: () => consented,
          onTransferReady,
        },
      ),
    );
    expect(deniedBeforePull.errorCode).toBe("consent_required");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(onTransferReady).not.toHaveBeenCalled();

    // Flip consent off during verifyPreparedImage after bytes were fetched
    consented = true;
    const manager2 = new ImageTransfers({
      store,
      source: makeNoteSource("vault-1"),
      grant: { vaultId: "vault-1", expiresAt: clock + 9_999_999 },
      sessionKey: "s-consent",
      now: () => clock,
    });
    const transferId2 = `tr_${"3".repeat(32)}`;
    const deniedBeforeReady = JSON.parse(
      await manager2.ingestFromRelay(
        JSON.stringify({
          requestId: "req-consent-ready",
          entityId: "crooked-copper",
          intent: "add",
          transferId: transferId2,
          relayTransferToken: "b".repeat(64),
          byteLength: png.byteLength,
          mimeType: "image/png",
        }),
        () => true,
        {
          relayUrl: "https://relay.example",
          fetch: fetchSpy,
          isConsentAllowed: () => consented,
          verifyPreparedImage: async () => {
            consented = false;
            return { ok: true };
          },
          onTransferReady,
        },
      ),
    );
    expect(deniedBeforeReady.errorCode).toBe("consent_required");
    expect(store.get(transferId2, clock)?.state).toBe("cancelled");
    expect(onTransferReady).not.toHaveBeenCalled();
  });

  it("deduplicates concurrent request() and ingestFromRelay() sharing the same requestId and guards store index overwrites", async () => {
    const store = new InMemoryTransferSessionStore();
    const png = makePng(200, 150);
    const clock = 100_000;
    const onTransferRequested = vi.fn();
    const onTransferReady = vi.fn();
    let releaseReadNote = () => {};
    let readNoteStarted = () => {};
    const noteGate = new Promise<void>((r) => {
      releaseReadNote = r;
    });
    const noteStarted = new Promise<void>((r) => {
      readNoteStarted = r;
    });

    const manager = new ImageTransfers({
      store,
      source: {
        activeVaultId: () => "vault-1",
        readNote: async (id) => {
          readNoteStarted();
          await noteGate;
          return {
            id,
            title: "The Crooked Copper",
            type: "location",
            aliases: [],
            labels: [],
            content: "Body",
            lore: "",
            hidden: false,
          };
        },
      },
      grant: { vaultId: "vault-1", expiresAt: clock + 9_999_999 },
      sessionKey: "s-dedup",
      now: () => clock,
      onTransferRequested,
    });

    const directId = `tr_${"4".repeat(32)}`;
    const directPromise = manager.ingestFromRelay(
      JSON.stringify({
        requestId: "req-shared-1",
        entityId: "crooked-copper",
        intent: "add",
        transferId: directId,
        relayTransferToken: "a".repeat(64),
        byteLength: png.byteLength,
        mimeType: "image/png",
      }),
      () => true,
      {
        relayUrl: "https://relay.example",
        fetch: async () => new Response(png, { status: 200 }),
        onTransferReady,
      },
    );
    await noteStarted;

    const handoffPromise = manager.request(
      JSON.stringify({
        requestId: "req-shared-1",
        entityId: "crooked-copper",
        intent: "add",
      }),
      () => true,
    );
    const conflictPromise = manager.request(
      JSON.stringify({
        requestId: "req-shared-1",
        entityId: "crooked-copper",
        intent: "replace",
        targetImageId: "img_1",
      }),
      () => true,
    );
    releaseReadNote();

    const [directReply, handoffReply, conflictReply] = await Promise.all([
      directPromise,
      handoffPromise,
      conflictPromise,
    ]);
    expect(JSON.parse(directReply)).toMatchObject({
      status: "ready",
      transferId: directId,
    });
    expect(JSON.parse(handoffReply)).toEqual(JSON.parse(directReply));
    expect(JSON.parse(conflictReply).status).toBe("conflict");
    expect(onTransferRequested).not.toHaveBeenCalled();
    expect(onTransferReady).toHaveBeenCalledTimes(1);
    expect(store.listActive(clock, { sessionKey: "s-dedup" })).toHaveLength(1);

    // Store-level guard prevents create() or adopt() from overwriting an active requestIndex entry
    expect(
      store.create(
        {
          sessionKey: "s-dedup",
          vaultId: "vault-1",
          entityId: "crooked-copper",
          intent: "add",
          requestId: "req-shared-1",
          requestPayload: "other",
        },
        clock,
      ),
    ).toBeNull();
    expect(
      store.adopt(
        {
          transferId: `tr_${"5".repeat(32)}`,
          requestId: "req-shared-1",
          requestPayload: "other",
          sessionKey: "s-dedup",
          vaultId: "vault-1",
          entityId: "crooked-copper",
          intent: "add",
          state: "awaiting_upload",
          createdAt: clock,
          expiresAt: clock + IMAGE_TRANSFER_TTL_MS,
        },
        clock,
      ),
    ).toBeNull();
    expect(
      store.findByRequestId("s-dedup", "vault-1", "req-shared-1", clock)?.record
        .transferId,
    ).toBe(directId);

    // Reverse ordering: request() starts first, concurrent ingestFromRelay() reuses the handoff reply without fetching bytes
    let releaseNote2 = () => {};
    let note2Started = () => {};
    const note2Gate = new Promise<void>((r) => {
      releaseNote2 = r;
    });
    const note2Ready = new Promise<void>((r) => {
      note2Started = r;
    });
    const fetchSpy2 = vi.fn(async () => new Response(png, { status: 200 }));
    const manager2 = new ImageTransfers({
      store,
      source: {
        activeVaultId: () => "vault-1",
        readNote: async (id) => {
          note2Started();
          await note2Gate;
          return {
            id,
            title: "The Crooked Copper",
            type: "location",
            aliases: [],
            labels: [],
            content: "Body",
            lore: "",
            hidden: false,
          };
        },
      },
      grant: { vaultId: "vault-1", expiresAt: clock + 9_999_999 },
      sessionKey: "s-dedup-2",
      now: () => clock,
      onTransferRequested,
    });
    const handoffFirst = manager2.request(
      JSON.stringify({
        requestId: "req-shared-2",
        entityId: "crooked-copper",
        intent: "add",
      }),
      () => true,
    );
    await note2Ready;
    const directSecond = manager2.ingestFromRelay(
      JSON.stringify({
        requestId: "req-shared-2",
        entityId: "crooked-copper",
        intent: "add",
        transferId: `tr_${"6".repeat(32)}`,
        relayTransferToken: "c".repeat(64),
        byteLength: png.byteLength,
        mimeType: "image/png",
      }),
      () => true,
      { relayUrl: "https://relay.example", fetch: fetchSpy2 },
    );
    releaseNote2();
    const [hReply, dReply] = await Promise.all([handoffFirst, directSecond]);
    expect(JSON.parse(hReply).status).toBe("saved");
    expect(JSON.parse(dReply)).toEqual(JSON.parse(hReply));
    expect(fetchSpy2).not.toHaveBeenCalled();
    expect(store.listActive(clock, { sessionKey: "s-dedup-2" })).toHaveLength(
      1,
    );
  });

  it("rejects cross-vault and cross-grant transferId and requestId reuse with scope_mismatch (#6701)", async () => {
    const store = new InMemoryTransferSessionStore();
    const clock = 10_000;
    const png = makePng(320, 240);
    const createdA = store.create(
      {
        sessionKey: "s1",
        vaultId: "vault-a",
        grantId: "grant-a",
        clientId: "client-1",
        entityId: "crooked-copper",
        intent: "add",
        requestId: "req-1",
        requestPayload: "p-a",
      },
      clock,
    )!;
    expect(createdA).not.toBeNull();
    await submitTransferBytes(store, createdA.transferId, png, { now: clock });

    // Cross-vault consume rejected
    expect(
      store.consume(
        createdA.transferId,
        {
          sessionKey: "s1",
          vaultId: "vault-b",
          grantId: "grant-a",
          entityId: "crooked-copper",
        },
        clock,
      ),
    ).toEqual({ ok: false, reason: "scope_mismatch", state: "ready" });

    // Cross-grant consume in same vault rejected
    expect(
      store.consume(
        createdA.transferId,
        {
          sessionKey: "s1",
          vaultId: "vault-a",
          grantId: "grant-b",
          entityId: "crooked-copper",
        },
        clock,
      ),
    ).toEqual({ ok: false, reason: "scope_mismatch", state: "ready" });

    // Status lookup on vault-b returns scope_mismatch in multi-vault mode
    const mgrB = new ImageTransfers({
      store,
      source: makeNoteSource("vault-b"),
      grant: {
        vaultId: "vault-b",
        grantId: "grant-b",
        expiresAt: clock + 60_000,
      },
      sessionKey: "s1",
      now: () => clock,
    });
    const statusCross = JSON.parse(
      mgrB.status(JSON.stringify({ transferId: createdA.transferId }), {
        contractVersion: 2,
        requestId: "r-st",
        connectionId: "s1",
        clientId: "client-1",
        grantId: "grant-b",
        vaultId: "vault-b",
        scope: "read_write",
        grantVersion: 1,
        admittedAt: clock,
        expiresAt: clock + 60_000,
      })!,
    );
    expect(statusCross).toMatchObject({
      status: "unavailable",
      errorCode: "scope_mismatch",
      vaultId: "vault-b",
    });

    // Same requestId in vault-b is isolated from vault-a's requestId index
    expect(
      store.findByRequestId("s1", "vault-b", "req-1", clock, "grant-b"),
    ).toBeNull();
    expect(
      store.findByRequestId("s1", "vault-a", "req-1", clock, "grant-a")?.record
        .transferId,
    ).toBe(createdA.transferId);

    // Same requestId in same vault with different grantId is also isolated
    expect(
      store.findByRequestId("s1", "vault-a", "req-1", clock, "grant-other"),
    ).toBeNull();
  });
});
