/**
 * Live CDN delivery & performance header verification (#6509).
 *
 * Verifies against any deployed `--base-url` that:
 * 1. An immutable JS chunk referenced by `/` returns 200 with `max-age=31536000` and `immutable`.
 * 2. Requesting `<chunk>.js.map` does not leak a sourcemap or non-HTML 200 response.
 * 3. `/_app/version.json` returns 200 with `no-cache` and without `immutable`.
 * 4. Representative public marketing HTML routes omit `app-icons.` CSS bundles.
 *
 * Pure helpers are exported for unit testing (`verify-cdn-perf-headers.test.ts`);
 * everything under `import.meta.main` is a thin CLI wrapper.
 */

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_RETRY_DELAY_MS = 1_500;
const DEFAULT_MAX_ATTEMPTS = 3;

const IMMUTABLE_CHUNK_RE =
  /(?:\.?\/)?(_app\/immutable\/chunks\/[A-Za-z0-9._-]+\.js)(?=["'`\s?#)]|$)/;

const MARKETING_ROUTES = [
  "/generators/heist",
  "/answers/how-do-you-run-a-heist-in-a-tabletop-rpg",
];

function defaultSleep(ms) {
  return ms <= 0
    ? Promise.resolve()
    : new Promise((resolve) => setTimeout(resolve, ms));
}

function getHeader(headers, name) {
  if (!headers) return null;
  if (typeof headers.get === "function") return headers.get(name);

  const target = name.toLowerCase();
  const match = Object.entries(headers).find(
    ([key]) => key.toLowerCase() === target,
  );
  return match ? String(match[1]) : null;
}

function parseHttpUrl(rawUrl) {
  try {
    return new URL(rawUrl.trim());
  } catch (error) {
    throw new Error(
      `Invalid --base-url "${rawUrl}": must be an http/https URL.`,
      { cause: error },
    );
  }
}

export function normalizeBaseUrl(rawUrl) {
  if (typeof rawUrl !== "string" || rawUrl.trim().length === 0) {
    throw new Error("Missing required --base-url <url>.");
  }
  const parsed = parseHttpUrl(rawUrl);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(
      `Invalid --base-url "${rawUrl}": protocol must be http: or https:.`,
    );
  }
  if (parsed.search || parsed.hash) {
    throw new Error(
      `Invalid --base-url "${rawUrl}": must not include query string or hash.`,
    );
  }
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
}

export function extractImmutableChunkUrl(html) {
  if (typeof html !== "string" || html.length === 0) return null;
  const match = html.match(IMMUTABLE_CHUNK_RE);
  return match ? `/${match[1]}` : null;
}

export function hasCacheDirective(cacheControl, directive) {
  if (typeof cacheControl !== "string" || cacheControl.trim().length === 0) {
    return false;
  }
  const target = directive.toLowerCase();
  return cacheControl
    .split(",")
    .some((part) => part.trim().toLowerCase() === target);
}

function hasSourcemapJsonFields(trimmed, isHtml) {
  if (!trimmed.startsWith("{")) return false;
  try {
    const parsed = JSON.parse(trimmed);
    return (
      Boolean(parsed) &&
      typeof parsed === "object" &&
      !Array.isArray(parsed) &&
      ("mappings" in parsed || parsed.version === 3)
    );
  } catch {
    return (
      !isHtml &&
      (/"mappings"\s*:/.test(trimmed) || /"version"\s*:\s*3\b/.test(trimmed))
    );
  }
}

export function isSourcemapResponse({ status, headers, body }) {
  const contentType = (getHeader(headers, "content-type") ?? "").toLowerCase();
  const isHtml = contentType.includes("text/html");
  const trimmed = typeof body === "string" ? body.trimStart() : "";

  if (hasSourcemapJsonFields(trimmed, isHtml)) {
    return true;
  }
  return status === 200 && !isHtml;
}

async function fetchWithRetry(
  url,
  { fetchFn, timeoutMs, maxAttempts, retryDelayMs, sleepFn },
) {
  const attempts = Math.max(1, maxAttempts);

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetchFn(url, {
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
      });
      const result = {
        status: response.status,
        headers: response.headers,
        body: await response.text(),
      };
      if (response.status < 500 || attempt === attempts) {
        return result;
      }
    } catch (error) {
      if (attempt === attempts) throw error;
    }
    await sleepFn(retryDelayMs * attempt);
  }
}

