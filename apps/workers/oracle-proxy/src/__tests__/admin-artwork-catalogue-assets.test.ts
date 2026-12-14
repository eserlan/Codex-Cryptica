import { describe, expect, it } from "vitest";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import {
  compileArtworkVocabulary,
  withArtworkVocabulary,
} from "@codex/adventure-artwork-engine/vocabulary";
import { parseMatch, publicAssetFor } from "../artwork-demand-public";
import { loadVocabularyRegistry } from "../artwork-vocabulary";
import {
  REVIEWER,
  auditEntries,
  call,
  setup,
} from "./vocabulary-admin-fixtures";

type Fixture = ReturnType<typeof setup>;
const ID = "npc-fantasy-rogue-99";

/** A studio entry: a seed portrait's tags under a new id and new image keys. */
function entry(id = ID) {
  const base = structuredClone(seedArtwork.find((a) => a.type === "npc")!);
  const url = (variant: string) =>
    `https://assets.codexcryptica.com/adventure-artwork/${id}-${variant}-0123456789ab.webp`;
  return {
    ...base,
    id,
    variants: {
      preview: { ...base.variants.preview, url: url("preview") },
      display: { ...base.variants.display, url: url("display") },
    },
  };
}

/** Puts both variant objects in R2 with the entry's recorded sizes. */
async function upload(f: Fixture, asset = entry()) {
  for (const variant of Object.values(asset.variants))
    await f.bucket.put(
      variant.url.slice("https://assets.codexcryptica.com/".length),
      new Uint8Array(variant.bytes),
    );
}

const add = (f: Fixture, asset: unknown = entry(), id = ID) =>
  call(f.env, "PUT", `/assets/${id}`, { asset, reviewer: REVIEWER });
const draft = async (f: Fixture) => (await call(f.env, "GET", "")).body;

