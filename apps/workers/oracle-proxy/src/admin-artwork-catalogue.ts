import {
  isArtworkCue,
  validateOpenCatalogueAsset,
  type OpenCatalogueAsset,
} from "@codex/adventure-artwork-engine/gaps-contract";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import {
  ARTWORK_ID_PATTERN,
  normalizeAdminActor,
} from "../../../../packages/schema/src/admin-artwork";
import type { AdminAuditAction } from "../../../../packages/schema/src/admin-moderation";
import { fail, readJson, type AdminArtworkEnv } from "./admin-artwork-http";
import { appendAuditEntry } from "./admin-audit";
import type { D1DatabaseLike } from "./answer-aggregates";
import { readSeedImported } from "./artwork-catalogue";
import { json } from "./cloud-backup-http";

/**
 * Direct D1 catalogue management (`/api/admin/artwork/catalogue/assets`, #5977).
 * The router has already checked the admin token.
 */

const MAX_BODY_BYTES = 16 * 1024;
const ASSET_ORIGIN = "https://assets.codexcryptica.com/";
const VARIANTS = ["preview", "display"] as const;

type AssetSource = "seed" | "studio";

interface StoredAssetRow {
  asset_id: string;
  asset_version: number;
  asset: string;
  source: AssetSource;
  revision: number;
  updated_at: string;
  updated_by: string;
}

const seedById = new Map<string, OpenCatalogueAsset>(
  seedArtwork.map((asset) => [asset.id, asset as OpenCatalogueAsset]),
);

const sameJson = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

function dbChanges(result: unknown): number | null {
  const changes = (result as { meta?: { changes?: unknown } } | null)?.meta
    ?.changes;
  return typeof changes === "number" ? changes : null;
}

async function readStoredAsset(
  db: D1DatabaseLike,
  assetId: string,
): Promise<{ row: StoredAssetRow; parsed: OpenCatalogueAsset } | null> {
  const { results } = await db
    .prepare(
      `SELECT asset_id, asset_version, asset, source, revision, updated_at, updated_by
       FROM artwork_catalogue_assets
       WHERE asset_id = ?`,
    )
    .bind(assetId)
    .all<StoredAssetRow>();
  const row = results[0];
  if (!row) return null;
  try {
    return { row, parsed: JSON.parse(row.asset) as OpenCatalogueAsset };
  } catch {
    return null;
  }
}

function validateCueLists(asset: OpenCatalogueAsset): string | null {
  const cues = [
    ...asset.primaryCues,
    ...asset.settingCues,
    ...asset.moodCues,
    ...asset.timeCues,
    ...(asset.demographicCues ?? []),
    ...(asset.featureCues ?? []),
    ...asset.excludes,
  ];
  const bad = cues.filter((cue) => !isArtworkCue(cue));
  if (bad.length > 0) {
    return `Invalid cue tag(s): ${[...new Set(bad)].join(", ")}`;
  }
  return null;
}

async function verifyR2Variants(
  env: AdminArtworkEnv,
  asset: OpenCatalogueAsset,
): Promise<string | null> {
  for (const name of VARIANTS) {
    const variant = asset.variants[name];
    const url = variant.url;
    const key = url.startsWith(ASSET_ORIGIN)
      ? url.slice(ASSET_ORIGIN.length)
      : "";
    if (!key.startsWith(`adventure-artwork/${asset.id}-${name}-`)) {
      return `The ${name} image does not belong to ${asset.id}`;
    }
    const object = await env.BUCKET.head(key);
    if (!object || object.size !== variant.bytes) {
      return `The ${name} image has not been uploaded to R2`;
    }
  }
  return null;
}

