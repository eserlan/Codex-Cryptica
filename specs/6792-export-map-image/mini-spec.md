# Export Original-Resolution Native Map Backgrounds (#6792) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

When a paired MCP client calls `list_entity_maps` and `get_map_preview` on an entry with a native linked map, `get_map_preview` returns a bounded `<= 512 px` / `<= 32 KiB` JPEG or WebP preview. That preview is suitable for overview inspection, but lacks sufficient resolution to read small building footprints, trace district boundaries, or place pins accurately on large city or regional maps (e.g. `4131 x 4060 px`), and `export_entity_image` exports entity image attachments rather than native map backgrounds.

We need a read-only `export_map_image` MCP tool that exports the exact stored native map background bytes at full source resolution through the existing short-lived, single-use, consent-scoped outbound binary transfer mechanism, alongside revision, visibility, source dimensions, and native coordinate mapping metadata.

### Scope & Boundaries

- **In Scope**:
  - `export_map_image(mapId, expectedRevision?, mode?)` read-only MCP tool (`mode: "url"` default up to `10 MiB`, `mode: "resource"` up to `48 KiB`), discoverable via `list_entity_maps`.
  - Relay-to-browser `stage_map_image_export` command streaming raw stored OPFS map background bytes (`PNG`, `JPEG`, `WebP`) to single-use `POST /outbound/:exportId` without downsampling, recompression, or preview substitution.
  - Background-only export: zero pins, tokens, fog-of-war masks, grid overlays, hex-crawl notes, raw OPFS paths, or base64 in text.
  - Metadata payload returning `mapId`, `name`, `revision` (vault-scoped in multi-vault v2), `width`, `height`, `mimeType`, `byteLength`, `sha256`, `hiddenFromPlayers`, `coordinateSpace` (calibrated native map coordinate `origin`, `topLeft`, `bottomRight`, `extent`, `pixelToMapScale`, and `physicalScaleCalibrated: false` when `map.dimensions` is recorded; explicit uncalibrated status and reason when `map.dimensions` has not yet been recorded), and `expiresAt` + `downloadUrl` (`url` mode) or embedded MCP `resource` (`resource` mode).
  - Full enforcement of outbound image consent, active-vault/grant scope revalidation, `expectedRevision` (`stale_revision`), size/MIME/magic-byte limits, and inactive-vault `foreground_required` refusal.
  - Two-step `list_entity_maps` -> `export_map_image` documentation in `apps/workers/mcp-relay/README.md` and `docs/security/mcp-inactive-vault-limitations.md`.
- **Out of Scope**:
  - Flattened/composed map exports with pins, tokens, grid, or fog rendered onto the image.
  - Map mutations, pin creation, district polygon placement (`#6786`), or UI changes.
  - Arbitrarily reading non-map OPFS files or external URLs.

### Acceptance Criteria

- [ ] `export_map_image` exports the exact stored background bytes (matching `sha256`, `mimeType`, `byteLength`, `width`, `height`) for a native image-backed map even when the parent entity has zero entity image attachments, while `get_map_preview` remains independently available.
- [ ] Single-use `GET /export/:exportId?token=...` (`mode: "url"`) and embedded `resource` (`mode: "resource"`, `<= 48 KiB`) enforce short TTL (`120 s`), constant-time token checks, session/grant/vault scope revalidation, and outbound-image consent.
- [ ] `hiddenFromPlayers` accurately reflects both map `playerVisible !== true` and hidden parent entities (`!isPlayerSafeEntity`), and no pins, tokens, fog, hex notes, or OPFS paths appear in the exported bytes or metadata.
- [ ] `coordinateSpace` reports exact centered native coordinates (`origin: { x: 0, y: 0 }`, `topLeft: { x: -extent.width / 2, y: -extent.height / 2 }`, `bottomRight: { x: extent.width / 2, y: extent.height / 2 }`, `pixelToMapScale`) when `map.dimensions` is recorded (including `2x` small-tile display scaling), reports `calibrated: false` when `map.dimensions` is unrecorded (`0 x 0`), and always reports `physicalScaleCalibrated: false` rather than inferring world units.
- [ ] Clear structured errors are returned for `map_not_found`, `no_map_image`, `maps_unavailable`, `stale_revision`, `invalid_image_source`, `unsupported_mime`, `invalid_magic_bytes`, `too_large`, `too_large_for_resource`, `consent_required`, `scope_mismatch`, `transfer_busy`, and `tab_offline` (`foreground_required` on inactive vaults), with zero vault state mutations.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **PR 1 — Schema, Engine & App Integration (`Part of #6792`)**:
  - `packages/schema/src/chat-bridge-maps.ts` & `packages/schema/src/index.ts`: Add `ExportMapImageInput`, `StageMapImageExportInput`, `parseExportMapImage`, and `parseStageMapImageExport`.
  - `packages/schema/src/chat-bridge-maps.test.ts`: Unit tests with valid and malformed input tables for all map parsers.
  - `packages/chat-bridge-engine/src/image-outbound.ts`: Export shared `hasExportScopeMismatch` and `uploadOutboundExportBytes` helpers so entity and map exports share identical upload, buffer-zeroing, and HTTP error-mapping logic.
  - `packages/chat-bridge-engine/src/map-export.ts` & `packages/chat-bridge-engine/src/index.ts`: Add `buildMapCoordinateSpace` and `handleStageMapImageExport`, reusing `createOutboundGuard`, `readAndValidate`, `mapRevision`, and `readMapForPreview` (`createVaultMapPreviewReader`).
  - `packages/chat-bridge-engine/src/connection.ts` & `packages/chat-bridge-engine/src/outdated-app.ts`: Route `stage_map_image_export` in `READS`, `FOREGROUND_ONLY_IMAGE_OPS`, `dispatchOutboundImage`, and register `export_map_image` + `stage_map_image_export` in `KNOWN_COMMANDS`.
  - `packages/chat-bridge-engine/tests/map-export.test.ts`: Unit tests covering `url` and `resource` staging, SHA-256 integrity, calibrated (`1x` and `2x`) vs uncalibrated `coordinateSpace`, `stale_revision`, missing/blank maps, consent, scope mismatch, size/MIME limits, hidden visibility, and mid-flight abort/vault-switch cancellation.
  - `apps/web/src/lib/stores/chat-bridge-maps.contract.test.ts`: Cross-layer app + bridge contract tests verifying `list_entity_maps` -> `stage_map_image_export` over `createVaultMapPreviewReader` with zero entity attachments and zero vault mutations.
  - `apps/web/src/lib/services/chat-bridge-inactive-source.ts`, `apps/web/src/lib/services/chat-bridge-inactive-source.contract.test.ts`, & `docs/security/mcp-inactive-vault-limitations.md`: Record and test inactive-vault `foreground_required` refusal for `export_map_image` and `stage_map_image_export`.

