import {
  BUNDLED_ARTWORK_VOCABULARY,
  compileArtworkVocabulary,
  fitsCatalogue,
  getBundledArtworkVocabulary,
  parseArtworkVocabulary,
  type ArtworkVocabulary,
} from "@codex/adventure-artwork-engine/vocabulary";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { getCorsHeaders } from "./cors";
import type { Env } from "./env";

/**
 * Artwork vocabulary documents live in R2 as immutable snapshots plus one
 * pointer per environment. The Worker serves the active snapshot to the
 * browser and admits demand reports that name a snapshot it knows.
 */
const VOCABULARY_ENVIRONMENTS = ["prod", "staging"] as const;

export const VOCABULARY_PREFIX = "artwork-vocabulary/";
const PREFIX = VOCABULARY_PREFIX;
const REGISTRY_TTL_MS = 60_000;
const SNAPSHOT_CACHE_CONTROL = "public, max-age=300";

interface BucketObject {
  text(): Promise<string>;
}
interface VocabularyBucket {
  get(key: string): Promise<BucketObject | null>;
}
export interface Recent {
  fingerprint: string;
  acceptUntil: string;
}
/**
 * `fingerprint` is the live release; null with `bundled` means clients fall
 * back to bundled while `recent` releases stay accepted. `recent` is newest
 * first. Pointers written by #5883 have only `previous`.
 */
export interface Pointer {
  fingerprint: string | null;
  bundled?: true;
  recent: Recent[];
}
/** More recent entries than this are never read. */
export const MAX_RECENT = 5;
/** Historical snapshots one request may load. */
export const MAX_HISTORICAL_SNAPSHOTS = 32;

const fingerprintPattern = /^[a-f0-9]{64}$/;

async function readJson(bucket: VocabularyBucket, key: string) {
  try {
    const object = await bucket.get(key);
    return object ? (JSON.parse(await object.text()) as unknown) : null;
  } catch {
    return null;
  }
}

export const isFingerprint = (value: unknown): value is string =>
  typeof value === "string" && fingerprintPattern.test(value);

function parseRecent(raw: unknown): Recent | undefined {
  const { fingerprint, acceptUntil } = (raw ?? {}) as Record<string, unknown>;
  return isFingerprint(fingerprint) &&
    typeof acceptUntil === "string" &&
    Number.isFinite(Date.parse(acceptUntil))
    ? { fingerprint, acceptUntil }
    : undefined;
}

export function parsePointer(raw: unknown): Pointer | null {
  const { fingerprint, bundled, previous, recent } = (raw ?? {}) as Record<
    string,
    unknown
  >;
  const list = (Array.isArray(recent) ? recent : [previous])
    .map(parseRecent)
    .filter((entry): entry is Recent => entry !== undefined)
    .slice(0, MAX_RECENT);
  if (isFingerprint(fingerprint)) return { fingerprint, recent: list };
  return bundled === true
    ? { fingerprint: null, bundled: true, recent: list }
    : null;
}

/** A published release: every rule and the release rule against bundled. */
async function loadSnapshot(bucket: VocabularyBucket, fingerprint: string) {
  const raw = await readJson(bucket, `${PREFIX}snapshots/${fingerprint}.json`);
  if (raw === null) return null;
  const parsed = await parseArtworkVocabulary(raw, {
    baseline: BUNDLED_ARTWORK_VOCABULARY,
  });
  return parsed.ok && parsed.document.fingerprint === fingerprint
    ? parsed.document
    : null;
}

/** A snapshot a stored row names. It may predate today's bundled words, so no baseline. */
async function loadHistoricalSnapshot(
  bucket: VocabularyBucket,
  fingerprint: string,
) {
  const raw = await readJson(bucket, `${PREFIX}snapshots/${fingerprint}.json`);
  if (raw === null) return null;
  const parsed = await parseArtworkVocabulary(raw);
  return parsed.ok && parsed.document.fingerprint === fingerprint
    ? parsed.document
    : null;
}

async function loadPointer(bucket: VocabularyBucket, env: string) {
  return parsePointer(await readJson(bucket, `${PREFIX}active-${env}.json`));
}

const cache = new WeakMap<
  object,
  { at: number; registry: Promise<Map<string, ArtworkVocabulary>> }
>();

/** The fingerprints the pointers keep live: each current release and the recent ones. */
async function wantedFingerprints(
  bucket: VocabularyBucket,
  nowMs: number,
): Promise<Set<string>> {
  const wanted = new Set<string>();
  for (const name of VOCABULARY_ENVIRONMENTS) {
    const pointer = await loadPointer(bucket, name);
    if (!pointer) continue;
    if (pointer.fingerprint) wanted.add(pointer.fingerprint);
    for (const entry of pointer.recent)
      if (nowMs < Date.parse(entry.acceptUntil)) wanted.add(entry.fingerprint);
  }
  return wanted;
}

/** A valid release that also fits this Worker's seed, or null. */
async function loadFittingRelease(
  bucket: VocabularyBucket,
  fingerprint: string,
): Promise<ArtworkVocabulary | null> {
  const document = await loadSnapshot(bucket, fingerprint);
  if (!document) return null;
  const vocabulary = compileArtworkVocabulary(document);
  // A release whose tags no longer fit this Worker's seed cannot judge claims.
  if (fitsCatalogue(seedArtwork, vocabulary)) return vocabulary;
  console.warn("Artwork vocabulary does not fit the seed", { fingerprint });
  return null;
}