function resolveAuditAction(
  previous: OpenCatalogueAsset | undefined,
  next: OpenCatalogueAsset,
): AdminAuditAction {
  if (!previous) return "artwork.catalogue-add";
  const wasWithdrawn = Boolean(previous.withdrawn);
  const nowWithdrawn = Boolean(next.withdrawn);
  if (!wasWithdrawn && nowWithdrawn) return "artwork.catalogue-withdraw";
  if (wasWithdrawn && !nowWithdrawn) return "artwork.catalogue-reinstate";
  return "artwork.catalogue-update";
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === "object" && !Array.isArray(v);

function isValidRevision(value: unknown): value is number | undefined {
  if (value === undefined) return true;
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function parsePutBody(
  raw: unknown,
  assetId: string,
):
  | {
      asset: unknown;
      reviewer: string | undefined;
      expectedRevision: number | undefined;
    }
  | { error: string } {
  if (!isPlainObject(raw)) return { error: "Invalid request body" };
  const asset = raw.asset;
  if (!isPlainObject(asset) || asset.id !== assetId) {
    return { error: "Asset payload id must match URL id" };
  }
  const expectedRevision = raw.expectedRevision;
  if (!isValidRevision(expectedRevision)) {
    return { error: "Invalid expectedRevision" };
  }
  return {
    asset,
    reviewer: normalizeAdminActor(raw.reviewer),
    expectedRevision,
  };
}

/** GET /api/admin/artwork/catalogue/assets */
export async function handleAdminArtworkCatalogueList(
  request: Request,
  env: AdminArtworkEnv,
): Promise<Response> {
  const db = env.ANSWER_AGGREGATES;
  if (!db) return fail(request, "Database unavailable", 503, env);

  const seedImported = await readSeedImported(db);
  const { results } = await db
    .prepare(
      `SELECT asset_id, asset_version, asset, source, revision, updated_at, updated_by
       FROM artwork_catalogue_assets`,
    )
    .bind()
    .all<StoredAssetRow>();

  const itemsById = new Map<
    string,
    {
      assetId: string;
      source: AssetSource;
      revision: number;
      updatedAt: string | null;
      updatedBy: string | null;
      asset: OpenCatalogueAsset;
    }
  >();

  if (!seedImported) {
    for (const [assetId, asset] of seedById) {
      itemsById.set(assetId, {
        assetId,
        source: "seed",
        revision: 0,
        updatedAt: null,
        updatedBy: null,
        asset,
      });
    }
  }

  for (const row of results) {
    try {
      const parsed = JSON.parse(row.asset) as OpenCatalogueAsset;
      itemsById.set(row.asset_id, {
        assetId: row.asset_id,
        source: row.source === "seed" ? "seed" : "studio",
        revision: Number(row.revision),
        updatedAt: row.updated_at,
        updatedBy: row.updated_by,
        asset: parsed,
      });
    } catch {
      // Skip malformed row without failing list.
    }
  }

  const items = [...itemsById.values()].sort((a, b) =>
    a.assetId < b.assetId ? -1 : a.assetId > b.assetId ? 1 : 0,
  );
  return json(request, { seedImported, items }, 200, {}, env);
}

function checkRevisionMatch(
  expectedRevision: number | undefined,
  existing: { row: StoredAssetRow; parsed: OpenCatalogueAsset } | null,
): string | null {
  const currentRevision = existing?.row.revision ?? 0;
  if (expectedRevision !== undefined) {
    return expectedRevision === currentRevision
      ? null
      : "Catalogue asset changed concurrently; reload and try again";
  }
  return existing
    ? "Asset already exists; provide expectedRevision to update"
    : null;
}

async function persistCatalogueAsset(
  db: D1DatabaseLike,
  opts: {
    assetId: string;
    asset: OpenCatalogueAsset;
    source: AssetSource;
    existing: { row: StoredAssetRow; parsed: OpenCatalogueAsset } | null;
    updatedAt: string;
    actor: string;
  },
): Promise<{ nextRevision: number } | { conflict: string }> {
  const currentRevision = opts.existing?.row.revision ?? 0;
  const nextRevision = currentRevision + 1;
  const serialized = JSON.stringify(opts.asset);
  const res = opts.existing
    ? await db
        .prepare(
          `UPDATE artwork_catalogue_assets
           SET asset_version = ?, asset = ?, source = ?, revision = ?, updated_at = ?, updated_by = ?
           WHERE asset_id = ? AND revision = ?`,
        )
        .bind(
          opts.asset.version,
          serialized,
          opts.source,
          nextRevision,
          opts.updatedAt,
          opts.actor,
          opts.assetId,
          currentRevision,
        )
        .run()
    : await db
        .prepare(
          `INSERT INTO artwork_catalogue_assets (
            asset_id, asset_version, asset, source, revision, updated_at, updated_by
          ) VALUES (?, ?, ?, ?, 1, ?, ?)
          ON CONFLICT(asset_id) DO NOTHING`,
        )
        .bind(
          opts.assetId,
          opts.asset.version,
          serialized,
          opts.source,
          opts.updatedAt,
          opts.actor,
        )
        .run();

  if (dbChanges(res) === 0) {
    return {
      conflict: opts.existing
        ? "Catalogue asset changed concurrently; reload and try again"
        : "Catalogue asset already exists; reload and try again",
    };
  }
  return { nextRevision };
}

async function readValidatedPutPayload(
  request: Request,
  env: AdminArtworkEnv,
  assetId: string,
): Promise<
  | { asset: OpenCatalogueAsset; expectedRevision?: number; reviewer?: string }
  | { response: Response }
> {
  const bodyResult = await readJson(request, MAX_BODY_BYTES);
  if ("error" in bodyResult) {
    const isTooLarge = bodyResult.error === "too-large";
    return {
      response: fail(
        request,
        isTooLarge ? "Asset body too large" : "Invalid JSON",
        isTooLarge ? 413 : 400,
        env,
      ),
    };
  }
  const parsedBody = parsePutBody(bodyResult.value, assetId);
  if ("error" in parsedBody) {
    return { response: fail(request, parsedBody.error, 400, env) };
  }
  const validated = validateOpenCatalogueAsset(parsedBody.asset);
  if (!validated.ok) {
    return { response: fail(request, validated.message, 400, env) };
  }
  const cueProblem = validateCueLists(validated.asset);
  if (cueProblem) {
    return { response: fail(request, cueProblem, 400, env) };
  }
  return {
    asset: validated.asset,
    expectedRevision: parsedBody.expectedRevision,
    reviewer: parsedBody.reviewer,
  };
}

function variantsRequireR2Check(
  source: AssetSource,
  existing: { parsed: OpenCatalogueAsset } | null,
  seedAsset: OpenCatalogueAsset | undefined,
  nextAsset: OpenCatalogueAsset,
): boolean {
  const baseline = existing?.parsed.variants ?? seedAsset?.variants;
  return (
    source === "studio" || !baseline || !sameJson(baseline, nextAsset.variants)
  );
}

/** PUT /api/admin/artwork/catalogue/assets/{id} */
export async function handleAdminArtworkCataloguePut(
  request: Request,
  env: AdminArtworkEnv,
  assetId: string,
  now: () => Date = () => new Date(),
): Promise<Response> {
  if (!ARTWORK_ID_PATTERN.test(assetId)) {
    return fail(request, "Invalid artwork id", 400, env);
  }
  const db = env.ANSWER_AGGREGATES;
  if (!db) return fail(request, "Database unavailable", 503, env);

  const payload = await readValidatedPutPayload(request, env, assetId);
  if ("response" in payload) return payload.response;

  const existing = await readStoredAsset(db, assetId);
  const seedAsset = seedById.get(assetId);
  const conflict = checkRevisionMatch(payload.expectedRevision, existing);
  if (conflict) return fail(request, conflict, 409, env);

  const source: AssetSource =
    existing?.row.source ?? (seedAsset ? "seed" : "studio");
  if (variantsRequireR2Check(source, existing, seedAsset, payload.asset)) {
    const r2Problem = await verifyR2Variants(env, payload.asset);
    if (r2Problem) return fail(request, r2Problem, 400, env);
  }

  const actor =
    normalizeAdminActor(
      payload.reviewer,
      request.headers.get("X-Admin-Actor"),
    ) ?? "admin";
  const updatedAt = now().toISOString();
  const saved = await persistCatalogueAsset(db, {
    assetId,
    asset: payload.asset,
    source,
    existing,
    updatedAt,
    actor,
  });
  if ("conflict" in saved) return fail(request, saved.conflict, 409, env);

  const audited = await appendAuditEntry(env, {
    action: resolveAuditAction(existing?.parsed ?? seedAsset, payload.asset),
    target: { kind: "artwork", id: `asset:${assetId}` },
    actor,
  });

  return json(
    request,
    {
      ok: true,
      assetId,
      source,
      revision: saved.nextRevision,
      updatedAt,
      updatedBy: actor,
      ...(audited ? {} : { auditFailed: true }),
    },
    200,
    {},
    env,
  );
}

/** DELETE /api/admin/artwork/catalogue/assets/{id} */
export async function handleAdminArtworkCatalogueDelete(
  request: Request,
  env: AdminArtworkEnv,
  assetId: string,
): Promise<Response> {
  if (!ARTWORK_ID_PATTERN.test(assetId)) {
    return fail(request, "Invalid artwork id", 400, env);
  }
  const db = env.ANSWER_AGGREGATES;
  if (!db) return fail(request, "Database unavailable", 503, env);

  const existing = await readStoredAsset(db, assetId);
  if (!existing) {
    return fail(request, "Catalogue asset not found", 404, env);
  }

  const url = new URL(request.url);
  const expectedParam = url.searchParams.get("expectedRevision");
  let expectedRevision: number | undefined;
  if (expectedParam !== null) {
    const parsed = Number(expectedParam);
    if (!Number.isInteger(parsed) || parsed < 0) {
      return fail(request, "Invalid expectedRevision", 400, env);
    }
    expectedRevision = parsed;
  }

  if (
    expectedRevision !== undefined &&
    expectedRevision !== existing.row.revision
  ) {
    return fail(
      request,
      "Catalogue asset changed concurrently; reload and try again",
      409,
      env,
    );
  }

  const res =
    expectedRevision !== undefined
      ? await db
          .prepare(
            "DELETE FROM artwork_catalogue_assets WHERE asset_id = ? AND revision = ?",
          )
          .bind(assetId, expectedRevision)
          .run()
      : await db
          .prepare("DELETE FROM artwork_catalogue_assets WHERE asset_id = ?")
          .bind(assetId)
          .run();

  const changes = dbChanges(res);
  if (changes === 0) {
    return fail(
      request,
      "Catalogue asset changed concurrently; reload and try again",
      409,
      env,
    );
  }

  const actor = normalizeAdminActor(request.headers.get("X-Admin-Actor"));
  const audited = await appendAuditEntry(env, {
    action: "artwork.catalogue-remove",
    target: { kind: "artwork", id: `asset:${assetId}` },
    ...(actor ? { actor } : {}),
  });

  return json(
    request,
    {
      ok: true,
      assetId,
      ...(audited ? {} : { auditFailed: true }),
    },
    200,
    {},
    env,
  );
}
