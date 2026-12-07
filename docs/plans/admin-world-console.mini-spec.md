# Admin World Console Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

The operator can list private Cloud Backups and published worlds at `/admin/vaults`, but cannot act on them from the page. Deleting a backup or reissuing a lost owner code needs a hand-made API call, published worlds cannot be delisted, disabled, restored or deleted at all without the owner's write token, and copyright reports sit unread in R2 under `moderation/reports/`. This adds the missing operations to the existing admin page, behind the existing admin token, without giving the operator any new way to read a private world the owner has not handed over.

### Scope & Boundaries

- **In Scope**:
  - One admin console at `/admin/vaults` with four tabs: **Backups**, **Published**, **Reports**, **Log**. The admin token is entered once and held in component state only (never `localStorage`, never the URL), as today.
  - **Backups, admin token only**: delete a backup (existing `DELETE /api/cloud-backup/admin/:id`), reissue its owner code (existing `POST /api/cloud-backup/admin/:id/reissue-code`), and show the new code once.
  - **Backups, admin token + vault key**: a read-only detail view (entity list, restore points, deleted items) and a download of the backup bundle as a JSON file. Uses the existing owner routes (`bundle`, `restore-points`, `trash`) with the vault key as the bearer; the worker gains no new read path. Sharing state has no owner read route, so it is not shown.
  - **Published, admin token only**: detail view (listing, notice, suspension state, entity list from the public bundle, linked reports), **Delist**, **Disable**, **Restore** (remove suspension) and **Delete**. None needs the owner's write token.
  - **Reports**: paged list of copyright reports, newest first, each linked to its published world when `publishId` is set, with **Mark resolved** / **Reopen**.
  - **Log**: an append-only audit record in R2 for every admin mutation (backup delete, code reissue, delist, disable, restore, published delete, report resolve/reopen), shown newest first.
  - Confirmation for every mutation; destructive ones (both deletes) require typing the world's title.
- **Out of Scope**:
  - Login, Cloudflare Access, or any auth change. The admin token stays the only gate (operator decision).
  - Importing a user's backup into the operator's own vault registry or OPFS. Viewing is read-only in the admin page; the download is the deliberate escape hatch.
  - Editing any world's content, listing text or notice.
  - Reading a private backup's content with the admin token alone, or any route that enumerates or searches backup content.
  - Rendering backup or published entity content as HTML or Markdown; images and assets are counted, not displayed.
  - Notifying owners or reporters (no email).
  - Template-directory moderation (it already has its own suspension route).

### Acceptance Criteria

