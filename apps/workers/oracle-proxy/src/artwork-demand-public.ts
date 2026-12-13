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

/**
 * The public asset a claim names, with the tags of the active vocabulary: the
 * seed for bundled, the seed plus the release's tag overrides otherwise. Call it
 * inside `withArtworkVocabulary`, where parsing already runs.
 */
export function publicAssetFor(id: string): ArtworkAsset | undefined {
  const vocabulary = getActiveArtworkVocabulary();
  if (vocabulary.bundled) return publicAssets.get(id);
  let assets = releaseAssets.get(vocabulary);
  if (!assets)
    releaseAssets.set(
      vocabulary,
      (assets = new Map(
        effectiveArtworkAssets(seedArtwork, vocabulary)
          .filter((asset) => PUBLIC_ASSET_IDS.has(asset.id))
          .map((asset) => [asset.id, asset]),
      )),
    );
  return assets.get(id);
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
  return raw === "vault-custom" || PUBLIC_ASSET_IDS.has(raw) ? raw : undefined;
}