- **PR 2 — MCP Relay Worker & Workflow Documentation (`Closes #6792`)**:
  - `apps/workers/mcp-relay/maps.js`: Define read-only `export_map_image` tool schema and register `parseExportMapImage` in `PARSERS`.
  - `apps/workers/mcp-relay/mcp.js`: Route `export_map_image` through outbound export handling, returning `[text, resource_link]` (`mode: "url"`) or `[text, resource]` (`mode: "resource"`, URI `codex-cryptica://map/<mapId>/image`) with full map metadata and `coordinateSpace`.
  - `apps/workers/mcp-relay/relay-outbound-export.js`, `outbound-export.js`, & `relay-router.js`: Dispatch `stage_map_image_export` for `export_map_image`, propagate map metadata and sanitized map filename, and store `toolName` on pending/staged exports so `/outbound/:exportId` and `/export/:exportId` revalidate scope against the originating tool (`export_entity_image` or `export_map_image`).
  - `apps/workers/mcp-relay/grants.js`, `client-meta.js`, `relay-protocol.js`, & `outbound-diagnostics.js`: Register `export_map_image` as a read-scoped `tab_live_media` outbound tool.
  - `apps/workers/mcp-relay/README.md` & relay test suites (`outbound-image-export.contract.test.js`, `worker.test.js`, `client-meta.test.js`, `smoke.mjs`, acceptance tool-list checks): Document and verify end-to-end discover -> preview -> full-resolution export, single-use download, expiry, revocation, and negative cases.

- **Data Contracts & State Flow**:
  - Purely read-only over existing `VaultStore.maps` and OPFS background files via `createVaultMapPreviewReader` (`chat-bridge-maps.ts`).
  - Ephemeral relay staging reuses `OutboundExportStore` (`max 2` concurrent / `15 MiB` per session / `120 s` TTL / single-use `SHA-256` download token). No IndexedDB, OPFS, or schema migration required.

- **Blast-Radius Caller Check**:
  - `packages/schema/src/subpath-exports.test.ts`: Verify subpath exports remain aligned with `packages/schema/src/chat-bridge-maps.ts`.
  - `packages/chat-bridge-engine/tests/image-outbound.test.ts` & `apps/web/src/lib/stores/chat-bridge.test.ts`: Verify refactoring `uploadOutboundExportBytes` preserves existing `stage_entity_image_export` behaviour identically.
  - `apps/workers/mcp-relay/*.acceptance.test.js` & `worker.test.js` (in PR 2): Update read-only and read-write tool-count assertions when adding `export_map_image` to `mapReadTools`.

### Key Technical Decisions & Tradeoffs

