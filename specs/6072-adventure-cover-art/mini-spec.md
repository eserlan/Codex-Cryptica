# Adventure Cover Art Mini-Spec

Issue: #6072

## 1. Specification (What & Why)

### Problem Statement

Generated adventures have no picture. The result card asks the artwork catalogue for an illustration of type `adventure`, which `selectIllustration` does not handle, so every adventure shows nothing. Shares of adventures have no cover either. Each adventure is unique, but a cover does not have to be: like a printed module, it can show the adventure's defining place and mood (a drowned bell tower, a vault under a harbour), and those places recur across adventures. A cover chosen from the catalogue, plus a demand signal when nothing fits, gives every adventure a cover now and improves over time.

### Scope & Boundaries

- **In Scope**:
  - The staged adventure route asks Stage 2 for 3–5 short visual cues on each key location.
  - A pure picker chooses the **cover location**: the first climax location, else the entry location, else the first location. Its cues become the output's `visualCues`, and its name becomes `coverLocation`.
  - The result card for `adventure-generator` and `adventure-idea-generator` matches a **location** illustration from the catalogue using those cues.
  - Shares of adventures store the matched illustration (`illustrationId`) and use it as the share's image (`imageUrl`, which also drives `og:image`).
  - The two adventure generators send one **location** image signal (artwork demand report) per generated result, so the Artwork Gaps view shows the places adventures need.
- **Out of Scope**:
  - AI image generation for each adventure, or a bespoke cover at share time. That could follow later at share time only, never on every run.
  - A new wide hero layout on `/share/[id]`. The existing `LibraryPicture large` block is used.
  - NPC signals or portraits for adventure casts.
  - Covers for the one-pass route and the local offline tables: no cues means a title and label match only, falling back to a silhouette or nothing, as today.
  - The One-Shot Adventure generator, which already sends NPC signals.
  - Adventure Canvas, vault entities and Adventure Mode.

### Acceptance Criteria

