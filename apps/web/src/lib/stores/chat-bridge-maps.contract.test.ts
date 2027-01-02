// @vitest-environment jsdom
/** The real app adapters behind the real bridge connection. */
import { describe, expect, it, vi } from "vitest";
import type { Entity, Map as VaultMap } from "schema";
import { ChatBridgeConnection, type BridgeSocket } from "chat-bridge-engine";
import { createVaultMapPreviewReader } from "./chat-bridge-maps";
import { createVaultNoteSource } from "./chat-bridge.svelte";

function png(width: number, height: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(56);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

const mill = { id: "mill", title: "Mill", type: "location" } as Entity;
const record = (over: Partial<VaultMap> = {}): VaultMap => ({
  id: "map-mill",
  name: "Mill plan",
  assetPath: "maps/map-mill.webp",
  dimensions: { width: 2000, height: 1000 },
  parentEntityId: "mill",
  pins: [],
  ...over,
});

const prove = async () => ({ turnstile: "t" });

class FakeSocket implements BridgeSocket {
  sent: string[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  send(data: string) {
    this.sent.push(data);
  }
  close() {}
}

async function connect(
  map: VaultMap | null,
  over: Record<string, unknown> = {},
) {
  const vault = {
    activeVaultId: "v1",
    isGuest: false,
    isInitialized: true,
    areMapsLoaded: true,
    defaultVisibility: "visible" as const,
    entities: { mill },
    allEntities: [mill],
    maps: map ? { [map.id]: map } : {},
    readFullEntity: async (id: string) => (id === "mill" ? mill : null),
    getActiveVaultHandle: async () => ({}) as FileSystemDirectoryHandle,
    ...over,
  };
  const state = { consent: true, front: true };
  const uploads: Array<{
    url: string;
    headers: Record<string, string>;
    bytes: Uint8Array;
  }> = [];
  const readBlob = vi.fn(async (_path: string[]) => new Blob([png(1000, 500)]));
  const socket = new FakeSocket();
  const connection = new ChatBridgeConnection({
    relayUrl: "https://relay.example",
    source: createVaultNoteSource(vault as never, () => false),
    createSocket: () => socket,
    fetch: async (url, init) => {
      if (url.includes("/outbound/")) {
        const body = init.body as Uint8Array;
        const copy = new Uint8Array(body.byteLength);
        copy.set(body);
        uploads.push({
          url,
          headers: init.headers as Record<string, string>,
          bytes: copy,
        });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return Response.json({
        browserKey: "k",
        pairingCode: "ABCDEFGH",
        codeExpiresAt: Date.now() + 60_000,
        expiresAt: Date.now() + 600_000,
      });
    },
    isForeground: () => state.front,
    // A read-only grant: anything treated as a change is refused.
    isGrantAllowed: (_share, write) => !write,
    allowOutboundImageExport: () => state.consent,
    readMapForPreview: createVaultMapPreviewReader({
      vault: vault as never,
      isAiDisabled: () => false,
      readBlob: readBlob as never,
    }),
    encodePreviewImage: async () => ({
      ok: true as const,
      preview: {
        bytes: new Uint8Array([0xff, 0xd8, 0xff]),
        mimeType: "image/jpeg" as const,
        width: 512,
        height: 256,
      },
    }),
  });
  await connection.start(prove);
  let next = 0;
  const deliver = (data: object) =>
    socket.onmessage?.({ data: JSON.stringify(data) });
  deliver({ type: "state", client: "ChatGPT", canWrite: false });
  const ask = async (name: string, args: unknown) => {
    const id = `r${next++}`;
    deliver({ type: "read", id, name, value: JSON.stringify(args) });
    const found = () =>
      socket.sent.map((text) => JSON.parse(text)).find((m) => m.id === id);
    await vi.waitFor(() => expect(found()).toBeTruthy());
    return found().text ? JSON.parse(found().text) : found();
  };
  return { ask, state, vault, readBlob, uploads };
}

describe("map reads through the app and the bridge", () => {
  it("goes from an entry without images to a preview of its map", async () => {
    const { ask, readBlob } = await connect(record());
    const { maps } = await ask("list_entity_maps", { entityId: "mill" });
    const [map] = maps;
    const preview = await ask("get_map_preview", {
      mapId: maps[0].mapId,
      expectedRevision: map.revision,
    });

    expect(readBlob.mock.calls[0][0]).toEqual(["maps", "map-mill.webp"]);
    expect(preview).toMatchObject({
      status: "ok",
      mapId: "map-mill",
      revision: map.revision,
      sourceWidth: 1000,
      sourceHeight: 500,
      width: 512,
      height: 256,
      previewBase64: "/9j/",
    });
    expect(JSON.stringify(preview)).not.toContain("maps/");
  });

  it("gives each problem its own answer", async () => {
    const { ask, state, vault, readBlob } = await connect(record());
    const preview = (over = {}) =>
      ask("get_map_preview", { mapId: "map-mill", ...over });

    expect(await preview({ expectedRevision: "old" })).toMatchObject({
      errorCode: "stale_revision",
    });
    expect(await preview({ mapId: "constructor" })).toMatchObject({
      errorCode: "map_not_found",
    });
    vault.areMapsLoaded = false;
    expect(await preview()).toMatchObject({ errorCode: "maps_unavailable" });
    vault.areMapsLoaded = true;
    readBlob.mockRejectedValueOnce(
      Object.assign(new Error("gone"), { name: "NotFoundError" }),
    );
    expect(await preview()).toMatchObject({ errorCode: "not_found" });
    state.front = false;
    expect(await preview()).toMatchObject({ status: "ok" });
    // Like other metadata, the list is still answered behind another window.
    expect(await ask("list_entity_maps", { entityId: "mill" })).toMatchObject({
      status: "ok",
      total: 1,
    });
    state.front = true;
    state.consent = false;
    expect(await preview()).toMatchObject({ errorCode: "consent_required" });
    state.consent = true;
    vault.isInitialized = false;
    expect(await preview()).toMatchObject({ errorCode: "unavailable" });
    vault.isInitialized = true;
  });

  it("refuses a blank map, an outside image and a private path", async () => {
    for (const [assetPath, errorCode] of [
      ["", "no_map_image"],
      ["https://example.com/a.png", "invalid_image_source"],
      ["maps/../.codex/maps.json", "invalid_image_source"],
    ]) {
      const { ask, readBlob } = await connect(record({ assetPath }));
      expect(await ask("get_map_preview", { mapId: "map-mill" })).toMatchObject(
        {
          errorCode,
        },
      );
      expect(readBlob).not.toHaveBeenCalled();
    }
  });

  it("stages the original full-resolution map background bytes without mutating vault state or leaking pins/fog", async () => {
    const exportId = `ex_${"a".repeat(32)}_${"b".repeat(32)}`;
    const uploadToken = "c".repeat(64);
    const sourceBytes = png(4131, 4060);
    const mapWithSecrets = record({
      dimensions: { width: 4131, height: 4060 },
      playerVisible: true,
      pins: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          mapId: "22222222-2222-4222-8222-222222222222",
          entityId: "secret-stash",
          coordinates: { x: 42, y: -18 },
          visuals: {},
        },
      ],
      fogOfWar: { maskPath: "maps/fog-secret.png" },
    });
    const mapSnapshotBefore = structuredClone(mapWithSecrets);
    const { ask, readBlob, uploads, vault } = await connect(mapWithSecrets);
    readBlob.mockImplementation(async () => new Blob([sourceBytes]));

    const { maps } = await ask("list_entity_maps", { entityId: "mill" });
    const [listed] = maps;

    const staged = await ask("stage_map_image_export", {
      mapId: listed.mapId,
      expectedRevision: listed.revision,
      exportId,
      uploadToken,
      mode: "url",
    });

    expect(uploads).toHaveLength(1);
    expect(Array.from(uploads[0].bytes)).toEqual(Array.from(sourceBytes));
    expect(staged).toMatchObject({
      status: "staged",
      exportId,
      mapId: "map-mill",
      name: "Mill plan",
      revision: listed.revision,
      hiddenFromPlayers: false,
      mimeType: "image/png",
      width: 4131,
      height: 4060,
      byteLength: sourceBytes.byteLength,
      mode: "url",
      coordinateSpace: {
        calibrated: true,
        origin: { x: 0, y: 0 },
        topLeft: { x: -2065.5, y: -2030 },
        bottomRight: { x: 2065.5, y: 2030 },
        extent: { width: 4131, height: 4060 },
        pixelToMapScale: { x: 1, y: 1 },
        physicalScaleCalibrated: false,
      },
    });
    const serialized = JSON.stringify(staged);
    expect(serialized).not.toContain("maps/");
    expect(serialized).not.toContain("secret-stash");
    expect(serialized).not.toContain("fog-secret");
    expect(vault.maps["map-mill"]).toEqual(mapSnapshotBefore);

    // Preview remains independently available alongside full-resolution export.
    const preview = await ask("get_map_preview", {
      mapId: listed.mapId,
      expectedRevision: listed.revision,
    });
    expect(preview).toMatchObject({
      status: "ok",
      width: 512,
      height: 256,
      sourceWidth: 4131,
      sourceHeight: 4060,
    });
  });

  it("reports uncalibrated coordinateSpace when map dimensions are not yet recorded and propagates hidden parent entity visibility", async () => {
    const exportId = `ex_${"d".repeat(32)}_${"e".repeat(32)}`;
    const uploadToken = "f".repeat(64);
    const hiddenMill = {
      ...mill,
      visibility: "hidden",
      hidden: true,
    } as Entity;
    const unmeasuredMap = record({
      dimensions: { width: 0, height: 0 },
      playerVisible: true,
    });
    const { ask } = await connect(unmeasuredMap, {
      entities: { mill: hiddenMill },
      allEntities: [hiddenMill],
      readFullEntity: async (id: string) => (id === "mill" ? hiddenMill : null),
    });

    const staged = await ask("stage_map_image_export", {
      mapId: "map-mill",
      exportId,
      uploadToken,
      mode: "resource",
    });

    expect(staged).toMatchObject({
      status: "staged",
      mapId: "map-mill",
      hiddenFromPlayers: true,
      width: 1000,
      height: 500,
      mode: "resource",
      coordinateSpace: {
        calibrated: false,
        physicalScaleCalibrated: false,
      },
    });
  });
});
