# Solo Play Artwork Catalogue on Turn Commit Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

In solo play mode (`/play/solo`), `buildCoreManagerDeps` in `apps/web/src/lib/components/solo/solo-session-adapters.ts` unconditionally passes `artworkCatalogue: () => []` and `warmArtworkCatalogue: () => {}` when callers omit them. That overrides the Vault-isolated defaults in `resolveAdventureDependencies` (`adventure-dependencies.ts`), so `assignCommittedPlaceArtwork` inside `adventure-runtime.ts` always receives an empty catalogue during `saveTurn` and never persists place artwork on committed solo turns.

### Scope & Boundaries

- **In Scope**:
  - Let `buildCoreManagerDeps` inherit `resolveAdventureDependencies`'s default `createDefaultArtworkCatalogueResolver()` and `createDefaultArtworkCatalogueWarmer()` whenever `deps.artworkCatalogue` / `deps.warmArtworkCatalogue` are not explicitly injected.
  - Keep explicit DI overrides working (`deps.artworkCatalogue` / `deps.warmArtworkCatalogue`) so unit tests and callers can still substitute stubs.
  - Add a cross-layer contract test covering `createSoloManager` → `AdventureManager` → `saveTurn` → `assignCommittedPlaceArtwork` for both the happy path (populated catalogue assigns place artwork) and failure/disabled paths (catalogue rejection or disabled flag commits the turn cleanly without failing).
- **Out of Scope**:
  - Passing Vault `entities` into `SoloAdventureArtwork` (solo play remains strictly isolated from Vault entities).
  - Adding a `cueSummary` / `AdventureFocusArtwork` panel to `/play/solo`.
  - Changes to `@codex/adventure-engine`'s `enrichPlaceCues`, prompt templates, or the artwork catalogue schema.
  - Any persistence/migration change (the `AdventureSession` schema already stores committed place artwork).

### Acceptance Criteria

- [ ] When `createSoloManager` is constructed without `artworkCatalogue` / `warmArtworkCatalogue` overrides, `saveTurn` calls the default `createDefaultArtworkCatalogueResolver()` and persists matching place artwork on committed solo turns when `adventureArtwork` and `artworkPreferences.enabled` are on.
- [ ] Opening or starting a solo session warms `defaultArtworkCatalogue` non-blockingly via `createDefaultArtworkCatalogueWarmer()` when artwork is enabled.
- [ ] When `deps.artworkCatalogue` is explicitly passed (e.g. `() => []` or a test double), that override is used instead of the default, and `warmArtworkCatalogue` remains a no-op unless explicitly supplied (matching `resolveAdventureDependencies`).
- [ ] When `adventureArtwork` is disabled, `artworkPreferences.enabled` is false, or `defaultArtworkCatalogue.get()` rejects or exceeds `DEFAULT_CATALOGUE_COMMIT_WAIT_MS` (250 ms), the solo turn still commits cleanly with no error surfaced to the player.
- [ ] No global `vault.entities` or `vault.activeVaultId` state is read.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files** (1 production file + 1 test file, single PR slice):
  - `apps/web/src/lib/components/solo/solo-session-adapters.ts`: stop overriding `artworkCatalogue` and `warmArtworkCatalogue` with empty no-ops in `buildCoreManagerDeps`; forward them conditionally only when explicitly provided on `deps`.
  - `apps/web/src/lib/components/solo/solo-adventure-continuity.contract.test.ts` (or a focused `solo-session-adapters.test.ts` if cleaner for file size — the contract test file is already 568 lines, so prefer a new focused `apps/web/src/lib/components/solo/solo-session-adapters.artwork.test.ts`): test the default resolver/warmer wiring through `createSoloManager` and `saveTurn`.
