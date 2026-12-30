import { getCorsHeaders } from "./cors";
import type { Env } from "./env";

export interface KVNamespaceLike {
  get(key: string): Promise<string | null>;
  /** Used by the operator console only, so read-only callers can omit them. */
  getWithMetadata?(
    key: string,
  ): Promise<{ value: string | null; metadata: unknown }>;
  put?(
    key: string,
    value: string,
    options?: { metadata?: Record<string, string> },
  ): Promise<void>;
}

export const DEFAULT_FEATURE_FLAGS = {
  adventureArtwork: true,
  artworkDemandTelemetry: false,
  artworkCueInspector: false,
  npcAncestryConflicts: false,
  chatBridge: false,
  chatBridgeMultiVault: false,
} as const;

export type FeatureFlagName = keyof typeof DEFAULT_FEATURE_FLAGS;
export type FeatureFlags = Record<FeatureFlagName, boolean>;
export type FeatureFlagEnvironment = "prod" | "staging";

const ALLOWED_ENVIRONMENTS = new Set<FeatureFlagEnvironment>([
  "prod",
  "staging",
]);
const KNOWN_FLAG_KEYS = Object.keys(DEFAULT_FEATURE_FLAGS) as FeatureFlagName[];

function parseEnvironment(
  raw: string | null,
): FeatureFlagEnvironment | undefined {
  if (raw === null) return "prod";
  return ALLOWED_ENVIRONMENTS.has(raw as FeatureFlagEnvironment)
    ? (raw as FeatureFlagEnvironment)
    : undefined;
}

function matchesStagingHost(candidate: string | null): boolean {
  if (!candidate) return false;
  const lower = candidate.toLowerCase();
  return lower.includes("staging") || lower.includes("localhost");
}

function safeUrlHostname(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return null;
  }
}

/** Resolves `"staging"` when Origin, Host, or request hostname includes `staging` or `localhost`, else `"prod"`. */
export function resolveFlagEnvironment(
  request?: Request,
): FeatureFlagEnvironment {
  if (!request) return "prod";
  return matchesStagingHost(request.headers.get("Origin")) ||
    matchesStagingHost(request.headers.get("Host")) ||
    matchesStagingHost(safeUrlHostname(request.url))
    ? "staging"
    : "prod";
}

function sanitiseFlags(raw: unknown): FeatureFlags | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const flags: FeatureFlags = { ...DEFAULT_FEATURE_FLAGS };
  for (const key of KNOWN_FLAG_KEYS) {
    if (typeof record[key] === "boolean") {
      flags[key] = record[key];
    }
  }
  return flags;
}

async function readFeatureFlagsState(
  env: Pick<Env, "FEATURE_FLAGS">,
  envName: FeatureFlagEnvironment,
): Promise<{ flags: FeatureFlags; source: "kv" | "defaults" }> {
  let flags: FeatureFlags = { ...DEFAULT_FEATURE_FLAGS };
  let source: "kv" | "defaults" = "defaults";

  if (env.FEATURE_FLAGS) {
    try {
      const rawText = await env.FEATURE_FLAGS.get(`flags:${envName}`);
      if (rawText !== null) {
        const parsed = sanitiseFlags(JSON.parse(rawText));
        if (parsed) {
          flags = parsed;
          source = "kv";
        }
      }
    } catch {
      // Fail open to safe in-code defaults if KV is unavailable or corrupt.
    }
  }

  return { flags, source };
}

/** Reads runtime feature flags for `envName` from `FEATURE_FLAGS` KV, failing open to `DEFAULT_FEATURE_FLAGS`. */
export async function readFeatureFlags(
  env: Pick<Env, "FEATURE_FLAGS">,
  envName: FeatureFlagEnvironment = "prod",
): Promise<FeatureFlags> {
  const { flags } = await readFeatureFlagsState(env, envName);
  return flags;
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  request: Request,
  env: Env,
  cacheControl?: string,
): Response {
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    Vary: "Origin",
    ...getCorsHeaders(request.headers, env),
  };
  if (cacheControl) {
    headers["Cache-Control"] = cacheControl;
  }
  return new Response(JSON.stringify(body), { status, headers });
}

/**
 * Serves runtime feature flags from Cloudflare Workers KV (`FEATURE_FLAGS`)
 * under `flags:prod` and `flags:staging`, failing open to safe defaults when
 * KV is unbound, empty, unavailable, or contains malformed JSON.
 */
export async function handleFeatureFlagsRequest(
  request: Request,
  env: Env,
): Promise<Response> {
  if (request.method !== "GET") {
    return jsonResponse(
      { error: "Method not allowed" },
      405,
      request,
      env,
      "no-store",
    );
  }

  const url = new URL(request.url);
  const envName = parseEnvironment(url.searchParams.get("env"));
  if (!envName) {
    return jsonResponse(
      { error: "Invalid env parameter; expected 'prod' or 'staging'" },
      400,
      request,
      env,
      "no-store",
    );
  }

  const { flags, source } = await readFeatureFlagsState(env, envName);

  return jsonResponse(
    { env: envName, flags, source },
    200,
    request,
    env,
    "public, max-age=60",
  );
}
