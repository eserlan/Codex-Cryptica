import { CLASSIFIED_DEMAND_PROTOCOL } from "@codex/adventure-artwork-engine/demand";
import { appendAuditEntry } from "./admin-audit";
import type { D1DatabaseLike } from "./answer-aggregates";
import { summarizeRows, type ArtworkDemandRow } from "./artwork-demand-query";
import { json } from "./cloud-backup-http";
import type { CloudBackupEnv } from "./cloud-backup-storage";
import {
  ARTWORK_ID_PATTERN,
  ARTWORK_VARIANT_SIZES,
  ArtworkGenerateRequestSchema,
  CurationReviewsSchema,
  artworkOrientationForId,
  type ArtworkVariantName,
} from "../../../../packages/schema/src/admin-artwork";
import { webpDimensions } from "./webp-dimensions";

/**
 * Operator artwork curation (docs/plans/admin-artwork-curation.mini-spec.md).
 *
 *   GET  /api/admin/artwork/demand                 every demand row, export shape
 *   GET  /api/admin/artwork/reviews                review decisions
 *   PUT  /api/admin/artwork/reviews                replace review decisions
 *   POST /api/admin/artwork/generate               gpt-image-1, returns the image
 *   PUT  /api/admin/artwork/assets/{id}/{variant}  publish one WebP variant
 *
 * The router has already checked the admin token. Generated images are never
 * stored here: only a published, validated variant reaches R2.
 */

export interface AdminArtworkEnv extends CloudBackupEnv {
  OPENAI_API_KEY?: string;
  ANSWER_AGGREGATES?: D1DatabaseLike;
}

const MAX_DEMAND_ROWS = 5000;
const REVIEWS_KEY = "admin/artwork-curation/reviews.json";
const MAX_REVIEWS_BYTES = 256 * 1024;
const OPENAI_IMAGES_URL = "https://api.openai.com/v1/images/generations";
export const ARTWORK_IMAGE_MODEL = "gpt-image-1";
/** High-quality portraits can take over a minute. */
const GENERATE_TIMEOUT_MS = 180_000;
const IMMUTABLE = "public, max-age=31536000, immutable";

function fail(request: Request, message: string, status: number) {
  return json(request, { error: { message } }, status);
}

function withAudit(request: Request, body: object, audited: boolean) {
  return json(request, audited ? body : { ...body, auditFailed: true });
}

async function readJson(request: Request): Promise<unknown | undefined> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

/** GET /api/admin/artwork/demand */
export async function handleAdminArtworkDemand(
  request: Request,
  env: AdminArtworkEnv,
): Promise<Response> {
  if (!env.ANSWER_AGGREGATES) return fail(request, "Database unavailable", 500);
  try {
    const { results } = await env.ANSWER_AGGREGATES.prepare(
      `SELECT signature, type, genre, known_cues, unmapped_cues, demographic_cues, matched_asset_id,
        hit_count, last_seen_at, catalogue_version, matcher_version, resolution_status,
        outcome, gap, candidate_quality, selection_source, selected_asset_type, display_status
      FROM artwork_cue_demand ORDER BY hit_count DESC, last_seen_at DESC, signature ASC LIMIT ?`,
    )
      .bind(MAX_DEMAND_ROWS + 1)
      .all<ArtworkDemandRow>();
    const rows = results ?? [];
    return json(request, {
      ...summarizeRows(
        rows.slice(0, MAX_DEMAND_ROWS),
        CLASSIFIED_DEMAND_PROTOCOL,
      ),
      truncated: rows.length > MAX_DEMAND_ROWS,
    });
  } catch {
    return fail(request, "Artwork demand unavailable", 500);
  }
}

/** GET /api/admin/artwork/reviews */
export async function handleAdminArtworkReviewsGet(
  request: Request,
  env: AdminArtworkEnv,
): Promise<Response> {
  const object = await env.BUCKET.get(REVIEWS_KEY);
  if (!object) return json(request, { reviews: {} });
  try {
    return json(request, {
      reviews: CurationReviewsSchema.parse(JSON.parse(await object.text())),
    });
  } catch {
    // A damaged file must not block curation; it is replaced on next save.
    return json(request, { reviews: {}, damaged: true });
  }
}

/** PUT /api/admin/artwork/reviews — body `{ reviews }`. */
export async function handleAdminArtworkReviewsPut(
  request: Request,
  env: AdminArtworkEnv,
): Promise<Response> {
  const body = (await readJson(request)) as { reviews?: unknown } | undefined;
  const parsed = CurationReviewsSchema.safeParse(body?.reviews);
  if (!parsed.success) return fail(request, "Invalid reviews", 400);
  const reviews = parsed.data;
  const text = JSON.stringify(reviews);
  if (new TextEncoder().encode(text).length > MAX_REVIEWS_BYTES) {
    return fail(request, "Too many reviews", 400);
  }
  await env.BUCKET.put(REVIEWS_KEY, text, {
    httpMetadata: { contentType: "application/json" },
  });
  return json(request, { reviews });
}

