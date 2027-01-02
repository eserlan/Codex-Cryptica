import { describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import {
  buildCloudBackupPayload,
  hydrateEntityContent,
  buildCloudBackupDelta,
  buildCloudBackupEditorDelta,
  DELTA_MAX_ENTITIES,
  collectAssetPaths,
  isLocalAssetPath,
} from "./cloud-backup-payload";
import { createAssetIds } from "./asset-ids";

const entity = (id: string, image?: string) =>
  ({ id, title: id, image }) as never;

/** A fetch that returns a small blob for any URL. */
const okFetch = (async () => ({
  ok: true,
  blob: async () =>
    new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }),
})) as unknown as typeof fetch;

describe("isLocalAssetPath", () => {
  it("treats vault-relative paths as local", () => {
    expect(isLocalAssetPath("assets/map.png")).toBe(true);
    expect(isLocalAssetPath("./assets/map.png")).toBe(true);
  });

  it("treats remote and inline references as external", () => {
    // These are references, not vault-owned files.
    for (const path of [
      "https://example.test/a.png",
      "http://example.test/a.png",
      "data:image/png;base64,AAAA",
      "blob:https://app/abc",
    ]) {
      expect(isLocalAssetPath(path), path).toBe(false);
    }
  });

  it("treats an empty path as not an asset", () => {
    expect(isLocalAssetPath("")).toBe(false);
  });
});

describe("files whose names clash (#6602)", () => {
  const paths = ["images/my_map.png", "images/my map.png"];

  it("sends each file's own bytes under its own id", async () => {
    const payload = await buildCloudBackupPayload(
      "Vault",
      paths.map((path, i) => entity(`e${i}`, path)),
      {
        resolveImageUrl: async (path) => path,
        fetch: (async (url: string) => ({
          ok: true,
          blob: async () => new Blob([url], { type: "image/png" }),
        })) as unknown as typeof fetch,
      },
    );
    // What the backup holds afterwards, read back as a restore does.
    const stored = new Map(
      payload.assets.map((a) => [a.assetId, new TextDecoder().decode(a.bytes)]),
    );
    expect(
      payload.bundle.assetManifest.map((a) => [a.path, stored.get(a.assetId)]),
    ).toEqual(paths.map((path) => [path, path]));
  });

  it("asks for a full save until the clashing file is stored under its own id", async () => {
    const assetIdOf = createAssetIds(paths);
    const build = (stored: string[]) =>
      buildCloudBackupDelta(
        "Vault",
        [{ kind: "entity", id: "e1", deleted: false }],
        {
          getEntity: () => entity("e1", paths[1]),
          hydrateEntities: {
            isContentLoaded: () => true,
            readFullEntity: async () => null,
          },
          uploadedAssetIds: new Set(stored),
          referencedAssetIds: [],
          assetIdOf,
        },
      );
    expect(await build(["images_my_map.png"])).toBeNull();
    expect(await build(paths.map(assetIdOf))).not.toBeNull();
  });
});

describe("collectAssetPaths", () => {
  it("de-duplicates paths shared by several entities", () => {
    const paths = collectAssetPaths([
      entity("a", "assets/shared.png"),
      entity("b", "assets/shared.png"),
      entity("c", "assets/other.png"),
    ]);
    expect(paths.sort()).toEqual(["assets/other.png", "assets/shared.png"]);
  });

  it("ignores entities with no image and external references", () => {
    expect(
      collectAssetPaths([
        entity("a"),
        entity("b", "https://example.test/x.png"),
      ]),
    ).toEqual([]);
  });

  it("collects an entity thumbnail as well as its image", () => {
    // A thumbnail is a separate vault file; missing it leaves broken previews
    // in the restored vault.
    const paths = collectAssetPaths([
      { id: "a", image: "assets/full.png", thumbnail: "assets/thumb.png" },
    ] as never);
    expect(paths.sort()).toEqual(["assets/full.png", "assets/thumb.png"]);
  });

  it("collects a map's fog-of-war mask", () => {
    // Restoring without the mask reveals every area the GM had hidden, so a
    // missing mask leaks more than it loses.
    const paths = collectAssetPaths(
      [],
      [
        {
          id: "m1",
          assetPath: "maps/fens.jpg",
          fogOfWar: { maskPath: "maps/fens_mask.png" },
        },
      ],
    );
    expect(paths.sort()).toEqual(["maps/fens.jpg", "maps/fens_mask.png"]);
  });

  it("handles a map with no fog of war", () => {
    expect(
      collectAssetPaths([], [{ id: "m1", assetPath: "maps/fens.jpg" }]),
    ).toEqual(["maps/fens.jpg"]);
  });

  it("collects a map's background image", () => {
    const paths = collectAssetPaths(
      [],
      [
        { id: "m1", assetPath: "maps/fens.jpg" },
        { id: "m2", assetPath: "https://example.test/remote.jpg" },
      ],
    );
    expect(paths).toEqual(["maps/fens.jpg"]);
  });

  it("collects local image and thumbnail paths from entity.images attachments (#6598)", () => {
    const paths = collectAssetPaths([
      {
        id: "tavern",
        image: "images/exterior.webp",
        images: [
          {
            id: "img_ext",
            image: "images/exterior.webp",
            thumbnail: "images/exterior_thumb.webp",
          },
          {
            id: "img_cellar",
            image: "images/cellar.webp",
            thumbnail: "images/cellar_thumb.webp",
          },
          {
            id: "img_remote",
            image: "https://example.test/remote.webp",
          },
        ],
      } as never,
    ]);
    expect(paths.sort()).toEqual([
      "images/cellar.webp",
      "images/cellar_thumb.webp",
      "images/exterior.webp",
      "images/exterior_thumb.webp",
    ]);
  });
});

