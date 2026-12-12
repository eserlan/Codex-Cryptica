import { postArtworkCandidates } from "./artwork-candidates";
import { postOriginDemand } from "./artwork-demand-v4";
import { getCorsHeaders, isOriginAllowed } from "./cors";
import { enforcePublishRateLimit } from "./rate-limiting";
import type { D1DatabaseLike } from "./answer-aggregates";
import type { Env } from "./env";
// Public framework-free contract shared with the browser; do not duplicate the privacy allowlist.
import {
  ARTWORK_DEMAND_PROTOCOL,
  effectiveResolutionStatus,
  isCatalogueVersion,
  isMatcherVersion,
  isDemandType,
  isDemandGenre,
  publicDemandCues,
  validPublicDemandSelection,
  type ArtworkDemandType,
  type VersionedArtworkDemand,
} from "@codex/adventure-artwork-engine/demand";
import {
  CLASSIFIED_DEMAND_KEYS,
  CLASSIFIED_DEMAND_PROTOCOL,
  classifiedPublicCues,
  validClassifiedDemand,
  type ClassifiedArtworkDemand,
} from "@codex/adventure-artwork-engine/demand";
import {
  jsonResponse,
  parseMatch,
  publicAssets,
} from "./artwork-demand-public";
import { handleArtworkDemandGet } from "./artwork-demand-query";
export { handleArtworkDemandGet } from "./artwork-demand-query";

type LegacyPayload = Omit<
  VersionedArtworkDemand,
  "catalogueVersion" | "matcherVersion" | "resolutionStatus"
>;
type ArtworkDemandPayload =
  | LegacyPayload
  | VersionedArtworkDemand
  | ClassifiedArtworkDemand;

interface ArtworkDemandDeps {
  now?: () => string;
  /** Test seam for the released production pairs the v4 route also accepts. */
  releasedVersions?: readonly {
    matcherVersion: number;
    catalogueVersion: string;
  }[];
}

const LEGACY_KEYS = [
  "type",
  "genre",
  "knownCues",
  "unmappedCues",
  "demographicCues",
  "matchedAssetId",
];
const VERSION_KEYS = [
  ...LEGACY_KEYS,
  "catalogueVersion",
  "matcherVersion",
  "resolutionStatus",
];

/** Even old writers may only submit reviewed cues; historical unknown text is never reclassified. */
function sanitizeCueArray(
  raw: unknown,
  demographic = false,
  type?: ArtworkDemandType,
): string[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > (demographic ? 8 : 16)) return null;
  if (
    !raw.every(
      (item): item is string => typeof item === "string" && item.length <= 64,
    )
  )
    return null;
  const normalized = [...new Set(raw.map((item) => item.trim().toLowerCase()))];
  const cues = publicDemandCues(normalized, demographic, type);
  return cues.length === normalized.length ? cues : null;
}

function parsePublicCues(
  record: Record<string, unknown>,
  type: ArtworkDemandType,
): Pick<
  LegacyPayload,
  "knownCues" | "unmappedCues" | "demographicCues"
> | null {
  const raw = record.unmappedCues;
  // Free-form labels and arbitrary text cannot be made anonymous by a regex.
  if (raw !== undefined && (!Array.isArray(raw) || raw.length)) return null;
  const knownCues = sanitizeCueArray(record.knownCues, false, type);
  const demographicCues = sanitizeCueArray(record.demographicCues, true, type);
  if (!knownCues || !demographicCues) return null;
  return { knownCues, unmappedCues: [], demographicCues };
}

function parseBase(
  record: Record<string, unknown>,
  classified = false,
): LegacyPayload | null {
  if (!isDemandType(record.type) || !isDemandGenre(record.genre)) return null;
  const cues = parsePublicCues(record, record.type);
  const matchedAssetId = parseMatch(record.matchedAssetId);
  if (!cues || matchedAssetId === undefined) return null;
  if (
    !classified &&
    !validPublicDemandSelection(
      record.type,
      cues.knownCues,
      cues.demographicCues,
      matchedAssetId,
    )
  )
    return null;
  return { type: record.type, genre: record.genre, ...cues, matchedAssetId };
}

