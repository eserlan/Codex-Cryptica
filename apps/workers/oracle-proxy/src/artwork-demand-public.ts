import { getCorsHeaders } from "./cors";
import type { Env } from "./env";
import { publicArtworkIds } from "@codex/adventure-artwork-engine/demand";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
const PUBLIC_ASSET_IDS = publicArtworkIds(seedArtwork);
export const publicAssets = new Map(
  seedArtwork
    .filter((asset) => PUBLIC_ASSET_IDS.has(asset.id))
    .map((asset) => [asset.id, asset]),
);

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