describe("buildCloudBackupPayload", () => {
  it("includes adventures and their referenced snapshot bytes only after explicit inclusion", async () => {
    const choice = {
      version: 1,
      override: {
        kind: "snapshot",
        path: "images/artwork_keep.png",
        mime: "image/png",
        bytes: 3,
        width: 1,
        height: 1,
        sha256:
          "039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81",
      },
    };
    const source = { id: "e1", title: "Place", adventureArtwork: choice };
    const adventure = {
      id: "a1",
      artwork: {
        version: 1,
        associations: [
          { subject: { kind: "place", id: "p1" }, association: choice },
        ],
      },
    };
    const readAdventures = vi.fn(async () => [adventure]);
    const result = await buildCloudBackupPayload("V", [source], {
      resolveImageUrl: async () => "blob:x",
      fetch: okFetch,
      digestSnapshot: async (bytes) =>
        createHash("sha256").update(bytes).digest("hex"),
      adventureInclusion: { consented: true, readAdventures },
    });
    expect(readAdventures).toHaveBeenCalledOnce();
    expect(result.bundle.adventures).toEqual([adventure]);
    expect(result.bundle.entities[0].adventureArtwork).toEqual(choice);
    expect(result.bundle.assetManifest.map((asset) => asset.path)).toEqual([
      "images/artwork_keep.png",
    ]);
  });
  it("fails the full snapshot if a required private snapshot cannot be read", async () => {
    const choice = {
      version: 1,
      override: {
        kind: "snapshot",
        path: "images/artwork_keep.png",
        mime: "image/png",
        bytes: 3,
        width: 1,
        height: 1,
        sha256: "a".repeat(64),
      },
    };
    await expect(
      buildCloudBackupPayload("V", [{ id: "e1", adventureArtwork: choice }], {
        resolveImageUrl: async () => null,
        adventureInclusion: { consented: true, readAdventures: async () => [] },
      }),
    ).rejects.toThrow("snapshot");
  });
  it("rejects a private snapshot whose bytes do not match its saved digest", async () => {
    const choice = {
      version: 1,
      override: {
        kind: "snapshot",
        path: "images/artwork_keep.png",
        mime: "image/png",
        bytes: 3,
        width: 1,
        height: 1,
        sha256: "a".repeat(64),
      },
    };
    await expect(
      buildCloudBackupPayload("V", [{ id: "e1", adventureArtwork: choice }], {
        resolveImageUrl: async () => "blob:x",
        fetch: okFetch,
        digestSnapshot: async (bytes) =>
          createHash("sha256").update(bytes).digest("hex"),
        adventureInclusion: { consented: true, readAdventures: async () => [] },
      }),
    ).rejects.toThrow("snapshot");
  });
  it("omits private adventure artwork before consent without mutating local records", async () => {
    const record = {
      id: "e1",
      title: "Place",
      image: "images/ordinary.png",
      adventureArtwork: {
        version: 1,
        override: { kind: "snapshot", path: "images/artwork_private.png" },
      },
    };
    const result = await buildCloudBackupPayload("V", [record], {
      resolveImageUrl: async () => "blob:x",
      fetch: okFetch,
    });
    expect(result.bundle.entities[0]).not.toHaveProperty("adventureArtwork");
    expect(result.bundle.assetManifest.map((entry) => entry.path)).toEqual([
      "images/ordinary.png",
    ]);
    expect(record.adventureArtwork.override.path).toBe(
      "images/artwork_private.png",
    );
  });
  it("never uploads private snapshots referenced as ordinary entity images before consent", async () => {
    const path = "images/artwork_private.png";
    const resolveImageUrl = vi.fn(async () => "blob:x");
    const result = await buildCloudBackupPayload(
      "V",
      [{ id: "e1", image: path } as never],
      { resolveImageUrl, fetch: okFetch },
    );
    expect(result.bundle.entities[0]).not.toHaveProperty("image");
    expect(result.bundle.assetManifest).toEqual([]);
    expect(resolveImageUrl).not.toHaveBeenCalled();
    await expect(
      buildCloudBackupPayload(
        "V",
        [],
        { resolveImageUrl, fetch: okFetch },
        { maps: [{ id: "m1", fogOfWar: { maskPath: path } }] },
      ),
    ).rejects.toThrow("private adventure artwork");
    expect(resolveImageUrl).not.toHaveBeenCalled();
  });
  it("includes the entities and every readable asset", async () => {
    // The consent screen promises media, so entities alone is not enough.
    const result = await buildCloudBackupPayload(
      "The Saltmere Fens",
      [entity("e1", "assets/map.png")],
      { resolveImageUrl: async () => "blob:x", fetch: okFetch },
    );

    expect(result.vaultTitle).toBe("The Saltmere Fens");
    expect(result.bundle.entities).toHaveLength(1);
    expect(result.assets).toHaveLength(1);
    expect(result.assets[0].assetId).toBe("assets_map.png");
    expect([...result.assets[0].bytes]).toEqual([1, 2, 3]);
    expect(result.assets[0].mimeType).toBe("image/png");
    expect(result.skippedAssets).toEqual([]);
  });

  it("emits hydrate and build timings with counts", async () => {
    const timings: { stage: string; count?: number }[] = [];
    const result = await buildCloudBackupPayload(
      "V",
      [entity("e1", "assets/map.png")],
      {
        resolveImageUrl: async () => "blob:x",
        fetch: okFetch,
        hydrateEntities: {
          isContentLoaded: () => false,
          readFullEntity: async (id: string) => entity(id),
        },
        onTiming: (timing) => timings.push(timing),
      },
    );

    expect(result.bundle.entities).toHaveLength(1);
    expect(timings.map((timing) => timing.stage)).toEqual(["hydrate", "build"]);
    for (const timing of timings) {
      expect(timing.count).toBe(1);
    }
  });

  it("derives stage durations from an injected clock", async () => {
    let tick = 1000;
    const clock = { now: () => (tick += 250) };
    const timings: { stage: string; durationMs: number }[] = [];
    await buildCloudBackupPayload("V", [entity("e1")], {
      clock,
      resolveImageUrl: async () => "blob:x",
      fetch: okFetch,
      onTiming: (timing) => timings.push(timing),
    });

    expect(timings).toHaveLength(1);
    expect(timings[0].durationMs).toBeGreaterThan(0);
    expect(timings[0].durationMs % 250).toBe(0);
  });

  it("falls back to the real clock when none is injected", async () => {
    const timings: { durationMs: number }[] = [];
    await buildCloudBackupPayload("V", [entity("e1")], {
      resolveImageUrl: async () => "blob:x",
      fetch: okFetch,
      onTiming: (timing) => timings.push(timing),
    });

    expect(timings[0].durationMs).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(timings[0].durationMs)).toBe(true);
  });

  it("emits no hydrate stage when there is nothing to hydrate", async () => {
    const timings: { stage: string }[] = [];
    await buildCloudBackupPayload("V", [entity("e1")], {
      resolveImageUrl: async () => "blob:x",
      fetch: okFetch,
      onTiming: (timing) => timings.push(timing),
    });

    expect(timings.map((timing) => timing.stage)).toEqual(["build"]);
  });

  it("records the manifest so restore knows where each file belongs", async () => {
    const result = await buildCloudBackupPayload(
      "V",
      [entity("e1", "assets/map.png")],
      { resolveImageUrl: async () => "blob:x", fetch: okFetch },
    );
    expect(result.bundle.assetManifest).toEqual([
      {
        assetId: "assets_map.png",
        path: "assets/map.png",
        mimeType: "image/png",
      },
    ]);
  });

  it("skips an unreadable image rather than failing the whole backup", async () => {
    // One broken file must not cost the user their backup — but it must be
    // reported, so the save is never described as complete when it is not.
    const result = await buildCloudBackupPayload(
      "V",
      [entity("e1", "assets/broken.png"), entity("e2", "assets/ok.png")],
      {
        resolveImageUrl: async (path) =>
          path.includes("broken") ? null : "blob:x",
        fetch: okFetch,
      },
    );

    expect(result.skippedAssets).toEqual(["assets/broken.png"]);
    expect(result.assets).toHaveLength(1);
    expect(result.bundle.entities).toHaveLength(2);
  });

  it("skips an asset whose fetch fails", async () => {
    const result = await buildCloudBackupPayload("V", [entity("e1", "a.png")], {
      resolveImageUrl: async () => "blob:x",
      fetch: (async () => ({
        ok: false,
        status: 404,
      })) as unknown as typeof fetch,
    });
    expect(result.skippedAssets).toEqual(["a.png"]);
  });

  it("produces an empty asset set for a vault with no media", async () => {
    const resolveImageUrl = vi.fn();
    const result = await buildCloudBackupPayload("V", [entity("e1")], {
      resolveImageUrl,
      fetch: okFetch,
    });
    expect(result.assets).toEqual([]);
    expect(resolveImageUrl).not.toHaveBeenCalled();
  });

  it("keeps a large asset as raw bytes rather than expanding it", async () => {
    // Base64 would add a third to every byte and force the whole vault through
    // one JSON body; the bytes are passed straight through for its own upload.
    const big = new Uint8Array(300_000).fill(65);
    const result = await buildCloudBackupPayload(
      "V",
      [entity("e1", "big.png")],
      {
        resolveImageUrl: async () => "blob:x",
        fetch: (async () => ({
          ok: true,
          blob: async () => new Blob([big], { type: "image/png" }),
        })) as unknown as typeof fetch,
      },
    );
    expect(result.assets[0].bytes.byteLength).toBe(300_000);
    expect(result.skippedAssets).toEqual([]);
  });
});