function formatError(error) {
  return error instanceof Error ? error.message : String(error);
}

async function extractHomeChunkPath(baseUrl, requestOpts) {
  try {
    const homeRes = await fetchWithRetry(`${baseUrl}/`, requestOpts);
    if (homeRes.status !== 200) {
      return { error: `GET / returned HTTP ${homeRes.status}, expected 200` };
    }
    const chunkPath = extractImmutableChunkUrl(homeRes.body);
    return chunkPath
      ? { chunkPath }
      : { error: "GET / HTML contained no /_app/immutable/chunks/*.js URL" };
  } catch (error) {
    return { error: `GET / failed: ${formatError(error)}` };
  }
}

async function checkImmutableChunk(baseUrl, chunkPath, requestOpts) {
  try {
    const res = await fetchWithRetry(`${baseUrl}${chunkPath}`, requestOpts);
    const cacheControl = getHeader(res.headers, "cache-control") ?? "";
    if (res.status !== 200) {
      return {
        check: "immutable-chunk",
        ok: false,
        detail: `GET ${chunkPath} returned HTTP ${res.status}, expected 200`,
      };
    }
    const valid =
      hasCacheDirective(cacheControl, "max-age=31536000") &&
      hasCacheDirective(cacheControl, "immutable");
    return {
      check: "immutable-chunk",
      ok: valid,
      detail: valid
        ? `GET ${chunkPath} -> 200 (${cacheControl})`
        : `GET ${chunkPath} cache-control "${cacheControl || "<missing>"}" missing max-age=31536000 and/or immutable`,
    };
  } catch (error) {
    return {
      check: "immutable-chunk",
      ok: false,
      detail: `GET ${chunkPath} failed: ${formatError(error)}`,
    };
  }
}

async function checkSourcemapStripped(baseUrl, chunkPath, requestOpts) {
  const mapPath = `${chunkPath}.map`;
  try {
    const res = await fetchWithRetry(`${baseUrl}${mapPath}`, requestOpts);
    const contentType = getHeader(res.headers, "content-type") ?? "<missing>";
    if (res.status >= 500) {
      return {
        check: "sourcemap-stripped",
        ok: false,
        detail: `GET ${mapPath} returned HTTP ${res.status}`,
      };
    }
    if (isSourcemapResponse(res)) {
      return {
        check: "sourcemap-stripped",
        ok: false,
        detail: `GET ${mapPath} leaked sourcemap or non-HTML 200 (status=${res.status}, content-type=${contentType})`,
      };
    }
    const allowedStatus = res.status === 404 || res.status === 200;
    return {
      check: "sourcemap-stripped",
      ok: allowedStatus,
      detail: allowedStatus
        ? `GET ${mapPath} -> ${res.status} (${contentType}, no sourcemap leak)`
        : `GET ${mapPath} returned unexpected HTTP ${res.status}`,
    };
  } catch (error) {
    return {
      check: "sourcemap-stripped",
      ok: false,
      detail: `GET ${mapPath} failed: ${formatError(error)}`,
    };
  }
}

async function checkVersionJson(baseUrl, requestOpts) {
  try {
    const res = await fetchWithRetry(
      `${baseUrl}/_app/version.json`,
      requestOpts,
    );
    const cacheControl = getHeader(res.headers, "cache-control") ?? "";
    if (res.status !== 200) {
      return {
        check: "version-json",
        ok: false,
        detail: `GET /_app/version.json returned HTTP ${res.status}, expected 200`,
      };
    }
    const valid =
      hasCacheDirective(cacheControl, "no-cache") &&
      !hasCacheDirective(cacheControl, "immutable");
    return {
      check: "version-json",
      ok: valid,
      detail: valid
        ? `GET /_app/version.json -> 200 (${cacheControl})`
        : `GET /_app/version.json cache-control "${cacheControl || "<missing>"}" must include no-cache and omit immutable`,
    };
  } catch (error) {
    return {
      check: "version-json",
      ok: false,
      detail: `GET /_app/version.json failed: ${formatError(error)}`,
    };
  }
}