function parseVersioned(
  record: Record<string, unknown>,
  base: LegacyPayload,
): VersionedArtworkDemand | null {
  if (!VERSION_KEYS.every((key) => Object.hasOwn(record, key))) return null;
  if (
    !isCatalogueVersion(record.catalogueVersion) ||
    !isMatcherVersion(record.matcherVersion)
  )
    return null;
  const resolutionStatus = effectiveResolutionStatus(base.matchedAssetId);
  if (record.resolutionStatus !== resolutionStatus) return null;
  // Undefined is not a valid explicit selection in v2.
  if (record.matchedAssetId === undefined) return null;
  return {
    ...base,
    catalogueVersion: record.catalogueVersion,
    matcherVersion: record.matcherVersion,
    resolutionStatus,
  };
}

function parseClassified(
  record: Record<string, unknown>,
  base: VersionedArtworkDemand,
): ClassifiedArtworkDemand | null {
  if (!CLASSIFIED_DEMAND_KEYS.every((key) => Object.hasOwn(record, key)))
    return null;
  if (
    base.matcherVersion < 5 ||
    base.knownCues.length !==
      classifiedPublicCues(base.type, base.knownCues).length ||
    base.demographicCues.length !==
      classifiedPublicCues(base.type, base.demographicCues, true).length
  )
    return null;
  const payload = {
    ...base,
    outcome: record.outcome,
    gap: record.gap,
    candidateQuality: record.candidateQuality,
    selectionSource: record.selectionSource,
    selectedAssetType: record.selectedAssetType,
    displayStatus: record.displayStatus,
  } as ClassifiedArtworkDemand;
  const asset = payload.matchedAssetId
    ? publicAssets.get(payload.matchedAssetId)
    : undefined;
  return validClassifiedDemand(payload, asset) ? payload : null;
}

export function parseArtworkDemandPayload(
  raw: unknown,
  versioned = false,
  classified = false,
): ArtworkDemandPayload | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const keys = classified
    ? [...VERSION_KEYS, ...CLASSIFIED_DEMAND_KEYS]
    : versioned
      ? VERSION_KEYS
      : LEGACY_KEYS;
  if (Object.keys(record).some((key) => !keys.includes(key))) return null;
  const base = parseBase(record, classified);
  if (!base) return null;
  if (!versioned && !classified) return base;
  const version = parseVersioned(record, base);
  return version && classified ? parseClassified(record, version) : version;
}

/** Preserve the exact old signature format. New observations never join legacy rows. */
async function computeDemandSignature(
  payload: ArtworkDemandPayload,
): Promise<string> {
  const tuple = [
    payload.type,
    payload.genre,
    payload.matchedAssetId,
    payload.knownCues,
    payload.unmappedCues,
    payload.demographicCues,
  ];
  const canonical = JSON.stringify(
    "catalogueVersion" in payload
      ? [
          ...tuple,
          payload.catalogueVersion,
          payload.matcherVersion,
          payload.resolutionStatus,
          ...("outcome" in payload
            ? CLASSIFIED_DEMAND_KEYS.map((key) => payload[key])
            : []),
        ]
      : tuple,
  );
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical)),
  );
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

function versionValues(payload: ArtworkDemandPayload) {
  return "catalogueVersion" in payload
    ? [
        payload.catalogueVersion,
        payload.matcherVersion,
        payload.resolutionStatus,
      ]
    : [null, null, "legacy"];
}

function classifiedValues(payload: ArtworkDemandPayload) {
  return "outcome" in payload
    ? CLASSIFIED_DEMAND_KEYS.map((key) => payload[key])
    : ["unclassified", null, null, null, null, null];
}

async function writeDemand(
  db: D1DatabaseLike,
  payload: ArtworkDemandPayload,
  signature: string,
  now: string,
): Promise<boolean> {
  const result = await db
    .prepare(
      `INSERT INTO artwork_cue_demand (
      signature, type, genre, known_cues, unmapped_cues, demographic_cues,
      matched_asset_id, hit_count, last_seen_at, catalogue_version, matcher_version, resolution_status,
      outcome, gap, candidate_quality, selection_source, selected_asset_type, display_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(signature) DO UPDATE SET
      hit_count = hit_count + 1,
      last_seen_at = excluded.last_seen_at`,
    )
    .bind(
      signature,
      payload.type,
      payload.genre,
      JSON.stringify(payload.knownCues),
      JSON.stringify(payload.unmappedCues),
      JSON.stringify(payload.demographicCues),
      payload.matchedAssetId,
      now,
      ...versionValues(payload),
      ...classifiedValues(payload),
    )
    .run();
  return (
    !!result &&
    typeof result === "object" &&
    "success" in result &&
    result.success === true
  );
}

