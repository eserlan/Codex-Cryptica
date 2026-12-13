import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import {
  ARTWORK_MATCHER_VERSION,
  readyArtworkCatalogue,
  validateDemandCatalogue,
} from "@codex/adventure-artwork-engine/demand";
import {
  compileArtworkVocabulary,
  effectiveArtworkAssets,
  parseArtworkVocabulary,
  type ArtworkAsset,
} from "@codex/adventure-artwork-engine/vocabulary";
import { handleAdminRoutes } from "../admin-routes";
import { handleArtworkDemandRoute } from "../artwork-demand";
import { handleArtworkVocabularyRoute } from "../artwork-vocabulary";
import type { Env } from "../env";
import {
  REVIEWER,
  addScarred,
  auditEntries,
  call,
  setup,
} from "./vocabulary-admin-fixtures";

const TOKEN = "admin-secret";
const ORIGIN = "https://staging.codexcryptica.com";

function webp(width: number, height: number, length = 2000): Uint8Array {
  const bytes = new Uint8Array(Math.max(length, 30));
  bytes.set(new TextEncoder().encode("RIFF"), 0);
  bytes.set(new TextEncoder().encode("WEBPVP8 "), 8);
  const riffSize = bytes.length - 8;
  const chunkSize = bytes.length - 20;
  bytes.set(
    [
      riffSize & 0xff,
      (riffSize >> 8) & 0xff,
      (riffSize >> 16) & 0xff,
      riffSize >>> 24,
    ],
    4,
  );
  bytes.set(
    [
      chunkSize & 0xff,
      (chunkSize >> 8) & 0xff,
      (chunkSize >> 16) & 0xff,
      chunkSize >>> 24,
    ],
    16,
  );
  bytes[20] = 0x30;
  bytes.set([0x9d, 0x01, 0x2a], 23);
  bytes[26] = width & 0xff;
  bytes[27] = (width >> 8) & 0x3f;
  bytes[28] = height & 0xff;
  bytes[29] = (height >> 8) & 0x3f;
  bytes[30] = 0x01;
  return bytes;
}