- [ ] With a wrong or missing admin token, every new `/api/admin/*` route answers 404 with no body detail, exactly like the existing admin routes; with no `CLOUD_BACKUP_ADMIN_TOKEN` configured, all answer 404.
- [ ] From the Backups tab, the operator can delete a backup after typing its title; the row disappears, and a `backup.delete` entry appears in the Log.
- [ ] From the Backups tab, the operator can reissue a code; the new code is shown once with a copy button and is gone after the panel closes; a `backup.reissue-code` entry appears in the Log and the entry does not contain the code.
- [ ] Entering a vault key for a backup shows its entity titles and categories, restore points and deleted items; nothing is shown without a correct key, and a wrong key shows "That key does not open this backup." The key is not stored and is cleared when the panel closes.
- [ ] **Download** saves the backup bundle as `<title>-<backupId>.json` using the vault key; no request in this flow uses the admin token as the bearer for an owner route.
- [ ] From the Published tab, Delist hides the world from the public directory while its link still loads; Disable makes the link answer as unavailable; Restore returns it to live. The row's status badge updates and each action writes a Log entry with the optional reason.
- [ ] Deleting a published world (after typing its title) removes `published/<id>/…` and its directory listing without the owner's write token, and writes a `published.delete` Log entry.
- [ ] The Reports tab lists reports newest first, shows open/resolved state, links to the reported world when `publishId` is present, and resolving or reopening writes a Log entry. Reporter contact is shown only in the report's expanded view.
- [ ] Log entries carry time, action, target kind, target id, target title (if known) and optional reason, and never contain owner codes, vault keys, write tokens or the admin token.
- [ ] Entity content from backups and published worlds is rendered as plain text only (no `{@html}`).

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/schema/src/publishing.ts`: add `AdminAuditEntrySchema` and `ReportStatusSchema` (strict Zod, `schemaVersion: 1`).
  - `apps/workers/oracle-proxy/src/admin-audit.ts` _(new)_: `appendAuditEntry(env, entry)` writes `moderation/audit/<invertedTimestamp>-<uuid>.json` so an R2 prefix list returns newest first; `handleAdminAuditList` pages it (50 per page, cursor).
  - `apps/workers/oracle-proxy/src/admin-published.ts` _(new)_: `GET /api/admin/published/:id` (listing, notice, suspension, bundle entity summary: id, title, category only), `PUT /api/admin/published/:id/suspension` `{ mode, reason? }`, `DELETE /api/admin/published/:id/suspension`, `DELETE /api/admin/published/:id`.
  - `apps/workers/oracle-proxy/src/admin-reports.ts` _(new)_: `GET /api/admin/reports?cursor=` pages a time-ordered index (`report-index.ts`: an empty object per report keyed by inverted receive time, metadata carrying the summary and status), resuming after the last key seen so new reports never shift a later page; one bounded listing per page plus that page's bodies. A per-world index caps the world detail at the 50 newest with a "more" flag. Reports stored before the index are indexed once on the first admin read (marker `moderation/report-index-v1.json`). `PUT /api/admin/reports/:id/status` `{ status: "open" | "resolved" }` writes the status record and rewrites the index entries.
  - `apps/workers/oracle-proxy/src/suspension.ts`: add `deleteSuspensionMarker`.
  - `apps/workers/oracle-proxy/src/publish-delete.ts`: extract the object-removal body of `handleDeleteVault` into exported `erasePublishedVault(bucket, publishId)`, reused by the owner route and the admin route.
  - `apps/workers/oracle-proxy/src/cloud-backup-admin.ts`: append audit entries after a successful delete and reissue.
  - `apps/workers/oracle-proxy/src/admin-vaults.ts`: route the new `/api/admin/published/*`, `/api/admin/reports*`, `/api/admin/audit` paths (or a small `admin-routes.ts` dispatcher if `admin-vaults.ts` would pass ~250 lines); all behind `isAdmin`.
  - `apps/web/src/lib/services/admin/admin-console.ts` _(new)_: `AdminConsoleService` (constructor-injected `fetch`, base URL) with typed methods for every route above, plus owner-route reads that take the vault key.
  - `apps/web/src/lib/components/admin/VaultInventory.svelte`: becomes the tab host and token holder; rows open a detail panel. Keep under ~250 lines by moving the table into `VaultInventoryTable.svelte`.
  - `apps/web/src/lib/components/admin/BackupDetailPanel.svelte`, `PublishedWorldPanel.svelte`, `ReportsInbox.svelte`, `AdminAuditLog.svelte`, `ConfirmByTitle.svelte` _(new)_.
- **Data Contracts & State Flow**:
  - Admin routes: `Authorization: Bearer <admin token>`. Owner reads from the Backup panel: `Authorization: Bearer <vault key>` against the existing `/api/cloud-backup/:id/{bundle,restore-points,trash}`. The two credentials never share a request.
  - `AdminAuditEntry`: `{ schemaVersion: 1, id, at, action, target: { kind: "backup" | "published" | "report", id, title? }, reason? }`, with `action` from a fixed enum.
  - `ReportStatus`: `{ schemaVersion: 1, reportId, status, updatedAt }`, stored beside reports, never altering the report itself.
  - Web state: Svelte 5 runes in each component (`$state` for token, vault key, panel selection; `$derived` for sorted rows). Nothing is persisted on the device.
- **UI & Design Tokens**:
  - Existing admin look: `bg-theme-surface`, `text-theme-text`, `text-theme-muted`, `border-theme-border`, `text-theme-warning` (Delisted), `text-theme-danger` (Disabled, delete buttons).
  - Every new line passes the repo contrast check in all themes, so text is `text-theme-text` and control borders `border-theme-text`; emphasis comes from weight and icons, not colour. Disabled controls use a dashed border rather than opacity.
  - Tabs icon-only, with `aria-label` and a tooltip, per the bar convention: `icon-[lucide--hard-drive]` Backups, `icon-[lucide--globe]` Published, `icon-[lucide--flag]` Reports, `icon-[lucide--scroll-text]` Log.
  - Actions: `icon-[lucide--eye-off]` Delist, `icon-[lucide--ban]` Disable, `icon-[lucide--rotate-ccw]` Restore, `icon-[lucide--trash-2]` Delete, `icon-[lucide--key-round]` Reissue, `icon-[lucide--download]` Download.

### Key Technical Decisions & Tradeoffs

- **Vault key gates private content, admin token alone never does.** Backups are stored unencrypted, so the worker could serve them to the admin; it deliberately does not. Reusing the owner routes means the console gains no read power beyond what holding the key already gives anyone.
- **Delete and reissue need only the admin token.** Their real uses are takedowns and lost codes, where the operator has no key. Typing the title to confirm stands in for the missing key.
- **Read-only viewer instead of "load into my app".** Importing would put a user's world in the operator's storage, where it can mix with their own vaults and edits could flow back. The JSON download covers the rare need to open it fully.
- **Audit log in R2, newest-first by key.** An inverted timestamp in the key gives newest-first listing without an index object or read-modify-write races. The log is append-only and never mutated by the console.
- **Report state lives beside reports, not in them.** Reports stay as received; status is a separate small object, which keeps the original evidence untouched.
- **Shared suspension key namespace.** Template-directory suspensions already write `moderation/suspensions/<id>.json`. Publish ids and template ids are both random UUIDs, so collision is not a practical risk; the admin published route only acts on ids that exist under `published/`.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Token entered once; tabs load paged lists; actions confirm, run, update the row in place and appear in the Log.
- **Negative / Error Path**:
  - Wrong admin token or unset secret: 404 everywhere; page shows the existing "wrong token, or the admin route isn't configured" message.
  - Wrong vault key: owner routes answer 404; panel says the key does not open this backup; no retry loop.
  - Target already gone (deleted elsewhere): delete answers `{ deleted: true, existed: false }` and the row is removed; suspension on a missing world answers 404 and the row refreshes.
  - Audit write fails after a mutation succeeded: the mutation is not rolled back; the response carries `auditFailed: true` and the page shows a warning so the operator knows the Log is missing that entry.
  - Reissue races a commit: existing route answers 503 "Try again shortly."; the page shows it and keeps the panel open.
  - Malformed report or audit objects in R2 are skipped, not fatal to the list.
- **Cancellation / Edge Case**:
  - Closing a panel aborts its in-flight requests (`AbortController`) and clears the vault key and any shown reissued code.
  - Mistyped title in the delete confirm keeps the delete button disabled.
  - Empty lists show a plain empty state per tab; a backup with no restore points or deleted items says so.
  - Very large bundles: the entity summary reads titles and categories only; the download streams the response to a Blob rather than parsing it.

---

## 3. Tasks & Execution Sequence (When)

- [x] **Task 1: Schemas (TDD)** — Tests then `AdminAuditEntrySchema` and `ReportStatusSchema`: valid entries parse; unknown action, extra keys and a secret-shaped field are rejected.
- [x] **Task 2: Audit log (TDD)** — `admin-audit.test.ts`: append then list returns newest first and pages with a cursor; skips malformed objects; list without the admin token is 404. Implement `admin-audit.ts`.
- [x] **Task 3: Published moderation routes (TDD)** — `admin-published.test.ts`: detail returns listing, notice, suspension and entity summary but no write token or bundle content; delist/disable/restore write and remove the marker and an audit entry; delete erases `published/<id>/` and the listing without a write token; every route is 404 with a wrong token and with no secret set; unknown id is 404. Extract `erasePublishedVault` and keep the owner delete test passing.
- [x] **Task 4: Reports routes (TDD)** — `admin-reports.test.ts`: paged newest-first list joined with status; resolve/reopen writes status and an audit entry and leaves the report object unchanged; 404 without the token.
- [x] **Task 5: Backup audit hooks (TDD)** — extend `cloud-backup.test.ts`: delete and reissue write audit entries that do not contain the new code; audit failure sets `auditFailed` without undoing the action.
- [x] **Task 6: Web service (TDD)** — `admin-console.test.ts` with an injected fetch: each method sends the right method, path and bearer; owner-route reads send the vault key and never the admin token; 404 maps to typed "not found / wrong key" errors; abort is honoured.
- [x] **Task 7: UI** — Split `VaultInventoryTable.svelte` out, add tabs and the panels; component tests for: delete stays disabled until the title matches; reissued code disappears on close; wrong vault key message; Delist updates the badge; empty states.
- [x] **Task 8: Edge Cases & Polish** — `auditFailed` warning, 503 retry message, loading states, keyboard and screen-reader labels on icon-only tabs and actions.
- [x] **Task 9: Local Review (`codex-review`)** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and stamp `HEAD` (`bun scripts/codex-review-stamp.mjs`).
- [ ] **Task 10: Verification Gate** — Run the checks below. Deploy the worker with the `deploy-worker` skill after merge; the console's new tabs need it.

---

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error
bun run fallow:audit
# Run codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then stamp:
bun scripts/codex-review-stamp.mjs
```