- **Existing Dependencies Reused (no changes required)**:
  - `apps/web/src/lib/stores/oracle/adventure-dependencies.ts`: `resolveAdventureDependencies` already defaults `artworkCatalogue` to `createDefaultArtworkCatalogueResolver()` and `warmArtworkCatalogue` to `createDefaultArtworkCatalogueWarmer()` (when `dependencies.artworkCatalogue` is omitted). Both read only `defaultArtworkCatalogue`, `featureFlags.isEnabled("adventureArtwork")`, and `artworkPreferences.enabled`.
  - `apps/web/src/lib/stores/oracle/adventure-runtime.ts`: `saveTurn` already awaits `this.deps.artworkCatalogue()`, calls `assignCommittedPlaceArtwork(...)`, and swallows artwork failures inside a `try/catch`.
- **Data Contracts & State Flow**:
  - Transient state: `SoloAdventureArtwork` continues to use Svelte 5 Runes (`$state`, `$state.raw`, `$derived`) and `defaultArtworkCatalogue` for display.
  - Persistence: committed place artwork is persisted onto the existing OPFS `AdventureSession` JSON document by `AdventureSessionRepository.save`. No schema change or migration is needed.
- **UI Conventions**:
  - No UI changes in this fix.

### Key Technical Decisions & Tradeoffs

- **Reuse `resolveAdventureDependencies` defaults instead of importing `createDefaultArtworkCatalogueResolver` into `solo-session-adapters.ts`**: avoids duplicating default wiring and guarantees solo and Vault stay in lockstep on `DEFAULT_CATALOGUE_COMMIT_WAIT_MS` (250 ms) and flag/preference gating.
- **Put the new contract test in its own file (`solo-session-adapters.artwork.test.ts`)**: `solo-adventure-continuity.contract.test.ts` is already 568 lines (over the ~500-line guideline in Constitution XIV), so isolating this test keeps file sizes bounded.
- **Do not touch `entities: {}` in `SoloAdventureArtwork`**: Vault entity isolation is an explicit solo-play invariant.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: With `adventureArtwork` enabled and `artworkPreferences.enabled === true`, opening/starting a solo session warms `defaultArtworkCatalogue` non-blockingly, and `saveTurn` commits the turn with place artwork resolved from the catalogue and the session's visual cues.
- **Negative / Error Path**: If `defaultArtworkCatalogue.get()` rejects or times out after 250 ms, `waitForArtworkCatalogue` returns `[]` and `saveTurn` commits the narrative turn cleanly without throwing or showing an error.
- **Cancellation / Edge Case**: If the session switches/aborts while awaiting the catalogue, `this.assertCurrentSession(previous)` inside `saveTurn` already aborts before writing. If `adventureArtwork` is off or `artworkPreferences.enabled === false`, the resolver returns `[]` immediately without starting a fetch.

---

## 3. Tasks & Execution Sequence (When)

Single PR slice (2 files, well within the `<= 15–20` file budget).

- [ ] **Task 1: Tests first** — Create `apps/web/src/lib/components/solo/solo-session-adapters.artwork.test.ts` covering:
  - default `createSoloManager` passes through to `resolveAdventureDependencies`'s catalogue resolver and assigns committed place artwork during `saveTurn` (happy path);
  - explicit `deps.artworkCatalogue` override takes precedence and leaves `warmArtworkCatalogue` as a no-op;
  - catalogue rejection and disabled `adventureArtwork` flag still commit the turn without error (negative path);
  - warmer skips fetching when artwork is disabled or already loaded.
- [ ] **Task 2: Wire defaults** — In `apps/web/src/lib/components/solo/solo-session-adapters.ts`, replace the hardcoded `() => []` / `() => {}` fallbacks in `buildCoreManagerDeps` with conditional spreads:
  ```ts
  ...(deps.artworkCatalogue ? { artworkCatalogue: deps.artworkCatalogue } : {}),
  ...(deps.warmArtworkCatalogue
    ? { warmArtworkCatalogue: deps.warmArtworkCatalogue }
    : {}),
  ```
- [ ] **Task 3: Local review** — Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD` and resolve any findings.
- [ ] **Task 4: Verification gate** — Run the impacted-only commands in Section 4, then stamp with `bun scripts/codex-review-stamp.mjs`.

---

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error
bun run fallow:audit
# codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```
