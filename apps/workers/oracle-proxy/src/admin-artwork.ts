import {
  NPC_VISUAL_IDENTITY_PROMPT_VERSION,
  NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
  assembleNpcPortraitPrompt,
  buildNpcSubjectText,
  planForNpcComposition,
  validateNpcVisualIdentity,
} from "@codex/adventure-artwork-engine/portrait-identity";
import { ORIGIN_DEMAND_PROTOCOL } from "@codex/adventure-artwork-engine/demand";
import {
  IDENTITY_TIMEOUT_MS,
  enrichNpcVisualIdentity,
} from "./admin-artwork-identity";
import {
  fail,
  readBoundedBody,
  readJson,
  withAudit,
  type AdminArtworkEnv,
} from "./admin-artwork-http";
import { appendAuditEntry } from "./admin-audit";
import {
  dimensions,
  isUnmetOriginRow,
  readAdminOriginRows,
} from "./artwork-demand-origin-query";
import { registryForRows, summarizeRows } from "./artwork-demand-query";
import { json } from "./cloud-backup-http";
import {
  ARTWORK_ID_PATTERN,
  ARTWORK_VARIANT_SIZES,
  ArtworkGenerateRequestSchema,
  CurationReviewsSchema,
  type AdminNpcVisualIdentity,
  type AdminNpcVisualIdentityMeta,
  type CurationReviewState,
  type ArtworkGenerateRequest,
  artworkOrientationForId,
  normalizeAdminActor,
  type ArtworkVariantName,
} from "../../../../packages/schema/src/admin-artwork";
import { enforceAdminArtworkGenerateRateLimit } from "./rate-limiting";
import { webpDimensions } from "./webp-dimensions";

export { readJson, type AdminArtworkEnv };

/**
 * Operator artwork curation (docs/plans/admin-artwork-curation.mini-spec.md).
 *
 *   GET  /api/admin/artwork/demand                 legacy + attributed rows, v4 export shape
 *   GET  /api/admin/artwork/reviews                review decisions
 *   PUT  /api/admin/artwork/reviews                replace review decisions
 *   POST /api/admin/artwork/generate               gpt-image-2, returns the image
 *   PUT  /api/admin/artwork/assets/{id}/{variant}  publish one WebP variant
 *
 * The router has already checked the admin token. Generated images are never
 * stored here: only a published, validated variant reaches R2.
 */

export const ARTWORK_IMAGE_MODEL = "gpt-image-2";
/** Keep below Cloudflare's ~100 s edge response timeout so timeouts return CORS JSON instead of a 524 page. */
export const GENERATE_TIMEOUT_MS = 85_000;
const IMMUTABLE = "public, max-age=31536000, immutable";
const MAX_DEMAND_ROWS = 5000;
const REVIEWS_KEY = "admin/artwork-curation/reviews.json";
const MAX_REVIEWS_BYTES = 256 * 1024;
const MAX_REVIEW_BODY_BYTES = MAX_REVIEWS_BYTES + 16 * 1024;
const MAX_GENERATE_BODY_BYTES = 16 * 1024;
const MAX_REVIEW_WRITE_ATTEMPTS = 5;
const OPENAI_IMAGES_URL = "https://api.openai.com/v1/images/generations";

type ReviewMap = Record<string, CurationReviewState>;

function parseReviewMap(input: unknown): ReviewMap | null {
  const result = CurationReviewsSchema.safeParse(input);
  return result.success ? result.data : null;
}

function reviewChanges(base: ReviewMap, requested: ReviewMap) {
  const changes = new Map<string, CurationReviewState | undefined>();
  for (const key of new Set([
    ...Object.keys(base),
    ...Object.keys(requested),
  ])) {
    if (base[key] !== requested[key]) changes.set(key, requested[key]);
  }
  return changes;
}

function mergeReviewChanges(
  current: ReviewMap,
  changes: Map<string, CurationReviewState | undefined>,
) {
  for (const [key, state] of changes) {
    if (state === undefined) delete current[key];
    else current[key] = state;
  }
  return current;
}

async function readStoredReviewMap(
  object: Awaited<ReturnType<AdminArtworkEnv["BUCKET"]["get"]>>,
): Promise<ReviewMap> {
  if (!object) return {};
  try {
    return CurationReviewsSchema.parse(JSON.parse(await object.text()));
  } catch {
    return {};
  }
}

