import { resolveGenerateIdentity } from "./admin-artwork-generate-identity";
import { resolveGeneratePrompt } from "./admin-artwork-prompt";
import {
  fail,
  readBoundedBody,
  readJson,
  withAudit,
  type AdminArtworkEnv,
} from "./admin-artwork-http";
import { appendAuditEntry } from "./admin-audit";
import { json } from "./cloud-backup-http";
import {
  ARTWORK_ID_PATTERN,
  ARTWORK_VARIANT_SIZES,
  ArtworkGenerateRequestSchema,
  type ArtworkGenerateRequest,
  artworkOrientationForId,
  normalizeAdminActor,
  type ArtworkVariantName,
} from "../../../../packages/schema/src/admin-artwork";
import { enforceAdminArtworkGenerateRateLimit } from "./rate-limiting";
import { webpDimensions } from "./webp-dimensions";

export type { AdminArtworkEnv };
import { resolveFlagEnvironment } from "./feature-flags";
import { readRuntimeVariables } from "./runtime-variables";

/**
 * Operator artwork studio & upload (#5977).
 *
 *   POST /api/admin/artwork/generate               returns the generated image
 *   PUT  /api/admin/artwork/assets/{id}/{variant}  publish one WebP variant
 *
 * The router has already checked the admin token. Generated images are never
 * stored here: only a published, validated variant reaches R2.
 */

/** Keep below Cloudflare's ~100 s edge response timeout so timeouts return CORS JSON instead of a 524 page. */
export const GENERATE_TIMEOUT_MS = 85_000;
const IMMUTABLE = "public, max-age=31536000, immutable";
const MAX_GENERATE_BODY_BYTES = 16 * 1024;
const OPENAI_IMAGES_URL = "https://api.openai.com/v1/images/generations";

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
  model: string,
): Promise<{ response: Response } | { error: Response }> {
  try {
    const response = await fetchImpl(OPENAI_IMAGES_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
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

  const resolved =
    input.promptCandidate || input.promptMeta
      ? await resolveGeneratePrompt(request, env, input, fetchImpl, timeoutMs)
      : await resolveGenerateIdentity(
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
  const { artworkImageModel: model } = await readRuntimeVariables(
    env,
    resolveFlagEnvironment(request),
  );
  const timeoutSignal = AbortSignal.timeout(resolved.remainingTimeoutMs);
  const signal = AbortSignal.any([request.signal, timeoutSignal]);
  const provider = await requestGeneratedImage(
    request,
    env,
    effectiveInput,
    fetchImpl,
    signal,
    timeoutSignal,
    model,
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
      model,
      ...("visualIdentity" in resolved && resolved.visualIdentity !== undefined
        ? { visualIdentity: resolved.visualIdentity }
        : {}),
      ...("identityMeta" in resolved && resolved.identityMeta
        ? { identityMeta: resolved.identityMeta }
        : {}),
      ...("promptMeta" in resolved && resolved.promptMeta
        ? { promptMeta: resolved.promptMeta }
        : {}),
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
