// @vitest-environment jsdom
/** The real map writer and image reader behind the real bridge connection. */
import { describe, expect, it, vi } from "vitest";
import type { Entity, Map as VaultMap } from "schema";
import { ChatBridgeConnection, type BridgeSocket } from "chat-bridge-engine";
import {
  createVaultMapImageWriter,
  undoMapImage,
  type SavedMapImage,
} from "./chat-bridge-map-writer";
import { createVaultOutboundImageReader } from "./chat-bridge-outbound-images";
import { createVaultNoteSource } from "./chat-bridge.svelte";
import { stringifyEntity } from "#lib/utils/markdown.js";

function png(): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(56);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, 1000);
  view.setUint32(20, 500);
  return bytes;
}

const mill = {
  id: "mill",
  title: "Mill",
  type: "location",
  image: "images/mill.png",
} as Entity;
const coverImage = { id: "cover", image: "images/mill.png" };
const record = (over: Partial<VaultMap> = {}): VaultMap => ({
  id: "map-mill",
  name: "Mill plan",
  assetPath: "maps/old.webp",
  dimensions: { width: 2000, height: 1000 },
  parentEntityId: "mill",
  pins: [{ id: "p1" } as never],
  ...over,
});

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
  isForeground = true,
) {
  const vault = {
    activeVaultId: "v1" as string | null,
    isGuest: false,
    isInitialized: true,
    areMapsLoaded: true,
    defaultVisibility: "visible" as const,
    entities: { mill },
    allEntities: [mill],
    maps: (map ? { [map.id]: map } : {}) as Record<string, VaultMap>,
    readFullEntity: async (id: string) =>
      id === "mill" ? vault.entities.mill : null,
    loadEntityContent: async () => {},
    isContentVerified: () => true,
    getActiveVaultHandle: async () =>
      ({ name: "v1" }) as FileSystemDirectoryHandle,
    saveMapsWithResult: vi.fn(async () => true),
    areMapsCurrent: vi.fn(async () => true),
    ...over,
  };
  const saves: SavedMapImage[] = [];
  const writeFile = vi.fn(async (..._args: unknown[]) => {});
  const deleteFile = vi.fn(async (..._args: unknown[]) => {});
  // Like a real file, it does not follow memory at once.
  const file = stringifyEntity(vault.entities.mill as never);
  const readText = vi.fn(async () => file);
  let ids = 0;
  const socket = new FakeSocket();
  const connection = new ChatBridgeConnection({
    relayUrl: "https://relay.example",
    source: createVaultNoteSource(vault as never, () => false),
    createSocket: () => socket,
    fetch: async () =>
      Response.json({
        browserKey: "k",
        pairingCode: "ABCDEFGH",
        codeExpiresAt: Date.now() + 60_000,
        expiresAt: Date.now() + 600_000,
      }),
    isForeground: () => isForeground,
    commitNote: vi.fn() as never,
    commitEntityImage: {
      prepareEntity: vi.fn() as never,
      commitAdd: vi.fn() as never,
      commitMapImage: createVaultMapImageWriter({
        vault: vault as never,
        readImage: createVaultOutboundImageReader({
          vault: vault as never,
          isAiDisabled: () => false,
          readBlob: (async () => new Blob([png()])) as never,
        }),
        onSaved: (saved) => saves.push(saved),
        uuid: () => `id${++ids}`,
        convert: async () => new Blob(["webp"]),
        writeFile: writeFile as never,
        deleteFile: deleteFile as never,
        readText: readText as never,
      }),
    },
  });
  await connection.start(async () => ({ turnstile: "t" }));
  let next = 0;
  const deliver = (data: object) =>
    socket.onmessage?.({ data: JSON.stringify(data) });
  deliver({ type: "state", client: "ChatGPT", canWrite: true });
  const ask = async (name: string, args: unknown) => {
    const id = `r${next++}`;
    deliver({ type: "read", id, name, value: JSON.stringify(args) });
    const found = () =>
      socket.sent.map((text) => JSON.parse(text)).find((m) => m.id === id);
    await vi.waitFor(() => expect(found()).toBeTruthy());
    return found().text ? JSON.parse(found().text) : found();
  };
  let request = 0;
  const set = (args: object = {}) =>
    ask("set_entity_map_image", {
      entityId: "mill",
      imageId: "legacy-primary",
      requestId: `q${request++}`,
      ...args,
    });
  const revision = async () =>
    (await ask("list_entity_maps", { entityId: "mill" })).maps[0].revision;
  const undo = () => undoMapImage(vault as never, saves.at(-1)!.undo!);
  return {
    ask,
    set,
    revision,
    vault,
    saves,
    undo,
    writeFile,
    deleteFile,
    readText,
  };
}

