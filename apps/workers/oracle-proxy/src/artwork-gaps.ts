import {
  ArtworkGapReportSchema,
  canonicalizeGapReport,
  computeGapKey,
  type GapEnvironment,
} from "@codex/adventure-artwork-engine/gaps-contract";
import { readJson } from "./admin-artwork-http";
import { getCorsHeaders } from "./cors";
import type { Env } from "./env";
import { enforcePublishRateLimit } from "./rate-limiting";

/**
 * Public-generator artwork gap telemetry (`POST /api/artwork-gaps`, #5977).
 * Only allowlisted production/staging origins are admitted; Vault/Adventure
 * sessions never post here.
 */

const MAX_BODY_BYTES = 4096;

const ORIGIN_TO_ENV = new Map<string, GapEnvironment>([
  ["https://codexcryptica.com", "production"],
  ["https://www.codexcryptica.com", "production"],
  ["https://staging.codexcryptica.com", "staging"],
  ["https://staging.codex-cryptica.pages.dev", "staging"],
]);

export interface ArtworkGapsDeps {
  now?: () => string;
}

function gapJson(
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

export async function handleArtworkGapsRoute(
  request: Request,
  env: Env,
  pathname: string,
  deps: ArtworkGapsDeps = {},
): Promise<Response | null> {
  if (pathname !== "/api/artwork-gaps") return null;

  const origin = request.headers.get("Origin") || "";
  const environment = ORIGIN_TO_ENV.get(origin);
  if (!environment) {
    return gapJson(request, env, { error: "Forbidden" }, 403);
  }

  if (request.method !== "POST") {
    return gapJson(request, env, { error: "Method not allowed" }, 405);
  }

  const rateLimitResponse = await enforcePublishRateLimit(
    request,
    env,
    pathname,
  );
  if (rateLimitResponse) return rateLimitResponse;

  const body = await readJson(request, MAX_BODY_BYTES);
  if ("error" in body) {
    return gapJson(
      request,
      env,
      {
        error:
          body.error === "too-large" ? "Payload too large" : "Invalid JSON",
      },
      body.error === "too-large" ? 413 : 400,
    );
  }

  const parsed = ArtworkGapReportSchema.safeParse(body.value);
  if (!parsed.success) {
    return gapJson(request, env, { error: "Invalid artwork gap report" }, 400);
  }

  const db = env.ANSWER_AGGREGATES;
  if (!db) {
    return gapJson(request, env, { error: "Database unavailable" }, 503);
  }

  const canonical = canonicalizeGapReport(parsed.data);
  const gapKey = await computeGapKey({ environment, ...canonical });
  const now = (deps.now ?? (() => new Date().toISOString()))();

  await db
    .prepare(
      `INSERT INTO artwork_gaps (
        gap_key, environment, genre, type,
        requested_cues, demographic_cues,
        feature_cues, setting_cues, mood_cues, time_cues,
        matched_asset_id, outcome, identity_hints,
        status, hits, first_seen_at, last_seen_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', 1, ?, ?)
      ON CONFLICT(gap_key) DO UPDATE SET
        hits = artwork_gaps.hits + 1,
        last_seen_at = excluded.last_seen_at`,
    )
    .bind(
      gapKey,
      environment,
      canonical.genre,
      canonical.type,
      JSON.stringify(canonical.requestedCues),
      JSON.stringify(canonical.demographicCues),
      JSON.stringify(canonical.featureCues),
      JSON.stringify(canonical.settingCues),
      JSON.stringify(canonical.moodCues),
      JSON.stringify(canonical.timeCues),
      canonical.matchedAssetId,
      canonical.outcome,
      canonical.identityHints ? JSON.stringify(canonical.identityHints) : null,
      now,
      now,
    )
    .run();

  return gapJson(request, env, { ok: true, gapKey, environment }, 200);
}
