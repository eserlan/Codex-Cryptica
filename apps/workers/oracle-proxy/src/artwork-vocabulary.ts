import {
  BUNDLED_ARTWORK_VOCABULARY,
  compileArtworkVocabulary,
  getBundledArtworkVocabulary,
  parseArtworkVocabulary,
  type ArtworkVocabulary,
} from "@codex/adventure-artwork-engine/vocabulary";
import { getCorsHeaders } from "./cors";
import type { Env } from "./env";

/**
 * Artwork vocabulary documents live in R2 as immutable snapshots plus one
 * pointer per environment. The Worker serves the active snapshot to the
 * browser and admits demand reports that name a snapshot it knows.
 */
export const VOCABULARY_ENVIRONMENTS = ["prod", "staging"] as const;
export type VocabularyEnvironment = (typeof VOCABULARY_ENVIRONMENTS)[number];

const PREFIX = "artwork-vocabulary/";
const REGISTRY_TTL_MS = 60_000;
const SNAPSHOT_CACHE_CONTROL = "public, max-age=300";

interface BucketObject {
  text(): Promise<string>;
}
interface VocabularyBucket {
  get(key: string): Promise<BucketObject | null>;
}
interface Pointer {
  fingerprint: string;
  previous?: { fingerprint: string; acceptUntil: string };
}

const fingerprintPattern = /^[a-f0-9]{64}$/;

async function readJson(bucket: VocabularyBucket, key: string) {
  try {
    const object = await bucket.get(key);
    return object ? (JSON.parse(await object.text()) as unknown) : null;
  } catch {
    return null;
  }
}

function parsePointer(raw: unknown): Pointer | null {
  if (!raw || typeof raw !== "object") return null;
  const { fingerprint, previous } = raw as Record<string, unknown>;
  if (typeof fingerprint !== "string" || !fingerprintPattern.test(fingerprint))
    return null;
  const prior = previous as Record<string, unknown> | undefined;
  const validPrevious =
    prior &&
    typeof prior.fingerprint === "string" &&
    fingerprintPattern.test(prior.fingerprint) &&
    typeof prior.acceptUntil === "string" &&
    Number.isFinite(Date.parse(prior.acceptUntil));
  return validPrevious
    ? {
        fingerprint,
        previous: {
          fingerprint: prior.fingerprint as string,
          acceptUntil: prior.acceptUntil as string,
        },
      }
    : { fingerprint };
}

/** A snapshot that passes every rule and is a superset of the bundled one. */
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

async function loadPointer(bucket: VocabularyBucket, env: string) {
  return parsePointer(await readJson(bucket, `${PREFIX}active-${env}.json`));
}

const cache = new WeakMap<
  object,
  { at: number; registry: Promise<Map<string, ArtworkVocabulary>> }
>();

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
  const registry = (async () => {
    const map = base();
    const wanted = new Set<string>();
    for (const name of VOCABULARY_ENVIRONMENTS) {
      const pointer = await loadPointer(bucket, name);
      if (!pointer) continue;
      wanted.add(pointer.fingerprint);
      if (pointer.previous && nowMs < Date.parse(pointer.previous.acceptUntil))
        wanted.add(pointer.previous.fingerprint);
    }
    for (const fingerprint of wanted) {
      if (map.has(fingerprint)) continue;
      const document = await loadSnapshot(bucket, fingerprint);
      if (document) map.set(fingerprint, compileArtworkVocabulary(document));
    }
    return map;
  })().catch(base);
  cache.set(bucket, { at: nowMs, registry });
  return registry;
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
  if (!pointer) return none();
  const document = await loadSnapshot(bucket, pointer.fingerprint);
  if (!document) {
    console.warn("Artwork vocabulary snapshot missing or invalid", {
      env: name,
      fingerprint: pointer.fingerprint,
    });
    return none();
  }
  const etag = `"${document.fingerprint}"`;
  const headers = { "Cache-Control": SNAPSHOT_CACHE_CONTROL, ETag: etag };
  return request.headers.get("If-None-Match") === etag
    ? respond(request, env, null, 304, headers)
    : respond(request, env, document, 200, headers);
}
