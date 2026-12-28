import { describe, expect, it } from "vitest";
import {
  EntitySchema,
  GuestBundleSchema,
  sanitizePlayerSafeEntity,
  type Entity,
} from "schema";
import { GuestExporter } from "@codex/vault-engine";
import {
  createMemoryStorage,
  enableCloudBackup,
  getLocalCloudBackupRecord,
  pushVaultToCloudBackup,
  restoreVaultFromCloudBackup,
  type CloudBackupRuntime,
} from "@codex/cloud-backup-sync";
import { parseMarkdown, stringifyEntity } from "#lib/utils/markdown.js";
import { collectAssetPaths } from "#lib/services/cloud-backup-payload.js";
import { omitArtworkForBackup } from "#lib/services/cloud-backup-artwork.js";
import { buildGuestFileAllowlist } from "#lib/cloud-bridge/p2p/handlers/file-access-policy.js";
import {
  handleCommitCloudBackup,
  handleEnableCloudBackup,
  handleGetCloudBackupBundle,
  handleGetCloudBackupStatus,
  type CloudBackupEnv,
} from "../../../../workers/oracle-proxy/src/cloud-backup";
import { Bucket } from "../../../../workers/oracle-proxy/src/__tests__/r2-memory-bucket";

function runtimeFor(env: CloudBackupEnv): CloudBackupRuntime {
  return {
    baseUrl: "https://worker.test",
    storage: createMemoryStorage(),
    fetch: (async (url: string, init?: RequestInit) => {
      const request = new Request(url, init);
      const parts = new URL(url).pathname.split("/").filter(Boolean);
      const [, , backupId, action] = parts;
      if (backupId === "enable") return handleEnableCloudBackup(request, env);
      if (action === "commit")
        return handleCommitCloudBackup(request, env, backupId);
      if (action === "bundle")
        return handleGetCloudBackupBundle(request, env, backupId);
      if (action === "status")
        return handleGetCloudBackupStatus(request, env, backupId);
      return new Response("Not found", { status: 404 });
    }) as never,
  };
}

