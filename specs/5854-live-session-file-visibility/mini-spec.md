# Live Session File Visibility Guard (#5854) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

In a live P2P session, the host's `FileHandler` (`GET_FILE`) serves any file in the active vault by path without checking whether the requesting guest is permitted to see it. A connected guest who knows or guesses a path (such as `images/<name>.webp`, an entity `.md` note, or a `.codex/*.json` file) can fetch hidden entities' portraits, GM-only notes, and vault metadata.

### Scope & Boundaries

- **In Scope**:
  - Enforce a deny-by-default guest file allowlist in `FileHandler` (`GET_FILE`) on the P2P host.
  - Permit only:
    1. Images (and thumbnails) belonging to entities visible to guests under `isEntityVisible(entity, settings)` using the session's shared-mode settings.
    2. Maps and token images that are part of the guest session (active/shared maps and placed tokens).
    3. An image currently shared with guests by the GM (e.g. via the live-session image share flow from #5855).
  - Hard-deny `.md`, `.json`, anything under `.codex/`, and any path traversal or malformed path (`..`, leading `/`, backslashes, null bytes), returning `FILE_RESPONSE` with `found: false`.
  - Constrain the existing `.jpg`/`.jpeg`/`.png` → `.webp` fuzzy fallback so it can never resolve to a non-allowlisted file.
  - Unit tests for the pure access policy and `FileHandler`, plus a cross-layer contract test using the real `isEntityVisible` from `schema`.
- **Out of Scope**:
  - Changing the P2P wire protocol (`GET_FILE` / `FILE_RESPONSE` message shapes).
  - Guest-side UI changes or new error toasts (refused files return `found: false`, identical to missing files, avoiding existence oracle leaks).
  - R2 hosted guest vaults (`GuestExporter`), which already filter entities and assets at export time.
  - Per-guest differentiated permissions (all connected guests in a session share the same guest visibility view).

### Acceptance Criteria

- [ ] A guest's `GET_FILE` request for a hidden entity's image returns `FILE_RESPONSE` with `found: false`.
- [ ] A guest's `GET_FILE` request for any `.md` file, `.json` file, or any path under `.codex/` returns `found: false`.
- [ ] Path tricks (`../images/secret.webp`, `/images/secret.webp`, `images/../.codex/maps.json`, `images\secret.webp`) are normalised/rejected and never bypass the allowlist.
- [ ] The fuzzy `.jpg` → `.webp` fallback only resolves when the resolved target is itself allowlisted (e.g. a revealed entity whose stored `image` is `images/hero.webp` requested as `images/hero.jpg`), and never uses prefix-scanning (`startsWith`) that could match a hidden entity's image.
- [ ] Revealed entities' images (and thumbnails), the active/session map images, session token images, and a just-shared image still load normally for guests.
- [ ] Existing `GET_FILE` chunking (16 KB chunks) and MIME detection remain intact for allowed files.
- [ ] Tests cover every allowed and refused case, including a cross-layer contract test exercising `FileHandler` with the real `isEntityVisible` implementation from `schema`.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `apps/web/src/lib/cloud-bridge/p2p/handlers/file-access-policy.ts` _(new)_: Pure, framework-free module that normalises requested paths, rejects forbidden extensions/prefixes/traversal, builds the allowlist of guest-visible asset paths from session state, and evaluates whether a requested (and fuzzy-resolved) path is permitted.
  - `apps/web/src/lib/cloud-bridge/p2p/handlers/file-handler.ts`: Delegate access checks to `file-access-policy.ts` before touching `vaultHandle`, and gate the `.jpg` → `.webp` fallback against the allowlist (removing the unsafe `startsWith` directory scan).
  - `apps/web/src/lib/cloud-bridge/p2p/handlers/file-access-policy.test.ts` _(new)_: Unit tests for path normalisation, deny rules, allowlist construction, and fuzzy extension fallback.
  - `apps/web/src/lib/cloud-bridge/p2p/handlers/file-handler.test.ts`: Update existing tests to supply realistic guest-visible context, add refused-case tests, and add a cross-layer contract test using the real `isEntityVisible` from `schema`.

- **Data Contracts & State Flow**:
  - `FileHandler.handle(message, connection, context)` already receives `P2PHandlerContext` (`vault`, `sessionModeStore`, `mapSession`, `mapStore`).
  - `file-access-policy.ts` reads:
    - `vault.entities` filtered through `isEntityVisible(entity, visibilitySettings)` from `schema`, collecting `entity.image` (and any thumbnail path derived from it).
    - `mapStore` / `mapSession` for the active map image (and any guest-accessible session map/token image paths).
    - `mapSession` (via `vtt-media-manager` / shared-image state) for the currently shared image path.
  - All paths are normalised to forward-slash, relative vault paths without leading `./` or `/` before comparison.
  - No persistence or schema changes required.

### Key Technical Decisions & Tradeoffs

- **Deny-by-default allowlist over blocklist**: Explicitly enumerating guest-visible asset paths guarantees that new vault files (e.g. `.codex/adventures/`, audio, drafts, backups) are never accidentally exposed to guests.
- **Pure policy module (`file-access-policy.ts`)**: Keeps `FileHandler` focused on OPFS I/O and 16 KB chunk streaming (Constitution XIV — Bounded Responsibility) while making the security policy trivial to test exhaustively.
- **Remove `startsWith` fuzzy scan**: The current `files.find(f => f.startsWith(requestedBase) ...)` in `file-handler.ts` is an inherent prefix-collision risk (e.g. `images/a.png` matching `images/assassin-hidden.webp`). Restricting fallback to exact-stem extension substitution (`.jpg`/`.jpeg`/`.png` → `.webp`) checked against the allowlist preserves backward compatibility without leaking sibling files.
- **Uniform `found: false` response**: Returning `found: false` for both unauthorised and missing files avoids leaking whether a hidden file exists.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Guest requests `images/npc-visible.webp` (or `images/npc-visible.jpg` when `images/npc-visible.webp` is on a visible entity), an active map image, a session token image, or the currently shared image → policy approves → `FileHandler` streams 16 KB `FILE_RESPONSE` chunks with `found: true`.
- **Negative / Error Path**:
  - Guest requests a hidden entity's image, any `.md` / `.json` file, anything under `.codex/`, or a path with `..` / leading `/` / `\` / null bytes → policy rejects immediately before any OPFS call → `FileHandler` sends `{ type: "FILE_RESPONSE", requestId, found: false }`.
  - Missing `vaultHandle` or missing session stores in context → fails closed (`found: false`).
- **Cancellation / Edge Case**:
  - Empty vault or no active map/shared image → allowlist is empty → all `GET_FILE` requests return `found: false`.
  - Entity toggled from visible to hidden mid-session → allowlist is computed from live state on each request, so subsequent `GET_FILE` requests are immediately refused.
  - Entity revealed via GM image share (#5855) → immediately permitted via both `isEntityVisible` and the active shared-image entry.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Policy Tests (TDD)** — Create `apps/web/src/lib/cloud-bridge/p2p/handlers/file-access-policy.test.ts` with failing tests covering:
  - Allowed: visible entity image & thumbnail, active map image, session token image, currently shared image, and allowlisted `.jpg` → `.webp` fallback.
  - Refused: hidden entity image, `.md`, `.json`, `.codex/*`, `..` traversal, leading `/`, backslashes, null bytes, and prefix-collision attempts.
- [ ] **Task 2: Policy Implementation** — Implement `apps/web/src/lib/cloud-bridge/p2p/handlers/file-access-policy.ts` using `isEntityVisible` from `schema` until Task 1 passes.
- [ ] **Task 3: Wire `FileHandler` + Contract Tests** — Update `apps/web/src/lib/cloud-bridge/p2p/handlers/file-handler.ts` to enforce `file-access-policy.ts` and remove the unsafe `startsWith` scan; update `file-handler.test.ts` with allowed, refused, chunking, and cross-layer contract tests (real `isEntityVisible` + `FileHandler`).
- [ ] **Task 4: Local Review (`codex-review`)** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix any findings, and record the stamp (`bun scripts/codex-review-stamp.mjs`).
- [ ] **Task 5: Verification Gate** — Run all impacted-only checks below.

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
