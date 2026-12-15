export const DEFAULT_ORACLE_PROXY_URL =
  "https://oracle-proxy.espen-erlandsen.workers.dev";

export interface SmokeCheckResult {
  endpoint: string;
  status: number;
  ok: boolean;
}

export interface SmokeCheckOptions {
  baseUrl?: string;
  fetchFn?: (input: string, init?: RequestInit) => Promise<Response>;
}

async function fetchJson(
  url: string,
  fetchFn: (input: string, init?: RequestInit) => Promise<Response>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetchFn(url, {
    headers: { accept: "application/json" },
  });
  const text = await response.text();
  if (response.status !== 200) {
    throw new Error(
      `Smoke check failed for ${url} (HTTP ${response.status}): ${text.slice(0, 200)}`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Smoke check returned non-JSON for ${url}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Smoke check returned invalid JSON object for ${url}`);
  }
  return { status: response.status, body: parsed as Record<string, unknown> };
}

/**
 * Verifies read-only live oracle-proxy endpoints (`/api/flags` and
 * `/api/artwork-catalogue`) after a worker deploy.
 */
export async function runOracleProxySmokeCheck(
  options: SmokeCheckOptions = {},
): Promise<SmokeCheckResult[]> {
  const baseUrl = (options.baseUrl ?? DEFAULT_ORACLE_PROXY_URL).replace(
    /\/+$/,
    "",
  );
  const fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));

  const flagsUrl = `${baseUrl}/api/flags?env=staging`;
  const flagsRes = await fetchJson(flagsUrl, fetchFn);
  if (
    !flagsRes.body.flags ||
    typeof flagsRes.body.flags !== "object" ||
    Array.isArray(flagsRes.body.flags)
  ) {
    throw new Error(`Missing flags object from ${flagsUrl}`);
  }

  const catalogueUrl = `${baseUrl}/api/artwork-catalogue`;
  const catalogueRes = await fetchJson(catalogueUrl, fetchFn);
  if (!Array.isArray(catalogueRes.body.assets)) {
    throw new Error(
      `Missing assets array from ${catalogueUrl}: ${String(typeof catalogueRes.body.assets)}`,
    );
  }

  return [
    { endpoint: "/api/flags?env=staging", status: flagsRes.status, ok: true },
    {
      endpoint: "/api/artwork-catalogue",
      status: catalogueRes.status,
      ok: true,
    },
  ];
}

if (import.meta.main) {
  const baseUrl = process.argv[2] ?? DEFAULT_ORACLE_PROXY_URL;
  const results = await runOracleProxySmokeCheck({ baseUrl });
  for (const result of results) {
    console.log(`✅ ${result.endpoint} -> HTTP ${result.status}`);
  }
}
