import { getCorsHeaders } from "./cors";
import type { Env } from "./env";
import { publicArtworkIds } from "@codex/adventure-artwork-engine/demand";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import {
  effectiveArtworkAssets,
  getActiveArtworkVocabulary,
  type ArtworkVocabulary,
} from "@codex/adventure-artwork-engine/vocabulary";
const PUBLIC_ASSET_IDS = publicArtworkIds(seedArtwork);
const publicAssets = new Map(
  seedArtwork
    .filter((asset) => PUBLIC_ASSET_IDS.has(asset.id))
    .map((asset) => [asset.id, asset]),
);

type ArtworkAsset = (typeof seedArtwork)[number];

const releaseAssets = new WeakMap<
  ArtworkVocabulary,
  ReadonlyMap<string, ArtworkAsset>
>();

function assetsForVocabulary(
  vocabulary: ArtworkVocabulary,
): ReadonlyMap<string, ArtworkAsset> {
  if (vocabulary.bundled) return publicAssets;
  let assets = releaseAssets.get(vocabulary);
  if (!assets) {
    const effective = effectiveArtworkAssets(seedArtwork, vocabulary);
    const ids = publicArtworkIds(effective);
    assets = new Map(
      effective
        .filter((asset) => ids.has(asset.id))
        .map((asset) => [asset.id, asset]),
    );
    releaseAssets.set(vocabulary, assets);
  }
  return assets;
}

/**
 * The public asset a claim names, with the tags of the active vocabulary: the
 * seed for bundled, effective assets (seed + release additions + overrides)
 * otherwise. Call it inside `withArtworkVocabulary`, where parsing already runs.
 */
export function publicAssetFor(id: string): ArtworkAsset | undefined {
  return assetsForVocabulary(getActiveArtworkVocabulary()).get(id);
}

export function jsonResponse(
  request: Request,
  env: Env,
  body: unknown,
  status = 200,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      Vary: "Origin",
      ...getCorsHeaders(request.headers, env),
    },
  });
}

export function parseMatch(raw: unknown): string | null | undefined {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") return undefined;
  return raw === "vault-custom" || publicAssetFor(raw) !== undefined
    ? raw
    : undefined;
}