async function checkMarketingRoute(baseUrl, route, requestOpts) {
  const check = `marketing-icon-css:${route}`;
  try {
    const res = await fetchWithRetry(`${baseUrl}${route}`, requestOpts);
    if (res.status !== 200) {
      return {
        check,
        ok: false,
        detail: `GET ${route} returned HTTP ${res.status}, expected 200`,
      };
    }
    const clean = !res.body.includes("app-icons.");
    return {
      check,
      ok: clean,
      detail: clean
        ? `GET ${route} -> 200 (no app-icons. reference)`
        : `GET ${route} HTML unexpectedly references app-icons.`,
    };
  } catch (error) {
    return {
      check,
      ok: false,
      detail: `GET ${route} failed: ${formatError(error)}`,
    };
  }
}

export async function verifyCdnPerfHeaders({
  baseUrl,
  fetchFn = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  sleepFn = defaultSleep,
}) {
  const normalizedBase = normalizeBaseUrl(baseUrl);
  if (typeof fetchFn !== "function") {
    throw new TypeError("fetchFn must be a function.");
  }

  const requestOpts = {
    fetchFn,
    timeoutMs,
    maxAttempts,
    retryDelayMs,
    sleepFn,
  };
  const home = await extractHomeChunkPath(normalizedBase, requestOpts);
  const checks = home.error
    ? [
        { check: "immutable-chunk", ok: false, detail: home.error },
        {
          check: "sourcemap-stripped",
          ok: false,
          detail:
            "Skipped .js.map probe because no immutable chunk URL was extracted from /",
        },
      ]
    : [
        await checkImmutableChunk(normalizedBase, home.chunkPath, requestOpts),
        await checkSourcemapStripped(
          normalizedBase,
          home.chunkPath,
          requestOpts,
        ),
      ];

  checks.push(await checkVersionJson(normalizedBase, requestOpts));
  for (const route of MARKETING_ROUTES) {
    checks.push(await checkMarketingRoute(normalizedBase, route, requestOpts));
  }

  const failures = checks.filter((entry) => !entry.ok);
  return {
    ok: failures.length === 0,
    baseUrl: normalizedBase,
    chunkPath: home.chunkPath ?? null,
    checks,
    failures,
  };
}

function readFlagValue(argv, index, inlineValue, flagName) {
  if (inlineValue !== undefined)
    return { value: inlineValue, nextIndex: index };
  if (index + 1 >= argv.length) {
    throw new Error(`Missing value for ${flagName}.`);
  }
  return { value: argv[index + 1], nextIndex: index + 1 };
}

export function parseCliArgs(argv = process.argv.slice(2)) {
  let rawBaseUrl = "";
  let timeoutMs = DEFAULT_TIMEOUT_MS;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--base-url" || arg.startsWith("--base-url=")) {
      const inline = arg.includes("=")
        ? arg.slice("--base-url=".length)
        : undefined;
      const parsed = readFlagValue(argv, i, inline, "--base-url");
      rawBaseUrl = parsed.value;
      i = parsed.nextIndex;
    } else if (arg === "--timeout-ms" || arg.startsWith("--timeout-ms=")) {
      const inline = arg.includes("=")
        ? arg.slice("--timeout-ms=".length)
        : undefined;
      const parsed = readFlagValue(argv, i, inline, "--timeout-ms");
      timeoutMs = Number(parsed.value);
      i = parsed.nextIndex;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  const baseUrl = normalizeBaseUrl(rawBaseUrl);
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
    throw new Error("--timeout-ms must be a positive integer.");
  }

  return { baseUrl, timeoutMs };
}

if (import.meta.main) {
  let options;
  try {
    options = parseCliArgs();
  } catch (error) {
    console.error(`verify-cdn-perf-headers: ${formatError(error)}`);
    process.exit(1);
  }

  const result = await verifyCdnPerfHeaders(options);
  console.log(`CDN performance header check — ${result.baseUrl}`);
  for (const entry of result.checks) {
    const marker = entry.ok ? "✓" : "✗";
    console.log(`${marker} [${entry.check}] ${entry.detail}`);
  }

  if (!result.ok) {
    console.error(
      `verify-cdn-perf-headers: ${result.failures.length} check(s) failed.`,
    );
    process.exit(1);
  }
}