describe("entity multi-image cross-layer contract (#6598)", () => {
  it("preserves visible images across Markdown and Cloud Backup while stripping hidden images and GM provenance from Guest/P2P exports", async () => {
    const GM_SECRET = "SECRET-STASH-BEHIND-THE-BARREL";
    const SHA_SOURCE = "1".repeat(64);
    const SHA_STORED = "2".repeat(64);

    const tavern: Entity = EntitySchema.parse({
      id: "crooked-copper",
      type: "place",
      title: "The Crooked Copper",
      labels: [],
      aliases: [],
      connections: [],
      content: "A warm dockside tavern.",
      image: "images/tavern_exterior.webp",
      thumbnail: "images/tavern_exterior_thumb.webp",
      imageFocus: "center",
      images: [
        {
          id: "img_exterior",
          image: "images/tavern_exterior.webp",
          thumbnail: "images/tavern_exterior_thumb.webp",
          role: "exterior",
          label: "Tavern Exterior",
          visibility: "visible",
          width: 1600,
          height: 1000,
          mimeType: "image/webp",
          sha256: SHA_STORED,
          provenance: {
            kind: "commissioned",
            creator: "A. Artist",
            license: "All rights reserved",
            sourceSha256: SHA_SOURCE,
            seed: "gm-seed-123",
            internalNotes: GM_SECRET,
          },
          createdAt: 1700000000000,
          updatedAt: 1700000000000,
        },
        {
          id: "img_cellar",
          image: "images/tavern_cellar.webp",
          thumbnail: "images/tavern_cellar_thumb.webp",
          role: "floorplan",
          label: "Smuggler Cellar",
          visibility: "hidden",
          provenance: {
            kind: "external",
            sourceLabel: "GM Floorplan",
            internalNotes: GM_SECRET,
          },
          createdAt: 1700000001000,
          updatedAt: 1700000001000,
        },
        {
          id: "img_private_snap",
          image: "images/artwork_snap999.webp",
          role: "handout",
          visibility: "visible",
          createdAt: 1700000002000,
          updatedAt: 1700000002000,
        },
      ],
    });

    // 1. Markdown round-trip preserves full multi-image metadata and provenance.
    const md = stringifyEntity(tavern);
    const parsedMd = parseMarkdown(md);
    const reparsed = EntitySchema.parse({
      ...parsedMd.metadata,
      content: parsedMd.content,
    });
    expect(reparsed.images).toHaveLength(3);
    expect(reparsed.images![0].provenance?.internalNotes).toBe(GM_SECRET);

    // 2. Player-safe sanitization + GuestExporter + GuestBundleSchema strip hidden & private images and GM provenance.
    const known = new Set([reparsed.id]);
    const sanitized = sanitizePlayerSafeEntity(reparsed, known, known);
    expect(sanitized.images).toHaveLength(1);
    expect(sanitized.images![0].id).toBe("img_exterior");
    expect(sanitized.images![0].provenance).toEqual({
      kind: "commissioned",
      creator: "A. Artist",
      license: "All rights reserved",
    });
    expect(JSON.stringify(sanitized)).not.toContain(GM_SECRET);

    const guestBundle = GuestExporter.export({
      entities: [reparsed],
      defaultVisibility: "visible",
      publishId: "pub-1",
      vaultTitle: "Harbor",
      publisherVersion: "1.0.0",
    });
    expect(GuestBundleSchema.safeParse(guestBundle).success).toBe(true);
    expect(guestBundle.entities[0].images).toHaveLength(1);
    expect(JSON.stringify(guestBundle)).not.toContain("tavern_cellar");
    expect(JSON.stringify(guestBundle)).not.toContain("artwork_snap999");
    expect(JSON.stringify(guestBundle)).not.toContain(GM_SECRET);

    // 3. P2P guest file allowlist includes only visible non-private attachments.
    const allowlist = buildGuestFileAllowlist({
      vault: {
        defaultVisibility: "visible",
        entities: { [reparsed.id]: reparsed },
      },
    });
    expect(allowlist.has("images/tavern_exterior.webp")).toBe(true);
    expect(allowlist.has("images/tavern_exterior_thumb.webp")).toBe(true);
    expect(allowlist.has("images/tavern_cellar.webp")).toBe(false);
    expect(allowlist.has("images/tavern_cellar_thumb.webp")).toBe(false);
    expect(allowlist.has("images/artwork_snap999.webp")).toBe(false);

    // 4. Cloud backup asset discovery + unconsented artwork omission + full restore round-trip.
    const unconsentedEntity = omitArtworkForBackup(reparsed);
    expect(unconsentedEntity.images?.map((i) => i.id)).toEqual([
      "img_exterior",
      "img_cellar",
    ]);

    const backupAssetPaths = collectAssetPaths([unconsentedEntity as never]);
    expect(backupAssetPaths.sort()).toEqual([
      "images/tavern_cellar.webp",
      "images/tavern_cellar_thumb.webp",
      "images/tavern_exterior.webp",
      "images/tavern_exterior_thumb.webp",
    ]);

    const env = { BUCKET: new Bucket() } as CloudBackupEnv;
    const runtime = runtimeFor(env);
    const payload = {
      vaultTitle: "Harbor",
      bundle: { schemaVersion: 1, entities: [unconsentedEntity], maps: [] },
    };
    expect((await enableCloudBackup(runtime, "v1", payload)).ok).toBe(true);
    expect((await pushVaultToCloudBackup(runtime, "v1", payload)).ok).toBe(
      true,
    );

    const record = (await getLocalCloudBackupRecord(runtime, "v1"))!;
    const restored = await restoreVaultFromCloudBackup(runtime, record);
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    const restoredBundle = restored.value.bundle as { entities: Entity[] };
    expect(restoredBundle.entities).toEqual([unconsentedEntity]);
  });

  it("strips leading-slash legacy aliases of hidden attachments across projection, GuestExporter, and P2P allowlist", () => {
    const aliasedTavern: Entity = EntitySchema.parse({
      id: "aliased-copper",
      type: "place",
      title: "Aliased Copper",
      labels: [],
      aliases: [],
      connections: [],
      content: "Public tavern.",
      image: "/images/tavern_cellar.webp",
      thumbnail: "/images/tavern_cellar_thumb.webp",
      images: [
        {
          id: "img_cellar",
          image: "images/tavern_cellar.webp",
          role: "floorplan",
          visibility: "hidden",
          createdAt: 1700000001000,
          updatedAt: 1700000001000,
        },
        {
          id: "img_exterior",
          image: "images/tavern_exterior.webp",
          role: "exterior",
          visibility: "visible",
          createdAt: 1700000002000,
          updatedAt: 1700000002000,
        },
      ],
    });

    const known = new Set([aliasedTavern.id]);
    const sanitized = sanitizePlayerSafeEntity(aliasedTavern, known, known);
    expect(sanitized.image).toBe("images/tavern_exterior.webp");
    expect(sanitized.thumbnail).toBeUndefined();
    expect(JSON.stringify(sanitized)).not.toContain("tavern_cellar");

    const guestBundle = GuestExporter.export({
      entities: [aliasedTavern],
      defaultVisibility: "visible",
      publishId: "pub-alias",
      vaultTitle: "Harbor",
      publisherVersion: "1.0.0",
    });
    expect(JSON.stringify(guestBundle)).not.toContain("tavern_cellar");

    const allowlist = buildGuestFileAllowlist({
      vault: {
        defaultVisibility: "visible",
        entities: { [aliasedTavern.id]: aliasedTavern },
      },
    });
    expect(allowlist.has("images/tavern_cellar.webp")).toBe(false);
    expect(allowlist.has("images/tavern_cellar_thumb.webp")).toBe(false);
    expect(allowlist.has("images/tavern_exterior.webp")).toBe(true);
  });

  it("round-trips #6597 publishing tavern & portrait post-replace/post-detach through Markdown, Guest/P2P allowlists, and Cloud Backup", async () => {
    const GM_NOTE = "GM-PROMPT-SECRET-SMUGGLER-TUNNELS";
    const tavern: Entity = EntitySchema.parse({
      id: "the-crooked-copper",
      type: "place",
      title: "The Crooked Copper",
      labels: ["Tavern", "Publishing"],
      aliases: [],
      connections: [],
      content: "A crooked timber tavern overlooking the lower harbour.",
      image: "images/copper_exterior.webp",
      thumbnail: "images/copper_exterior_thumb.webp",
      images: [
        {
          id: "img_exterior",
          image: "images/copper_exterior.webp",
          thumbnail: "images/copper_exterior_thumb.webp",
          role: "exterior",
          label: "Harbour Facade",
          caption: "Updated dusk illustration",
          visibility: "visible",
          mimeType: "image/webp",
          width: 1200,
          height: 800,
          sha256: "a".repeat(64),
          provenance: {
            kind: "commissioned",
            creator: "M. Vale",
            license: "CC-BY-NC-4.0",
            attribution: "Commissioned by Harbor Press",
            sourceSha256: "b".repeat(64),
            internalNotes: GM_NOTE,
          },
          createdAt: 1700000000000,
          updatedAt: 1700000002000,
        },
        {
          id: "img_ground_floor",
          image: "images/copper_ground_v2.webp",
          thumbnail: "images/copper_ground_v2_thumb.webp",
          role: "floorplan",
          label: "Ground Floor",
          visibility: "visible",
          mimeType: "image/webp",
          width: 1400,
          height: 1000,
          sha256: "c".repeat(64),
          provenance: { kind: "unknown", sourceSha256: "d".repeat(64) },
          createdAt: 1700000001000,
          updatedAt: 1700000003000,
        },
        {
          id: "img_handout",
          image: "images/copper_handout.webp",
          thumbnail: "images/copper_handout_thumb.webp",
          role: "handout",
          label: "Smuggler Tunnels",
          visibility: "hidden",
          mimeType: "image/webp",
          width: 900,
          height: 600,
          sha256: "e".repeat(64),
          provenance: {
            kind: "generated",
            generator: "test-gen",
            internalNotes: GM_NOTE,
          },
          createdAt: 1700000001500,
          updatedAt: 1700000001500,
        },
      ],
    });
    const agatha: Entity = EntitySchema.parse({
      id: "agatha-whitcombe",
      type: "character",
      title: "Agatha Whitcombe",
      labels: ["NPC"],
      aliases: [],
      connections: [],
      content: "Proprietor of The Crooked Copper.",
      image: "images/agatha_portrait.webp",
      thumbnail: "images/agatha_portrait_thumb.webp",
      images: [
        {
          id: "img_portrait",
          image: "images/agatha_portrait.webp",
          thumbnail: "images/agatha_portrait_thumb.webp",
          role: "portrait",
          label: "Portrait",
          visibility: "visible",
          mimeType: "image/webp",
          width: 600,
          height: 800,
          sha256: "f".repeat(64),
          createdAt: 1700000004000,
          updatedAt: 1700000004000,
        },
      ],
    });

    // 1. Markdown reload round-trip preserves attachments, replaced provenance, and local internalNotes.
    const reloadMd = (entity: Entity) => {
      const parsed = parseMarkdown(stringifyEntity(entity));
      return EntitySchema.parse({
        ...parsed.metadata,
        content: parsed.content,
      });
    };
    const reparsedTavern = reloadMd(tavern);
    const reparsedAgatha = reloadMd(agatha);
    expect(reparsedTavern.images?.map((i) => i.id)).toEqual([
      "img_exterior",
      "img_ground_floor",
      "img_handout",
    ]);
    expect(reparsedTavern.images?.[0].provenance?.internalNotes).toBe(GM_NOTE);
    expect(reparsedTavern.images?.[1].provenance).toEqual({
      kind: "unknown",
      sourceSha256: "d".repeat(64),
    });

    // 2. Player-safe sanitization, GuestExporter, GuestBundleSchema, and P2P allowlist exclude hidden/detached/superseded files.
    const known = new Set([reparsedTavern.id, reparsedAgatha.id]);
    const safeTavern = sanitizePlayerSafeEntity(reparsedTavern, known, known);
    expect(safeTavern.images?.map((i) => i.id)).toEqual([
      "img_exterior",
      "img_ground_floor",
    ]);
    expect(JSON.stringify(safeTavern)).not.toContain(GM_NOTE);

    const guestBundle = GuestExporter.export({
      entities: [reparsedTavern, reparsedAgatha],
      defaultVisibility: "visible",
      publishId: "pub-6597",
      vaultTitle: "Harbor",
      publisherVersion: "1.0.0",
    });
    expect(GuestBundleSchema.safeParse(guestBundle).success).toBe(true);
    expect(guestBundle.entities[0].images?.map((i) => i.id)).toEqual([
      "img_exterior",
      "img_ground_floor",
    ]);
    expect(guestBundle.entities[1].images?.map((i) => i.id)).toEqual([
      "img_portrait",
    ]);
    const bundleJson = JSON.stringify(guestBundle);
    expect(bundleJson).not.toContain("copper_handout");
    expect(bundleJson).not.toContain("copper_ground_v1");
    expect(bundleJson).not.toContain("copper_upper");
    expect(bundleJson).not.toContain(GM_NOTE);

    const allowlist = buildGuestFileAllowlist({
      vault: {
        defaultVisibility: "visible",
        entities: {
          [reparsedTavern.id]: reparsedTavern,
          [reparsedAgatha.id]: reparsedAgatha,
        },
      },
    });
    expect(allowlist.has("images/copper_exterior.webp")).toBe(true);
    expect(allowlist.has("images/copper_ground_v2.webp")).toBe(true);
    expect(allowlist.has("images/agatha_portrait.webp")).toBe(true);
    expect(allowlist.has("images/copper_handout.webp")).toBe(false);
    expect(allowlist.has("images/copper_upper.webp")).toBe(false);
    expect(allowlist.has("images/copper_ground_v1.webp")).toBe(false);

    // 3. Detached-primary variant leaves image/thumbnail cleared without promoting hidden floorplan.
    const detachedPrimary: Entity = EntitySchema.parse({
      ...reparsedTavern,
      image: undefined,
      thumbnail: undefined,
      images: [
        {
          id: "img_hidden_floor",
          image: "images/copper_hidden_floor.webp",
          role: "floorplan",
          visibility: "hidden",
          createdAt: 1700000005000,
          updatedAt: 1700000005000,
        },
      ],
    });
    const safeDetached = sanitizePlayerSafeEntity(
      detachedPrimary,
      known,
      known,
    );
    expect(safeDetached.image).toBeUndefined();
    expect(safeDetached.thumbnail).toBeUndefined();
    expect(safeDetached.images).toBeUndefined();

    // 4. Cloud backup asset discovery & restore round-trip keeps only active attachments.
    const backupEntities = [
      omitArtworkForBackup(reparsedAgatha),
      omitArtworkForBackup(reparsedTavern),
    ];
    const backupPaths = collectAssetPaths(backupEntities as never).sort();
    expect(backupPaths).toEqual([
      "images/agatha_portrait.webp",
      "images/agatha_portrait_thumb.webp",
      "images/copper_exterior.webp",
      "images/copper_exterior_thumb.webp",
      "images/copper_ground_v2.webp",
      "images/copper_ground_v2_thumb.webp",
      "images/copper_handout.webp",
      "images/copper_handout_thumb.webp",
    ]);

    const env = { BUCKET: new Bucket() } as CloudBackupEnv;
    const runtime = runtimeFor(env);
    const payload = {
      vaultTitle: "Harbor",
      bundle: { schemaVersion: 1, entities: backupEntities, maps: [] },
    };
    expect((await enableCloudBackup(runtime, "v-6597", payload)).ok).toBe(true);
    expect((await pushVaultToCloudBackup(runtime, "v-6597", payload)).ok).toBe(
      true,
    );
    const record = (await getLocalCloudBackupRecord(runtime, "v-6597"))!;
    const restored = await restoreVaultFromCloudBackup(runtime, record);
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect((restored.value.bundle as { entities: Entity[] }).entities).toEqual(
      backupEntities,
    );
  });
});