describe("setting an entry's map image through the bridge", () => {
  it("gives an entry its first map, hidden from players", async () => {
    const { ask, set, vault, saves, writeFile } = await connect(null);
    const reply = await set();
    expect(reply).toMatchObject({
      outcome: "saved",
      replaced: false,
      hiddenFromPlayers: true,
    });
    const saved = vault.maps[reply.mapId];
    expect(saved).toMatchObject({
      name: "Mill Map",
      parentEntityId: "mill",
      pins: [],
    });
    expect(saved.assetPath).toBe(
      (writeFile.mock.calls[0][0] as string[]).join("/"),
    );
    const { maps } = await ask("list_entity_maps", { entityId: "mill" });
    expect(maps).toHaveLength(1);
    expect(maps[0]).toMatchObject({
      mapId: reply.mapId,
      revision: reply.revision,
    });
    expect(JSON.stringify(reply)).not.toContain("maps/");

    // Only the user removes a map, because it may hold their work.
    expect(saves).toEqual([{ entityTitle: "Mill", undo: null }]);
  });

  it("does not write over a change made while the revision is checked", async () => {
    const { set, revision, vault, writeFile, deleteFile } =
      await connect(record());
    const expectedRevision = await revision();
    const mine = record({ assetPath: "maps/mine.webp" });
    writeFile.mockImplementation(async () => {
      const digest = crypto.subtle.digest.bind(crypto.subtle);
      vi.spyOn(crypto.subtle, "digest").mockImplementationOnce(
        async (...args) => {
          const hash = await digest(...args);
          vault.maps["map-mill"] = mine;
          return hash;
        },
      );
    });
    expect(await set({ mapId: "map-mill", expectedRevision })).toMatchObject({
      outcome: "conflict",
      code: "stale_revision",
    });
    expect(vault.maps["map-mill"]).toEqual(mine);
    expect(vault.saveMapsWithResult).not.toHaveBeenCalled();
    expect(deleteFile).toHaveBeenCalledOnce();
  });

  it("keeps the picture when Undo cannot be saved", async () => {
    const { set, revision, vault, undo } = await connect(record());
    await set({ mapId: "map-mill", expectedRevision: await revision() });
    const saved = vault.maps["map-mill"];

    // Saving now would store an older list over the one being read.
    vault.areMapsLoaded = false;
    vault.saveMapsWithResult.mockClear();
    expect(await undo()).toBe(false);
    expect(vault.saveMapsWithResult).not.toHaveBeenCalled();

    vault.areMapsLoaded = true;
    vault.saveMapsWithResult.mockResolvedValueOnce(false);
    expect(await undo()).toBe(false);
    expect(vault.maps["map-mill"]).toEqual(saved);
    expect(await undo()).toBe(true);
  });

  it("keeps a new map and its image when the first save fails", async () => {
    const { set, vault, deleteFile, saves } = await connect(null);
    vault.saveMapsWithResult.mockResolvedValueOnce(false);
    const reply = await set();
    expect(reply.outcome).toBe("unknown");
    expect(reply.message).toContain("list_entity_maps");
    expect(Object.values(vault.maps)).toHaveLength(1);
    expect(deleteFile).not.toHaveBeenCalled();
    expect(saves).toEqual([]);
  });

  it("works while the app is open behind another tab", async () => {
    const { set } = await connect(null, {}, false);
    expect((await set()).outcome).toBe("saved");
  });

  it("replaces only the picture, keeps the old file, and undoes it", async () => {
    const before = record();
    const { set, revision, vault, undo, deleteFile } = await connect(before);
    const reply = await set({
      mapId: "map-mill",
      expectedRevision: await revision(),
    });
    expect(reply).toMatchObject({
      outcome: "saved",
      mapId: "map-mill",
      replaced: true,
    });
    const after = vault.maps["map-mill"];
    expect(after).toEqual({
      ...before,
      assetPath: after.assetPath,
      dimensions: { width: 0, height: 0 },
    });
    expect(after.assetPath).not.toBe(before.assetPath);
    expect(deleteFile).not.toHaveBeenCalled();

    // Undo gives back the picture only, not the pins from before.
    after.pins.push({ id: "p2" } as never);
    expect(await undo()).toBe(true);
    expect(vault.maps["map-mill"]).toEqual({ ...before, pins: after.pins });
  });

  it("does not undo over a newer picture", async () => {
    const { set, revision, vault, undo } = await connect(record());
    await set({ mapId: "map-mill", expectedRevision: await revision() });
    vault.maps["map-mill"].assetPath = "maps/newer.webp";
    expect(await undo()).toBe(false);
    expect(vault.maps["map-mill"].assetPath).toBe("maps/newer.webp");
  });

  it("refuses without writing anything", async () => {
    const before = record();
    const linked = await connect(before);
    expect(await linked.set()).toMatchObject({ code: "map_exists" });
    expect(
      await linked.set({ mapId: "map-mill", expectedRevision: "old" }),
    ).toMatchObject({ outcome: "conflict", code: "stale_revision" });
    expect(
      await linked.set({ mapId: "other", expectedRevision: "old" }),
    ).toMatchObject({ code: "map_not_found" });
    expect(linked.vault.maps).toEqual({ "map-mill": before });
    expect(linked.writeFile).not.toHaveBeenCalled();

    const empty = await connect(null);
    expect(await empty.set({ entityId: "nope" })).toMatchObject({
      code: "entity_not_found",
    });
    expect(await empty.set({ imageId: "gone" })).toMatchObject({
      code: "image_not_found",
    });
    const loading = await connect(null, { areMapsLoaded: false });
    expect(await loading.set()).toMatchObject({
      outcome: "unavailable",
      code: "maps_unavailable",
    });
    expect(empty.writeFile).not.toHaveBeenCalled();
    expect(loading.writeFile).not.toHaveBeenCalled();
  });

  it("does not show players a picture that is hidden from them", async () => {
    const { set, revision, vault } = await connect(
      record({ playerVisible: true } as Partial<VaultMap>),
      { defaultVisibility: "hidden" },
    );
    expect(
      await set({ mapId: "map-mill", expectedRevision: await revision() }),
    ).toMatchObject({ outcome: "invalid", code: "image_hidden" });
    expect(vault.maps["map-mill"].assetPath).toBe("maps/old.webp");
  });

  it.each([
    [
      "hides the image",
      { ...mill, images: [{ ...coverImage, visibility: "hidden" }] },
      "image_hidden",
    ],
    ["hides the entry", { ...mill, visibility: "hidden" }, "image_hidden"],
    ["removes the image", { ...mill, image: undefined }, "image_not_found"],
    [
      "replaces the image",
      { ...mill, image: "images/other.png" },
      "image_not_found",
    ],
  ])(
    "keeps the old picture when the user %s while the file is written",
    async (_, changed, code) => {
      const before = record({ playerVisible: true } as Partial<VaultMap>);
      const { set, revision, vault, writeFile, deleteFile } = await connect(
        before,
        { entities: { mill: { ...mill, images: [coverImage] } } },
      );
      const expectedRevision = await revision();
      writeFile.mockImplementation(async () => {
        vault.entities = { mill: changed as Entity };
      });
      expect(
        await set({ mapId: "map-mill", expectedRevision, imageId: "cover" }),
      ).toMatchObject({ code });
      expect(vault.maps["map-mill"]).toEqual(before);
      expect(vault.saveMapsWithResult).not.toHaveBeenCalled();
      expect(deleteFile).toHaveBeenCalledOnce();
    },
  );

  it.each([
    ["hid the image", { images: [{ ...coverImage, visibility: "hidden" }] }],
    ["hid the entry", { images: [coverImage], visibility: "hidden" }],
    ["removed the image", { image: undefined }],
  ])("refuses when another tab %s", async (_, stored) => {
    const before = record({ playerVisible: true } as Partial<VaultMap>);
    const entry = { ...mill, images: [coverImage] };
    const { set, revision, vault, readText, deleteFile } = await connect(
      before,
      { entities: { mill: entry } },
    );
    const args = {
      mapId: "map-mill",
      expectedRevision: await revision(),
      imageId: "cover",
    };
    // Only the file has changed: this tab's memory still shows the image.
    readText.mockResolvedValue(
      stringifyEntity({ ...mill, ...stored } as never),
    );
    expect(await set(args)).toMatchObject({ code: "image_hidden" });
    expect(vault.maps["map-mill"]).toEqual(before);
    expect(deleteFile).toHaveBeenCalledOnce();

    readText.mockResolvedValue(stringifyEntity(entry as never));
    expect(await set(args)).toMatchObject({ outcome: "saved" });
  });

  it("refuses when another tab changed the maps", async () => {
    const { set, vault, deleteFile } = await connect(null, {
      areMapsCurrent: async () => false,
    });
    const reply = await set();
    expect(reply).toMatchObject({ outcome: "conflict" });
    expect(reply.message).toContain("reload");
    expect(vault.maps).toEqual({});
    expect(vault.saveMapsWithResult).not.toHaveBeenCalled();
    expect(deleteFile).toHaveBeenCalledOnce();
  });

  it("puts the old picture back when the replacement cannot be saved", async () => {
    const before = record();
    const { set, revision, vault, deleteFile, saves } = await connect(before, {
      saveMapsWithResult: vi.fn(async () => false),
    });
    expect(
      await set({ mapId: "map-mill", expectedRevision: await revision() }),
    ).toMatchObject({ outcome: "unavailable", code: "save_failed" });
    expect(vault.maps["map-mill"]).toEqual(before);
    // Another save may have stored the new path in the meantime.
    expect(deleteFile).not.toHaveBeenCalled();
    expect(saves).toEqual([]);
  });

  it("removes a half-written file, and keeps one that may be in use", async () => {
    const full = await connect(null);
    full.writeFile.mockRejectedValue(new Error("full"));
    expect(await full.set()).toMatchObject({ code: "save_failed" });
    expect(full.vault.maps).toEqual({});
    expect(full.deleteFile).toHaveBeenCalledOnce();

    const lost = await connect(null, {
      saveMapsWithResult: vi.fn().mockRejectedValue(new Error("lost")),
    });
    expect(await lost.set()).toMatchObject({ outcome: "unknown" });
    expect(lost.deleteFile).not.toHaveBeenCalled();
  });

  it("stops when the vault changes while the file is written", async () => {
    const { set, vault, writeFile, deleteFile } = await connect(null);
    writeFile.mockImplementation(async () => {
      vault.activeVaultId = "v2";
    });
    // The bridge does not answer for a vault that is no longer open.
    void set().catch(() => {});
    await vi.waitFor(() => expect(deleteFile).toHaveBeenCalledOnce());
    expect(vault.maps).toEqual({});
    expect(vault.saveMapsWithResult).not.toHaveBeenCalled();
  });
});
