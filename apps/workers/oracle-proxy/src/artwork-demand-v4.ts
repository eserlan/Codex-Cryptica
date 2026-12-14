import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import {
  attributeDemand,
  ARTWORK_MATCHER_VERSION,
  RELEASED_DEMAND_VERSIONS,
  acceptedDemandVersions,
  acceptedMatcherVersions,
  isAcceptedDemandVersion,
  type DemandVersionPair,
  ORIGIN_DEMAND_PROTOCOL,
  validateDemandCatalogue,
  isCatalogueVersion,
  type ClassifiedArtworkDemand,
  type OriginDemand,
} from "@codex/adventure-artwork-engine/demand";
import {
  getBundledArtworkVocabulary,
  withArtworkVocabulary,
  type ArtworkVocabulary,
} from "@codex/adventure-artwork-engine/vocabulary";
import { loadVocabularyRegistry } from "./artwork-vocabulary";
import { jsonResponse, publicAssetFor } from "./artwork-demand-public";
import { enforcePublishRateLimit } from "./rate-limiting";
import type { Env } from "./env";

export const environments = new Map([
  ["https://codexcryptica.com", "production"],
  ["https://www.codexcryptica.com", "production"],
  ["https://staging.codexcryptica.com", "staging"],
  ["https://staging.codex-cryptica.pages.dev", "staging"],
]);
const protocolVersion = ORIGIN_DEMAND_PROTOCOL;
const maxBytes = 8192;
let fingerprint: Promise<string> | undefined;
async function currentCatalogue() {
  const ready = await validateDemandCatalogue(seedArtwork);
  if (ready.status !== "ready") throw Error("Catalogue unavailable");
  return ready.catalogueVersion;
}

export async function readBounded(request: Request, limit: number = maxBytes) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const buffer = new Uint8Array(limit);
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (size + value.length > limit) {
      void reader.cancel().catch(() => {});
      return "oversized";
    }
    buffer.set(value, size);
    size += value.length;
  }
  const raw: unknown = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, size)),
  );
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;
}

type ParseBase = (raw: unknown) => ClassifiedArtworkDemand | null;
function parse(raw: Record<string, unknown>, parseBase: ParseBase) {
  // The vocabulary is resolved by the caller; it is not part of the base keys.
  const {
    origin,
    signalKind,
    requestedGenre,
    matchedGenre,
    vocabularyVersion: _vocabulary,
    ...fields
  } = raw;
  const base = parseBase(fields);
  if (!base) return null;
  const asset = base.matchedAssetId
    ? publicAssetFor(base.matchedAssetId)
    : undefined;
  const payload = attributeDemand(base, asset, {
    origin,
    signalKind,
    requestedGenre,
  } as Pick<OriginDemand, "origin" | "signalKind" | "requestedGenre">);
  return payload?.matchedGenre === matchedGenre ? payload : null;
}

/** The vocabulary a report names: bundled when absent, otherwise a known snapshot. */
function namedVocabulary(body: Record<string, unknown>) {
  const named = body.vocabularyVersion;
  if (named === undefined) return { version: undefined };
  return typeof named === "string" && isCatalogueVersion(named)
    ? { version: named }
    : null;
}

async function persist(
  db: NonNullable<Env["ANSWER_AGGREGATES"]>,
  payload: OriginDemand,
  environment: string,
  now: string,
) {
  const p = payload;
  const values = [
    p.type,
    p.genre,
    JSON.stringify(p.knownCues),
    "[]",
    JSON.stringify(p.demographicCues),
    p.matchedAssetId,
    p.catalogueVersion,
    p.matcherVersion,
    p.resolutionStatus,
    p.outcome,
    p.gap,
    p.candidateQuality,
    p.selectionSource,
    p.selectedAssetType,
    p.displayStatus,
    p.origin,
    p.signalKind,
    p.requestedGenre,
    p.matchedGenre,
    environment,
  ];
  // Appended only when present, so bundled reports keep the signature they
  // always had and aggregate with existing rows.
  const signed = p.vocabularyVersion
    ? [...values, p.vocabularyVersion]
    : values;
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(["artwork-demand/v4", ...signed])),
  );
  const signature = Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  const result = await db
    .prepare(`INSERT INTO artwork_cue_demand_v4 (
 signature,last_seen_at,type,genre,known_cues,unmapped_cues,demographic_cues,matched_asset_id,
 catalogue_version,matcher_version,resolution_status,outcome,gap,candidate_quality,selection_source,
 selected_asset_type,display_status,origin,signal_kind,requested_genre,matched_genre,environment,vocabulary_version)
 VALUES (?, ?, ${values.map(() => "?").join(",")}, ?)
 ON CONFLICT(signature) DO UPDATE SET hit_count=hit_count+1,last_seen_at=excluded.last_seen_at`)
    .bind(signature, now, ...values, p.vocabularyVersion ?? null)
    .run();
  return (
    !!result &&
    typeof result === "object" &&
    "success" in result &&
    result.success === true
  );
}