async function saveReviewChanges(
  env: AdminArtworkEnv,
  changes: Map<string, CurationReviewState | undefined>,
): Promise<
  | { kind: "saved"; reviews: ReviewMap }
  | { kind: "invalid" | "too-many" | "conflict" }
> {
  for (let attempt = 0; attempt < MAX_REVIEW_WRITE_ATTEMPTS; attempt++) {
    const currentObject = await env.BUCKET.get(REVIEWS_KEY);
    const current = await readStoredReviewMap(currentObject);
    const merged = parseReviewMap(mergeReviewChanges(current, changes));
    if (!merged) return { kind: "invalid" };
    const text = JSON.stringify(merged);
    if (new TextEncoder().encode(text).length > MAX_REVIEWS_BYTES) {
      return { kind: "too-many" };
    }
    const onlyIf = currentObject
      ? { etagMatches: currentObject.etag }
      : { etagDoesNotMatch: "*" };
    const saved = await env.BUCKET.put(REVIEWS_KEY, text, {
      httpMetadata: { contentType: "application/json" },
      onlyIf,
    });
    if (saved) return { kind: "saved", reviews: merged };
  }
  return { kind: "conflict" };
}

/**
 * GET /api/admin/artwork/demand — legacy and attributed (v4) aggregate rows in
 * the public v4 export shape. Totals cover every row, before the bound.
 */
export async function handleAdminArtworkDemand(
  request: Request,
  env: AdminArtworkEnv,
): Promise<Response> {
  if (!env.ANSWER_AGGREGATES) {
    return fail(request, "Database unavailable", 500, env);
  }
  try {
    const { results, totals } = await readAdminOriginRows(
      env.ANSWER_AGGREGATES,
      MAX_DEMAND_ROWS + 1,
    );
    const truncated = results.length > MAX_DEMAND_ROWS;
    const unmetTruncated =
      truncated && isUnmetOriginRow(results[MAX_DEMAND_ROWS]!);
    const rows = results.slice(0, MAX_DEMAND_ROWS);
    const summary = summarizeRows(
      rows,
      ORIGIN_DEMAND_PROTOCOL,
      await registryForRows(env, rows),
    );
    return json(
      request,
      {
        ...summary,
        items: summary.items.map((item, index) => ({
          ...item,
          ...dimensions(rows[index]!),
        })),
        totals,
        truncated,
        unmetTruncated,
      },
      200,
      {},
      env,
    );
  } catch {
    return fail(request, "Artwork demand unavailable", 500, env);
  }
}

/** GET /api/admin/artwork/reviews */
export async function handleAdminArtworkReviewsGet(
  request: Request,
  env: AdminArtworkEnv,
): Promise<Response> {
  const object = await env.BUCKET.get(REVIEWS_KEY);
  if (!object) return json(request, { reviews: {} }, 200, {}, env);
  try {
    return json(
      request,
      {
        reviews: CurationReviewsSchema.parse(JSON.parse(await object.text())),
      },
      200,
      {},
      env,
    );
  } catch {
    // A damaged file must not block curation; it is replaced on next save.
    return json(request, { reviews: {}, damaged: true }, 200, {}, env);
  }
}

/** PUT /api/admin/artwork/reviews — body `{ reviews }`. */
export async function handleAdminArtworkReviewsPut(
  request: Request,
  env: AdminArtworkEnv,
): Promise<Response> {
  const body = await readJson(request, MAX_REVIEW_BODY_BYTES);
  if ("error" in body) {
    return fail(
      request,
      body.error === "too-large" ? "Review body too large" : "Invalid reviews",
      body.error === "too-large" ? 413 : 400,
      env,
    );
  }
  const input = body.value as
    | { reviews?: unknown; baseReviews?: unknown }
    | undefined;
  const requested = parseReviewMap(input?.reviews);
  const base = parseReviewMap(input?.baseReviews ?? {});
  if (!requested || !base) return fail(request, "Invalid reviews", 400, env);
  const result = await saveReviewChanges(env, reviewChanges(base, requested));
  if (result.kind === "saved")
    return json(request, { reviews: result.reviews }, 200, {}, env);
  if (result.kind === "too-many")
    return fail(request, "Too many reviews", 400, env);
  if (result.kind === "invalid")
    return fail(request, "Invalid reviews", 400, env);
  return fail(
    request,
    "Review changed concurrently; reload and try again",
    409,
    env,
  );
}