- [ ] A staged adventure's output carries `visualCues` (3–5 entries) and `coverLocation` taken from the cover location; the one-pass and local outputs carry neither and are otherwise unchanged.
- [ ] The cover picker returns the first climax location when it matches a key location; otherwise the entry location; otherwise the first location; and `undefined` when there are no key locations.
- [ ] Missing, empty or non-string cues on a location never fail a stage: cues are a soft check at most, and the cover falls back as above.
- [ ] Cues are cleaned before use: at most 5 cues of up to 60 characters each, duplicates removed, and no established NPC or location names (the same rule as other generators' visual cues).
- [ ] On `/generators/adventure-generator` and `/generators/adventure-idea-generator`, a generated adventure with a matching catalogue location shows the illustration on the result card; without a match it shows no picture and no error.
- [ ] Sharing an adventure with a matched illustration stores `illustrationId`, and the share page shows it. The share's `imageUrl` is that illustration's display URL only when `isAllowedPublicAssetUrl` accepts it; otherwise the default OG image is kept.
- [ ] Each generated adventure sends at most one location image signal, with cues and genre and no names from the adventure; a run without a title or content sends none (the existing observer rule).
- [ ] No other generator's card, share or signal changes.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/generator-engine/src/adventure/adventure-staged-prompts.ts`: add `"visualCues": ["3-5 short visual phrases: terrain, architecture, light, weather"]` to the Stage 2 `keyLocations` JSON shape, with one rule line saying that cues describe what the place looks like and never name people or places.
  - `packages/generator-engine/src/adventure/adventure-cover.ts` (new): `pickCoverLocation(cast, consequences)` and `coverCues(location, blockedNames)`. Pure, with no model calls.
  - `packages/generator-engine/src/adventure-staged.ts`: after assembly, set `visualCues` and `coverLocation` on the output from the picker. Only a few lines, because the file is 406 lines.
  - `packages/generator-engine/src/adventure/adventure-staged-checks.ts`: at most one soft finding when no location has cues. No hard check, so cues can never cause a fallback.
  - `packages/adventure-artwork-engine/src/library.ts`: treat `adventure` and `adventure-idea` as location subjects in `selectIllustration`.
  - `apps/web/src/lib/components/seo/generator-adventure-cover.ts` (new): adventure adapter and subject projection for the image signals. It is kept out of `generator-artwork-subjects.ts`, which is already 542 lines; that file only registers the adapter.
  - `apps/web/src/lib/components/seo/generator-artwork-subjects.ts`: register `adventure-generator` and `adventure-idea-generator` (one location subject each).
  - `apps/web/src/lib/components/seo/generator-page-sharing.ts`: for adventure shares, pass `type: "location"` and the cover cues to `resolveLibraryArt`, and set `imageUrl` from a non-NPC asset's display variant when allowed.
- **Data Contracts & State Flow**:
  - `PublicGeneratorOutput` gains optional `coverLocation?: string`. `visualCues` already exists. Both are transient on the generated draft.
  - Shares use existing optional metadata (`illustrationId`, `imageUrl`), with no change to `GeneratorShareSchema`, D1 or R2.
  - Image signals use the existing `ArtworkGapReport` contract and reporter, with no worker change.
  - No IndexedDB, OPFS or `localStorage` change, and no migration.
- **UI Conventions**:
  - No new component. `LibraryPicture` is reused on the result card and the share page.

### Key Technical Decisions & Tradeoffs

- **Catalogue match over generated art**: free, instant, and safe on a public page with no login. The tradeoff is that the cover shows the place, not the plot; signals close the gap over time.
- **Climax location as the cover**: it is the adventure's set piece and the most picture-worthy place. The entry location is the fallback, because every adventure has one.
- **Cues asked for in Stage 2, not inferred**: matching on role text alone gives weak covers and vague signals. One short field per location adds little to the prompt.
- **Soft check only**: a cover is a nice-to-have. It must never cost a retry or a fallback, after #6071 removed avoidable retries.
- **Type mapping in `selectIllustration`**: one change makes the result card, shares and graph images handle adventures, rather than special-casing each caller.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: staged run → cover location with cues → catalogue location match → picture on the card → share stores `illustrationId` and `imageUrl` → one location signal with outcome "matched".
- **Negative / Error Path**: no cues, junk cues (names, long text, non-strings) or no catalogue match → no picture and no error; the signal reports a gap. A catalogue load failure → `resolveLibraryArt` already returns no asset.
- **Cancellation / Edge Case**: a cancelled generation sends no signal (the observer's abort signal). There are no key locations in the local fallback, so there is no cover location. The climax names a location that is missing from `keyLocations`, so the picker falls back to the entry location. An example draft (`isExampleDraft`) shows no picture, as today.

---

## 3. Tasks & Execution Sequence (When)

Two PR slices, each well under the file budget.

### PR 1: Engine (generator-engine and adventure-artwork-engine), about 7 files

- [ ] **Task 1: Tests first**
  - `adventure-cover.test.ts`: a picker table covering climax, entry, first, none, and a climax naming a missing location.
  - Cue cleaning table: duplicates, over 5 cues, over 60 characters, names, non-strings and an empty list.
  - `adventure-staged.test.ts`: a staged output carries `visualCues` and `coverLocation`; a draft without cues still stages with no hard finding; one-pass output is unchanged.
  - `library.test.ts`: `adventure` and `adventure-idea` subjects with location cues match a location asset; a subject without cues returns no asset.
- [ ] **Task 2: Core logic**: prompt field, `adventure-cover.ts`, output wiring, soft check, and the `selectIllustration` type mapping.
- [ ] **Task 3: Live check**: run the 10-run simulation harness against the local worker. Staged rate stays at or above #6071's 10 of 10, and at least 8 of 10 outputs carry cues.
- [ ] **Task 4: Local review**: `codex-review` on `git diff origin/staging...HEAD`, then `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 5: Verification gate** (section 4).

### PR 2: Web (result card, share, signal), about 6 files

- [ ] **Task 1: Tests first**
  - `generator-adventure-cover.test.ts`: the adapter projects one location subject with cues and genre and no names; an output without a title or content gives none.
  - `generator-page-sharing.test.ts`: an adventure share passes `type: "location"` and stores `illustrationId` and `imageUrl` for an allowed URL; a disallowed URL keeps the default OG image; an NPC share is unchanged.
  - Cross-layer contract test (guardrail 10): extend `generator-artwork-gap.contract.test.ts` so a staged-shaped adventure output runs through the real adapter, reporter payload and `ArtworkGapReportSchema`.
- [ ] **Task 2: Core logic**: the adapter file, registration and sharing changes.
- [ ] **Task 3: UI check**: generate on the local dev server against the local worker, then confirm the card picture, the share page cover and the OG tag on `/share/[id]`.
- [ ] **Task 4: Local review**: `codex-review`, then the stamp.
- [ ] **Task 5: Verification gate** (section 4).

---

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
bunx svelte-check --tsconfig ./tsconfig.json --threshold error   # in apps/web (PR 2)
# PR 1: type-check the generator-engine and adventure-artwork-engine workspaces
bun run fallow:audit
# codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```