describe("buildCloudBackupPayload with maps and canvases", () => {
  it("carries maps and canvases in the bundle", async () => {
    const result = await buildCloudBackupPayload(
      "V",
      [entity("e1")],
      { resolveImageUrl: async () => "blob:x", fetch: okFetch },
      { maps: [{ id: "m1" }], canvases: [{ id: "c1" }] },
    );

    expect(result.bundle.maps).toEqual([{ id: "m1" }]);
    expect(result.bundle.canvases).toEqual([{ id: "c1" }]);
  });

  it("uploads a map's background image alongside entity media", async () => {
    const result = await buildCloudBackupPayload(
      "V",
      [entity("e1", "assets/portrait.png")],
      { resolveImageUrl: async () => "blob:x", fetch: okFetch },
      { maps: [{ id: "m1", assetPath: "maps/fens.jpg" }] },
    );

    expect(result.bundle.assetManifest.map((a) => a.path).sort()).toEqual([
      "assets/portrait.png",
      "maps/fens.jpg",
    ]);
  });

  it("defaults to empty maps and canvases when none are passed", async () => {
    const result = await buildCloudBackupPayload("V", [entity("e1")], {
      resolveImageUrl: async () => "blob:x",
      fetch: okFetch,
    });

    expect(result.bundle.maps).toEqual([]);
    expect(result.bundle.canvases).toEqual([]);
  });
});