function isTimeoutFailure(timeoutSignal: AbortSignal, cause: unknown): boolean {
  return (
    timeoutSignal.aborted ||
    (cause as { name?: string } | null)?.name === "TimeoutError"
  );
}

async function readJsonResponse(
  response: Response,
  signal: AbortSignal,
): Promise<unknown> {
  if (signal.aborted) throw signal.reason;
  const jsonPromise = response.json();
  // Prevent unhandled rejection if abort wins the race and body cancellation rejects later.
  jsonPromise.catch(() => {});
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([jsonPromise, aborted]);
  } catch (cause) {
    if (signal.aborted) {
      await response.body?.cancel().catch(() => {});
    }
    throw cause;
  } finally {
    if (onAbort) signal.removeEventListener("abort", onAbort);
  }
}

async function openAiError(
  response: Response,
  signal: AbortSignal,
): Promise<string> {
  const message = await readJsonResponse(response, signal)
    .then((body: any) => body?.error?.message)
    .catch(() => undefined);
  return typeof message === "string" && message
    ? `Image generation failed: ${message.slice(0, 300)}`
    : `Image generation failed (${response.status}).`;
}

function generationAbortOrTimeout(
  request: Request,
  env: AdminArtworkEnv,
  timeoutSignal: AbortSignal,
  cause?: unknown,
): Response | null {
  if (request.signal.aborted) {
    return fail(
      request,
      "Generation cancelled",
      499,
      env,
      "GENERATION_CANCELLED",
    );
  }
  if (isTimeoutFailure(timeoutSignal, cause)) {
    return fail(
      request,
      "The image service timed out.",
      504,
      env,
      "UPSTREAM_TIMEOUT",
    );
  }
  return null;
}

async function requestGeneratedImage(
  request: Request,
  env: AdminArtworkEnv,
  input: ArtworkGenerateRequest,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
  timeoutSignal: AbortSignal,
): Promise<{ response: Response } | { error: Response }> {
  try {
    const response = await fetchImpl(OPENAI_IMAGES_URL, {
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
      signal,
    });
    return { response };
  } catch (cause) {
    const aborted = generationAbortOrTimeout(
      request,
      env,
      timeoutSignal,
      cause,
    );
    return {
      error:
        aborted ??
        fail(
          request,
          "Could not reach the image service.",
          502,
          env,
          "UPSTREAM_ERROR",
        ),
    };
  }
}

async function readGeneratedBody(
  request: Request,
  env: AdminArtworkEnv,
  response: Response,
  signal: AbortSignal,
  timeoutSignal: AbortSignal,
): Promise<{ body: any } | { error: Response }> {
  try {
    const body = await readJsonResponse(response, signal);
    const aborted = generationAbortOrTimeout(request, env, timeoutSignal);
    return aborted ? { error: aborted } : { body };
  } catch (cause) {
    const aborted = generationAbortOrTimeout(
      request,
      env,
      timeoutSignal,
      cause,
    );
    return aborted ? { error: aborted } : { body: null };
  }
}

async function generatedImage(
  request: Request,
  env: AdminArtworkEnv,
  response: Response,
  signal: AbortSignal,
  timeoutSignal: AbortSignal,
): Promise<string | Response> {
  const preCheck = generationAbortOrTimeout(request, env, timeoutSignal);
  if (preCheck) return preCheck;
  if (!response.ok) {
    const errorMessage = await openAiError(response, signal);
    const aborted = generationAbortOrTimeout(request, env, timeoutSignal);
    return aborted ?? fail(request, errorMessage, 502, env, "UPSTREAM_ERROR");
  }
  const parsed = await readGeneratedBody(
    request,
    env,
    response,
    signal,
    timeoutSignal,
  );
  if ("error" in parsed) return parsed.error;
  const image = parsed.body?.data?.[0]?.b64_json;
  if (typeof image !== "string" || !image)
    return fail(
      request,
      "The image service returned no image.",
      502,
      env,
      "UPSTREAM_ERROR",
    );
  return image;
}

