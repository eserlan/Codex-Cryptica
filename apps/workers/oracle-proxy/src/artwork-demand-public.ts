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
 * The public assets under the active vocabulary: the seed for bundled; the
 * seed plus the release's added assets, with its tag overrides, otherwise.
 * Only releases that fit the seed reach here (see `loadVocabularyRegistry`).
 */
function activePublicAssets(): ReadonlyMap<string, ArtworkAsset> {
  const vocabulary = getActiveArtworkVocabulary();
  if (vocabulary.bundled) return publicAssets;
  let assets = releaseAssets.get(vocabulary);
  if (!assets) {
    const effective = effectiveArtworkAssets(seedArtwork, vocabulary);
    const ids = publicArtworkIds(effective);
    releaseAssets.set(
      vocabulary,
      (assets = new Map(
        effective
          .filter((asset) => ids.has(asset.id))
          .map((asset) => [asset.id, asset]),
      )),
    );
  }
  return assets;
}

/**
 * The public asset a claim names, with the tags of the active vocabulary. Call
 * it inside `withArtworkVocabulary`, where parsing already runs.
 */
export function publicAssetFor(id: string): ArtworkAsset | undefined {
  return activePublicAssets().get(id);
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

/** A claimed asset id: public in the seed or in the active release. */
export function parseMatch(raw: unknown): string | null | undefined {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") return undefined;
  return raw === "vault-custom" || activePublicAssets().has(raw)
    ? raw
    : undefined;
}
