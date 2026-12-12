import { parseCandidateReport } from "@codex/adventure-artwork-engine/candidate-words";
import { jsonResponse } from "./artwork-demand-public";
import { environments, readBounded } from "./artwork-demand-v4";
import { enforcePublishRateLimit } from "./rate-limiting";
import type { Env } from "./env";

const MAX_BODY_BYTES = 512;
const PROTOCOL = 1;

/** Public write-only endpoint. Stores per-day aggregate counts, nothing else. */
export async function postArtworkCandidates(
  request: Request,
  env: Env,
  now: () => string,
): Promise<Response> {
  const environment = environments.get(request.headers.get("Origin") ?? "");
  if (!environment)
    return jsonResponse(request, env, { error: "Unsupported origin" }, 403);
  const db = env.ANSWER_AGGREGATES;
  if (!db || !env.PUBLISH_WRITE_RATE_LIMITER)
    return jsonResponse(request, env, { retryable: false }, 503);
  try {
    const limited = await enforcePublishRateLimit(
      request,
      env,
      "/api/artwork-demand/candidates",
    );
    if (limited) return limited;
  } catch {
    return jsonResponse(request, env, { retryable: false }, 503);
  }
  const body = await readBounded(request, MAX_BODY_BYTES).catch(() => null);
  if (body === "oversized")
    return jsonResponse(request, env, { error: "Payload too large" }, 413);
  const report = body && parseCandidateReport(body);
  if (!report)
    return jsonResponse(
      request,
      env,
      { error: "Invalid candidate report" },
      400,
    );
  const { words, type, requestedGenre } = report;
  if (!words.length)
    return jsonResponse(request, env, {
      ok: true,
      protocol: PROTOCOL,
      accepted: 0,
    });
  const day = now().slice(0, 10);
  try {
    const result = await db
      .prepare(
        `INSERT INTO artwork_candidate_words (word,type,genre,environment,day,run_count)
 VALUES ${words.map(() => "(?,?,?,?,?,1)").join(",")}
 ON CONFLICT(word,type,genre,environment,day) DO UPDATE SET run_count = run_count + 1`,
      )
      .bind(
        ...words.flatMap((word) => [
          word,
          type,
          requestedGenre,
          environment,
          day,
        ]),
      )
      .run();
    if (
      result &&
      typeof result === "object" &&
      "success" in result &&
      result.success === true
    )
      return jsonResponse(request, env, {
        ok: true,
        protocol: PROTOCOL,
        accepted: words.length,
      });
  } catch {
    /* fall through */
  }
  return jsonResponse(request, env, { retryable: false }, 500);
}
