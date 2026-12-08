# Cloud Backup Support Access

Cloud Backup has no accounts. A vault's recovery key is the only way back to its
backup, and there is no password reset. Support access is the single safety net
for a user who loses that key, and it is gated by one Worker secret,
`CLOUD_BACKUP_ADMIN_TOKEN`.

This document is for whoever answers those requests, and for whoever configures
the Worker. The user-facing side of the feature is described in the app's own
help; the design and its constraints live in `specs/162-cc-cloud-backup/`.

## What The Token Is

A single shared bearer credential for two support routes. It is **not** a user
credential and never appears in the browser build.

What it can do:

- Look up **one** backup's metadata — title, size, last-backup time — by exact
  vault title.
- Issue that backup a fresh ownership code.
- Read aggregate totals across every backup — vault count, asset count, total
  stored bytes — with no per-vault detail in the response at all.
- List every backup and every published vault, one page at a time, with
  metadata only: title, size, entity count and last-active time (FR-024).
- Delete a backup by id (takedown, or a user who lost their key).
- Moderate a published vault: read its public listing, notice and entity
  titles; delist, disable, restore or delete it, without its write token.
- List copyright reports and mark them resolved or open again.
- Read the audit log of every change made with the token.

What the admin token alone cannot do:

- Read, download, or restore a private backup's contents. The admin console
  can open a backup read-only only with that backup's own recovery key, sent
  to the owner's routes exactly as the owner's own app would send it.
- Search or browse backups by content.
- Return an ownership code, its hash, or a published vault's write token.

## Configure The Worker

The token is closed by default. With no secret set, `isAdmin()` refuses every
request and both admin routes behave exactly as if they did not exist. Leave it
unset until support actually needs it.

```bash
cd apps/workers/oracle-proxy
wrangler secret put CLOUD_BACKUP_ADMIN_TOKEN
```

Use a long random value, for example `openssl rand -hex 32`. Never place it in
`wrangler.toml`, web environment variables, or repository variables — anything
in the web build reaches every visitor.

Confirm what is set with `wrangler secret list`. Secrets survive deployments;
`wrangler deploy` never deletes them.

### Rotation

Replace it by running `wrangler secret put CLOUD_BACKUP_ADMIN_TOKEN` again. The
new value takes effect on the next deployment of the secret and immediately
invalidates the old one. There is no per-person token and no audit trail, so
rotate whenever someone who held it stops needing it.

## Runbook: A User Has Lost Their Recovery Key

**Before anything else**: without the owner's recovery key, you can see only
the vault's title, size and last-backup time. Never ask an owner to share the
key unless they want you to access the backup contents for that support request.

### 1. Get an identifying detail

Currently that means the vault's **exact title**. If the user cannot supply one,
stop. The backup is unreachable, and saying so plainly is kinder than implying
it might be recovered later.

### 2. Look it up

```bash
curl -X POST https://oracle-proxy.espen-erlandsen.workers.dev/api/cloud-backup/admin/lookup \
  -H "Authorization: Bearer $CLOUD_BACKUP_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"vaultTitle": "The Saltmere Fens"}'
```

- `{"matched": true, "backupId": "...", "vaultTitle": "...", "sizeBytes": 123, "lastPushedAt": "..."}` — exactly one backup matched.
- `{"matched": false}` — **either** nothing matched **or** several did.

That ambiguity is deliberate. Returning "three vaults share this title" would
turn the lookup into a way of counting other people's backups, so zero matches
and several matches are one response. Ask for a different detail; never guess
between candidates.

A `404` means the token is wrong or unset, not that the backup is missing.

### 3. Verify identity

Through your normal support process, **before** re-issuing anything. A vault
title is not proof of ownership — anyone who has seen the user's screen knows
it, and step 4 locks out whoever holds the current code.

### 4. Re-issue the code

```bash
curl -X POST https://oracle-proxy.espen-erlandsen.workers.dev/api/cloud-backup/admin/$BACKUP_ID/reissue-code \
  -H "Authorization: Bearer $CLOUD_BACKUP_ADMIN_TOKEN"
```

Returns `{"ownerCode": "..."}`.

This **invalidates the previous code immediately**. If the user later finds
their original, it will not work. Tell them that as part of the handover, or
they will assume something is broken.

Re-issuing the code also turns sharing off, and the old editor link stops
working at once. If the owner wants to share again, they turn sharing on with
the new recovery key. This creates a new link that they send to their group.
Tell the user this at handover.

### 5. Give them a recovery key, not just the code

The app asks for a **recovery key**, which is the backup id and the ownership
code joined by a colon:

```
{backupId}:{ownerCode}
```

Both halves are in what you already have — the `backupId` from step 2, the
`ownerCode` from step 4. Sending only the code leaves the user unable to
restore, because nothing in the app displays a backup id on its own.

