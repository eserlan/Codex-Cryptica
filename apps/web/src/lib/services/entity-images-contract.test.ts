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
});