describe("buildCloudBackupPayload with session journals (spec 163-session-journal, FR-016)", () => {
  it("carries session journals in the bundle", async () => {
    const journal = { id: "j1", vaultId: "v1", status: "active" };
    const result = await buildCloudBackupPayload(
      "V",
      [entity("e1")],
      { resolveImageUrl: async () => "blob:x", fetch: okFetch },
      { sessionJournals: [journal] },
    );

    expect(result.bundle.sessionJournals).toEqual([journal]);
  });

  it("defaults to an empty array when no journals are passed (old backups, or a vault with none)", async () => {
    const result = await buildCloudBackupPayload("V", [entity("e1")], {
      resolveImageUrl: async () => "blob:x",
      fetch: okFetch,
    });

    expect(result.bundle.sessionJournals).toEqual([]);
  });
});

describe("hydrateEntityContent", () => {
  /**
   * Models the real store: entities start with the 280-char warm-start preview
   * in `content`; a read returns the full record without touching the store.
   */
  const makeVault = (
    bodies: Record<string, string>,
    unreadable: string[] = [],
    loadedIds: string[] = [],
  ) => {
    const loaded = new Set<string>(loadedIds);
    const records: Record<string, any> = {};
    for (const id of Object.keys(bodies)) {
      records[id] = { id, title: id, content: `${id} preview…` };
    }
    const snapshot = { ...records };
    const reads: string[] = [];
    return {
      records,
      snapshot,
      reads,
      hydrator: {
        isContentLoaded: (id: string) => loaded.has(id),
        readFullEntity: async (id: string) => {
          reads.push(id);
          if (unreadable.includes(id)) throw new Error("unreadable");
          return { ...records[id], content: bodies[id] };
        },
      },
    };
  };

  it("replaces the warm-start preview with the full markdown", async () => {
    const vault = makeVault({
      a: "# Aldric\n\nFull lore body.\n",
      b: "# Brine\n\nMore lore.\n",
    });

    const result = await hydrateEntityContent(
      Object.values(vault.records) as never,
      vault.hydrator,
    );

    expect(result.entities.map((e: any) => e.content)).toEqual([
      "# Aldric\n\nFull lore body.\n",
      "# Brine\n\nMore lore.\n",
    ]);
    expect(result.skippedEntities).toEqual([]);
  });

  it("never writes hydrated bodies into the live records", async () => {
    const vault = makeVault({ a: "full a", b: "full b" });

    await hydrateEntityContent(
      Object.values(vault.records) as never,
      vault.hydrator,
    );

    expect(vault.records).toEqual(vault.snapshot);
    expect(vault.records.a.content).toBe("a preview…");
  });

  it("leaves already-loaded entities untouched", async () => {
    const vault = makeVault({ a: "full" }, [], ["a"]);

    await hydrateEntityContent(
      Object.values(vault.records) as never,
      vault.hydrator,
    );

    expect(vault.reads).toEqual([]);
  });

  it("reports and omits an unreadable entity", async () => {
    const vault = makeVault({ a: "full a", b: "full b" }, ["b"]);

    const result = await hydrateEntityContent(
      Object.values(vault.records) as never,
      vault.hydrator,
    );

    expect(result.skippedEntities).toEqual(["b"]);
    expect((result.entities[0] as any).content).toBe("full a");
    expect(result.entities.map((entity: any) => entity.id)).toEqual(["a"]);
  });

  it("reports an entity returning null as skipped", async () => {
    const vault = makeVault({ a: "full a", b: "full b" });
    vault.hydrator.readFullEntity = async (id: string) => {
      if (id === "b") return null;
      return { ...vault.records[id], content: "full a" };
    };

    const result = await hydrateEntityContent(
      Object.values(vault.records) as never,
      vault.hydrator,
    );

    expect(result.skippedEntities).toEqual(["b"]);
    expect((result.entities[0] as any).content).toBe("full a");
    expect(result.entities.map((entity: any) => entity.id)).toEqual(["a"]);
  });

  it("stops reading once the build is aborted", async () => {
    const bodies: Record<string, string> = {};
    for (let i = 0; i < 20; i++) bodies[`e${i}`] = `body ${i}`;
    const vault = makeVault(bodies);
    const controller = new AbortController();
    const readFullEntity = vault.hydrator.readFullEntity;
    vault.hydrator.readFullEntity = async (id: string) => {
      if (vault.reads.length === 3) controller.abort();
      return readFullEntity(id);
    };

    await hydrateEntityContent(
      Object.values(vault.records) as never,
      vault.hydrator,
      1,
      controller.signal,
    );

    expect(vault.reads.length).toBeLessThan(20);
  });

  it("preserves order under bounded concurrency", async () => {
    const bodies: Record<string, string> = {};
    for (let i = 0; i < 25; i++) bodies[`e${i}`] = `body ${i}`;
    const vault = makeVault(bodies);

    const result = await hydrateEntityContent(
      Object.values(vault.records) as never,
      vault.hydrator,
      4,
    );

    expect(result.entities.map((e: any) => e.id)).toEqual(Object.keys(bodies));
    expect(result.entities.map((e: any) => e.content)).toEqual(
      Object.values(bodies),
    );
  });
});