async function resolveGenerateIdentity(
  request: Request,
  env: AdminArtworkEnv,
  input: ArtworkGenerateRequest,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<
  | {
      readonly prompt: string;
      readonly visualIdentity?: AdminNpcVisualIdentity | null;
      readonly identityMeta?: AdminNpcVisualIdentityMeta;
      readonly promptOverridden: boolean;
      readonly remainingTimeoutMs: number;
    }
  | { readonly error: Response }
> {
  if (input.visualIdentity) {
    if (input.npcCandidate) {
      const candidate = input.npcCandidate;
      const proposal = {
        type: "npc" as const,
        genre: candidate.proposal.genre,
        archetype: candidate.proposal.archetype,
        requiredPrimary: candidate.proposal.requiredPrimary,
        requiredDemographic: candidate.proposal.requiredDemographic,
        optionalCues: candidate.proposal.optionalCues,
      };
      const validation = validateNpcVisualIdentity(
        input.visualIdentity,
        proposal,
        planForNpcComposition(proposal, candidate.composition),
      );
      if (!validation.ok) {
        return {
          error: fail(
            request,
            "The supplied visual identity conflicts with the NPC proposal or composition.",
            400,
            env,
            "INVALID_VISUAL_IDENTITY",
          ),
        };
      }
    }
    return {
      prompt: input.prompt,
      visualIdentity: input.visualIdentity,
      identityMeta: input.visualIdentityMeta ?? {
        schemaVersion: NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
        promptVersion: NPC_VISUAL_IDENTITY_PROMPT_VERSION,
        source: "llm",
        model: "luna-fast",
      },
      promptOverridden: false,
      remainingTimeoutMs: timeoutMs,
    };
  }
  if (input.visualIdentityMeta?.source === "fallback") {
    return {
      prompt: input.prompt,
      identityMeta: input.visualIdentityMeta,
      promptOverridden: false,
      remainingTimeoutMs: timeoutMs,
    };
  }
  if (!input.npcCandidate) {
    return {
      prompt: input.prompt,
      promptOverridden: false,
      remainingTimeoutMs: timeoutMs,
    };
  }

  const startedAt = Date.now();
  const enrichment = await enrichNpcVisualIdentity(input.npcCandidate, env, {
    fetchImpl,
    signal: request.signal,
    timeoutMs: Math.min(IDENTITY_TIMEOUT_MS, timeoutMs),
  });
  if (enrichment.status === "aborted") {
    return {
      error: fail(
        request,
        "Generation cancelled",
        499,
        env,
        "GENERATION_CANCELLED",
      ),
    };
  }
  const remainingTimeoutMs = Math.max(1, timeoutMs - (Date.now() - startedAt));
  if (enrichment.status === "ready") {
    const proposal = {
      type: "npc",
      genre: input.npcCandidate.proposal.genre,
      archetype: input.npcCandidate.proposal.archetype,
      requiredPrimary: input.npcCandidate.proposal.requiredPrimary,
      requiredDemographic: input.npcCandidate.proposal.requiredDemographic,
      optionalCues: input.npcCandidate.proposal.optionalCues,
    };
    const assembled = assembleNpcPortraitPrompt(
      proposal,
      buildNpcSubjectText(proposal),
      {
        identity: enrichment.identity,
        composition: input.npcCandidate.composition,
      },
    );
    return {
      prompt: assembled.prompt,
      visualIdentity: enrichment.identity,
      identityMeta: enrichment.meta,
      promptOverridden: true,
      remainingTimeoutMs,
    };
  }
  return {
    prompt: input.prompt,
    visualIdentity: null,
    identityMeta: enrichment.meta,
    promptOverridden: true,
    remainingTimeoutMs,
  };
}

async function parseGenerateRequest(
  request: Request,
  env: AdminArtworkEnv,
): Promise<
  { readonly input: ArtworkGenerateRequest } | { readonly error: Response }
> {
  if (!env.OPENAI_API_KEY) {
    return {
      error: fail(
        request,
        "Image generation is not configured.",
        503,
        env,
        "IMAGE_GENERATION_UNCONFIGURED",
      ),
    };
  }
  const parsedBody = await readJson(request, MAX_GENERATE_BODY_BYTES);
  if ("error" in parsedBody) {
    return {
      error: fail(
        request,
        parsedBody.error === "too-large"
          ? "Generation request too large"
          : "Invalid generation request",
        parsedBody.error === "too-large" ? 413 : 400,
        env,
        parsedBody.error === "too-large"
          ? "PAYLOAD_TOO_LARGE"
          : "INVALID_REQUEST",
      ),
    };
  }
  const parsed = ArtworkGenerateRequestSchema.safeParse(parsedBody.value);
  if (!parsed.success) {
    return {
      error: fail(
        request,
        "Invalid generation request",
        400,
        env,
        "INVALID_REQUEST",
      ),
    };
  }
  return { input: parsed.data };
}

/** POST /api/admin/artwork/generate */
export async function handleAdminArtworkGenerate(
  request: Request,
  env: AdminArtworkEnv,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = GENERATE_TIMEOUT_MS,
): Promise<Response> {
  const limited = await enforceAdminArtworkGenerateRateLimit(request, env);
  if (limited) return limited;

  const parsedInput = await parseGenerateRequest(request, env);
  if ("error" in parsedInput) return parsedInput.error;
  const { input } = parsedInput;

  const resolved = await resolveGenerateIdentity(
    request,
    env,
    input,
    fetchImpl,
    timeoutMs,
  );
  if ("error" in resolved) return resolved.error;
  const effectiveInput: ArtworkGenerateRequest = {
    ...input,
    prompt: resolved.prompt,
  };
  const timeoutSignal = AbortSignal.timeout(resolved.remainingTimeoutMs);
  const signal = AbortSignal.any([request.signal, timeoutSignal]);
  const provider = await requestGeneratedImage(
    request,
    env,
    effectiveInput,
    fetchImpl,
    signal,
    timeoutSignal,
  );
  if ("error" in provider) return provider.error;
  const image = await generatedImage(
    request,
    env,
    provider.response,
    signal,
    timeoutSignal,
  );
  if (image instanceof Response) return image;
  const actor = normalizeAdminActor(
    input.reviewer,
    request.headers.get("X-Admin-Actor"),
  );
  const audited = await appendAuditEntry(env, {
    action: "artwork.generate",
    target: { kind: "artwork", id: input.proposalKey.slice(0, 200) },
    ...(actor ? { actor } : {}),
  });
  return withAudit(
    request,
    {
      image,
      model: ARTWORK_IMAGE_MODEL,
      ...(resolved.visualIdentity !== undefined
        ? { visualIdentity: resolved.visualIdentity }
        : {}),
      ...(resolved.identityMeta ? { identityMeta: resolved.identityMeta } : {}),
      ...(resolved.promptOverridden ? { prompt: resolved.prompt } : {}),
    },
    audited,
    env,
  );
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
    return fail(request, "Invalid artwork id", 400, env);
  if (variant !== "preview" && variant !== "display") {
    return fail(request, "Invalid variant", 400, env);
  }
  const rule = ARTWORK_VARIANT_SIZES[artworkOrientationForId(id)][variant];
  const maxBytes = rule.bytes;
  const body = await readBoundedBody(request, maxBytes);
  if ("error" in body) {
    return fail(
      request,
      body.error === "too-large" ? "Upload too large" : "Invalid upload body",
      body.error === "too-large" ? 413 : 400,
      env,
    );
  }
  const bytes = body.bytes;
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const problem = variantProblem(id, variant, bytes);
  if (problem) return fail(request, problem, 400, env);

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
    return json(request, { ...result, existed: true }, 200, {}, env);
  }
  await env.BUCKET.put(key, buffer, {
    httpMetadata: { contentType: "image/webp", cacheControl: IMMUTABLE },
  });
  const actor = normalizeAdminActor(request.headers.get("X-Admin-Actor"));
  const audited = await appendAuditEntry(env, {
    action: "artwork.upload",
    target: { kind: "artwork", id: `${id}-${variant}` },
    key,
    sha256,
    ...(actor ? { actor } : {}),
  });
  return withAudit(request, { ...result, existed: false }, audited, env);
}