async function admit(request: Request, env: Env) {
  if (!env.PUBLISH_WRITE_RATE_LIMITER || !env.ANSWER_AGGREGATES)
    throw Error("Unavailable");
  return enforcePublishRateLimit(request, env, "/api/artwork-demand");
}

/**
 * Parses a report under the vocabulary it names (bundled when it names none).
 * Only a report that names one pays for the registry read.
 */
async function parseReport(
  body: Record<string, unknown>,
  env: Env,
  parseBase: ParseBase,
  now: string,
): Promise<
  | { payload: OriginDemand | null; vocabulary?: ArtworkVocabulary }
  | { unknownVocabulary: true }
> {
  const named = namedVocabulary(body);
  if (!named) return { payload: null };
  const vocabulary =
    named.version === undefined
      ? getBundledArtworkVocabulary()
      : (await loadVocabularyRegistry(env, Date.parse(now))).get(named.version);
  if (!vocabulary) return { unknownVocabulary: true };
  const parsed = withArtworkVocabulary(vocabulary, () =>
    parse(body, parseBase),
  );
  return {
    vocabulary,
    payload:
      parsed && !vocabulary.bundled
        ? { ...parsed, vocabularyVersion: vocabulary.fingerprint }
        : parsed,
  };
}

export async function postOriginDemand(
  request: Request,
  env: Env,
  parseBase: ParseBase,
  now: () => string,
  released: readonly DemandVersionPair[] = RELEASED_DEMAND_VERSIONS,
) {
  const environment = environments.get(request.headers.get("Origin") ?? "");
  if (!environment)
    return jsonResponse(request, env, { error: "Unsupported origin" }, 403);
  const unavailable = () =>
    jsonResponse(
      request,
      env,
      { protocolVersion, retryable: true, error: "Demand unavailable" },
      503,
    );
  let version: string;
  try {
    const limited = await admit(request, env);
    if (limited) return limited;
    version = await (fingerprint ??= currentCatalogue());
  } catch {
    fingerprint = undefined;
    return unavailable();
  }
  const body = await readBounded(request).catch(() => null);
  if (body === "oversized")
    return jsonResponse(request, env, { error: "Payload too large" }, 413);
  const read = body
    ? await parseReport(body, env, parseBase, now())
    : { payload: null };
  if ("unknownVocabulary" in read)
    return jsonResponse(
      request,
      env,
      { error: "Unknown artwork vocabulary" },
      400,
    );
  const { payload, vocabulary } = read;
  const fullCatalogueRelease =
    vocabulary !== undefined &&
    !vocabulary.bundled &&
    vocabulary.catalogue !== null;
  const acceptedVersion =
    payload !== null &&
    (fullCatalogueRelease
      ? payload.catalogueVersion === vocabulary.fingerprint &&
        acceptedMatcherVersions(ARTWORK_MATCHER_VERSION, released).has(
          payload.matcherVersion,
        )
      : isAcceptedDemandVersion(
          acceptedDemandVersions(
            {
              matcherVersion: ARTWORK_MATCHER_VERSION,
              catalogueVersion: version,
            },
            released,
          ),
          payload,
        ));
  if (!payload || !acceptedVersion)
    return jsonResponse(
      request,
      env,
      { error: "Invalid artwork demand payload" },
      400,
    );
  try {
    if (await persist(env.ANSWER_AGGREGATES!, payload, environment, now()))
      return jsonResponse(request, env, { ok: true, protocolVersion });
  } catch {
    /* A write may have committed. */
  }
  return jsonResponse(
    request,
    env,
    { protocolVersion, retryable: false, error: "Write unconfirmed" },
    500,
  );
}