describe("buildCloudBackupPayload content fidelity", () => {
  it("backs up the full markdown, never the preview", async () => {
    // The regression: the snapshot took whatever was in memory, which on a
    // warm start is a whitespace-collapsed 280-char preview.
    const records: Record<string, any> = {
      npc: { id: "npc", title: "npc", content: "npc preview…" },
    };
    const loaded = new Set<string>();

    const payload = await buildCloudBackupPayload(
      "Vault",
      Object.values(records) as never,
      {
        resolveImageUrl: async () => null,
        fetch: okFetch,
        hydrateEntities: {
          isContentLoaded: (id) => loaded.has(id),
          readFullEntity: async (id) => ({
            ...records[id],
            content: "# Aldric\n\nThe whole body.\n",
          }),
        },
      },
    );

    expect(payload.bundle.entities[0].content).toBe(
      "# Aldric\n\nThe whole body.\n",
    );
    expect(payload.skippedEntities).toEqual([]);
  });

  it("omits an unreadable preview from the backup bundle", async () => {
    const records: Record<string, any> = {
      readable: { id: "readable", content: "readable preview" },
      unreadable: { id: "unreadable", content: "unreadable preview" },
    };

    const payload = await buildCloudBackupPayload(
      "Vault",
      Object.values(records) as never,
      {
        resolveImageUrl: async () => null,
        fetch: okFetch,
        hydrateEntities: {
          isContentLoaded: () => false,
          readFullEntity: async (id) => {
            if (id === "unreadable") throw new Error("unreadable");
            return { ...records[id], content: "# Readable full markdown" };
          },
        },
      },
    );

    expect(payload.bundle.entities).toEqual([
      { id: "readable", content: "# Readable full markdown" },
    ]);
    expect(
      payload.bundle.entities.some((entity) =>
        entity.content?.includes("unreadable preview"),
      ),
    ).toBe(false);
    expect(payload.skippedEntities).toEqual(["unreadable"]);
  });

  it("still builds a payload when no hydrator is injected", async () => {
    const payload = await buildCloudBackupPayload("Vault", [entity("a")], {
      resolveImageUrl: async () => null,
      fetch: okFetch,
    });

    expect(payload.bundle.entities).toHaveLength(1);
    expect(payload.skippedEntities).toEqual([]);
  });
});

