import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import {
  attributeDemand,
  ARTWORK_MATCHER_VERSION,
  RELEASED_DEMAND_VERSIONS,
  acceptedDemandVersions,
  acceptedMatcherVersions,
  effectiveQuality,
  isAcceptedDemandVersion,
  type DemandVersionPair,
  ORIGIN_DEMAND_PROTOCOL,
  validateDemandCatalogue,
  isCatalogueVersion,
  type ClassifiedArtworkDemand,
  type OriginDemand,
} from "@codex/adventure-artwork-engine/demand";
import {
  classifyObservationCoverage,
  parseNpcIdentityDemand,
  roleCueFromKnownCues,
  toIdentityFacetRows,
  type NpcIdentityDemand,
} from "@codex/adventure-artwork-engine/demand-identity";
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
interface ParsedOriginReport {
  payload: OriginDemand;
  npcIdentity?: NpcIdentityDemand;
  roleCue: string;
}

function isEligibleNpcIdentityPayload(payload: OriginDemand): boolean {
  return (
    payload.origin === "public-generator" &&
    payload.signalKind === "generated" &&
    payload.type === "npc" &&
    payload.displayStatus === "not-observed"
  );
}

function parse(
  raw: Record<string, unknown>,
  parseBase: ParseBase,
): ParsedOriginReport | null {
  // The vocabulary is resolved by the caller; it is not part of the base keys.
  const {
    origin,
    signalKind,
    requestedGenre,
    matchedGenre,
    vocabularyVersion: _vocabulary,
    npcIdentity: rawNpcIdentity,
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
  if (!payload || payload.matchedGenre !== matchedGenre) return null;
  if (rawNpcIdentity === undefined) {
    return { payload, roleCue: "" };
  }
  if (!isEligibleNpcIdentityPayload(payload)) return null;
  const npcIdentity = parseNpcIdentityDemand(rawNpcIdentity);
  if (!npcIdentity) return null;
  return {
    payload,
    npcIdentity,
    roleCue: roleCueFromKnownCues(payload.knownCues),
  };
}

/** The vocabulary a report names: bundled when absent, otherwise a known snapshot. */
function namedVocabulary(body: Record<string, unknown>) {
  const named = body.vocabularyVersion;
  if (named === undefined) return { version: undefined };
  return typeof named === "string" && isCatalogueVersion(named)
    ? { version: named }
    : null;
}

function isWriteSuccess(result: unknown): boolean {
  return (
    !!result &&
    typeof result === "object" &&
    "success" in result &&
    (result as { success?: unknown }).success === true
  );
}

async function persist(
  db: NonNullable<Env["ANSWER_AGGREGATES"]>,
  report: ParsedOriginReport,
  environment: string,
  now: string,
) {
  const p = report.payload;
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
  // always had and aggregate with existing rows. Never include npcIdentity.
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
  const v4Stmt = db
    .prepare(`INSERT INTO artwork_cue_demand_v4 (
 signature,last_seen_at,type,genre,known_cues,unmapped_cues,demographic_cues,matched_asset_id,
 catalogue_version,matcher_version,resolution_status,outcome,gap,candidate_quality,selection_source,
 selected_asset_type,display_status,origin,signal_kind,requested_genre,matched_genre,environment,vocabulary_version)
 VALUES (?, ?, ${values.map(() => "?").join(",")}, ?)
 ON CONFLICT(signature) DO UPDATE SET hit_count=hit_count+1,last_seen_at=excluded.last_seen_at`)
    .bind(signature, now, ...values, p.vocabularyVersion ?? null);

  if (!report.npcIdentity) {
    return isWriteSuccess(await v4Stmt.run());
  }
  if (typeof db.batch !== "function") {
    throw Error("Atomic batch unavailable");
  }
  const day = now.slice(0, 10);
  const requestedGenre = p.requestedGenre ?? p.genre;
  const outcomeBucket = effectiveQuality(p);
  const coverageStatus = classifyObservationCoverage(report.npcIdentity);
  const facetRows = toIdentityFacetRows(report.npcIdentity);

  const coverageStmt = db
    .prepare(`INSERT INTO artwork_identity_coverage (
 day,environment,requested_genre,outcome_bucket,status,hit_count)
 VALUES (?1,?2,?3,?4,?5,1)
 ON CONFLICT(day,environment,requested_genre,outcome_bucket,status)
 DO UPDATE SET hit_count=hit_count+1`)
    .bind(day, environment, requestedGenre, outcomeBucket, coverageStatus);

  const statements = [v4Stmt, coverageStmt];
  if (facetRows.length > 0) {
    const placeholders = facetRows
      .map((_, index) => {
        const base = 6 + index * 3;
        return `(?1,?2,?3,?4,?5,?${base},?${base + 1},?${base + 2},1)`;
      })
      .join(",");
    const facetValues = facetRows.flatMap((row) => [
      row.facet,
      row.resolution,
      row.value,
    ]);
    statements.push(
      db
        .prepare(`INSERT INTO artwork_identity_demand (
 day,environment,requested_genre,role_cue,outcome_bucket,facet,resolution,value,hit_count)
 VALUES ${placeholders}
 ON CONFLICT(day,environment,requested_genre,role_cue,outcome_bucket,facet,resolution,value)
 DO UPDATE SET hit_count=hit_count+1`)
        .bind(
          day,
          environment,
          requestedGenre,
          report.roleCue,
          outcomeBucket,
          ...facetValues,
        ),
    );
  }
  const results = await db.batch(statements);
  return results.length === statements.length && results.every(isWriteSuccess);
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
  | { report: ParsedOriginReport | null; vocabulary?: ArtworkVocabulary }
  | { unknownVocabulary: true }
> {
  const named = namedVocabulary(body);
  if (!named) return { report: null };
  const vocabulary =
    named.version === undefined
      ? getBundledArtworkVocabulary()
      : (await loadVocabularyRegistry(env, Date.parse(now))).get(named.version);
  if (!vocabulary) return { unknownVocabulary: true };
  const parsed = withArtworkVocabulary(vocabulary, () =>
    parse(body, parseBase),
  );
  if (!parsed) return { vocabulary, report: null };
  return {
    vocabulary,
    report: !vocabulary.bundled
      ? {
          ...parsed,
          payload: {
            ...parsed.payload,
            vocabularyVersion: vocabulary.fingerprint,
          },
        }
      : parsed,
  };
}

function isAcceptedPayloadVersion(
  payload: OriginDemand | null,
  vocabulary: ArtworkVocabulary | undefined,
  version: string,
  released: readonly DemandVersionPair[],
): boolean {
  if (payload === null) return false;
  if (vocabulary && !vocabulary.bundled && vocabulary.catalogue !== null) {
    return (
      payload.catalogueVersion === vocabulary.fingerprint &&
      acceptedMatcherVersions(ARTWORK_MATCHER_VERSION, released).has(
        payload.matcherVersion,
      )
    );
  }
  return isAcceptedDemandVersion(
    acceptedDemandVersions(
      {
        matcherVersion: ARTWORK_MATCHER_VERSION,
        catalogueVersion: version,
      },
      released,
    ),
    payload,
  );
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
    : { report: null };
  if ("unknownVocabulary" in read)
    return jsonResponse(
      request,
      env,
      { error: "Unknown artwork vocabulary" },
      400,
    );
  const { report, vocabulary } = read;
  const payload = report?.payload ?? null;
  if (
    !report ||
    !payload ||
    !isAcceptedPayloadVersion(payload, vocabulary, version, released)
  ) {
    return jsonResponse(
      request,
      env,
      { error: "Invalid artwork demand payload" },
      400,
    );
  }
  try {
    if (await persist(env.ANSWER_AGGREGATES!, report, environment, now()))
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