async function openAiError(response: Response): Promise<string> {
  const message = await response
    .json()
    .then((body: any) => body?.error?.message)
    .catch(() => undefined);
  return typeof message === "string" && message
    ? `Image generation failed: ${message.slice(0, 300)}`
    : `Image generation failed (${response.status}).`;
}

/** POST /api/admin/artwork/generate */
export async function handleAdminArtworkGenerate(
  request: Request,
  env: AdminArtworkEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  if (!env.OPENAI_API_KEY) {
    return fail(request, "Image generation is not configured.", 503);
  }
  const parsed = ArtworkGenerateRequestSchema.safeParse(
    await readJson(request),
  );
  if (!parsed.success) return fail(request, "Invalid generation request", 400);
  const input = parsed.data;

  let response: Response;
  try {
    response = await fetchImpl(OPENAI_IMAGES_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: ARTWORK_IMAGE_MODEL,
        prompt: input.prompt,
        size: input.orientation === "portrait" ? "1024x1536" : "1536x1024",
        quality: input.quality,
        n: 1,
      }),
      signal: AbortSignal.timeout(GENERATE_TIMEOUT_MS),
    });
  } catch (cause) {
    return (cause as Error)?.name === "TimeoutError"
      ? fail(request, "The image service timed out.", 504)
      : fail(request, "Could not reach the image service.", 502);
  }
  if (!response.ok) return fail(request, await openAiError(response), 502);
  const body = (await response.json().catch(() => null)) as any;
  const image = body?.data?.[0]?.b64_json;
  if (typeof image !== "string" || !image) {
    return fail(request, "The image service returned no image.", 502);
  }
  const audited = await appendAuditEntry(env, {
    action: "artwork.generate",
    target: { kind: "artwork", id: input.proposalKey.slice(0, 200) },
  });
  return withAudit(request, { image, model: ARTWORK_IMAGE_MODEL }, audited);
}

function hex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** The first problem with a variant upload, or null when it is acceptable. */
export function variantProblem(
  id: string,
  variant: ArtworkVariantName,
  bytes: Uint8Array,
): string | null {
  const rule = ARTWORK_VARIANT_SIZES[artworkOrientationForId(id)][variant];
  if (bytes.length === 0) return "Empty upload";
  if (bytes.length > rule.bytes) return `Exceeds the ${rule.bytes}-byte budget`;
  const size = webpDimensions(bytes);
  if (!size) return "Not a WebP image";
  if (size.width !== rule.width || size.height !== rule.height) {
    return `Must be ${rule.width}×${rule.height}, got ${size.width}×${size.height}`;
  }
  return null;
}

/** PUT /api/admin/artwork/assets/{id}/{variant} — raw `image/webp` body. */
export async function handleAdminArtworkUpload(
  request: Request,
  env: AdminArtworkEnv,
  id: string,
  variant: string,
): Promise<Response> {
  if (!ARTWORK_ID_PATTERN.test(id))
    return fail(request, "Invalid artwork id", 400);
  if (variant !== "preview" && variant !== "display") {
    return fail(request, "Invalid variant", 400);
  }
  const declared = Number(request.headers.get("Content-Length") ?? "0");
  if (declared > ARTWORK_VARIANT_SIZES.landscape.display.bytes) {
    return fail(request, "Upload too large", 413);
  }
  const buffer = await request.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const problem = variantProblem(id, variant, bytes);
  if (problem) return fail(request, problem, 400);

  const sha256 = hex(await crypto.subtle.digest("SHA-256", buffer));
  const key = `adventure-artwork/${id}-${variant}-${sha256.slice(0, 12)}.webp`;
  const size = webpDimensions(bytes)!;
  const result = {
    key,
    url: `https://assets.codexcryptica.com/${key}`,
    sha256,
    bytes: bytes.length,
    width: size.width,
    height: size.height,
  };
  // Content-addressed: the same bytes always land on the same key, so an
  // existing object is this image and is never overwritten.
  if (await env.BUCKET.head(key)) {
    return json(request, { ...result, existed: true });
  }
  await env.BUCKET.put(key, buffer, {
    httpMetadata: { contentType: "image/webp", cacheControl: IMMUTABLE },
  });
  const audited = await appendAuditEntry(env, {
    action: "artwork.upload",
    target: { kind: "artwork", id: `${id}-${variant}` },
  });
  return withAudit(request, { ...result, existed: false }, audited);
}