async function uploadVariants(
  env: ReturnType<typeof setup>["env"],
  id: string,
  dims?: {
    preview: [number, number, number];
    display: [number, number, number];
  },
) {
  const portrait = id.startsWith("npc-") || id.startsWith("monster-");
  const sizes = dims ?? {
    preview: portrait ? [240, 320, 2400] : [320, 180, 2400],
    display: portrait ? [768, 1024, 4800] : [1280, 720, 4800],
  };
  const results: Record<"preview" | "display", any> = {
    preview: null,
    display: null,
  };
  for (const variant of ["preview", "display"] as const) {
    const [w, h, len] = sizes[variant];
    const bytes = webp(w, h, len);
    const res = await handleAdminRoutes(
      new Request(
        `https://example.test/api/admin/artwork/assets/${id}/${variant}`,
        {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${TOKEN}`,
            "Content-Type": "image/webp",
          },
          body: bytes,
        },
      ),
      env,
      `/api/admin/artwork/assets/${id}/${variant}`,
    );
    expect(res?.status).toBe(200);
    results[variant] = await res!.json();
  }
  return results;
}

function makeAsset(
  id: string,
  variants: { preview: any; display: any },
  overrides: Partial<ArtworkAsset> = {},
): ArtworkAsset {
  return {
    id,
    version: 1,
    type: "npc",
    genres: ["fantasy"],
    primaryCues: ["guard"],
    settingCues: [],
    moodCues: ["ominous"],
    timeCues: [],
    demographicCues: ["female"],
    excludes: [],
    alt: "Custom fantasy guard portrait",
    variants: {
      preview: {
        url: variants.preview.url,
        mime: "image/webp",
        width: variants.preview.width,
        height: variants.preview.height,
        bytes: variants.preview.bytes,
        sha256: variants.preview.sha256,
      },
      display: {
        url: variants.display.url,
        mime: "image/webp",
        width: variants.display.width,
        height: variants.display.height,
        bytes: variants.display.bytes,
        sha256: variants.display.sha256,
      },
    },
    origin: "team-generated-ai",
    provenance: {
      tool: "codex-admin-studio",
      model: "gpt-image-2",
      generatedAt: "2026-12-13",
      prompt: "Studio portrait",
      creator: "Codex Cryptica",
      distributionBasis: "studio-generated",
      referencePermissions: "none",
      attribution: "Codex Cryptica",
    },
    review: {
      status: "approved",
      reviewer: REVIEWER,
      date: "2026-12-13",
      notes: "Reviewed in Studio",
    },
    ...overrides,
  };
}

describe("vocabulary admin: catalogue asset additions", () => {
  it("adds a published studio asset to the draft after verifying R2 variants", async () => {
    const f = setup();
    const id = "npc-fantasy-veteran-01";
    const variants = await uploadVariants(f.env, id);
    const asset = makeAsset(id, variants);

    const added = await call(f.env, "PUT", `/assets/${id}`, {
      asset,
      reviewer: REVIEWER,
    });
    expect(added.status).toBe(200);
    expect(added.body).toMatchObject({ assetId: id, draftRevision: 1 });

    const draft = await call(f.env, "GET", "");
    expect(draft.status).toBe(200);
    expect(draft.body.assets).toEqual([
      expect.objectContaining({
        assetId: id,
        asset,
        revision: 1,
        updatedBy: REVIEWER,
      }),
    ]);
    expect(draft.body.document.assets).toEqual([asset]);
    expect(
      auditEntries(f.bucket).find((e) => e.action === "artwork.asset-add"),
    ).toMatchObject({
      actor: REVIEWER,
      target: { kind: "artwork", id },
    });
    expect(
      f.sqlite
        .prepare(
          "SELECT target_kind, target_id, action, by FROM artwork_vocabulary_changes WHERE target_kind = 'asset'",
        )
        .all(),
    ).toEqual([
      { target_kind: "asset", target_id: id, action: "add", by: REVIEWER },
    ]);
  });

  it("refuses seed collision, draft duplicate, invalid asset and missing or mismatched R2 variants without writing", async () => {
    const f = setup();
    const seedId = seedArtwork[0]!.id;
    const seedVars = await uploadVariants(f.env, seedId);
    const seedCollision = await call(f.env, "PUT", `/assets/${seedId}`, {
      asset: makeAsset(seedId, seedVars),
      reviewer: REVIEWER,
    });
    expect(seedCollision.status).toBe(400);
    expect(seedCollision.body.error.code).toBe("asset-in-seed");

    const id = "npc-fantasy-scout-99";
    const vars = await uploadVariants(f.env, id);
    const asset = makeAsset(id, vars);

    // Invalid cue in draft (not in vocabulary).
    const badCue = await call(f.env, "PUT", `/assets/${id}`, {
      asset: makeAsset(id, vars, { primaryCues: ["no-such-cue"] }),
      reviewer: REVIEWER,
    });
    expect(badCue.status).toBe(400);

    // Missing preview file in R2.
    f.bucket.store.delete(vars.preview.key);
    const missingR2 = await call(f.env, "PUT", `/assets/${id}`, {
      asset,
      reviewer: REVIEWER,
    });
    expect(missingR2.status).toBe(400);
    expect(missingR2.body.error.code).toBe("variant-missing");

    // Mismatched byte size in R2.
    f.bucket.store.set(vars.preview.key, {
      body: new Uint8Array(123),
      etag: "etag-tampered",
    });
    const wrongSize = await call(f.env, "PUT", `/assets/${id}`, {
      asset,
      reviewer: REVIEWER,
    });
    expect(wrongSize.status).toBe(400);
    expect(wrongSize.body.error.code).toBe("variant-missing");

    // Nothing was written to D1 yet.
    expect(
      f.sqlite
        .prepare("SELECT COUNT(*) AS n FROM artwork_catalogue_assets")
        .get(),
    ).toEqual({ n: 0 });
    expect(
      auditEntries(f.bucket).filter((e) => e.action === "artwork.asset-add"),
    ).toEqual([]);

    // Restore valid R2 object and add once; second add is refused as duplicate.
    f.bucket.store.delete(vars.preview.key);
    const goodVars = await uploadVariants(f.env, id);
    const goodAsset = makeAsset(id, goodVars);
    expect(
      (
        await call(f.env, "PUT", `/assets/${id}`, {
          asset: goodAsset,
          reviewer: REVIEWER,
        })
      ).status,
    ).toBe(200);
    const dup = await call(f.env, "PUT", `/assets/${id}`, {
      asset: goodAsset,
      reviewer: REVIEWER,
    });
    expect(dup.status).toBe(400);
    expect(dup.body.error.code).toBe("asset-duplicate");
  });

  it("supports tag editing and word usage checks on draft additions, and removal cleans up for the next release", async () => {
    const f = setup();
    await addScarred(f.env);
    const id = "npc-fantasy-tracker-01";
    const vars = await uploadVariants(f.env, id);
    const asset = makeAsset(id, vars, {
      featureCues: ["scarred"],
      primaryCues: ["scholar"],
    });
    expect(
      (
        await call(f.env, "PUT", `/assets/${id}`, {
          asset,
          reviewer: REVIEWER,
        })
      ).status,
    ).toBe(200);

    // Retiring "scarred" reports usage = 1 from the draft addition.
    const retireBlocked = await call(f.env, "POST", "/words/scarred/retire", {
      reviewer: REVIEWER,
    });
    expect(retireBlocked.status).toBe(400);
    expect(retireBlocked.body.error).toMatchObject({
      code: "retired-in-use",
      count: 1,
    });

    // Tags on a draft-added asset can be overridden.
    const tagged = await call(f.env, "PUT", `/tags/${id}`, {
      version: 1,
      primaryCues: ["guard"],
      settingCues: [],
      moodCues: ["ominous"],
      timeCues: [],
      demographicCues: ["female"],
      featureCues: ["scarred"],
      excludes: [],
      reviewer: REVIEWER,
    });
    expect(tagged.status).toBe(200);

    // Publish release 1 containing the added asset.
    const pub1 = await call(f.env, "POST", "/publish", {
      environment: "staging",
      source: "draft",
      expectedPointer: null,
      reviewer: REVIEWER,
    });
    expect(pub1.status).toBe(200);
    const r1Fingerprint = pub1.body.fingerprint as string;

    // Removing with wrong expectedRevision conflicts (409).
    expect(
      (
        await call(f.env, "DELETE", `/assets/${id}`, {
          reviewer: REVIEWER,
          expectedRevision: 99,
        })
      ).status,
    ).toBe(409);

    // Remove the asset from draft.
    const removed = await call(f.env, "DELETE", `/assets/${id}`, {
      reviewer: REVIEWER,
      expectedRevision: 1,
    });
    expect(removed.status).toBe(200);
    expect(
      auditEntries(f.bucket).find((e) => e.action === "artwork.asset-remove"),
    ).toMatchObject({ target: { id } });

    // Removing also dropped its orphaned tag override so the next draft builds cleanly.
    const draftAfterRemove = await call(f.env, "GET", "");
    expect(draftAfterRemove.status).toBe(200);
    expect(draftAfterRemove.body.assets).toEqual([]);
    expect(draftAfterRemove.body.tags).toEqual([]);
    expect(draftAfterRemove.body.valid).toBe(true);

    // Publish release 2: release 1 snapshot still keeps the asset; release 2 omits it.
    const pub2 = await call(f.env, "POST", "/publish", {
      environment: "staging",
      source: "draft",
      expectedPointer: r1Fingerprint,
      reviewer: REVIEWER,
    });
    expect(pub2.status).toBe(200);
    const r1Snapshot = JSON.parse(
      String(
        f.bucket.store.get(
          `artwork-vocabulary/snapshots/${r1Fingerprint}.json`,
        )!.body,
      ),
    );
    const r2Snapshot = JSON.parse(
      String(
        f.bucket.store.get(
          `artwork-vocabulary/snapshots/${pub2.body.fingerprint}.json`,
        )!.body,
      ),
    );
    expect(r1Snapshot.assets).toHaveLength(1);
    expect(r2Snapshot.assets).toBeUndefined();
  });

  it("cross-layer contract: studio publish -> staging vocabulary -> effective catalogue & release-scoped demand claim", async () => {
    const f = setup();
    for (const migration of [
      "0002_artwork_cue_demand.sql",
      "0003_artwork_demand_versions.sql",
      "0004_artwork_demand_outcomes.sql",
      "0005_artwork_demand_origin.sql",
      "0007_artwork_demand_vocabulary.sql",
    ]) {
      f.sqlite.exec(
        readFileSync(
          new URL(`../../migrations/${migration}`, import.meta.url),
          "utf8",
        ),
      );
    }

    // Release 1 (no added asset) published to staging first.
    await addScarred(f.env);
    const r1Pub = await call(f.env, "POST", "/publish", {
      environment: "staging",
      source: "draft",
      expectedPointer: null,
      reviewer: REVIEWER,
    });
    expect(r1Pub.status).toBe(200);
    const r1Fingerprint = r1Pub.body.fingerprint as string;

    // Upload variants and add new asset to draft, then publish Release 2 to staging.
    const id = "npc-fantasy-chaplain-01";
    const vars = await uploadVariants(f.env, id);
    const asset = makeAsset(id, vars, {
      primaryCues: ["scholar"],
      moodCues: [],
      featureCues: ["scarred"],
      demographicCues: ["female"],
    });
    expect(
      (await call(f.env, "PUT", `/assets/${id}`, { asset, reviewer: REVIEWER }))
        .status,
    ).toBe(200);
    const r2Pub = await call(f.env, "POST", "/publish", {
      environment: "staging",
      source: "draft",
      expectedPointer: r1Fingerprint,
      reviewer: REVIEWER,
    });
    expect(r2Pub.status).toBe(200);
    const r2Fingerprint = r2Pub.body.fingerprint as string;

    // Public vocabulary endpoint serves Release 2 with the added asset.
    const vocabRes = await handleArtworkVocabularyRoute(
      new Request("https://worker.test/api/artwork-vocabulary?env=staging", {
        headers: { Origin: ORIGIN },
      }),
      f.env as unknown as Env,
      "/api/artwork-vocabulary",
    );
    expect(vocabRes?.status).toBe(200);
    const vocabJson = await vocabRes!.json();
    const parsedVocab = await parseArtworkVocabulary(vocabJson);
    expect(parsedVocab.ok).toBe(true);
    if (!parsedVocab.ok) return;

    const compiled = compileArtworkVocabulary(parsedVocab.document);
    const bundledReady = await validateDemandCatalogue(seedArtwork);
    expect(bundledReady.status).toBe("ready");
    if (bundledReady.status !== "ready" || !bundledReady.publicAssets) return;
    const parsedSeed = [...bundledReady.publicAssets.values()];
    const effective = effectiveArtworkAssets(parsedSeed, compiled);
    const runtimeReady = await readyArtworkCatalogue(
      effective,
      compiled.fingerprint,
      parsedSeed,
    );
    expect(runtimeReady.status).toBe("ready");
    if (runtimeReady.status !== "ready") return;
    expect(effective.some((a) => a.id === id)).toBe(true);
    expect(runtimeReady.catalogueVersion).toBe(bundledReady.catalogueVersion);
    expect(runtimeReady.vocabularyVersion).toBe(r2Fingerprint);
    expect(runtimeReady.publicAssetIds.has(id)).toBe(true);

    const sendDemand = async (body: object) => {
      const res = await handleArtworkDemandRoute(
        new Request("https://worker.test/api/artwork-demand/v4", {
          method: "POST",
          headers: { Origin: ORIGIN },
          body: JSON.stringify(body),
        }),
        {
          ...f.env,
          GEMINI_API_KEY: "test",
          PUBLISH_WRITE_RATE_LIMITER: {
            limit: async () => ({ success: true }),
          },
        } as unknown as Env,
        "/api/artwork-demand/v4",
      );
      return res!;
    };

    const claimPayload = {
      type: "npc",
      genre: "fantasy",
      knownCues: ["scholar", "scarred"],
      unmappedCues: [],
      demographicCues: ["female"],
      matchedAssetId: id,
      catalogueVersion: runtimeReady.catalogueVersion,
      matcherVersion: ARTWORK_MATCHER_VERSION,
      resolutionStatus: "catalogue-match",
      outcome: "exact",
      gap: "none",
      candidateQuality: "exact",
      selectionSource: "catalogue",
      selectedAssetType: "npc",
      displayStatus: "loaded",
      origin: "adventure",
      signalKind: "encountered",
      requestedGenre: "fantasy",
      matchedGenre: "fantasy",
    };

    // Bundled claim cannot name the release-only asset.
    expect((await sendDemand(claimPayload)).status).toBe(400);
    // Release 1 (without the asset) cannot name it either.
    expect(
      (await sendDemand({ ...claimPayload, vocabularyVersion: r1Fingerprint }))
        .status,
    ).toBe(400);
    // Release 2 (which added the asset) accepts it.
    const r2Res = await sendDemand({
      ...claimPayload,
      vocabularyVersion: r2Fingerprint,
    });
    expect(r2Res.status, await r2Res.clone().text()).toBe(200);

    // Admin demand summary preserves the matched asset id for that historical row.
    const adminDemand = await handleAdminRoutes(
      new Request(
        "https://example.test/api/admin/artwork/demand?displayStatus=loaded",
        {
          headers: { Authorization: `Bearer ${TOKEN}` },
        },
      ),
      f.env,
      "/api/admin/artwork/demand",
    );
    expect(adminDemand?.status).toBe(200);
    const summary = await adminDemand!.json();
    expect(summary.items).toContainEqual(
      expect.objectContaining({
        matchedAssetId: id,
        vocabularyVersion: r2Fingerprint,
      }),
    );
  });
});