function writeFailure(
  request: Request,
  env: Env,
  versioned: boolean,
  prewrite: boolean,
  classified = false,
): Response {
  return jsonResponse(
    request,
    env,
    {
      error: prewrite
        ? "Database unavailable"
        : "Artwork demand write unconfirmed",
      ...(versioned
        ? {
            protocolVersion: classified
              ? CLASSIFIED_DEMAND_PROTOCOL
              : ARTWORK_DEMAND_PROTOCOL,
            retryable: prewrite,
          }
        : {}),
    },
    versioned && prewrite ? 503 : 500,
  );
}

export async function handleArtworkDemandPost(
  request: Request,
  env: Env,
  deps: ArtworkDemandDeps = {},
  versioned = false,
  classified = false,
): Promise<Response> {
  const db = env.ANSWER_AGGREGATES;
  if (!db) return writeFailure(request, env, versioned, true, classified);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse(request, env, { error: "Invalid JSON body" }, 400);
  }
  const payload = parseArtworkDemandPayload(body, versioned, classified);
  if (!payload)
    return jsonResponse(
      request,
      env,
      { error: "Invalid artwork demand payload" },
      400,
    );
  try {
    const signature = await computeDemandSignature(payload);
    const now = (deps.now ?? (() => new Date().toISOString()))();
    if (await writeDemand(db, payload, signature, now)) {
      return jsonResponse(request, env, {
        ok: true,
        signature,
        ...(versioned
          ? {
              protocolVersion: classified
                ? CLASSIFIED_DEMAND_PROTOCOL
                : ARTWORK_DEMAND_PROTOCOL,
            }
          : {}),
      });
    }
  } catch {
    /* A failed write or lost acknowledgement may have committed; do not advertise a retry. */
  }
  return writeFailure(request, env, versioned, false, classified);
}

function checkOriginAllowed(request: Request, env: Env): Response | null {
  const origin = request.headers.get("Origin");
  if (!origin || isOriginAllowed(origin, env)) return null;
  return new Response("Forbidden", {
    status: 403,
    headers: getCorsHeaders(request.headers, env),
  });
}

export async function handleArtworkDemandRoute(
  request: Request,
  env: Env,
  pathname: string,
  deps: ArtworkDemandDeps = {},
): Promise<Response | undefined> {
  const candidates = pathname === "/api/artwork-demand/candidates";
  const attributed = pathname === "/api/artwork-demand/v4";
  const classified = pathname === "/api/artwork-demand/v3";
  const versioned = classified || pathname === "/api/artwork-demand/v2";
  if (
    !candidates &&
    !attributed &&
    !versioned &&
    pathname !== "/api/artwork-demand"
  )
    return undefined;
  const forbidden = checkOriginAllowed(request, env);
  if (forbidden) return forbidden;
  if (candidates) {
    // Write-only: candidate words are never served on the public path.
    if (request.method === "POST")
      return postArtworkCandidates(
        request,
        env,
        deps.now ?? (() => new Date().toISOString()),
      );
    return new Response("Method not allowed", {
      status: 405,
      headers: getCorsHeaders(request.headers, env),
    });
  }
  if (request.method === "GET") return handleArtworkDemandGet(request, env);
  if (request.method === "POST") {
    if (attributed)
      return postOriginDemand(
        request,
        env,
        (raw) =>
          parseArtworkDemandPayload(
            raw,
            true,
            true,
          ) as ClassifiedArtworkDemand | null,
        deps.now ?? (() => new Date().toISOString()),
        deps.releasedVersions,
      );
    // Both protocol paths share one rate-limit bucket; a 429 occurs before any write.
    const rateLimitResponse = await enforcePublishRateLimit(
      request,
      env,
      "/api/artwork-demand",
    );
    if (rateLimitResponse) return rateLimitResponse;
    return handleArtworkDemandPost(request, env, deps, versioned, classified);
  }
  return new Response("Method not allowed", {
    status: 405,
    headers: getCorsHeaders(request.headers, env),
  });
}