describe("buildCloudBackupDelta (#3354)", () => {
  const vaultOf = (count: number, extra: Record<string, any> = {}) => {
    const records: Record<string, any> = {};
    for (let i = 0; i < count; i++) {
      records[`e${i}`] = { id: `e${i}`, title: `E${i}`, content: "preview" };
    }
    Object.assign(records, extra);
    const reads: string[] = [];
    return {
      records,
      reads,
      deps: {
        getEntity: (id: string) => records[id],
        hydrateEntities: {
          isContentLoaded: (id: string) => id === "loaded",
          readFullEntity: async (id: string) => {
            reads.push(id);
            if (id === "unreadable") throw new Error("gone");
            if (id === "missing") return null;
            return { ...records[id], content: `full ${id}` };
          },
        },
        uploadedAssetIds: new Set<string>(["known.png"]),
        referencedAssetIds: ["known.png"],
      },
    };
  };
  const change = (id: string, deleted = false) => ({
    kind: "entity" as const,
    id,
    deleted,
  });

  it("omits artwork metadata from entity deltas while retaining local fields", async () => {
    const artwork = {
      version: 1,
      override: { kind: "snapshot", path: "images/artwork_private.png" },
    };
    const vault = vaultOf(0, {
      loaded: { id: "loaded", title: "L", adventureArtwork: artwork },
    });
    const delta = await buildCloudBackupDelta(
      "V",
      [change("loaded")],
      vault.deps as never,
    );
    expect(delta?.upserts[0]).not.toHaveProperty("adventureArtwork");
    expect(vault.records.loaded.adventureArtwork).toBe(artwork);
  });

  it("reads only the changed entities of a large vault", async () => {
    const vault = vaultOf(1600);

    const delta = await buildCloudBackupDelta(
      "Vault",
      [change("e1"), change("e2"), change("e3")],
      vault.deps as never,
    );

    expect(vault.reads).toEqual(["e1", "e2", "e3"]);
    expect(delta?.upserts.map((e: any) => e.content)).toEqual([
      "full e1",
      "full e2",
      "full e3",
    ]);
    expect(delta?.deletes).toEqual([]);
    expect(delta?.assetIds).toEqual(["known.png"]);
    expect(delta).not.toHaveProperty("mapUpserts");
    expect(delta).not.toHaveProperty("canvasUpserts");
  });

  it("uses an already-loaded body without reading it again", async () => {
    const vault = vaultOf(0, {
      loaded: { id: "loaded", title: "L", content: "in memory" },
    });

    const delta = await buildCloudBackupDelta(
      "Vault",
      [change("loaded")],
      vault.deps as never,
    );

    expect(vault.reads).toEqual([]);
    expect((delta?.upserts[0] as any).content).toBe("in memory");
  });

  it("sends tombstones and vanished entities as deletes", async () => {
    const vault = vaultOf(2);

    const delta = await buildCloudBackupDelta(
      "Vault",
      [change("e0", true), change("never-existed")],
      vault.deps as never,
    );

    expect(delta?.deletes).toEqual(["e0", "never-existed"]);
    expect(delta?.upserts).toEqual([]);
    expect(vault.reads).toEqual([]);
  });

  it("sends the current asset references so deleted media is pruned", async () => {
    const vault = vaultOf(0);
    vault.deps.referencedAssetIds = ["still-used.png"];

    const delta = await buildCloudBackupDelta(
      "Vault",
      [change("deleted", true)],
      vault.deps as never,
    );

    expect(delta?.deletes).toEqual(["deleted"]);
    expect(delta?.assetIds).toEqual(["still-used.png"]);
  });

  it("sends only the changed maps and canvases, as whole items by id", async () => {
    const vault = vaultOf(0);
    const m1 = { id: "m1", name: "One", pins: [] };
    const m2 = { id: "m2", name: "Two", pins: [] };
    const c1 = { id: "c1", name: "Plot", nodes: [], lastModified: 9 };
    const c2 = { id: "c2", name: "Cast", nodes: [], lastModified: 1 };

    const delta = await buildCloudBackupDelta(
      "Vault",
      [
        { kind: "maps", id: "*", deleted: false },
        { kind: "canvas", id: "c1", deleted: false },
        { kind: "canvas", id: "c2", deleted: false },
      ],
      vault.deps as never,
      {
        maps: [m1, { ...m2, pins: ["p"] }],
        canvases: [c1, c2],
        // m1 matches its base, so it is an echo; m2 changed; m3 has no map left.
        mapBases: { m1, m2, m3: { id: "m3", name: "Gone" } },
        canvasBases: {
          c1: { ...c1, lastModified: 1 },
          c2: { ...c2, name: "Old" },
        },
      },
    );

    expect(delta?.mapUpserts).toEqual([
      { item: { ...m2, pins: ["p"] }, assets: [] },
    ]);
    expect(delta?.mapDeletes).toEqual(["m3"]);
    expect(delta?.canvasUpserts).toEqual([{ item: c2 }]);
    expect(delta).not.toHaveProperty("maps");
    expect(delta).not.toHaveProperty("canvases");
  });

  it("sends a map with no base and a canvas that was deleted", async () => {
    const vault = vaultOf(0);
    const fresh = { id: "new", name: "New", pins: [] };
    const delta = await buildCloudBackupDelta(
      "Vault",
      [
        { kind: "maps", id: "*", deleted: false },
        { kind: "canvas", id: "c9", deleted: true },
      ],
      vault.deps as never,
      { maps: [fresh], canvases: [] },
    );
    expect(delta?.mapUpserts?.map((u) => u.item.id)).toEqual(["new"]);
    expect(delta?.canvasDeletes).toEqual(["c9"]);
  });

  it("forces a map named by its own row even when it matches its base", async () => {
    const vault = vaultOf(0);
    const map = { id: "m1", name: "One" };
    const delta = await buildCloudBackupDelta(
      "Vault",
      [{ kind: "maps", id: "m1", deleted: false }],
      vault.deps as never,
      { maps: [map], mapBases: { m1: map } },
    );
    expect(delta?.mapUpserts).toEqual([{ item: map, assets: [] }]);
  });

  it("lists a map's file ids in the delta and in assetIds", async () => {
    const vault = vaultOf(0);
    const assets = [
      {
        path: "maps/m1.webp",
        assetId: "maps_m1.webp--abc",
        mimeType: "image/webp",
      },
    ];
    const delta = await buildCloudBackupDelta(
      "Vault",
      [{ kind: "maps", id: "m1", deleted: false }],
      vault.deps as never,
      {
        maps: [{ id: "m1", name: "One" }],
        prepareMapAssets: async () => assets,
      },
    );
    expect(delta?.mapUpserts?.[0].assets).toEqual(assets);
    expect(delta?.assetIds).toEqual(["known.png", "maps_m1.webp--abc"]);
  });

  it("leaves out a map whose files cannot be sent and keeps its row pending", async () => {
    const vault = vaultOf(0);
    const rows = [
      { kind: "maps" as const, id: "bad", deleted: false },
      { kind: "maps" as const, id: "good", deleted: false },
      { kind: "canvas" as const, id: "c1", deleted: false },
    ];
    const delta = await buildCloudBackupDelta(
      "Vault",
      rows,
      vault.deps as never,
      {
        maps: [
          { id: "bad", name: "Bad" },
          { id: "good", name: "Good" },
        ],
        canvases: [{ id: "c1", name: "Plot" }],
        prepareMapAssets: async (map) =>
          (map as { id: string }).id === "bad" ? null : [],
      },
    );
    expect(delta?.mapUpserts?.map((u) => u.item.id)).toEqual(["good"]);
    expect(delta?.canvasUpserts?.map((u) => u.item.id)).toEqual(["c1"]);
    expect(delta?.held).toEqual([rows[0]]);
  });

  it("asks for a full upload when it cannot send a faithful delta", async () => {
    const vault = vaultOf(DELTA_MAX_ENTITIES + 1, {
      pictured: { id: "pictured", title: "P", image: "new.png" },
      known: { id: "known", title: "K", image: "known.png" },
      unreadable: { id: "unreadable", title: "U" },
      missing: { id: "missing", title: "M" },
    });
    const deps = vault.deps as never;
    const many = Object.keys(vault.records)
      .slice(0, DELTA_MAX_ENTITIES + 1)
      .map((id) => change(id));

    expect(
      await buildCloudBackupDelta(
        "Vault",
        [{ kind: "full", id: "*", deleted: false }],
        deps,
      ),
    ).toBeNull();
    expect(await buildCloudBackupDelta("Vault", many, deps)).toBeNull();
    expect(
      await buildCloudBackupDelta("Vault", [change("pictured")], deps),
    ).toBeNull();
    expect(
      await buildCloudBackupDelta("Vault", [change("unreadable")], deps),
    ).toBeNull();
    expect(
      await buildCloudBackupDelta("Vault", [change("missing")], deps),
    ).toBeNull();
    // An image the backup already holds does not force a full upload.
    expect(
      await buildCloudBackupDelta("Vault", [change("known")], deps),
    ).not.toBeNull();
  });
});

