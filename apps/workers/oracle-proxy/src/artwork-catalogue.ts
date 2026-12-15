import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import type { D1DatabaseLike } from "./answer-aggregates";
import { getCorsHeaders } from "./cors";
import type { Env } from "./env";

/**
 * Direct public catalogue endpoint (`GET /api/artwork-catalogue`, #5977).
 * Reads authoritative entries from D1 `artwork_catalogue_assets` (overlaying
 * `seedArtwork` + legacy `artwork_asset_tags` while `seed_imported = 0`),
 * filters to active approved entries, and returns deterministic ETag/304.
 */

const CACHE_CONTROL = "public, max-age=60, stale-while-revalidate=300";

type SeedAsset = (typeof seedArtwork)[number];

interface AssetRow {
  asset_id: string;
  asset: string;
  source?: string;
  updated_at?: string;
}

interface TagOverrideRow {
  asset_id: string;
  asset_version: number;
  tags: string;
}

interface AliasRow {
  alias: string;
  canonical_cue: string;
  updated_at?: string;
}

export async function readSeedImported(db: D1DatabaseLike): Promise<boolean> {
  try {
    const { results } = await db
      .prepare(
        "SELECT value FROM artwork_vocabulary_meta WHERE key = 'seed_imported'",
      )
      .bind()
      .all<{ value: number }>();
    return Number(results[0]?.value ?? 0) === 1;
  } catch {
    return false;
  }
}

async function readAssetRows(db: D1DatabaseLike): Promise<AssetRow[]> {
  try {
    const { results } = await db
      .prepare(
        "SELECT asset_id, asset, source, updated_at FROM artwork_catalogue_assets",
      )
      .bind()
      .all<AssetRow>();
    return results;
  } catch {
    return [];
  }
}

async function readTagOverrides(db: D1DatabaseLike): Promise<TagOverrideRow[]> {
  try {
    const { results } = await db
      .prepare("SELECT asset_id, asset_version, tags FROM artwork_asset_tags")
      .bind()
      .all<TagOverrideRow>();
    return results;
  } catch {
    return [];
  }
}

function parseAssetJson(raw: string): SeedAsset | null {
  try {
    const parsed = JSON.parse(raw) as SeedAsset | null;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      typeof parsed.id !== "string"
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

const TAG_OVERRIDE_KEYS = [
  "primaryCues",
  "settingCues",
  "moodCues",
  "timeCues",
  "demographicCues",
  "featureCues",
  "excludes",
] as const;

function applyLegacyTagOverride(
  asset: SeedAsset,
  row: TagOverrideRow,
): SeedAsset {
  if (asset.version !== row.asset_version) return asset;
  try {
    const tags = JSON.parse(row.tags) as Record<string, unknown>;
    if (!tags || typeof tags !== "object" || Array.isArray(tags)) return asset;
    const next = { ...asset } as Record<string, unknown>;
    for (const key of TAG_OVERRIDE_KEYS) {
      if (Array.isArray(tags[key])) next[key] = tags[key];
    }
    return next as SeedAsset;
  } catch {
    return asset;
  }
}

async function computeEtag(bodyText: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(bodyText),
  );
  const hex = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `"${hex.slice(0, 32)}"`;
}

function etagMatches(header: string | null, etag: string): boolean {
  if (!header) return false;
  if (header.trim() === "*") return true;
  return header
    .split(",")
    .map((part) => part.trim().replace(/^W\//, ""))
    .includes(etag);
}

async function populateSeedAssets(
  byId: Map<string, SeedAsset>,
  db: D1DatabaseLike | undefined,
): Promise<void> {
  for (const asset of seedArtwork) byId.set(asset.id, asset);
  if (!db) return;
  for (const override of await readTagOverrides(db)) {
    const existing = byId.get(override.asset_id);
    if (existing) {
      byId.set(override.asset_id, applyLegacyTagOverride(existing, override));
    }
  }
}

async function loadEffectiveCatalogueAssets(
  db: D1DatabaseLike | undefined,
): Promise<{
  assets: SeedAsset[];
  updatedAt: string | null;
}> {
  const byId = new Map<string, SeedAsset>();
  const seedImported = db ? await readSeedImported(db) : false;
  if (!seedImported) await populateSeedAssets(byId, db);

  let updatedAt: string | null = null;
  for (const row of db ? await readAssetRows(db) : []) {
    if (row.updated_at && (!updatedAt || row.updated_at > updatedAt)) {
      updatedAt = row.updated_at;
    }
    const parsed = parseAssetJson(row.asset);
    if (parsed) byId.set(row.asset_id, parsed);
  }

  const assets = [...byId.values()]
    .filter((asset) => !asset.withdrawn && asset.review?.status === "approved")
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  return { assets, updatedAt };
}

async function readCueAliases(db: D1DatabaseLike | undefined): Promise<{
  aliases: Record<string, string>;
  updatedAt: string | null;
}> {
  if (!db) return { aliases: {}, updatedAt: null };
  try {
    const { results } = await db
      .prepare(
        "SELECT alias, canonical_cue, updated_at FROM artwork_cue_aliases ORDER BY alias ASC",
      )
      .bind()
      .all<AliasRow>();
    const sorted = [...results].sort((a, b) =>
      a.alias < b.alias ? -1 : a.alias > b.alias ? 1 : 0,
    );
    const aliases: Record<string, string> = {};
    let updatedAt: string | null = null;
    for (const row of sorted) {
      if (
        typeof row.alias === "string" &&
        typeof row.canonical_cue === "string"
      ) {
        aliases[row.alias] = row.canonical_cue;
      }
      if (row.updated_at && (!updatedAt || row.updated_at > updatedAt)) {
        updatedAt = row.updated_at;
      }
    }
    return { aliases, updatedAt };
  } catch {
    return { aliases: {}, updatedAt: null };
  }
}

export async function handleArtworkCatalogueRoute(
  request: Request,
  env: Env,
  pathname: string,
): Promise<Response | null> {
  if (pathname !== "/api/artwork-catalogue") return null;

  const cors = getCorsHeaders(request.headers, env);
  if (request.method !== "GET") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        Vary: "Origin",
        ...cors,
      },
    });
  }

  const [
    { assets, updatedAt: assetsUpdatedAt },
    { aliases, updatedAt: aliasesUpdatedAt },
  ] = await Promise.all([
    loadEffectiveCatalogueAssets(env.ANSWER_AGGREGATES),
    readCueAliases(env.ANSWER_AGGREGATES),
  ]);
  const updatedAt =
    assetsUpdatedAt && aliasesUpdatedAt
      ? assetsUpdatedAt > aliasesUpdatedAt
        ? assetsUpdatedAt
        : aliasesUpdatedAt
      : (assetsUpdatedAt ?? aliasesUpdatedAt);
  const bodyText = JSON.stringify({
    ok: true,
    count: assets.length,
    updatedAt,
    assets,
    aliases,
  });
  const etag = await computeEtag(bodyText);
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": CACHE_CONTROL,
    ETag: etag,
    Vary: "Origin",
    ...cors,
  };

  if (etagMatches(request.headers.get("If-None-Match"), etag)) {
    return new Response(null, { status: 304, headers });
  }

  return new Response(bodyText, { status: 200, headers });
}