- **Reuse `readMapForPreview` (`MapPreviewReader`) for map export**: `createVaultMapPreviewReader` already enforces active-vault checks, OPFS path containment (`resolveVaultLocalImageSegments`), `10 MiB` byte cap, magic-byte validation, and `toVaultSharedMap` stripping of pins/fog/grid/hex state while returning raw `Uint8Array` bytes. Reusing it avoids duplicating OPFS validation and guarantees preview and export resolve the exact same source asset and `SharedMap` projection.
- **Explicit `coordinateSpace` contract matching `packages/map-engine/src/renderer.ts`**: Because `renderMap` draws the background centered at `(0, 0)` across `[-displayWidth / 2, +displayWidth / 2] x [-displayHeight / 2, +displayHeight / 2]` (where `displayWidth` may be `2x` native pixels for `< 1000 px` tile maps, or unrecorded `0 x 0` before first open), reporting `origin`, `topLeft`, `bottomRight`, `extent`, `pixelToMapScale`, `calibrated`, and `physicalScaleCalibrated: false` eliminates coordinate-origin ambiguity without guessing world units.
- **Two-PR vertical split**: Follows the `#6785` split (`#6787` app/engine -> `#6789` relay) so each PR stays within `<= 15` files and a single deployment boundary.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Client calls `list_entity_maps(entityId)` -> receives `mapId` and `revision` -> calls `export_map_image({ mapId, expectedRevision: revision })` -> browser validates revision and bytes, uploads raw background to `POST /outbound/:exportId`, and client downloads byte-identical image once via `downloadUrl` within `120 s`.
- **Negative / Error Path**: Missing map (`map_not_found`), blank map without `assetPath` (`no_map_image`), unloaded maps (`maps_unavailable`), mismatched `expectedRevision` (`stale_revision`), external/traversal path (`invalid_image_source`), `> 10 MiB` (`too_large`), `> 48 KiB` in `resource` mode (`too_large_for_resource`), missing image consent (`consent_required`), vault/grant mismatch (`scope_mismatch`), or inactive target vault (`tab_offline` / `foreground_required`).
- **Cancellation / Edge Case**: Active vault switches, AI is disabled, share disconnects, or grant expires mid-read or mid-upload -> `AbortController` cancels in-flight upload, temporary upload copy is zeroed (`uploadCopy.fill(0)`), and staged bytes on the relay are purged.

---

## 3. Tasks & Execution Sequence (When)

### PR 1 — Schema, Engine & App Integration (`Part of #6792`)

- [ ] **Task 1.1: Schema parsers & tests** — Add `parseExportMapImage` and `parseStageMapImageExport` in `packages/schema/src/chat-bridge-maps.ts` with exhaustive valid/invalid unit tests in `packages/schema/src/chat-bridge-maps.test.ts`.
- [ ] **Task 1.2: Engine map export & tests** — Extract shared upload helpers in `packages/chat-bridge-engine/src/image-outbound.ts`, implement `buildMapCoordinateSpace` and `handleStageMapImageExport` in `packages/chat-bridge-engine/src/map-export.ts`, wire `stage_map_image_export` into `connection.ts` and `outdated-app.ts`, and add `packages/chat-bridge-engine/tests/map-export.test.ts`.
- [ ] **Task 1.3: App cross-layer contract & inactive-vault guards** — Extend `apps/web/src/lib/stores/chat-bridge-maps.contract.test.ts`, update `chat-bridge-inactive-source.ts` + `.contract.test.ts`, and update `docs/security/mcp-inactive-vault-limitations.md`.
- [ ] **Task 1.4: Local review & verification gate (PR 1)** — Run impacted tests, lint, type-checks, fallow audit, `codex-review`, and stamp before opening PR 1.

### PR 2 — MCP Relay Worker & Workflow Documentation (`Closes #6792`)

- [ ] **Task 2.1: Relay tool & DO staging support** — Add `export_map_image` to `maps.js`, `grants.js`, `client-meta.js`, `relay-protocol.js`, `outbound-diagnostics.js`, `mcp.js`, `relay-outbound-export.js`, `outbound-export.js`, and `relay-router.js` (with tool-aware scope revalidation).
- [ ] **Task 2.2: Relay contract tests & docs** — Add full-resolution map export contract tests in `outbound-image-export.contract.test.js` and `worker.test.js`, update tool lists in relay tests/smoke, and document the discover -> export workflow in `apps/workers/mcp-relay/README.md`.
- [ ] **Task 2.3: Local review & verification gate (PR 2)** — Run relay tests, lint, fallow audit, `codex-review`, and stamp before opening PR 2.

---

## 4. Verification Gate

```bash
git diff --shortstat origin/staging...HEAD
bun run test:changed
bun run --cwd packages/chat-bridge-engine test
bun run --cwd apps/web test -- --run src/lib/stores/chat-bridge-maps.contract.test.ts src/lib/services/chat-bridge-inactive-source.contract.test.ts
bun run lint:changed
bun run --cwd packages/schema lint:types
bun run --cwd packages/chat-bridge-engine lint:types
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error
bun run fallow:audit
bun scripts/codex-review-stamp.mjs
```