describe("buildCloudBackupEditorDelta (shared vault member)", () => {
  const records: Record<string, any> = {
    a: { id: "a", title: "A", content: "x" },
    pic: { id: "pic", title: "Pic", content: "x", image: "images/new.png" },
    old: { id: "old", title: "Old", content: "x", image: "images/known.png" },
    bad: { id: "bad", title: "Bad", content: "x" },
  };
  const deps = (signal?: AbortSignal) => ({
    getEntity: (id: string) => records[id],
    hydrateEntities: {
      isContentLoaded: (id: string) => id !== "bad",
      readFullEntity: async () => {
        throw new Error("unreadable");
      },
    },
    uploadedAssetIds: new Set<string>(["images_known.png"]),
    referencedAssetIds: ["images_known.png"],
    signal,
  });
  const entity = (id: string, deleted = false) => ({
    kind: "entity" as const,
    id,
    deleted,
  });

  it("sends entities that need no new media, with maps and canvases", async () => {
    const rows = [
      entity("a"),
      entity("pic"),
      entity("old"),
      entity("bad"),
      entity("gone", true),
      { kind: "maps" as const, id: "*", deleted: false },
      { kind: "canvas" as const, id: "c", deleted: false },
    ];
    const { delta, sent } = await buildCloudBackupEditorDelta(
      "V",
      rows,
      deps() as never,
      { maps: [{ id: "m1", name: "One" }], canvases: [{ id: "c", name: "C" }] },
    );
    expect(sent.map((row) => row.id)).toEqual(["a", "old", "gone", "*", "c"]);
    expect(delta?.upserts.map((u) => u.id)).toEqual(["a", "old"]);
    expect(delta?.deletes).toEqual(["gone"]);
    expect(delta?.mapUpserts?.map((u) => u.item.id)).toEqual(["m1"]);
    expect(delta?.canvasUpserts?.map((u) => u.item.id)).toEqual(["c"]);
    expect(delta).not.toHaveProperty("maps");
    expect(delta).not.toHaveProperty("canvases");
  });

  it("sends maps and canvases when only they are pending", async () => {
    const { delta, sent } = await buildCloudBackupEditorDelta(
      "V",
      [{ kind: "maps", id: "*", deleted: false }],
      deps() as never,
      { maps: [{ id: "m1", name: "One" }] },
    );
    expect(delta?.mapUpserts?.map((u) => u.item.id)).toEqual(["m1"]);
    expect(sent).toHaveLength(1);
  });

  it("keeps a map whose files fail pending while the rest goes", async () => {
    const rows = [
      { kind: "maps" as const, id: "m1", deleted: false },
      entity("a"),
    ];
    const { delta, sent } = await buildCloudBackupEditorDelta(
      "V",
      rows,
      deps() as never,
      { maps: [{ id: "m1", name: "One" }], prepareMapAssets: async () => null },
    );
    expect(delta?.upserts.map((u) => u.id)).toEqual(["a"]);
    expect(delta).not.toHaveProperty("mapUpserts");
    expect(sent).toEqual([rows[1]]);
  });

  it("caps the delta and keeps the extra rows pending", async () => {
    const many = Array.from({ length: 205 }, (_, i) => {
      records[`m${i}`] = { id: `m${i}`, title: "M", content: "x" };
      return entity(`m${i}`);
    });
    const { delta, sent } = await buildCloudBackupEditorDelta(
      "V",
      many,
      deps() as never,
    );
    expect(sent).toHaveLength(200);
    expect(delta?.upserts).toHaveLength(200);
  });

  it("sends nothing when aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    expect(
      await buildCloudBackupEditorDelta(
        "V",
        [entity("a")],
        deps(controller.signal) as never,
      ),
    ).toEqual({ delta: null, sent: [] });
  });
});
