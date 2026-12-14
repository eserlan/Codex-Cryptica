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
  const { entries, type, requestedGenre } = report;
  if (!entries.length)
    return jsonResponse(request, env, {
      ok: true,
      protocol: PROTOCOL,
      accepted: 0,
    });
  const day = now().slice(0, 10);
  try {
    const result = await db
      .prepare(
        `INSERT INTO artwork_candidate_words (word,type,genre,environment,day,run_count,source)
 VALUES ${entries.map(() => "(?,?,?,?,?,1,?)").join(",")}
 ON CONFLICT(word,type,genre,environment,day) DO UPDATE SET
  run_count = run_count + 1,
  source = CASE
    WHEN excluded.source = 'role' OR artwork_candidate_words.source = 'role' THEN 'role'
    WHEN excluded.source = 'ancestry' OR artwork_candidate_words.source = 'ancestry' THEN 'ancestry'
    WHEN excluded.source = 'visual-cue' OR artwork_candidate_words.source = 'visual-cue' THEN 'visual-cue'
    ELSE 'unknown'
  END`,
      )
      .bind(
        ...entries.flatMap(({ word, source }) => [
          word,
          type,
          requestedGenre,
          environment,
          day,
          source,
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
        accepted: entries.length,
      });
  } catch {
    /* fall through */
  }
  return jsonResponse(request, env, { retryable: false }, 500);
}
