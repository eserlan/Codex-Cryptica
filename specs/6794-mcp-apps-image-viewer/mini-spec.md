# MCP Apps: Inline Image and Map Viewer in ChatGPT (#6794) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

On real ChatGPT staging sessions (especially mobile clients), `get_entity_image_preview` and `get_map_preview` return a valid bounded MCP `image` content block (`<= 512 px`, `<= 32 KiB` JPEG/WebP) alongside JSON metadata. While the model can inspect the image content block, mobile ChatGPT clients do not render raw MCP `image` blocks inline in the conversation for the user.

OpenAI's supported mechanism for in-conversation visual presentation is an **MCP Apps UI resource** (`text/html;profile=mcp-app`) linked from tool descriptors via `_meta.ui.resourceUri` (and the ChatGPT compatibility alias `_meta["openai/outputTemplate"]`). We need one reusable, accessible, privacy-preserving inline viewer for both `get_entity_image_preview` and `get_map_preview` without removing the standard MCP `image` block or introducing external hosting, persistence, or unbounded base64 in text.

### Scope & Boundaries

- **In Scope**:
  - Static MCP Apps UI resource `ui://codex-cryptica/image-viewer.html` (`mimeType: "text/html;profile=mcp-app"`) served via MCP `resources/list` and `resources/read`, with server `initialize` advertising `resources: {}` and `extensions["io.modelcontextprotocol/ui"]`.
  - Associating `get_entity_image_preview` and `get_map_preview` tool descriptors with `_meta.ui.resourceUri` and `_meta["openai/outputTemplate"]`.
  - Retaining existing `content: [{ type: "text", text: JSON.stringify(metadata) }, { type: "image", data, mimeType }]` unchanged for model vision and non-UI MCP clients, while adding `structuredContent` (safe metadata without base64) and bounded component-only `_meta.ui.preview` (`<= 32 KiB` / `<= 44,000` base64 chars) so hosts that strip `content[]` image blocks from widget payloads still hydrate the exact authorised preview bytes.
  - Responsive, accessible HTML/CSS/JS viewer with strict zero-network CSP (`connect-src 'none'`, `default-src 'none'`), concise map/attachment title, explicit **Preview** and source-dimension badges (never pretending to be full resolution), **GM-only** visibility badge when `hiddenFromPlayers` is true, accessible `alt` text, zoom (`100%`–`400%`), fullscreen/expanded mode (`ui/request-display-mode` + `Escape` fallback), optional full-resolution export action (`export_entity_image` / `export_map_image` with graceful chat-prompt fallback), and explicit error/unsupported states.
  - Unit and integration tests covering `initialize`, `resources/list`, `resources/read`, auth/scope gates, tool descriptor `_meta`, `callImagePreview` backward compatibility, and JSDOM widget bridge hydration (`ui/notifications/tool-result`, `_meta.ui.preview` fallback, `window.openai` fallback, zoom, fullscreen, export action, and error/revoked/stale states).
- **Out of Scope**:
  - Public or durable image URLs, external CDN scripts/fonts, browser storage (`localStorage`/`IndexedDB`/cache) of preview bytes, or vault mutations.
  - Changes to OPFS map/image storage or browser-side preview encoding limits.

### Acceptance Criteria

- [ ] `initialize` advertises `tools`, `resources`, and `extensions["io.modelcontextprotocol/ui"]` (`text/html;profile=mcp-app`), `resources/list` advertises `ui://codex-cryptica/image-viewer.html`, and `resources/read` returns the static viewer HTML with strict empty `connectDomains`/`resourceDomains` CSP metadata and rejects unknown URIs with `-32602`.
- [ ] Both `get_entity_image_preview` and `get_map_preview` carry `_meta.ui.resourceUri` and `_meta["openai/outputTemplate"]` pointing to `ui://codex-cryptica/image-viewer.html`.
- [ ] Successful preview calls preserve `content[0]` (JSON text with zero base64) and `content[1]` (`type: "image"`) identically, attach base64-free `structuredContent`, and attach bounded `_meta.ui.preview` (`<= 44,000` base64 chars); error replies (`consent_required`, `tab_offline`, `stale_revision`, `map_not_found`, `vault_mismatch`, etc.) omit preview bytes and render an explicit error state in the widget.
- [ ] The static HTML resource contains zero vault/user data, performs zero network fetches, uses zero browser storage, renders the exact authorised preview bytes with proportional aspect ratio, accessible `alt` text, explicit **Preview** and **GM-only** indicators, zoom (`100%`–`400%`), expand/fullscreen toggle, and graceful full-resolution export integration (`export_entity_image` / `export_map_image`).

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `apps/workers/mcp-relay/image-viewer-ui.js`: Defines `IMAGE_VIEWER_RESOURCE_URI`, `IMAGE_VIEWER_MIME_TYPE`, `IMAGE_VIEWER_TOOL_META`, `withImageViewerMeta`, `listUiResources`, `readUiResource`, `buildPreviewUiResultFields`, and the self-contained `IMAGE_VIEWER_HTML` widget.
  - `apps/workers/mcp-relay/mcp.js`: Advertises `resources` + `io.modelcontextprotocol/ui` in `initialize`, handles `resources/list` and `resources/read` in `dispatch`, attaches `IMAGE_VIEWER_TOOL_META` to `get_entity_image_preview` and `get_map_preview` in `tools`, and enriches successful `callImagePreview` results via `buildPreviewUiResultFields`.
  - `apps/workers/mcp-relay/image-viewer-ui.contract.test.js`: Integration and JSDOM widget tests covering MCP resource discovery/read, OAuth `vault:read` access enforcement, end-to-end entity image & native map preview calls, exact byte/base64 fidelity, `ui/notifications/tool-result` + `_meta.ui.preview` + `window.openai` hydration, zoom/fullscreen/export interactions, and all negative/error paths.
  - `apps/workers/mcp-relay/README.md`: Documents the MCP Apps inline viewer resource, bridge hydration, privacy guarantees, and mobile/desktop staging verification steps.
