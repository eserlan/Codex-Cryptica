# D1 Generator Share Storage & Admin Shared Results (#5985) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

Public generator result shares currently live only as flat JSON objects in R2 (`generator-shares/<shareId>.json`), which makes listing, searching, filtering, view tracking, and moderation infeasible without slow bucket scans. Moving new shares to D1 (`codex-answer-aggregates`, migration `0014`) while retaining a read/delete fallback for existing R2 shares enables fast, metadata-only admin moderation and view metrics without breaking historical links.

### Scope & Boundaries

- **In Scope**:
  - D1 migration `0014_generator_shares.sql` creating `generator_shares` and indexes in `codex-answer-aggregates` (`env.ANSWER_AGGREGATES`).
  - D1-first `POST /api/generator-shares` (D1 write only), `GET /api/generator-shares/:shareId` (D1 read + fire-and-forget view tracking + legacy R2 fallback), and `DELETE /api/generator-shares/:shareId` (D1 soft-revoke or legacy R2 delete after management token verification).
  - Pages OG middleware (`functions/share/[shareId].ts`) fallback to `oracle-proxy` on R2 miss so D1-stored shares keep social preview metadata without inflating view counts (`X-Codex-Share-Og: 1`).
  - Strict Zod contracts in `packages/schema` for admin share listing/revocation and `"share.revoke"` audit entries.
  - Worker admin endpoints `GET /api/admin/shares` (keyset pagination, `status`/`generatorId`/`q` filtering, metadata-only) and `DELETE /api/admin/shares/:shareId` (revokes D1 row or deletes legacy R2 object, records metadata-only audit entry).
  - **Shared Results** tab (`SharedResultsView.svelte`) in `/admin/vaults` (`VaultInventory.svelte`) using Svelte 5 Runes, Tailwind 4 semantic tokens, and Iconify `icon-[lucide--*]`.
  - Unit, UI, and real CORS/D1/R2 cross-layer contract tests.
- **Out of Scope**:
  - One-off bulk backfill of historical R2 `generator-shares/*.json` objects into D1.
  - Editing share content, restoring revoked shares from the Admin UI, or exposing full Markdown `content` in `/api/admin/shares`.
  - Changes to `GeneratorShareService.ts` public client API or `/share/[shareId]/+page.svelte`.

### Acceptance Criteria

- [ ] `POST /api/generator-shares` writes solely to D1 (`generator_shares`), writes nothing to R2, enforces `GENERATOR_SHARE_LIMITS.maxPayloadBytes` (`413`), and returns `201 { share, managementToken }`.
- [ ] `GET /api/generator-shares/:shareId` returns `200` with `Cache-Control: no-store` and `X-Robots-Tag: noindex, follow`, reading D1 first (returning `404` immediately when `revoked_at` is set without falling back to R2), falling back to R2 `generator-shares/<shareId>.json` when absent from D1, and atomically incrementing `view_count` + `last_viewed_at` on active D1 reads (unless `X-Codex-Share-Og: 1` is sent by the OG middleware).
- [ ] `DELETE /api/generator-shares/:shareId` verifies the Bearer `managementToken` against D1 (`management_token_hash`) or legacy R2 (`customMetadata.managementTokenHash`), returning `401` on mismatch, setting `revoked_at` in D1 (or deleting the legacy R2 object), and causing subsequent public `GET` requests to return `404`.
- [ ] `GET /api/admin/shares` requires a valid `CLOUD_BACKUP_ADMIN_TOKEN` (returning `404` otherwise), supports `status` (`active | revoked | all`, default `all`), `generatorId`, `q` (case-insensitive substring search on `title` and `share_id`), `cursor`, and `limit` (`1..100`, default `50`), and returns lightweight metadata rows omitting `content` and `managementTokenHash`.
- [ ] `DELETE /api/admin/shares/:shareId` revokes an active D1 share (`revoked_at`) or deletes a legacy R2 share, records a `"share.revoke"` metadata-only audit entry (surfacing `auditFailed: true` if R2 audit write fails), returns `200` idempotently if already revoked in D1, and returns `404` when absent from both D1 and R2.
- [ ] The Admin console displays a **Shared Results** tab showing title, `shareId`, generator, theme, created date, view count, status badge (`Active` / `Revoked`), external link to `/share/<shareId>`, status/generator/search filters, `<LoadMore>` pagination, and a confirmed **Revoke** action that locks tab switching while in flight.

## 2. Technical Plan (How & Where)

- `apps/workers/oracle-proxy/migrations/0014_generator_shares.sql` (new): `generator_shares` table + 3 indexes (`created_at DESC, share_id DESC`, `generator_id, created_at DESC, share_id DESC`, `revoked_at, created_at DESC, share_id DESC`).
- `packages/schema/src/admin-moderation.ts`: Add `"share.revoke"` to `ADMIN_AUDIT_ACTIONS`, `"share"` to `AdminAuditTargetSchema.kind`, and strict `AdminShareStatusSchema`, `AdminSharesQuerySchema`, `AdminShareListItemSchema`, `AdminSharesResponseSchema`, `AdminShareDeleteResponseSchema`.
- `apps/workers/oracle-proxy/src/generator-shares.ts` & `src/index.ts`: D1-first CRUD + `waitUntil` view increment (skipped on `X-Codex-Share-Og: 1`) + legacy R2 read/delete fallback.
- `functions/share/[shareId].ts`: On R2 miss, fall through to `oracle-proxy` `GET /api/generator-shares/:shareId` with `X-Codex-Share-Og: 1`.
- `apps/workers/oracle-proxy/src/admin-shares.ts` (new, <250 lines) & `src/admin-routes.ts`: `GET /api/admin/shares`, `DELETE /api/admin/shares/:shareId`, allow up to 256-char IDs for `shares`.
- `apps/web/src/lib/services/admin/admin-shares.ts` (new, <100 lines), `apps/web/src/lib/components/admin/SharedResultsView.svelte` (new, <250 lines), `VaultInventory.svelte`, `AdminAuditLog.svelte`.
- Tests: `admin-moderation.test.ts`, `generator-shares.test.ts`, `functions/share/[shareId].test.ts`, `admin-shares.test.ts`, `admin-shares.test.ts` (web service), `AdminConsole.test.ts`, and `admin-shares.contract.test.ts` (`@vitest-environment node`).