describe("catalogue assets in the vocabulary draft", () => {
  it("adds an uploaded entry, lists it in the draft and audits it", async () => {
    const f = setup();
    await upload(f);
    const cue = entry().primaryCues[0];
    const usage = async () =>
      (await draft(f)).entries.find((e: { word: string }) => e.word === cue)
        .usage;
    const before = await usage();
    const result = await add(f);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ assetId: ID, draftRevision: 1 });
    const current = await draft(f);
    expect(current.assets.map((a: { assetId: string }) => a.assetId)).toEqual([
      ID,
    ]);
    expect(current.document.assets.map((a: { id: string }) => a.id)).toEqual([
      ID,
    ]);
    expect(current.valid).toBe(true);
    expect(await usage()).toBe(before + 1);
    expect(auditEntries(f.bucket).at(-1)).toMatchObject({
      action: "artwork.catalogue-add",
      target: { kind: "artwork", id: `asset:${ID}` },
    });
  });

  it("publishes the entry so the Worker can match it under that release", async () => {
    const f = setup();
    await upload(f);
    await add(f);
    const published = await call(f.env, "POST", "/publish", {
      environment: "staging",
      source: "draft",
      expectedPointer: null,
      reviewer: REVIEWER,
    });
    expect(published.status).toBe(200);
    const { fingerprint } = published.body;
    const registry = await loadVocabularyRegistry(f.env as never);
    const release = registry.get(fingerprint)!;
    expect(release).toBeDefined();
    withArtworkVocabulary(release, () => {
      expect(parseMatch(ID)).toBe(ID);
      expect(publicAssetFor(ID)?.id).toBe(ID);
    });
    // Without the release, the id is not a public asset.
    expect(parseMatch(ID)).toBeUndefined();
  });

  it("answers a retry of the same entry without writing again", async () => {
    const f = setup();
    await upload(f);
    await add(f);
    const again = await add(f);
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ unchanged: true, draftRevision: 1 });
  });

  it("refuses a different entry under an id already in the draft", async () => {
    const f = setup();
    await upload(f);
    await add(f);
    const changed = { ...entry(), alt: "Another portrait." };
    const result = await add(f, changed);
    expect(result.status).toBe(400);
    expect(result.body.error.code).toBe("asset-exists");
  });

  it("refuses an id the seed already uses", async () => {
    const f = setup();
    const taken = seedArtwork[0]!.id;
    const result = await add(f, { ...entry(), id: taken }, taken);
    expect(result.status).toBe(400);
    expect(result.body.error.code).toBe("asset-exists");
  });

  it("refuses an entry whose images are not in R2, writing nothing", async () => {
    const f = setup();
    const result = await add(f);
    expect(result.status).toBe(400);
    expect(result.body.error.code).toBe("asset-missing");
    expect((await draft(f)).assets).toEqual([]);
    expect(auditEntries(f.bucket)).toEqual([]);
  });

  it("refuses an image that belongs to another id", async () => {
    const f = setup();
    const other = entry("npc-fantasy-rogue-98");
    await upload(f, other);
    const result = await add(f, { ...other, id: ID });
    expect(result.status).toBe(400);
    expect(result.body.error.message).toContain("does not belong");
  });

  it("refuses an entry that is not a valid catalogue asset", async () => {
    const f = setup();
    await upload(f);
    const result = await add(f, { ...entry(), primaryCues: ["not-a-word"] });
    expect(result.status).toBe(400);
    expect(result.body.error.code).toBe("asset-invalid");
    expect((await draft(f)).assets).toEqual([]);
  });

  it("refuses a body whose entry names another id", async () => {
    const f = setup();
    const result = await add(f, entry("npc-fantasy-rogue-98"));
    expect(result.status).toBe(400);
    expect(result.body.error.code).toBe("invalid-request");
  });

  it("removes an entry from the draft with the revision it was read at", async () => {
    const f = setup();
    await upload(f);
    await add(f);
    const stale = await call(f.env, "DELETE", `/assets/${ID}`, {
      reviewer: REVIEWER,
      expectedRevision: 2,
    });
    expect(stale.status).toBe(409);
    const removed = await call(f.env, "DELETE", `/assets/${ID}`, {
      reviewer: REVIEWER,
      expectedRevision: 1,
    });
    expect(removed.status).toBe(200);
    const current = await draft(f);
    expect(current.assets).toEqual([]);
    expect("assets" in current.document).toBe(false);
    expect(auditEntries(f.bucket).at(-1)?.action).toBe(
      "artwork.catalogue-remove",
    );
  });

  it("lets the tag editor retag an added entry", async () => {
    const f = setup();
    const asset = entry();
    await upload(f, asset);
    await add(f, asset);
    const result = await call(f.env, "PUT", `/tags/${ID}`, {
      version: 1,
      primaryCues: asset.primaryCues,
      settingCues: [],
      moodCues: ["quiet"],
      timeCues: [],
      demographicCues: asset.demographicCues,
      excludes: [],
      reviewer: REVIEWER,
    });
    expect(result.status).toBe(200);
    const document = (await draft(f)).document;
    const effective = compileArtworkVocabulary(document);
    expect(effective.assetTags.get(`${ID}@1`)?.moodCues).toEqual(["quiet"]);
  });

  it("is hidden without the admin token", async () => {
    const f = setup();
    const result = await call(
      f.env,
      "PUT",
      `/assets/${ID}`,
      { asset: entry(), reviewer: REVIEWER },
      { auth: "wrong" },
    );
    expect(result.status).toBe(404);
  });

  it("supports post-import D1 catalogue editing, withdraw/reinstate, tag cleanup on delete, and full-catalogue publish", async () => {
    const f = setup();
    expect((await draft(f)).seedImported).toBe(false);

    // Import 2 seed rows + mark seed_imported = 1.
    const seedSubset = structuredClone(seedArtwork.slice(0, 2));
    for (const s of seedSubset) {
      f.sqlite
        .prepare(
          `INSERT INTO artwork_catalogue_assets
 (asset_id, asset_version, asset, source, revision, updated_at, updated_by)
 VALUES (?, ?, ?, 'seed', 1, '2026-12-10T00:00:00.000Z', 'seed-import')`,
        )
        .run(s.id, s.version, JSON.stringify(s));
    }
    f.sqlite
      .prepare(
        "UPDATE artwork_vocabulary_meta SET value = 1 WHERE key = 'seed_imported'",
      )
      .run();

    const imported = await draft(f);
    expect(imported.seedImported).toBe(true);
    expect(imported.assets).toHaveLength(2);
    expect(imported.assets.every((a: any) => a.source === "seed")).toBe(true);
    expect(imported.document.catalogue).toHaveLength(2);
    expect("assets" in imported.document).toBe(false);

    // Edit alt, genres, crop on a seed entry without re-checking R2 when variants match.
    const target = seedSubset[0]!;
    const updatedAsset = {
      ...target,
      alt: "Edited seed description.",
      genres: ["fantasy", "horror"],
      crop: { x: 0.4, y: 0.6 },
    };
    const staleEdit = await call(f.env, "PUT", `/assets/${target.id}`, {
      asset: updatedAsset,
      expectedRevision: 99,
      reviewer: REVIEWER,
    });
    expect(staleEdit.status).toBe(409);

    const immutableEdit = await call(f.env, "PUT", `/assets/${target.id}`, {
      asset: { ...target, type: "npc" },
      expectedRevision: 1,
      reviewer: REVIEWER,
    });
    expect(immutableEdit.status).toBe(400);
    expect(immutableEdit.body.error.code).toBe("immutable-field");

    const edited = await call(f.env, "PUT", `/assets/${target.id}`, {
      asset: updatedAsset,
      expectedRevision: 1,
      reviewer: REVIEWER,
    });
    expect(edited.status).toBe(200);
    expect(edited.body).toMatchObject({ assetId: target.id, revision: 2 });
    expect(auditEntries(f.bucket).at(-1)?.action).toBe(
      "artwork.catalogue-update",
    );

    // Withdraw and reinstate with optimistic revision locking.
    expect(
      (
        await call(f.env, "POST", `/assets/${target.id}/withdraw`, {
          expectedRevision: 1,
          reviewer: REVIEWER,
        })
      ).status,
    ).toBe(409);

    const withdrawn = await call(
      f.env,
      "POST",
      `/assets/${target.id}/withdraw`,
      {
        expectedRevision: 2,
        reviewer: REVIEWER,
      },
    );
    expect(withdrawn.status).toBe(200);
    expect(withdrawn.body.revision).toBe(3);
    expect(auditEntries(f.bucket).at(-1)?.action).toBe(
      "artwork.catalogue-withdraw",
    );

    expect(
      (
        await call(f.env, "POST", `/assets/${target.id}/withdraw`, {
          expectedRevision: 3,
          reviewer: REVIEWER,
        })
      ).body.error.code,
    ).toBe("already-withdrawn");

    const reinstated = await call(
      f.env,
      "POST",
      `/assets/${target.id}/reinstate`,
      {
        expectedRevision: 3,
        reviewer: REVIEWER,
      },
    );
    expect(reinstated.status).toBe(200);
    expect(reinstated.body.revision).toBe(4);
    expect(auditEntries(f.bucket).at(-1)?.action).toBe(
      "artwork.catalogue-reinstate",
    );

    expect(
      (
        await call(f.env, "POST", `/assets/${target.id}/reinstate`, {
          expectedRevision: 4,
          reviewer: REVIEWER,
        })
      ).body.error.code,
    ).toBe("not-withdrawn");

    expect(
      (
        await call(f.env, "POST", `/assets/missing-id/withdraw`, {
          expectedRevision: 1,
          reviewer: REVIEWER,
        })
      ).status,
    ).toBe(404);

    // Tag target, then delete target -> tag row is also removed and draftRevision still bumps.
    await call(f.env, "PUT", `/tags/${target.id}`, {
      version: target.version,
      primaryCues: target.primaryCues,
      settingCues: target.settingCues,
      moodCues: ["ominous"],
      timeCues: target.timeCues,
      excludes: target.excludes,
      reviewer: REVIEWER,
    });
    const beforeDelete = await draft(f);
    expect(beforeDelete.tags).toHaveLength(1);
    const deletedFirst = await call(f.env, "DELETE", `/assets/${target.id}`, {
      expectedRevision: 4,
      reviewer: REVIEWER,
    });
    expect(deletedFirst.status).toBe(200);
    expect(deletedFirst.body.draftRevision).toBe(
      beforeDelete.draftRevision + 1,
    );
    const afterFirstDelete = await draft(f);
    expect(afterFirstDelete.tags).toEqual([]);

    // Deleting second seed asset (which has NO tag overrides) also records change & bumps draftRevision.
    const second = seedSubset[1]!;
    const deletedSecond = await call(f.env, "DELETE", `/assets/${second.id}`, {
      expectedRevision: 1,
      reviewer: REVIEWER,
    });
    expect(deletedSecond.status).toBe(200);
    expect(deletedSecond.body.draftRevision).toBe(
      afterFirstDelete.draftRevision + 1,
    );

    // Add studio asset & publish -> document.catalogue (without document.assets).
    const studio = entry(ID);
    await upload(f, studio);
    await add(f, studio);
    const published = await call(f.env, "POST", "/publish", {
      environment: "staging",
      source: "draft",
      expectedPointer: null,
      reviewer: REVIEWER,
    });
    expect(published.status).toBe(200);
    const snap = JSON.parse(
      String(
        f.bucket.store.get(
          `artwork-vocabulary/snapshots/${published.body.fingerprint}.json`,
        )!.body,
      ),
    );
    expect(snap.catalogue.map((a: any) => a.id)).toEqual([ID]);
    expect("assets" in snap).toBe(false);
  });
});