- **Data Contracts & State Flow**:
  - Relay-only MCP presentation layer; zero IndexedDB, OPFS, Durable Object storage, or schema migrations.
  - Preview bytes remain strictly bounded by existing `isUsablePreview` (`<= 512 px`, `<= 32 KiB` raw, `<= 44,000` base64 chars, `image/jpeg` or `image/webp`).
- **Blast-Radius Caller Check**:
  - `apps/workers/mcp-relay/outbound-image-export.contract.test.js`, `worker.test.js`, and `smoke.mjs`: Existing assertions inspect `result.protocolVersion`, `tools.map(t => t.name)`, `result.content[0].text`, and `result.content[1]` — all preserved unchanged. Run all relay contract suites in the verification gate.

### Key Technical Decisions & Tradeoffs

- **Dual bridge hydration (`content` image block -> `_meta.ui.preview` -> `window.openai`)**: Keeps `content[0].text` and `structuredContent` completely free of base64 so model token budgets are never polluted, while guaranteeing widget hydration even on mobile ChatGPT builds that only forward `structuredContent` (`toolOutput`) and `_meta` (`toolResponseMetadata`) to the iframe.
- **Strict DOM & CSP hardening**: Uses `textContent` exclusively (never dynamic `innerHTML`), validates MIME type and strict base64 alphabet before constructing `data:` image URLs, validates `^https://` before rendering any single-use export download link, and enforces `default-src 'none'; connect-src 'none'` in both HTML `<meta>` CSP and MCP `_meta.ui.csp`.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Host calls `get_map_preview` or `get_entity_image_preview` -> mounts `ui://codex-cryptica/image-viewer.html` -> completes `ui/initialize` handshake -> delivers `ui/notifications/tool-result` -> viewer displays exact preview image, dimensions, **Preview** badge, and **GM-only** badge when `hiddenFromPlayers` is true.
- **Negative / Error Path**: Unauthorised HTTP calls without `vault:read` get `403`; unknown `resources/read` URIs get `-32602`; tool errors (`consent_required`, `tab_offline`, `stale_revision`, `map_not_found`, `vault_mismatch`) render an explicit `role="alert"` error message with no broken `<img>`.
- **Cancellation / Edge Case**: `ui/notifications/tool-cancelled` or missing host bridge timeout shows an explicit status notice explaining that the assistant still has the standard MCP output or can export a download link.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Implement `image-viewer-ui.js` & `mcp.js` wiring** — Build the static MCP Apps resource, descriptor helper, `resources/list` + `resources/read` handlers, and `callImagePreview` `structuredContent` + `_meta.ui.preview` fields.
- [ ] **Task 2: Add contract & JSDOM widget tests** — Create `apps/workers/mcp-relay/image-viewer-ui.contract.test.js` covering resource handlers, auth gates, end-to-end entity/map preview payloads, and live JSDOM iframe bridge execution (hydration, `_meta` fallback, `window.openai` fallback, zoom, fullscreen, export action, and error/cancellation states).
- [ ] **Task 3: Documentation** — Document the inline viewer architecture and mobile/desktop staging checklist in `apps/workers/mcp-relay/README.md`.
- [ ] **Task 4: Local review & verification gate** — Run relay tests, `lint:changed`, `fallow:audit`, `codex-review`, and stamp before opening PR.

---

## 4. Verification Gate

```bash
git diff --shortstat origin/staging...HEAD
cd apps/workers/mcp-relay && bunx vitest run image-viewer-ui.contract.test.js outbound-image-export.contract.test.js worker.test.js
bun scripts/lint-changed.mjs --base origin/staging
bun run fallow:audit
bun scripts/codex-review-stamp.mjs
```
