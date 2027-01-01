# Issue #6809 — Public Adventure Graph Import Mini-Spec

> **Parent Epic**: [#6806](https://github.com/eserlan/Codex-Cryptica/issues/6806) (Work Package 3 of 3; builds on `#6807` / `#6808`)
> **Issue**: [#6809](https://github.com/eserlan/Codex-Cryptica/issues/6809) — `feat(public-generators): Import generated adventures into vault as structured entities`
> **Base Branch**: `staging` (at `8d43bc3`)

---

## 1. Specification (What & Why)

### Problem Statement

Public adventure and one-shot generators (`/generators/one-shot-adventure-generator`, `/generators/adventure-generator`, and `/generators/adventure-idea-generator`) currently hand off generated adventures to the app through `localStorage` (`__codex_pending_import`) as a single rendered Markdown `ImportDraft` (`type: "note"`). Although `buildGeneratorSavePayload` keeps `metadata.adventureScenario`, `data.oneShot` is dropped entirely, and `SeoImportService` silently auto-creates a flat note without preview, parent selection, conflict resolution, confirmation, or graph materialisation.

This change transfers the original structured JSON (`OneShotAdventure`, `AdventureScenarioDocument`, or `AdventureJsonV1`) over the existing local-first `localStorage` handoff with a pinned `packageId`, stops auto-importing adventure payloads on mount, and opens an explicit, spoiler-safe confirmation modal in the vault that invokes the shared `#6807`/`#6808` graph materialiser with zero extra server or LLM calls.

### Verified Codebase Findings (on `staging` at `8d43bc3`)

1. **Shared materialiser already supports all target structured formats**:
   - `AdventureMaterialisationInput` in `packages/adventure-engine/src/adventure-json/materialise/types.ts` supports `"one-shot"`, `"adventure-scenario"`, `"adventure-json-v1"`, and `"legacy-source-package"`.
   - Smoke-checked directly against real generator outputs on `staging`:
     - `generateOneShotLocal({})` → `{ ok: true, createdCount: 14, edgeCount: 27, hiddenCount: 8 }`, label `adventure:original-will-a-modern-conspiracy-one-shot`.
     - `oneShotDrafts["one-shot-adventure-generator"].oneShot` (~16.8 KB UTF-8) → `{ ok: true, createdCount: 14, edgeCount: 27, hiddenCount: 8 }`.
     - `generateOneShotLocal({ durationHours: 6 })` → ~20.8 KB UTF-8.
     - `generateAdventureLocal({})` → includes `adventureScenario`, `{ ok: true, createdCount: 21, edgeCount: 58, hiddenCount: 10 }`.
     - `generateAdventureLocal({ prepMode: "horizon", scale: "Short Arc (2-3 Sessions)" })` → `{ ok: true, createdCount: 20, edgeCount: 51, hiddenCount: 9 }`.
     - `generateAdventureLocal({ scale: "Campaign Arc (4-6 Sessions)" })` → ~18.6 KB UTF-8, `{ ok: true, createdCount: 21, edgeCount: 54, hiddenCount: 10 }`.
2. **Entry-graph denylist & bundle budgets (`apps/web/scripts/check-entry-graph.mjs`)**:
   - Both `ENTRY_GRAPH_DENYLIST` (for `/`) and `MARKETING_ROUTE_DENYLIST` (for `/generators/[slug=generator_slug]`, `/generators/[theme=theme_hub]/[slug=generator_slug]`, and public tools) denylist `packages/adventure-engine/src/`.
   - Public generator producers (`generator-save-flow.ts`, `pending-adventure-handoff.ts`) must **never** import `@codex/adventure-engine/materialiser` (statically or dynamically).
   - In-app consumers (`PendingImportFlow.svelte` on `/`) must lazily `import()` `PendingAdventureImportModal.svelte`, and `pending-adventure-materialise.ts` must dynamically `import("@codex/adventure-engine/materialiser")`.
3. **Existing `MAX_ADVENTURE_JSON_BYTES` is too large for `localStorage`**:
   - `packages/adventure-engine/src/adventure-json/storage.ts` sets `MAX_ADVENTURE_JSON_BYTES = 10 * 1024 * 1024` (10 MiB), exceeding typical ~5 MiB browser `localStorage` quotas.
   - The `localStorage` handoff envelope requires its own tighter bound: `MAX_PENDING_ADVENTURE_BYTES = 1024 * 1024` (1 MiB UTF-8 — ~50× typical 17–21 KB adventure payloads).
4. **Files already near the 500-line ceiling (Constitution XIV) — do not grow**:
   - `apps/web/src/lib/services/adventure/adventure-graph-materialiser.ts` (488 lines / 489 with trailing newline).
   - `apps/web/src/lib/services/generators/one-shot-materialise-save.ts` (497 lines / 498 with trailing newline).
   - Leave both files untouched and reuse their exported classes/helpers from a new focused adapter (`pending-adventure-materialise.ts`).
5. **Existing `SeoImportService` deletes non-`ImportDraft` payloads**:
   - `apps/web/src/lib/services/seo/import-handler.ts:123-127` calls `this.discardPendingImport()` immediately if `parseDrafts(pending.payload)` fails. Envelope detection must run **before** `parseDrafts`.
6. **Existing `metadata.adventureScenario` contracts must remain intact**:
   - `apps/web/src/lib/components/seo/generator-save.ts` (`buildGeneratorSavePayload`) attaches `metadata.adventureScenario` (tested by `generator-save.test.ts:1455` and stripped by `packages/vault-engine/src/services/guest-canvas-sanitizer.ts:19`).
   - `apps/web/src/lib/components/seo/generator-canvas-transfer.ts` (`buildAdventureCanvasTransfer`) also attaches `metadata.adventureScenario` for Adventure Canvas handoffs. Leave both untouched.
7. **Other public routes checked**:
   - `/tools/session-prep-builder`, `/tools/idea-developer`, and `session-hub-helpers.ts` do not emit `oneShot` or `adventureScenario` drafts. Only generators routing through `SEOGeneratorLayout` → `useGeneratorSave` → `saveGeneratorOutput` produce them (`one-shot-adventure-generator`, `adventure-generator`, `adventure-idea-generator`).
   - `OneShotRefinePanel.svelte` preserves and replaces `output.oneShot`; `AdventureRefinePanel.svelte` updates `output.adventureScenario` via `onReplace`. Thus `generatedData` already holds the latest refined structured document when the user clicks Save to Vault.
8. **PR 1/PR 2 staging safety**:
   - Flipping `generator-save-flow.ts` in PR 1 before `PendingImportFlow.svelte` handles `needs_adventure_confirmation` would leave public saves stalled on `staging` between PRs. Keep the producer cutover inside PR 2 alongside the confirmation modal so both PRs are independently mergeable with zero broken intermediate state.
9. **Help bundle regression guard**:
   - `packages/help-engine/tests/eval.test.ts:58` caps the serialised help bundle at `< 600 KiB` (for Worker delivery and BM25 ranking). Keep help edits to 1–3 concise lines per doc.

### Scope & Boundaries

- **In Scope**:
  - Versioned `codex-pending-adventure` handoff envelope schema (`one-shot`, `adventure-scenario`, `adventure-json-v1`) with pinned `packageId`, 1 MiB UTF-8 bound, prototype-safety check, and optional `fallbackDraft?: ImportDraft` (omitted during normal adventure staging to avoid duplicating rendered Markdown).
  - Separate best-effort `localStorage` persistence for user modal choices (`__codex_pending_adventure_choices:<packageId>`) so failed/cancelled saves restore selections without mutating the pending payload or its SHA-256 claim fingerprint.
  - Public generator producer cutover for `data.oneShot` and `data.adventureScenario` in `generator-save-flow.ts` (zero extra network or LLM calls; public readable output unchanged).
  - In-vault `SeoImportService` envelope detection returning `needs_adventure_confirmation` (never auto-creating or auto-discarding valid envelopes), target vault listing/selection, and single-tab claim execution helper.
  - New `pending-adventure-materialise.ts` adapter dynamically importing `@codex/adventure-engine/materialiser` and reusing `AdventureGraphMaterialiser`, `createDefaultVaultGateway`, `toExistingEntitySummaries`, `buildOneShotParentCandidates`, and `toMaterialiserVaultGateway`.
  - Accessible, spoiler-safe `PendingAdventureImportModal.svelte` reusing `#6808` components (`OneShotParentPicker`, `OneShotMaterialisePreview`, `OneShotReuseList`, `OneShotSaveCompletion`, and `one-shot-completion-actions.ts`).
  - Full backward compatibility for legacy Markdown-only `ImportDraft` / `ImportDraft[]` payloads (NPC, faction, dungeon, point-crawl, magic-system, business, and any legacy adventure output lacking `oneShot` / `adventureScenario`).
  - Concise updates to `adventure-generator.md` and `in-app-generators.md` help docs.
- **Out of Scope**:
  - Changing `@codex/adventure-engine/materialiser` internals or adding a new package.
  - Changing `AdventureGraphMaterialiser`, `one-shot-materialise-save.ts`, `OneShotSaveStep.svelte`, or any `#6808` component.
  - Changing `buildGeneratorSavePayload`, `buildAdventureCanvasTransfer`, or Adventure Canvas handoffs.
  - Changing public generator readable output rendering, refine panels, or SEO metadata.
  - Adding server endpoints, R2 storage, IndexedDB object stores, OPFS layout changes, or schema migrations.
  - Converting pre-existing Markdown-only adventure drafts into structured graphs via LLM or heuristic scraping.

### Acceptance Criteria

- [ ] **Structured JSON transfer (no Markdown substitution)**: Clicking Save to Vault on a public generator output carrying `oneShot` or `adventureScenario` stages a `codex-pending-adventure` envelope containing the original structured JSON `data`, a pinned `packageId`, `adventureKind`, and `sourceGeneratorType` in `__codex_pending_import`, without embedding rendered Markdown in `data` and without making any server or LLM call.
- [ ] **Public output preserved**: Public pages render the exact same readable adventure/one-shot output, refine controls, and cheat sheets as before.
- [ ] **No silent auto-import**: Landing on `/` with a valid `codex-pending-adventure` payload never auto-creates vault entries and never deletes `__codex_pending_import`; it ensures vault readiness (reusing `PendingImportVaultPicker` if multiple vaults exist and none is active) and opens `PendingAdventureImportModal`.
- [ ] **Target vault & parent selection**: The modal displays the active target vault name, allows switching target vault when multiple vaults exist (clearing vault-specific `parentId`/`confirmedReuse` while keeping `packageId`/`noteTitle`/`gmOnly`), and offers bounded searchable parent selection via `OneShotParentPicker` (defaulting to vault root).
- [ ] **Preview, conflict resolution & spoiler safety**: The modal renders live plan counts, `adventure:<slug>` label, warnings, and `role="alert"` errors via `OneShotMaterialisePreview`; shows read-only `reuse-provenance` matches and explicit **Create new** (default) vs **Reuse existing** selectors via `OneShotReuseList`; supports spoiler-shielded masking of hidden names, parent options, reuse rows, and warning details; and keeps **GM Briefing & Cheat Sheet**, endings, and secrets hidden (`visibility: "hidden"`).
- [ ] **Explicit confirmation & failure recovery**: Entities are written only when the user clicks **Import adventure**. Partial write failures trigger atomic rollback via `AdventureGraphMaterialiser`; failures, aborts, vault switches, or **Keep for later** preserve `__codex_pending_import`, the pinned `packageId`, and saved choices so retry is safe and idempotent. **Discard** removes the envelope and choices cleanly.
- [ ] **Post-save completion**: Successful import clears the pending envelope and choices, broadcasts cross-tab completion, and displays `OneShotSaveCompletion` with **Open adventure root**, **Filter by adventure label**, and **Close**.
- [ ] **Graph equivalence**: Equivalent structured `OneShotAdventure` input routed through the public save → handoff → `materialisePendingAdventure` path produces the exact same node keys, titles, types, kinds, parent links, labels, visibility flags, typed edges, and GM-only secrecy redaction under `GuestExporter` as `materialiseOneShotToVault`.
- [ ] **Backward compatibility**: All legacy Markdown-only `ImportDraft` and `ImportDraft[]` entries in `__codex_pending_import` (including adventures without `oneShot` or `adventureScenario`) continue through `SeoImportService` unchanged.
- [ ] **Bounds, security & corruption handling**: Envelopes exceeding `MAX_PENDING_ADVENTURE_BYTES` (1 MiB UTF-8) are rejected pre-write with `PendingAdventurePayloadTooLargeError` on the producer side and gracefully handled on the consumer side. Malformed/corrupt envelopes or unsafe prototype keys (`__proto__`, `constructor`, `prototype`) never throw unhandled exceptions and surface clear `role="alert"` errors.
- [ ] **Privacy & analytics**: Staging analytics emit only low-cardinality metadata (`generatorType`, `isHubBatch`, numeric `itemCount`, `relatedEntityCount: 0`) — never titles, premises, secrets, or structured JSON.
- [ ] **Bundle denylist & file bounds**: `check-entry-graph.mjs` passes with zero denylisted modules on `/` and marketing generator routes; every created or modified production file is strictly `< 500` lines.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

#### File Size Audit (existing files to modify)

| File                                                                  | Current Lines | Est. After | PR   |
| --------------------------------------------------------------------- | ------------: | ---------: | ---- |
| `apps/web/src/lib/services/seo/import-types.ts`                       |            44 |        ~68 | PR 1 |
| `apps/web/src/lib/services/seo/import-vault.ts`                       |           110 |       ~130 | PR 1 |
| `apps/web/src/lib/services/seo/import-handoff.ts`                     |           137 |       ~185 | PR 1 |
| `apps/web/src/lib/services/seo/import-handler.ts`                     |           310 |       ~475 | PR 1 |
| `apps/web/src/lib/app/onboarding/public-import-handoff.ts`            |            14 |        ~20 | PR 1 |
| `apps/web/src/lib/components/seo/generator-save-flow.ts`              |           240 |       ~300 | PR 2 |
| `apps/web/src/lib/components/seo/layout/use-generator-save.svelte.ts` |           189 |       ~215 | PR 2 |
| `apps/web/src/routes/(app)/PendingImportFlow.svelte`                  |           192 |       ~305 | PR 2 |
| `apps/web/src/lib/content/help/adventure-generator.md`                |            93 |        ~98 | PR 2 |
| `apps/web/src/lib/content/help/in-app-generators.md`                  |            90 |        ~94 | PR 2 |

_Untouched (reused as-is)_:

- `packages/adventure-engine/src/adventure-json/materialise/*`
- `apps/web/src/lib/services/adventure/adventure-graph-materialiser.ts` (488 lines)
- `apps/web/src/lib/services/generators/one-shot-materialise-save.ts` (497 lines)
- `apps/web/src/lib/components/seo/generator-save.ts` (388 lines)
- `apps/web/src/lib/components/seo/generator-canvas-transfer.ts` (51 lines)
- `apps/web/src/lib/components/generators/OneShotParentPicker.svelte` (111 lines)
- `apps/web/src/lib/components/generators/OneShotMaterialisePreview.svelte` (165 lines)
- `apps/web/src/lib/components/generators/OneShotReuseList.svelte` (145 lines)
- `apps/web/src/lib/components/generators/OneShotSaveCompletion.svelte` (131 lines)
- `apps/web/src/lib/components/generators/one-shot-completion-actions.ts` (105 lines)
- `apps/web/src/lib/components/PendingImportVaultPicker.svelte` (203 lines)
- `apps/web/src/lib/components/PendingImportNotice.svelte` (56 lines)

#### New Files

- **PR 1 (`6809a`)**:
  - `apps/web/src/lib/services/seo/pending-adventure-handoff.ts` (~210 lines): Pure, marketing-safe contract module (**zero** imports from `@codex/adventure-engine/materialiser` or vault stores). Defines `PENDING_ADVENTURE_ENVELOPE_KIND = "codex-pending-adventure"`, `MAX_PENDING_ADVENTURE_BYTES = 1024 * 1024`, `PENDING_ADVENTURE_CHOICES_PREFIX = "__codex_pending_adventure_choices:"`, `PendingAdventurePayloadTooLargeError`, `PendingAdventureEnvelopeSchema`, `PendingAdventureChoicesSchema`, `createPendingAdventureEnvelope`, `parsePendingAdventureEnvelope`, `getPendingAdventureTitle`, `readPendingAdventureChoices`, `writePendingAdventureChoices`, and `clearPendingAdventureChoices`.
  - `apps/web/src/lib/services/seo/pending-adventure-materialise.ts` (~220 lines): In-vault adapter (never imported by marketing routes). Dynamically imports `@codex/adventure-engine/materialiser`, applies `noteTitle` override safely per `adventureKind` (`one-shot`, `adventure-scenario`, `adventure-json-v1`), delegates planning to `createAdventureMaterialisationPlan` with pinned `packageId`, `parentId`, `gmOnlyDefault`, and `confirmedReuse`, validates target parent presence in `existingEntities`, and executes atomic materialisation via `adventureGraphMaterialiser.applyPlan(...)`. Returns `OneShotMaterialisePlanResult` and `OneShotMaterialiseOutcome` so `#6808` components work without changes.
  - `apps/web/src/lib/services/seo/pending-adventure-handoff.test.ts` (new): Unit tests for schema, 1 MiB byte bound, unsafe prototype keys, optional `fallbackDraft`, choices read/write/clear, corrupt JSON, and non-adventure passthrough.
  - `apps/web/src/lib/services/seo/pending-adventure-materialise.contract.test.ts` (new): Real cross-layer contract test (see below).
- **PR 2 (`6809b`)**:
  - `apps/web/src/lib/components/PendingAdventureImportModal.svelte` (~360 lines): `<ModalShell>` confirmation modal using Svelte 5 Runes, reusing `OneShotParentPicker`, `OneShotMaterialisePreview`, `OneShotReuseList`, and `OneShotSaveCompletion`. Includes active target vault display + vault switcher (when `vaults.length > 1`), optional title rename on root collision, GM-only default toggle (with constant notice that GM Briefing & Endings remain hidden), spoiler-shield toggle/masking, debounced live preview with stale-request guards, **Keep for later**, **Discard**, **Import adventure** (plus explicit optional **Save as single note** fallback only if `fallbackDraft` exists and materialisation fails validation), and `role="alert"` error states.
  - `apps/web/src/lib/components/PendingAdventureImportModal.test.ts` (new): Component tests covering preview, vault switch, parent selection, conflict resolution (`Create new` vs `Reuse existing`), spoiler shield masking, error recovery, discard/keep-for-later, and completion actions.

### Data Contracts & State Flow

#### 1. Handoff Envelope Schema (`__codex_pending_import`)

```ts
export const PENDING_ADVENTURE_ENVELOPE_KIND =
  "codex-pending-adventure" as const;
export const MAX_PENDING_ADVENTURE_BYTES = 1024 * 1024; // 1 MiB UTF-8
export const PENDING_ADVENTURE_CHOICES_PREFIX =
  "__codex_pending_adventure_choices:";

export type PendingAdventureKind =
  | "one-shot"
  | "adventure-scenario"
  | "adventure-json-v1";

export interface PendingAdventureEnvelope {
  kind: "codex-pending-adventure";
  version: 1;
  packageId: string; // pinned non-empty ID generated once on stage
  sourceGeneratorType: string; // e.g. "one-shot-adventure-generator"
  adventureKind: PendingAdventureKind;
  data: Record<string, unknown>; // original structured JSON; validated by materialiser
  fallbackDraft?: ImportDraft; // optional; omitted by default to keep localStorage lean
}

export interface PendingAdventureChoices {
  noteTitle?: string;
  gmOnly?: boolean;
  parentId?: string | null;
  confirmedReuse?: Record<string, string>;
  targetVaultId?: string | null;
}
```

- **State ownership**:
  - `PendingAdventureEnvelope` lives in `localStorage["__codex_pending_import"]` until explicit import succeeds or the user clicks **Discard**. It is never rewritten on retry, keeping its SHA-256 `fingerprint` stable for cross-tab claim locking.
  - User choices persist best-effort in `localStorage["__codex_pending_adventure_choices:<packageId>"]` on edit/failure and are cleared on success or discard.
  - No IndexedDB object store, OPFS layout change, or schema migration is required.
- **Safety checks in `parsePendingAdventureEnvelope(raw)`**:
  1. Quick detection: if `raw` does not parse to a plain object with `kind === "codex-pending-adventure"`, return `{ status: "not_adventure" }` (except if `raw.length` exceeds `MAX_PENDING_ADVENTURE_BYTES`, do **not** run `JSON.parse` on huge non-adventure blobs needlessly — check `raw.includes('"codex-pending-adventure"')` or UTF-8 byte length only when detected, returning `{ status: "invalid", message: ... }` for oversized adventure envelopes so legacy large dataUrl image drafts continue untouched!).
  2. Enforce `UTF8_ENCODER.encode(raw).byteLength <= MAX_PENDING_ADVENTURE_BYTES`.
  3. Recursively reject unsafe keys (`__proto__`, `constructor`, `prototype`) with a bounded depth/entry walk before returning the envelope.
  4. Validate with `PendingAdventureEnvelopeSchema` (Zod). Never throw.
- **Producer staging (`generator-save-flow.ts`, PR 2)**:
  - Priority order: `data.business` → `data.magicSystem` → `pointCrawl` → `data.oneShot` → `data.adventureScenario` → `buildGeneratorSavePayload` (legacy fallback, including adventures lacking `adventureScenario`/`oneShot`).
  - Uses dynamic `import("#lib/services/seo/pending-adventure-handoff.js")` (matching the existing `business-save` / `point-crawl-save` pattern), adding zero bytes to marketing static entry graphs.
  - Generates a pinned `packageId` via injected `dependencies.generateId?.()` defaulting to `crypto.randomUUID()` (with a timestamp/random fallback if unavailable).
  - Returns `?utm_source=generator-${utmSlug}&utm_medium=save-to-vault&utm_campaign=seo-funnel` (`one-shot` for `data.oneShot`, `adventure` for `data.adventureScenario`).
  - Analytics call emits `{ generatorType, isHubBatch: true, itemCount: estimateStructuredItemCount(data), relatedEntityCount: 0 }`; staging failures call `trackFailure` and rethrow the original error.
- **Consumer flow (`SeoImportService`, PR 1 + `PendingImportFlow.svelte`, PR 2)**:
  1. `PendingImportFlow.svelte` mounts on `/`, sets `onboardingStore.publicImportHandoff = "pending"` while `__codex_pending_import` is present (preventing landing/welcome flash), and calls `seoImportService.checkAndHandlePendingImport()`.
  2. `SeoImportService.run()` calls `parsePendingAdventureEnvelope(pending.payload)` **before** `parseDrafts(pending.payload)`.
  3. If `"not_adventure"` → existing `ImportDraft` auto-import path runs untouched.
  4. If `"invalid"` → calls `this.discardPendingImport()` (matching `SeoImportService`'s existing invalid-JSON contract) and returns `{ status: "invalid", message }`, surfaced via notification/`role="alert"`.
  5. If `"ok"` → computes SHA-256 `fingerprint`, acquires claim, calls `this.destination.ensureVault(options.targetVaultId)`:
     - `boot_failed` → returns `{ status: "failed", failureKind, message }` (payload preserved).
     - `needs_selection` → returns `{ status: "needs_vault_selection", vaults, draftSummary: { count: 1, rootTitle } }` (existing `PendingImportVaultPicker` handles choosing a vault, then re-runs `checkAndHandlePendingImport({ targetVaultId, isRetry: true })`).
     - `ready` → reads `vaults = await this.destination.listAvailableVaults()`, releases claim in `finally`, and returns:
       ```ts
       {
         status: "needs_adventure_confirmation";
         envelope: PendingAdventureEnvelope;
         vaults: VaultPickerOption[];
         activeVaultId: string | null;
         activeVaultName: string;
         fingerprint: string;
       }
       ```
  6. `public-import-handoff.ts` returns `"pending"` for `needs_adventure_confirmation` so welcome/onboarding overlays remain suppressed.
  7. `PendingImportFlow.svelte` sets `isPickerOpen = $derived(!!pendingVaultSelection || !!pendingAdventureConfirmation)` (so `AppWorkspace.svelte` suppresses competing modals), lazily loads `PendingAdventureImportModal.svelte`, and renders it with `envelope`, `vaults`, `activeVaultId`, `activeVaultName`, `fingerprint`, and saved choices.
  8. On **Import adventure**, `PendingImportFlow` runs `seoImportService.executeClaimedPendingAdventure(fingerprint, envelope.packageId, async (assertOwned) => { ... })`:
     - Acquires claim for `fingerprint` (if held by another tab, returns `{ status: "claimed" }` and shows an informative alert without modifying the vault).
     - Invokes `materialisePendingAdventure(envelope, { vault, choices, deps })` (which uses `adventureGraphMaterialiser.applyPlan` for atomic writes + rollback and passes `requestVaultId` + `assertOwned`).
     - **Only after** `applyPlan` succeeds: consumes `__codex_pending_import`, clears `__codex_pending_adventure_choices:<packageId>`, broadcasts `{ type: "imported", fingerprint }`, records `postImportContextStore.recordImport(...)` (with `rootEntityId`, `activeVaultId`, `sourceGeneratorType`, `importedCount: outcome.createdCount`, `isFirstRunVault`), and transitions modal to `OneShotSaveCompletion` (**Open adventure root**, **Filter by adventure label**, **Close**).
     - Note: On completion, keep the modal displaying `OneShotSaveCompletion` until the user chooses an action (**Open adventure root**, **Filter by adventure label**, or **Close**); cross-tab clear events dismiss only pre-completion confirmation state, never ripping away the completion summary mid-read.
  9. **Keep for later** closes the modal without deleting `__codex_pending_import` or choices, showing `PendingImportNotice` with **Review & import** and **Discard** (focus returned to the primary button via `tick()`).
  10. **Discard** clears `__codex_pending_import`, `__codex_pending_adventure_choices:<packageId>`, progress key, and active claim, broadcasting `{ type: "discarded" }`.

#### 2. Cross-Layer Blast-Radius Caller Check

Grepped callers of shared modified contracts (`PendingImportResult`, `SeoImportService`, `saveGeneratorOutput`, `useGeneratorSave`, `handoffAfterPublicImport`):

- `apps/web/src/routes/(app)/page.import.route.test.ts` — mocks `seoImportService` and renders `PendingImportFlow` + `RoutePage`; update in PR 2 to cover `needs_adventure_confirmation`, lazy modal load, keep-for-later, discard, and cross-tab clear.
- `apps/web/src/lib/services/seo/import-handler.test.ts` — directly tests `SeoImportService`; update in PR 1.
- `apps/web/src/lib/components/seo/generator-save-flow.test.ts` — directly tests `saveGeneratorOutput`; update in PR 2.
- `apps/web/src/lib/components/seo/layout/use-generator-save.test.ts` — tests `useGeneratorSave`; update in PR 2.
- `apps/web/src/lib/components/seo/generator-save.test.ts` — verifies `metadata.adventureScenario` and `GuestExporter` redaction; must remain green (run explicitly in Verification Gate).
- `apps/web/src/lib/components/seo/generator-canvas-transfer.test.ts` — verifies `buildAdventureCanvasTransfer`; must remain green (run explicitly in Verification Gate).
- `apps/web/src/lib/components/seo/SEOGeneratorLayout.test.ts` — verifies non-adventure `__codex_pending_import` staging and zero analytics PII leaks; must remain green (run explicitly in Verification Gate).
- `apps/web/src/lib/services/generators/one-shot-materialise-save.contract.test.ts` — `#6808` contract test; must remain green (run explicitly in Verification Gate).
- `apps/web/scripts/check-entry-graph.test.js` + post-build `bun scripts/check-entry-graph.mjs` — verifies `/` and marketing generator routes exclude `packages/adventure-engine/src/`.
- `packages/help-engine/tests/eval.test.ts` — verifies updated help bundle stays `< 600 KiB` and retrieval quality does not regress.

### UI Conventions

- **Svelte 5 Runes**: `$state`, `$derived`, `$effect`, `$props()`, `untrack` for initial local choice snapshots and stale-request guards; `$state.snapshot(...)` before passing reactive choices to async handlers or `localStorage`.
- **Tailwind 4 semantic tokens**: `bg-chrome-bg`, `bg-chrome-surface`, `text-chrome-text`, `text-chrome-muted` (`>= 4.5:1` across all 38 themes), `border-chrome-border`, `border-chrome-muted`, `bg-chrome-accent`, `text-chrome-on-accent`, `text-chrome-danger`, `bg-chrome-danger/10`.
- **Typography**: Minimum `12px` (`text-helper` / `text-xs`) across all labels, hints, badges, and buttons.
- **Icons**: Iconify utility classes only (`class="icon-[lucide--name] h-4 w-4"`). Never import `lucide-svelte`.
- **Accessibility**: Wrap in `ModalShell` with `labelledBy`, `describedBy`, `dismissible={!busy}`, `role="alert"` on validation/materialisation/storage errors, `role="status"` / `aria-busy` during preview refresh, and explicit focus restoration on **Keep for later**.
- **British English copy**: e.g. `"Import adventure"`, `"Keep for later"`, `"Review & import"`, `"Target vault"`, `"GM-only details stay hidden from players"`, `"Couldn't read the staged adventure draft."`, `"cancelled"`.

### Key Technical Decisions & Tradeoffs

1. **New `pending-adventure-materialise.ts` instead of extending `one-shot-materialise-save.ts`**: `one-shot-materialise-save.ts` is already 497 lines and `adventure-graph-materialiser.ts` is 488 lines. A focused ~220-line adapter respects Constitution XIV (`< 500` lines), supports all three envelope kinds (`one-shot`, `adventure-scenario`, `adventure-json-v1`), and reuses `#6807`/`#6808` helpers without modification.
2. **Envelope detected before `parseDrafts` + producer cutover deferred to PR 2**: Avoids `SeoImportService` deleting structured payloads and ensures `staging` never has a broken intermediate window between PR 1 and PR 2.
3. **Immutable pending payload + separate choices key**: Persisting user choices under `__codex_pending_adventure_choices:<packageId>` preserves the SHA-256 `fingerprint` of `__codex_pending_import` across retries and prevents quota failures on tiny choice edits from corrupting the adventure payload.
4. **1 MiB handoff cap (`MAX_PENDING_ADVENTURE_BYTES`)**: Typical adventures are 17–21 KB. Capping at 1 MiB gives ~50× headroom while staying well inside browser `localStorage` quotas (~5 MiB), failing early before quota exhaustion or slow JSON parsing.
5. **Reuse `#6808` components verbatim**: `OneShotParentPicker`, `OneShotMaterialisePreview`, `OneShotReuseList`, and `OneShotSaveCompletion` already accept format-agnostic `AdventureMaterialisationPlan` / `OneShotMaterialiseOutcome` shapes. Keeping `PendingAdventureImportModal` as a separate `<ModalShell>` wrapper avoids risking regressions in `OneShotSaveStep.svelte` while delivering 100% UI consistency. (Only one modal is mounted at a time, so existing `id="one-shot-parent-select"` does not collide.)
6. **Optional `fallbackDraft` omitted by default**: Normal adventure staging carries pure structured JSON (no redundant rendered Markdown blob). `PendingAdventureEnvelopeSchema` still accepts optional `fallbackDraft?: ImportDraft` for legacy/recovery callers, and the modal offers **Save as single note** only when present and explicitly confirmed by the user.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: Public generator stages `codex-pending-adventure` envelope → user lands on `/` → `PendingImportFlow` opens `PendingAdventureImportModal` with live preview → user confirms vault/parent/reuse choices → clicks **Import adventure** → atomic materialisation via `AdventureGraphMaterialiser` → envelope + choices cleared, cross-tab completion broadcast → `OneShotSaveCompletion` shown with **Open adventure root**, **Filter by adventure label**, and **Close**.
- **Negative / Error Paths**:
  - _Oversized payload (> 1 MiB)_: Producer throws `PendingAdventurePayloadTooLargeError` pre-write and fires `trackFailure`; consumer rejects cleanly with `{ status: "invalid", message }` and clears the unusable blob.
  - _Corrupt JSON / schema mismatch / unsafe key (`__proto__`, `constructor`, `prototype`)_: Caught safely without throwing; consumer returns `{ status: "invalid", message }` and notifies via `role="alert"`.
  - _Storage blocked / quota exceeded_: Producer surfaces `formatStagingStorageError` (telling user to copy Markdown instead); consumer preserves payload and surfaces `PendingImportNotice` with **Retry** / **Discard**.
  - _Materialiser validation error on valid envelope_ (e.g. broken cross-reference in AI output): Modal keeps envelope intact, displays `role="alert"` validation errors via `OneShotMaterialisePreview` (masked when spoiler-shielded), disables **Import adventure**, and offers **Discard** (or explicit **Save as single note** if `fallbackDraft` is present).
  - _Mid-write OPFS / connection error_: `AdventureGraphMaterialiser` rolls back created entities and added labels; claim is released; `__codex_pending_import`, pinned `packageId`, and saved choices stay intact for safe, idempotent retry (and any leftover nodes with matching `(packageId, packageHash, sourceId)` are reused via provenance without duplicating).
  - _Cross-tab claim conflict_: Second tab receives `{ status: "claimed" }` and surfaces a clear message without duplicating writes.
- **Cancellation / Edge Cases**:
  - _User clicks **Keep for later** or closes modal_: Keeps envelope + choices in `localStorage` and shows `PendingImportNotice` (**Review & import** / **Discard**) with focus restored.
  - _User clicks **Discard**_: Removes envelope, choices, progress, and claim; broadcasts `{ type: "discarded" }` so other tabs dismiss stale modals.
  - _Multiple vaults, none active_: Existing `PendingImportVaultPicker` runs first; selecting a vault switches to it and immediately opens `PendingAdventureImportModal`.
  - _Multiple vaults, one already active_: Vault switcher inside `PendingAdventureImportModal` switches vault, cancels stale preview requests, clears vault-specific `parentId` and `confirmedReuse`, preserves `packageId`, `noteTitle`, and `gmOnly`, and rebuilds the preview.
  - _Active vault switched mid-save or `AbortSignal` fired_: `AdventureGraphMaterialiser` aborts and rolls back within original vault scope; envelope and choices stay preserved.
  - _Legacy Markdown-only `ImportDraft` / `ImportDraft[]`_: Passes through `parsePendingAdventureEnvelope` as `"not_adventure"` and runs the exact pre-existing flow.
  - _Spoiler shield enabled_: Hidden parent entries, entity/location/ending names in reuse controls, and materialiser warning details are masked; **GM Briefing & Cheat Sheet** and **Endings** stay hidden regardless of `gmOnly`.

---

## 3. Tasks & Execution Sequence (When)

### PR 1 (`6809a`): Contract, Adapter & Consumer Service Layer (1 layer)

_No public producer change yet — zero behaviour change on `staging` until PR 2 lands._

- [ ] **Task 1 (Tests first — contract & unit)**:
  - Add `apps/web/src/lib/services/seo/pending-adventure-handoff.test.ts` covering envelope creation, Zod validation, `MAX_PENDING_ADVENTURE_BYTES` rejection, unsafe key rejection, optional `fallbackDraft`, choices read/write/clear, corrupt JSON, and non-adventure passthrough.
  - Add `apps/web/src/lib/services/seo/pending-adventure-materialise.contract.test.ts` (real cross-layer contract test using `generateOneShotLocal`, `generateAdventureLocal` full + horizon, `createVaultEntityRecord`, `addVaultConnectionRecord`, `updateVaultEntityRecord`, `EntitySchema`, `parseMarkdown`/`stringifyEntity`, and `GuestExporter`):
    - Graph equivalence: public `oneShot` envelope → `materialisePendingAdventure` matches `materialiseOneShotToVault` (nodes, titles, types, kinds, parents, labels, visibility, typed edges, GM-only redaction).
    - `adventure-scenario` (full & horizon, plus `output` and `canvas` wrappers) and `adventure-json-v1` materialisation + `GuestExporter` secret redaction.
    - Pinned `packageId` idempotent retry (partial leftover) and explicit `confirmedReuse` without mutating existing entity content/lore/parent/connections.
    - Atomic rollback on mid-write failure preserving pending payload & choices.
    - Negative paths: oversized payload, unsafe key, invalid `parentId`, vault change mid-write, `AbortSignal` cancellation.
  - Extend `apps/web/src/lib/services/seo/import-handler.test.ts`, `import-handoff.test.ts`, `import-vault.test.ts`, and `apps/web/src/lib/app/onboarding/public-import-handoff.test.ts` for `needs_adventure_confirmation` (no auto-create, payload preserved), `needs_vault_selection`, `listAvailableVaults`, invalid/oversized adventure envelope, `executeClaimedPendingAdventure` (success discard, concurrent `PENDING_IMPORT_KEY` overwrite safety, failure preserve, cross-tab claim conflict), `"pending"` handoff state, and legacy Markdown `ImportDraft` passthrough.
- [ ] **Task 2 (Core handoff contract)**: Implement `apps/web/src/lib/services/seo/pending-adventure-handoff.ts` with zero imports from `@codex/adventure-engine/materialiser`.
- [ ] **Task 3 (In-vault materialisation adapter)**: Implement `apps/web/src/lib/services/seo/pending-adventure-materialise.ts` reusing `#6807`/`#6808` exports and dynamically importing `@codex/adventure-engine/materialiser`.
- [ ] **Task 4 (Consumer service integration)**: Update `import-types.ts`, `import-vault.ts` (`listAvailableVaults`), `import-handoff.ts` (`consumePendingImport` expected-payload guard & choices cleanup), `import-handler.ts` (pre-`parseDrafts` envelope detection + `executeClaimedPendingAdventure`), and `public-import-handoff.ts` (`needs_adventure_confirmation` → `"pending"`).
- [ ] **Task 5 (Local review)**: Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 6 (Verification gate)**: Run PR 1 verification commands in Section 4 (including `bun scripts/check-entry-graph.mjs` after web build if bundle imports changed).

### PR 2 (`6809b`): Public Producer Cutover, Confirmation Modal UI & Help Docs (1 layer, ~10–11 files)

_Stacked on PR 1 (targeting `staging` after PR 1 merges)._

- [ ] **Task 7 (Tests first — producer & UI)**:
  - Extend `apps/web/src/lib/components/seo/generator-save-flow.test.ts` for `data.oneShot` and `data.adventureScenario` staging structured `codex-pending-adventure` envelopes (pinned `packageId`, no Markdown blob in `data`, zero analytics PII leaks), legacy adventure without `adventureScenario` staying Markdown `ImportDraft`, and oversized payload throwing `PendingAdventurePayloadTooLargeError` + firing `trackFailure`.
  - Extend `apps/web/src/lib/components/seo/layout/use-generator-save.test.ts` for structured `countSavedItems` and `PendingAdventurePayloadTooLargeError` user-facing error copy.
  - Add `apps/web/src/lib/components/PendingAdventureImportModal.test.ts` covering live preview, target vault switcher (resets vault-specific choices, preserves `packageId`/`noteTitle`/`gmOnly`), `OneShotParentPicker`, `OneShotReuseList` (`Create new` vs `Reuse existing`, read-only provenance), spoiler-shield masking, `role="alert"` errors, failure recovery, **Keep for later**, **Discard**, optional `fallbackDraft` recovery, and `OneShotSaveCompletion` actions.
  - Extend `apps/web/src/routes/(app)/page.import.route.test.ts` covering `needs_adventure_confirmation`, lazy modal loading, `isPickerOpen` suppression, **Keep for later** → `PendingImportNotice` (**Review & import** / **Discard**), and cross-tab clear dismissal.
- [ ] **Task 8 (Producer cutover)**: Update `apps/web/src/lib/components/seo/generator-save-flow.ts` (dynamic `import()` of `pending-adventure-handoff.js` for `data.oneShot` and `data.adventureScenario`) and `apps/web/src/lib/components/seo/layout/use-generator-save.svelte.ts` (`countSavedItems` + `PendingAdventurePayloadTooLargeError` copy).
- [ ] **Task 9 (Confirmation modal & `/` wiring)**:
  - Create `apps/web/src/lib/components/PendingAdventureImportModal.svelte` (Svelte 5 Runes, Tailwind 4 chrome tokens, Iconify icons, `ModalShell`, reusing `#6808` components).
  - Update `apps/web/src/routes/(app)/PendingImportFlow.svelte` to handle `needs_adventure_confirmation`, lazily import `PendingAdventureImportModal.svelte`, coordinate `executeClaimedPendingAdventure`, persist/clear choices, and support **Review & import** when deferred.
- [ ] **Task 10 (Help docs)**: Add concise British English updates (1–3 lines each) to `apps/web/src/lib/content/help/adventure-generator.md` and `apps/web/src/lib/content/help/in-app-generators.md` describing structured graph confirmation on public adventure/one-shot imports.
- [ ] **Task 11 (Local review)**: Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix findings, and stamp with `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 12 (Verification gate)**: Run PR 2 verification commands in Section 4 (including `apps/web` build + `check-entry-graph.mjs` and `packages/help-engine/tests/eval.test.ts`).

---

## 4. Verification Gate

```bash
# Pre-PR size check (target: <= 15-20 non-mechanical files, <= ~1,200 added lines, 1 layer)
git diff --shortstat origin/staging...HEAD

# Impacted-only tests, lint, type-check & audit
bun run test:changed
bun run lint:changed
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error
bun run fallow:audit

# Explicit blast-radius consumer tests (if not auto-selected by test:changed)
cd apps/web && bunx vitest run \
  src/lib/components/seo/generator-save.test.ts \
  src/lib/components/seo/generator-canvas-transfer.test.ts \
  src/lib/components/seo/SEOGeneratorLayout.test.ts \
  src/lib/services/generators/one-shot-materialise-save.contract.test.ts \
  src/routes/\(app\)/page.import.route.test.ts

# PR 2: verify entry-graph denylist & gzip budgets (/, public generators, tools)
cd apps/web && bun run build && bun scripts/check-entry-graph.mjs

# PR 2: verify help bundle stays < 600 KiB & BM25 retrieval holds
bun test packages/help-engine/tests/eval.test.ts

# Pre-PR specialist review + stamp (both PRs)
# Run codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, resolve findings, then:
bun scripts/codex-review-stamp.mjs
```
