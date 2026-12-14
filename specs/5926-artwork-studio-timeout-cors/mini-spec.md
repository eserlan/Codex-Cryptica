# Artwork Studio Timeout, CORS Alignment, and Error Surfacing (#5926) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

`POST /api/admin/artwork/generate` in `apps/workers/oracle-proxy/src/admin-artwork.ts` currently uses `GENERATE_TIMEOUT_MS = 180_000` (180 s), which exceeds Cloudflare's ~100 s edge HTTP response timeout. When OpenAI `gpt-image-2` (`high` quality) takes longer than ~100 s, Cloudflare terminates the request with a 524 HTML response carrying no `Access-Control-Allow-Origin` header, causing browser `fetch()` to reject with `TypeError` and `AdminConsoleService.send` to mask the timeout as `"Could not reach the worker."`. In addition, `OPTIONS` preflight (`cors.ts`) and `/api/admin/*` JSON responses (`cloud-backup-http.ts`) use two separate CORS implementations with mismatched origin checks and allowed-header lists, and `AdminConsoleService.send` / `ArtworkStudio.svelte` do not cleanly distinguish timeouts (`504` / `524` / `TimeoutError`), upstream failures (`502`), unexpected cancellations (`499` / `AbortError`), and genuine network failures.

### Acceptance Criteria

- [ ] A slow or stalled OpenAI response on `POST /api/admin/artwork/generate` (whether slow before headers or slow while reading the JSON body) times out inside the Worker at `85_000` ms (`GENERATE_TIMEOUT_MS < 100_000`) and returns HTTP `504` JSON `{ error: { message, code: "UPSTREAM_TIMEOUT" } }` with valid `cors.ts` CORS headers — never a Cloudflare CORS-less 524 masked as `"Could not reach the worker."`.
- [ ] `OPTIONS` preflight and `/api/admin/*` (plus `/api/admin/vaults/*` and `/api/cloud-backup/admin/*`) responses use the same `cors.ts` allowlist (`isOriginAllowed(origin, env)`), `CORS_ALLOW_HEADERS`, `CORS_ALLOW_METHODS`, and `Vary: Origin`; disallowed `Origin` requests return `403` without `Access-Control-Allow-Origin`, and origin-less requests never receive `Access-Control-Allow-Origin: *`.
- [ ] Unhandled exceptions inside `/api/admin/*` or `/api/admin/vaults/*` handlers return CORS-safe `500` JSON (`code: "ADMIN_INTERNAL_ERROR"`) with no secrets leaked.
- [ ] `AdminConsoleService.send` distinguishes caller `AbortError` (rethrown), timeout (`504` / `524` / `TimeoutError` -> `AdminConsoleError` with `status: 504` or `524` and `code: "UPSTREAM_TIMEOUT"` / `"CLIENT_TIMEOUT"`), upstream failure (`502` -> `AdminConsoleError` with `status: 502` and `code: "UPSTREAM_ERROR"`), and genuine network failure (`TypeError` -> `AdminConsoleError` with `status: undefined` and `code: "NETWORK_ERROR"`, preserving `"Could not reach the worker."` for non-studio console callers).
- [ ] `ArtworkStudio.svelte` stays silent when closed/aborted by the operator, and surfaces distinct, actionable messages when generation fails from timeout (mentioning retrying or switching quality to `medium`), upstream `502` (preserving the Worker's real upstream error), unexpected `499`/abort, or genuine network failure.
- [ ] Unit, negative/failure, and cross-layer contract tests pass via impacted validation gates.

## 2. Technical Plan

- `apps/workers/oracle-proxy/src/cors.ts`:
  - Export `CORS_ALLOW_HEADERS` and `CORS_ALLOW_METHODS` as the single source of truth used by `handleCorsPreflight`.
  - Add `Vary: Origin` to `handleCorsPreflight`.
  - Update `withCorsHeaders` to remove `Access-Control-Allow-Origin` when an origin is disallowed and avoid duplicating `Vary: Origin`.
  - Export `withAdminCors(request: Request, env: CorsEnv, response: Response): Response`.
- `apps/workers/oracle-proxy/src/cloud-backup-http.ts`:
  - Replace duplicate `cors(request)` origin reflection with `CORS_ALLOW_HEADERS`, `CORS_ALLOW_METHODS`, `isOriginAllowed`, and `type CorsEnv` from `./cors`.
  - Accept optional `env: CorsEnv = {}` on `cors(request, env)` and `json(request, body, status, extra, env)`.
- `apps/workers/oracle-proxy/src/admin-artwork.ts`:
  - Export `export const GENERATE_TIMEOUT_MS = 85_000;`.
  - Update `handleAdminArtworkGenerate(request, env, fetchImpl = fetch, timeoutMs = GENERATE_TIMEOUT_MS)` with a single `timeoutSignal = AbortSignal.timeout(timeoutMs)` composed with `request.signal`.
  - Check `request.signal.aborted` (`499`, `GENERATION_CANCELLED`) and `timeoutSignal.aborted || (cause as Error)?.name === "TimeoutError"` (`504`, `UPSTREAM_TIMEOUT`) in BOTH fetch and JSON body reads.
  - Pass `env` to `json(...)` and include machine-readable `code` on `fail`.
- `apps/workers/oracle-proxy/src/admin-routes.ts`, `admin-vaults.ts`, `cloud-backup-routes.ts`:
  - Reject disallowed `Origin` (`origin && !isOriginAllowed(origin, env)`) with `403` (no `Access-Control-Allow-Origin`, `Vary: Origin`), wrap dispatch in `try/catch` returning CORS-safe `500` JSON (`ADMIN_INTERNAL_ERROR`), and pass responses through `withAdminCors(request, env, response)`.
  - Allow optional 4th arg `deps?: { fetchImpl?: typeof fetch; generateTimeoutMs?: number }` on `handleAdminRoutes`.
- `apps/web/src/lib/services/admin/admin-console.ts`:
  - Add `timeoutMs?: number` to `CallOptions`, compose `options.signal` + `options.timeoutMs` with `AbortController` + `setTimeout` + cleanup in `finally`.
  - Classify `CLIENT_TIMEOUT`, caller `AbortError` (rethrow), `NETWORK_ERROR`, and non-JSON `504`/`524`/`502`/`503`/`499` in `failureOf`.
- `apps/web/src/lib/services/admin/artwork-curation.ts`:
  - Export `GENERATE_CLIENT_TIMEOUT_MS = 95_000` and pass `timeoutMs: GENERATE_CLIENT_TIMEOUT_MS` in `generate(...)`.
- `apps/web/src/lib/components/admin/ArtworkStudio.svelte`:
  - Add `generationFailure(cause)` distinguishing `499`/abort, `504`/`524`/`CLIENT_TIMEOUT`, `502` upstream error, and `NETWORK_ERROR`, while staying silent when closed/aborted by operator.
- Cross-layer contract test: `apps/web/src/lib/services/admin/artwork-generate.contract.test.ts` wiring `ArtworkCurationService` through a CORS-enforcing browser fetch simulator to real `handleCorsPreflight` + `handleAdminRoutes` + `handleAdminArtworkGenerate`.