async function readRegistry(
  bucket: VocabularyBucket,
  nowMs: number,
  map: Map<string, ArtworkVocabulary>,
) {
  for (const fingerprint of await wantedFingerprints(bucket, nowMs)) {
    if (map.has(fingerprint)) continue;
    const vocabulary = await loadFittingRelease(bucket, fingerprint);
    if (vocabulary) map.set(fingerprint, vocabulary);
  }
  return map;
}

/**
 * Every vocabulary a report may name, by fingerprint: the bundled one, each
 * environment's active snapshot and a previous snapshot until `acceptUntil`.
 * Memoised per isolate for 60 seconds. A failing entry is left out; bundled
 * is always present and this never throws.
 */
export function loadVocabularyRegistry(
  env: Pick<Env, "BUCKET">,
  nowMs = Date.now(),
): Promise<Map<string, ArtworkVocabulary>> {
  const bucket = env.BUCKET as VocabularyBucket | undefined;
  const bundled = getBundledArtworkVocabulary();
  const base = () => new Map([[bundled.fingerprint, bundled]]);
  if (!bucket) return Promise.resolve(base());
  const hit = cache.get(bucket);
  if (hit && nowMs - hit.at < REGISTRY_TTL_MS && nowMs >= hit.at)
    return hit.registry;
  const registry = readRegistry(bucket, nowMs, base()).catch(base);
  cache.set(bucket, { at: nowMs, registry });
  return registry;
}

const historical = new WeakMap<
  object,
  Map<string, Promise<ArtworkVocabulary | null>>
>();

/**
 * Any snapshot that stored rows name, by fingerprint, for replay and the Admin
 * export. Snapshots are immutable, so each is memoised per isolate. At most 32
 * distinct fingerprints are read; others are left out, so those rows read as an
 * unknown vocabulary. Bundled is always present. Never throws.
 */
export async function loadHistoricalVocabularies(
  env: Pick<Env, "BUCKET">,
  fingerprints: Iterable<string>,
): Promise<Map<string, ArtworkVocabulary>> {
  const bundled = getBundledArtworkVocabulary();
  const map = new Map([[bundled.fingerprint, bundled]]);
  const bucket = env.BUCKET as VocabularyBucket | undefined;
  if (!bucket) return map;
  let known = historical.get(bucket);
  if (!known) historical.set(bucket, (known = new Map()));
  const wanted = [...new Set(fingerprints)]
    .filter(
      (fingerprint) => isFingerprint(fingerprint) && !map.has(fingerprint),
    )
    .slice(0, MAX_HISTORICAL_SNAPSHOTS);
  await Promise.all(
    wanted.map(async (fingerprint) => {
      let pending = known.get(fingerprint);
      if (!pending) {
        pending = loadHistoricalSnapshot(bucket, fingerprint)
          .then((document) =>
            document ? compileArtworkVocabulary(document) : null,
          )
          .catch(() => null);
        known.set(fingerprint, pending);
      }
      const vocabulary = await pending;
      if (vocabulary) map.set(fingerprint, vocabulary);
      else known.delete(fingerprint);
    }),
  );
  return map;
}

function respond(
  request: Request,
  env: Env,
  body: unknown,
  status: number,
  extra: Record<string, string> = {},
) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      Vary: "Origin",
      ...getCorsHeaders(request.headers, env),
      ...extra,
    },
  });
}

function normalizeEtag(tag: string): string {
  return tag.trim().replace(/^W\//, "");
}

/** Matches strong, weak (`W/"..."`), wildcard, and comma-separated ETags. */
function matchesIfNoneMatch(header: string | null, etag: string): boolean {
  if (!header) return false;
  const target = normalizeEtag(etag);
  return header
    .split(",")
    .map(normalizeEtag)
    .some((candidate) => candidate === target || candidate === "*");
}

/** GET /api/artwork-vocabulary?env=prod|staging */
export async function handleArtworkVocabularyRoute(
  request: Request,
  env: Env,
  pathname: string,
): Promise<Response | undefined> {
  if (pathname !== "/api/artwork-vocabulary") return undefined;
  if (request.method !== "GET")
    return respond(request, env, { error: "Method not allowed" }, 405);
  const name = new URL(request.url).searchParams.get("env") ?? "prod";
  if (!(VOCABULARY_ENVIRONMENTS as readonly string[]).includes(name))
    return respond(request, env, { error: "Unknown environment" }, 400);
  const none = () => respond(request, env, { bundled: true }, 404);
  const bucket = env.BUCKET as VocabularyBucket | undefined;
  if (!bucket) return none();
  const pointer = await loadPointer(bucket, name);
  if (!pointer?.fingerprint) return none();
  const document = await loadSnapshot(bucket, pointer.fingerprint);
  if (!document) {
    console.warn("Artwork vocabulary snapshot missing or invalid", {
      env: name,
      fingerprint: pointer.fingerprint,
    });
    return none();
  }
  if (!fitsCatalogue(seedArtwork, compileArtworkVocabulary(document))) {
    console.warn("Artwork vocabulary does not fit the seed", {
      env: name,
      fingerprint: pointer.fingerprint,
    });
    return none();
  }
  const etag = `"${document.fingerprint}"`;
  const headers = {
    "Cache-Control": SNAPSHOT_CACHE_CONTROL,
    ETag: etag,
    "Access-Control-Expose-Headers": "ETag",
  };
  return matchesIfNoneMatch(request.headers.get("If-None-Match"), etag)
    ? respond(request, env, null, 304, headers)
    : respond(request, env, document, 200, headers);
}