Relay it through the same channel you verified them on, and remind them it is
the only key to that backup.

## Runbook: Deleting A Stored Vault

A vault owner can always delete their own backup from **Settings → Cloud
Backup → Delete backup**. That is the normal path and needs no operator: the
app holds the backup id and code locally and authorises the delete itself.

The operator route exists for the cases the owner path cannot reach — the user
cleared their browser or lost the device and no longer has the code, a takedown
request, or an abandoned backup that has to go.

```bash
curl -X DELETE https://oracle-proxy.espen-erlandsen.workers.dev/api/cloud-backup/admin/$BACKUP_ID \
  -H "Authorization: Bearer $CLOUD_BACKUP_ADMIN_TOKEN"
```

```json
{ "deleted": true, "existed": true }
```

`existed: false` means the id was already gone — the erase still ran and is
still safe, you were just handed a stale id. Get `$BACKUP_ID` from the lookup
in step 2 above; there is deliberately no delete-by-title.

This is irreversible and there is no undo, no retention window and no copy
elsewhere. Verify identity exactly as you would before re-issuing a code, and
prefer walking the user through deleting it themselves when they still can.

## Checking Overall Usage

`GET /api/cloud-backup/admin/stats` returns aggregate counts only:

```bash
curl https://oracle-proxy.espen-erlandsen.workers.dev/api/cloud-backup/admin/stats \
  -H "Authorization: Bearer $CLOUD_BACKUP_ADMIN_TOKEN"
```

```json
{
  "vaultCount": 42,
  "assetCount": 118,
  "totalBytes": 933184512,
  "complete": true
}
```

A minimal page at `/admin/cloud-backup` calls the same route and renders the
same four fields — nothing more. `complete: false` means the bucket is large
enough that the scan hit its safety cap; the numbers are then a floor, not the
true total, rather than the route silently paginating into an unbounded walk.

This route walks the whole `cloud-backup/` prefix, unlike the lookup above,
because summed totals carry no identifying information. Per-vault detail
lives in the inventory below, not here.

## Vault Inventory

`/admin/vaults` lists what is stored, as two tables: private Cloud Backups and
published vaults. Each row shows the title, size in MB, entity count and when
the vault was last active. It calls two paged routes (50 vaults per request):

```bash
curl "https://oracle-proxy.espen-erlandsen.workers.dev/api/admin/vaults/backups" \
  -H "Authorization: Bearer $CLOUD_BACKUP_ADMIN_TOKEN"
curl "https://oracle-proxy.espen-erlandsen.workers.dev/api/admin/vaults/published?cursor=$CURSOR" \
  -H "Authorization: Bearer $CLOUD_BACKUP_ADMIN_TOKEN"
```

"Last active" means the last backup or the last publish. Nothing inside the
app reports activity, and nothing should (constitution V). Backups made before
entity counts were recorded show no count until their next sync.

Users are told about this list on the Cloud Backup consent screen and in the
help article. If a column is ever added, update both before it ships.

## Admin Console

`/admin/vaults` is also the operator console. Enter the admin token once; it is
kept only while the page is open. Four tabs:

- **Backups** — open a row to delete the backup (type its title to confirm) or
  reissue its code (the new code is shown once). Its contents stay hidden
  unless you enter the vault key the owner gave you; then you see entity
  titles, restore points and deleted items, and can download the backup as
  JSON. The key is never stored and is forgotten when the panel closes.
- **Published** — open a row for the listing, notice, entity titles and any
  reports, then **Delist** (hidden from the directory, link still works),
  **Disable** (link stops working), **Restore**, or **Delete** (type the title
  to confirm). An optional reason goes into the log.
- **Reports** — copyright reports, newest first. Contact details show only
  when a report is expanded. Resolving stores a status beside the report and
  never changes the report itself.
- **Log** — every change made from the console: when, what, which vault, and
  the reason if one was given. Never codes, keys or tokens.

Routes, all `Authorization: Bearer $CLOUD_BACKUP_ADMIN_TOKEN`, all 404 on a
wrong token:

```text
GET    /api/admin/published/{publishId}
PUT    /api/admin/published/{publishId}/suspension   {"mode":"delist"|"disable","reason"?}
DELETE /api/admin/published/{publishId}/suspension
DELETE /api/admin/published/{publishId}
GET    /api/admin/reports?cursor=
PUT    /api/admin/reports/{reportId}/status          {"status":"open"|"resolved"}
GET    /api/admin/audit?cursor=
```

If a change succeeds but its log entry cannot be written, the response carries
`auditFailed: true` and the console says so. The change is not undone.

## What To Refuse

Any request to read a vault's contents without its owner's own recovery key,
given by the owner for that support request; to search backups by content; or
to add content, credentials or anything derived from them to the inventory. See FR-016
and FR-024 in `specs/162-cc-cloud-backup/spec.md`.
