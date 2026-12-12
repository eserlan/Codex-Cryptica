# Versioned artwork vocabulary document with bundled fallback

Implements [#5883](https://github.com/eserlan/Codex-Cryptica/issues/5883) (Artwork Vocabulary 01/03), part of epic [#5886](https://github.com/eserlan/Codex-Cryptica/issues/5886). #5884 (Admin editing and publishing) and #5885 (candidate words) build on the document, loader and protocol field defined here.

## 1. Specification

### Problem

The artwork cue vocabulary is code: 110 words and their facet sets plus 99 `CUE_SYNONYMS` in `packages/adventure-artwork-engine/src/cues.ts`, and 48 creature words plus their aliases in `creature-cues.ts`. Adding one word takes a PR, a web deploy, a Worker deploy and often an `ARTWORK_MATCHER_VERSION` bump.

There is a second, more urgent problem. One oracle-proxy Worker serves staging and production (`.github/workflows/deploy-worker.yml`, "One Worker serves staging and production"). `apps/workers/oracle-proxy/src/artwork-demand-v4.ts` rejects any v4 report whose `matcherVersion` differs from its own (`base.matcherVersion !== ARTWORK_MATCHER_VERSION`, line 56) or whose `catalogueVersion` differs from the fingerprint of its bundled seed (`payload.catalogueVersion !== version`, line 156). Staging deploys the shared Worker whenever the artwork engine changes (`deploy.yml`, `artwork_engine_changed`). From then until promotion, every production report gets a non-retryable 400 and is dropped. Changing the catalogue or the matcher therefore silently stops production demand telemetry.

### Boundaries

**In scope**

1. **Grace-window acceptance (first, can ship alone).** The v4 Worker accepts the current `(matcherVersion, catalogueVersion)` pair plus the pair currently released to production.
2. A versioned vocabulary document: a zod schema, a JSON Schema generated from it, semantic validation and a content fingerprint.
3. A bundled document generated once from today's lists. It becomes the source for `cues.ts` and `creature-cues.ts`, with byte-for-byte unchanged behaviour.
4. An injected active vocabulary in the engine: a module-level active instance with a setter and a synchronous `withArtworkVocabulary` scope. Every existing helper delegates to it.
5. Runtime loading in the browser (a cache-first loader with a timeout and the bundled fallback) and in the Worker (a registry of known documents read from R2).
6. A Worker read endpoint `GET /api/artwork-vocabulary?env=prod|staging`, backed by immutable R2 snapshots and a per-environment pointer.
7. An optional `vocabularyVersion` on v4 demand reports. It is sent only when a non-bundled document is active, and it is stored in D1 (additive migration 0007). Replay and priority parse it.
8. Docs: `docs/adventure-artwork-demand.md` and `docs/adventure-artwork-backlog.md`.

**Out of scope**

- Admin editing, D1 draft storage, the publish flow and rollback UI (#5884). In this issue a snapshot is published by hand with `wrangler r2 object put` (staging validation only).
- Catalogue metadata as data (#5884). The catalogue stays the bundled seed.
- Candidate-word collection (#5885).
- Retiring or renaming words. Remote documents in 01/03 must be a superset of the bundled document (see validation rule 5).
- Any change to matcher rules, scoring or `ARTWORK_MATCHER_VERSION`. Rules stay in code and are driven by facets.

### Acceptance criteria

- [ ] **Grace window:** the v4 Worker accepts reports carrying the current pair or any pair in `RELEASED_DEMAND_VERSIONS`, and rejects any other pair with 400. Tests cover current (200), released (200), unknown matcher (400) and unknown catalogue (400).
- [ ] A staging Worker deploy fails with a clear fix command when production's pair (computed from `origin/main`) is not accepted.
- [ ] With the bundled document active, the following are unchanged:
  - every engine test;
  - `scripts/artwork-backlog.test.ts`, including the corpus case at line 146 and the priority scores;
  - `matching-benchmark.test.ts`, within its budget;
  - every v4 payload, which still has no `vocabularyVersion` key.
- [ ] A frozen baseline fixture taken from the pre-refactor code (every `is*Cue` result, `normalizeArtworkCue`, `normalizeCreatureCue` and `extractVisualCueTokens` over a probe list, plus `ARTWORK_VISUAL_FACETS`, `CREATURE_VISUAL_FACETS` and `CUE_SYNONYMS`) equals the output after the refactor.
- [ ] With a valid remote document that adds a word, injected test assets tagged with that word match without a code change. Under the bundled document the same word does not match. Production assets are still bundled until #5884.
- [ ] The browser loader falls back to bundled for each of these: an invalid document (schema, rules, fingerprint mismatch, not a superset), an unreachable endpoint (network error, timeout, 5xx) and no published document (404). It never rejects and never blocks catalogue loading by more than its timeout.
- [ ] The Worker accepts a report whose `vocabularyVersion` is the active snapshot for either environment, or the previous snapshot while it is still inside `acceptUntil`. It rejects an unknown fingerprint and an expired previous one with 400. Cue validation uses the document the report names.
- [ ] Privacy: only words in the named, reviewed document cross the wire or are stored. Tests show that a word outside it is rejected.
- [ ] D1 migration 0007 adds a nullable `vocabulary_version`. Rows without it keep their exact signature, so bundled reports aggregate with existing rows.
- [ ] The docs describe the document, the fallback, versioning and the release-pair rule.

## 2. Technical plan

### 2.1 Vocabulary consumers (verified with grep on `origin/staging`)

The engine (`packages/adventure-artwork-engine/src/`) uses the helpers as follows:

| File                         | Helpers used                                                                                                                                                                                                                         |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `cues.ts`                    | Defines `ARTWORK_CUES`, facet sets, `CUE_SYNONYMS`, all `is*Cue` helpers, `normalizeArtworkCue(s)`, `isTransientArtworkCue`, `ARTWORK_VISUAL_FACETS`                                                                                 |
| `creature-cues.ts`           | Defines `CREATURE_VISUAL_FACETS`, the private `aliases`, `isCreature*`, `normalizeCreatureCue`                                                                                                                                       |
| `visual-cues.ts`             | `ARTWORK_CUES` (as a limit), `CUE_SYNONYMS`; builds `phrasePattern` **at module load** from the synonym keys                                                                                                                         |
| `person-visual-cues.ts`      | NPC facet helpers, `normalizeArtworkCue(s)`                                                                                                                                                                                          |
| `environment-visual-cues.ts` | `isSceneCue`, `isTransientArtworkCue`, `normalizeArtworkCue(s)`                                                                                                                                                                      |
| `matching.ts`                | NPC and time facet helpers; the rules hard-code `human`, `sunlit`/`moonlit`, `day`, `interior`/`exterior`, settlements and `SCENE_CONTEXT`                                                                                           |
| `monster-matching.ts`        | `isCreature*`                                                                                                                                                                                                                        |
| `catalogue.ts`               | `parseCatalogue` validates asset tags against the vocabulary                                                                                                                                                                         |
| Other engine files           | `artwork-outcomes.ts`, `creature-projection.ts`, `curation-identity.ts`, `curation-proposals.ts`, `curation-evidence.ts`, `demand-telemetry.ts`, `demand-replay.ts`, `generator-demand.ts`, `library.ts`, `entity-classification.ts` |

Outside the engine:

- **Web**
  - `apps/web/src/lib/services/adventure/artwork/`: `artwork-cue-summary.ts` indexes `CUE_SYNONYMS` directly. `artwork-resolver.ts`, `npc-portrait-selection.ts`, `turn-environment-artwork.ts`, `environment-artwork.ts` and `artwork-cue-assessment.ts` call the helpers.
  - `apps/web/src/lib/services/label-visual-classification.ts` and `apps/web/src/lib/services/admin/artwork-curation.ts` call the helpers.
  - `readyArtworkCatalogue` is called in `components/admin/ArtworkCuration.svelte`, `components/admin/ArtworkDemandPriority.svelte`, `components/oracle/adventure/adventure-focus-artwork.svelte.ts` and `components/seo/generator-artwork-report.ts`.
- **Adventure engine:** `packages/adventure-engine/src/place-visual-cues.ts` calls the helpers. `place-schemas.ts`, `state-schemas.ts` and `prompt.ts` use only the length constants.
- **Worker:** `apps/workers/oracle-proxy/src/artwork-demand.ts` (`publicDemandCues`, `classifiedPublicCues`), `artwork-demand-query.ts` (`publicDemandCues`) and `artwork-demand-v4.ts` (`ARTWORK_MATCHER_VERSION`, `validateDemandCatalogue`).
- **Scripts:** `scripts/artwork-catalogue-coverage.ts` uses `ARTWORK_CUES` and the NPC helpers. `scripts/artwork-backlog.ts` reaches the vocabulary through the resolver and replay. `scripts/artwork-demand-files.ts` calls `readyArtworkCatalogue`.

`ARTWORK_VISUAL_FACETS` has no consumer outside `cues.ts`. #5882's NPC prompt should read facets from the active vocabulary.

### 2.2 Document schema (`src/vocabulary/schema.ts`)

```ts
export const ARTWORK_VOCABULARY_FACETS = [
  "setting",
  "ancestry",
  "specific-role",
  "generic-role",
  "gender",
  "age",
  "scene",
  "mood",
  "lighting",
  "weather",
  "daypart",
  "season",
  "creature-species",
  "creature-family",
  "creature-size",
  "creature-form",
] as const;

const word = z
  .string()
  .regex(/^[a-z]+(?:-[a-z]+)*$/)
  .min(2)
  .max(32);
const synonym = z
  .string()
  .regex(/^[a-z]+(?:[ -][a-z]+)*$/)
  .min(2)
  .max(40);
const entry = z.strictObject({
  word,
  facets: z.array(z.enum(ARTWORK_VOCABULARY_FACETS)).min(1).max(3),
  synonyms: z.array(synonym).max(24),
});
export const ArtworkVocabularyDocumentSchema = z.strictObject({
  kind: z.literal("codex-cryptica.artwork-vocabulary"),
  schemaVersion: z.literal(1),
  label: z.string().trim().min(1).max(64), // for people, e.g. "bundled-m10"
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  entries: z.array(entry).min(1).max(1000),
});
```

The issue describes `{ word, facet, synonyms }` with one `facet` and one `creature` group. The code differs in two ways:

- `snow` is in both `SETTING_CUES` and `WEATHER_CUES`.
- Creature matching distinguishes species, family, size and form (`monster-matching.ts`).

So `facets` is an array and the creature group is split into four. The other facets map to the code as follows:

- `ancestry`: `NPC_ANCESTRY_CUES`
- `specific-role`: person cues minus ancestry minus generic roles
- `generic-role`: `NPC_GENERIC_ROLE_CUES`
- `gender` and `age`: the NPC gender and age sets
- the rest: the set of the same name

The derived predicates are:

- person = ancestry ∪ specific-role ∪ generic-role
- time = daypart ∪ weather ∪ season ∪ lighting (this equals today's `TIME_CUES`)
- demographic = gender ∪ age
- artwork cue = any non-creature facet
- creature anchor = species ∪ family

`getArtworkVocabularyJsonSchema()` calls `z.toJSONSchema` (zod 4, already a dependency) and is checked in at `packages/adventure-artwork-engine/schemas/artwork-vocabulary-v1.schema.json`. A test asserts that the file equals the generated output. This follows the `adventure-engine/src/adventure-json/json-schema.ts` precedent and adds no dependency.

**Semantic validation** (`validateArtworkVocabulary(doc, { baseline? })` returns a list of issues):

1. Words are unique. Every synonym is unique across all entries, and no synonym equals a word. The current data satisfies this; the probe script found no overlap.
2. A creature facet never appears with a non-creature facet, and an entry has at most one creature facet.
3. The NPC identity facets (ancestry, specific-role, generic-role, gender, age) are mutually exclusive.
4. Words that matcher rules reference are present with the required facet:
   - `human`: ancestry
   - `interior`, `exterior`, `urban`, `rural`, `wilderness`, `village`, `town`, `city`: setting
   - `sunlit`, `moonlit`: lighting
   - `day`: daypart
   - `creature`: creature-family

   These come from `matching.ts`, `visual-cues.ts` and `demand-telemetry.ts` (`hasPublicAnchor`). The list is exported as `RULE_REQUIRED_WORDS`.

5. When a baseline is given (always the bundled document for remote documents in 01/03), the document must be a superset of it:
   - every baseline entry is present with identical facets;
   - every baseline synonym maps to the same word;
   - the document may add words and synonyms.

   This guarantees that the bundled seed still parses through `parseCatalogue` and that historical rows stay valid. #5884 relaxes the rule to "superset of the words used by the active catalogue and retained by retirement".

### 2.3 Fingerprint (`src/vocabulary/fingerprint.ts`)

The fingerprint is the SHA-256 of a canonical JSON serialisation of `{ kind, schemaVersion, entries }`, computed with Web Crypto exactly as `readyArtworkCatalogue` does. Object keys are sorted. Array order is preserved, because entry order defines `ARTWORK_CUES` order and prompt facet order. `label` and `fingerprint` are excluded.

- `computeArtworkVocabularyFingerprint(doc)` is async.
- `parseArtworkVocabulary(raw, { baseline })` runs the schema, the rules and a fingerprint recompute. It returns `{ ok: true, document } | { ok: false, issues }` and never throws.
- The bundled document stores its fingerprint as a constant. A test pins `BUNDLED_ARTWORK_VOCABULARY_FINGERPRINT` next to `ARTWORK_MATCHER_VERSION`, so editing the bundled document without a matcher bump fails the build.

**Rule:** absent `vocabularyVersion` means "the bundled document of that `matcherVersion`".

### 2.4 Active vocabulary in the engine (minimal churn)

This spec uses a module-level active instance rather than passing a vocabulary through every function. The helpers sit deep inside synchronous pure call chains (`matchArtworkWithEvidence` → `querySets` → `partitionVisualCues` → `normalizeArtworkCues` → `isArtworkCue`, and `parseCatalogue` → `validateAssetCues`). Threading a parameter through roughly 25 engine files and 10 app files would touch nearly every signature without making any of them more correct.

- `src/vocabulary/compile.ts`: `compileArtworkVocabulary(doc): ArtworkVocabulary`. It is pure and synchronous, and builds:
  - one `Set` per facet plus the derived sets;
  - the artwork synonym map and the creature alias map;
  - the ordered artwork word list (today's `ARTWORK_CUES`);
  - `phrasePattern`;
  - `promptFacets` (the `ARTWORK_VISUAL_FACETS` shape) and `creatureFacets` (the `CREATURE_VISUAL_FACETS` shape).

  The result is frozen and carries `fingerprint`, `label` and `bundled: boolean`.

- `src/vocabulary/active.ts`:
  - `getActiveArtworkVocabulary()`;
  - `setActiveArtworkVocabulary(v)`;
  - `resetActiveArtworkVocabulary()`, for tests;
  - `withArtworkVocabulary(v, fn)`: sets the vocabulary, runs a synchronous `fn` and restores the previous one in `finally`. It throws if `fn` returns a thenable, which makes concurrent Worker requests safe in a single-threaded isolate.

  The bundled vocabulary is compiled lazily on first use.

- `src/vocabulary/bundled.ts`: a data-only module holding the generated bundled document. It is exempt from the size trigger under Constitution XIV.4.
- `cues.ts` and `creature-cues.ts` keep every export name and signature:
  - Each `is*Cue` and `isCreature*` function becomes a one-line delegation such as `getActiveArtworkVocabulary().sets.setting.has(cue)`.
  - `normalizeArtworkCue` and `normalizeCreatureCue` read the active synonym maps.
  - `ARTWORK_CUES`, `CUE_SYNONYMS`, `ARTWORK_VISUAL_FACETS` and `CREATURE_VISUAL_FACETS` stay as **bundled** constants, derived from `bundled.ts`, with a `@deprecated` note pointing to `getActiveArtworkVocabulary()`.
  - No consumer relies on their literal types (checked).
- Module-load state that must become lazy:
  - `visual-cues.ts`: `phrasePattern` and the `ARTWORK_CUES.length` limit, which become `vocabulary.phrasePattern` and `vocabulary.words.length`.
  - `creature-cues.ts`: the alias map and the sets.
  - `cues.ts`: the `allowed` set and the facet sets.
- `apps/web/.../artwork-cue-summary.ts`: replace `CUE_SYNONYMS[normalized] ?? normalized` with a new `resolveArtworkSynonym(normalized)` exported from `cues.ts`. This is the only app file that changes for the migration.
- New package export: `"./vocabulary": "./src/vocabulary/index.ts"`. The engine stays framework-free with no new dependency.

### 2.5 Browser loading (`apps/web/src/lib/services/adventure/artwork/artwork-vocabulary-loader.ts`)

`ArtworkVocabularyLoader` takes its dependencies through the constructor (Constitution VIII):

- `fetchFn`;
- `storage: StorageLike | null`;
- `url()`, which defaults to `resolveOracleProxyUrl`;
- `envName()`, which uses the same `staging | prod` rule as `feature-flags.svelte.ts`;
- `timeoutMs`, default 1500;
- `parse`, the engine's `parseArtworkVocabulary`.

`resolve(): Promise<ResolvedVocabulary>` is memoised per page load and **never rejects**. It resolves to `{ source: "remote" | "cached" | "bundled", vocabulary }`.

1. A valid cached snapshot in `localStorage` under `codex-artwork-vocabulary:<env>` passes the schema, the rules, the superset check and a fingerprint recompute. If so, the loader activates it immediately, without waiting on the network.
2. Otherwise the loader fetches `GET {proxy}/api/artwork-vocabulary?env=<env>` with `credentials: "omit"`, `referrerPolicy: "no-referrer"` and an `AbortSignal.timeout(timeoutMs)`.
   - On a valid response it activates the snapshot and caches it.
   - On 404 (nothing published) it activates bundled and clears the cache.
   - On a network error, timeout, 5xx or any validation failure it activates bundled and keeps any old cache untouched.
3. After a cache hit, a background refresh only updates the cache for the **next** load. The vocabulary is never swapped mid-session, so matching, readiness and reports stay consistent within a page load.

`setActiveArtworkVocabulary` is called exactly once, before any catalogue parse.

`default-artwork-catalogue.ts` awaits `artworkVocabularyLoader.resolve()` before importing and returning the seed. Both artwork paths, Adventure focus artwork and the public generator reporter, already go through it.

The loader sits behind the existing lazy catalogue import. Run `bun scripts/check-entry-graph.mjs` to confirm it is not on `/`, and add it to `ENTRY_GRAPH_DENYLIST`.

Non-artwork code that runs before activation, such as `adventure-engine/place-visual-cues.ts` during turns, uses the bundled vocabulary. Remote documents are supersets, so this can only miss a new word; it never conflicts.

Readiness: the ready branch of `ArtworkCatalogueReadiness` gains `vocabularyVersion?: string`. `readyArtworkCatalogue` fills it from the active vocabulary, leaving it `undefined` when the vocabulary is bundled. An optional override parameter serves the Worker and tests.

`demand-payload.ts` `buildPayload` (used by the Adventure reporter and by `generator-demand.ts`) spreads `vocabularyVersion` only when it is defined. Bundled payloads are therefore byte-identical to today's.

### 2.6 Serving: Worker endpoint backed by R2

**Recommendation:** a Worker endpoint reading R2 through the existing `BUCKET` binding, not a static R2 JSON on `assets.codexcryptica.com`.

- The Worker must load and validate the same documents to admit reports, so one code path serves both purposes. Clients never see a document the Worker would reject.
- `admin-artwork.ts` already keeps review records in this bucket (`REVIEWS_KEY`). #5884 adds D1 drafts and a publish action in the same Admin access-controlled module, which writes a snapshot and moves the pointer. Static R2 would need a second write path, plus CORS and CDN invalidation of a mutable pointer.
- Per-environment pointers fit the existing `flags:staging` / `flags:prod` model in `feature-flags.ts`, so a snapshot can be published to staging first.

Layout (immutable snapshots, mutable pointers):

- `artwork-vocabulary/snapshots/<fingerprint>.json`
- `artwork-vocabulary/active-staging.json` and `artwork-vocabulary/active-prod.json`, each shaped `{ fingerprint, previous?: { fingerprint, acceptUntil } }`, where `acceptUntil` is an ISO date (publish time + 7 days).

New `apps/workers/oracle-proxy/src/artwork-vocabulary.ts` provides:

- **`GET /api/artwork-vocabulary?env=prod|staging`**
  - Returns the validated active snapshot with `Cache-Control: public, max-age=300` and `ETag: "<fingerprint>"`.
  - Returns 404 `{ "bundled": true }` when there is no pointer, or when the snapshot is missing or invalid. That case is also logged.
  - CORS uses the existing helpers.
- **`loadVocabularyRegistry(env, now)`**
  - Returns `Map<fingerprint, ArtworkVocabulary>` holding the bundled document, each environment's active snapshot and each previous snapshot while `now < acceptUntil`.
  - The map is memoised per isolate for 60 seconds.
  - A failure for any single entry only omits that entry. Bundled is always present, and the function never throws.

### 2.7 Protocol changes and version acceptance

**Task 1: release pair grace window (independent of the vocabulary).**

- New `packages/adventure-artwork-engine/src/demand-versions.ts`. It is a new module because `demand-telemetry.ts` is at 489 lines (Constitution XIV.2).
  - `RELEASED_DEMAND_VERSIONS`: a list of at most 3 entries `{ matcherVersion, catalogueVersion }`, recorded from production.
  - `acceptedDemandVersions(current, released)` returns a set of `"<m>:<c>"` keys.
  - `isAcceptedDemandVersion(accepted, payload)`.
  - A test checks that entries are well formed (safe integer, 64-hex, no duplicates, `matcherVersion <= ARTWORK_MATCHER_VERSION`).
  - The entries are pairs, not independent sets, so combinations that never shipped are refused.
- `artwork-demand-v4.ts`:
  - The memoised `fingerprint` becomes the memoised accepted set: the current fingerprint from `validateDemandCatalogue(seedArtwork)` plus the released pairs.
  - The `parse` check `base.matcherVersion !== ARTWORK_MATCHER_VERSION` and the later `payload.catalogueVersion !== version` are replaced by one `isAcceptedDemandVersion` check.
  - Asset and claim validation still use the current catalogue (`publicAssets`) and the current matcher. A released-pair report whose claim the current code cannot confirm, for example an asset withdrawn since, is still rejected. That loss is small and visible.
  - Rows keep their own `matcher_version` and `catalogue_version`, so replay keeps them apart.
  - The legacy v2 and v3 paths are unchanged; they never compared against the current version.
- `scripts/artwork-demand-versions.ts` (run with `bun`):
  - `--ref <git-ref> [--write | --check]` extracts that ref's `packages/adventure-artwork-engine` with `git archive` into a gitignored temp directory under the repo root, so module resolution finds the root `node_modules`.
  - It imports that copy's `ARTWORK_MATCHER_VERSION` and `validateDemandCatalogue(seedArtwork)`.
  - `--write` records the pair in `RELEASED_DEMAND_VERSIONS`, keeping the newest three. `--check` exits non-zero with the exact `--write` command if the pair is missing.
- `deploy-worker.yml`: for non-main refs, a new step runs `git fetch --depth=1 origin main` and then `bun scripts/artwork-demand-versions.ts --check --ref origin/main` before `wrangler deploy`. Main-ref deploys skip it, because main is then equal to staging (see the existing guard).

How this removes the deploy-ordering problem:

- **Today:** the Worker is always at staging's engine (main-ref deploys skip themselves when staging differs), and it accepts only staging's pair. Production clients fail from the staging Worker deploy until promotion.
- **With Task 1:** the Worker accepts staging's pair as current and production's pair from `RELEASED_DEMAND_VERSIONS`, and the deploy gate guarantees that production's pair is present. Neither environment's reports depend on which deploy ran last, and promotion needs no coordination. After promotion the current pair equals production's. The stale released entry is harmless and still covers open production tabs until the next `--write`.
- The list is committed, not injected at deploy time, so a local deploy through the `deploy-worker` skill behaves exactly like CI. This matches the workflow's "every deploy is identical" rule.

**Vocabulary field (after the document lands).**

- `ClassifiedArtworkDemand` and `OriginDemand` gain an optional `vocabularyVersion?: string` (64-hex). It is absent for bundled.
- v4 `parse` destructures `vocabularyVersion` before `parseBase`, in the same way as `origin`, so the strict key list in `artwork-demand.ts` is untouched.
- `postOriginDemand` loads the registry after admission and resolves the vocabulary: the bundled one if the field is absent, `registry.get(v)` otherwise. An unknown fingerprint returns 400 `{ "error": "Unknown artwork vocabulary" }`. It then runs `withArtworkVocabulary(vocabulary, () => parse(body, parseBase))`; parsing and validation are synchronous.
- `artwork-demand-query.ts` GET cue filters validate against the union of the registry, so filtering by a remote word works.
- D1 migration `apps/workers/oracle-proxy/migrations/0007_artwork_demand_vocabulary.sql`: `ALTER TABLE artwork_cue_demand_v4 ADD COLUMN vocabulary_version TEXT;`.
- `persist` binds the column. The signature input stays `["artwork-demand/v4", ...values]` when the field is absent and only appends `vocabularyVersion` when present, so existing aggregates do not split.
- `artwork-demand-origin-query.ts` selects `vocabulary_version`, and `NULL` from the legacy table. The Admin export carries `vocabularyVersion`.
- Ordering is safe by construction. Clients send the field only when a remote snapshot is active, and a snapshot can only be published after the Worker that understands it is deployed.

**Replay and priority.**

- `demand-replay.ts` `historicalSchema` gains `vocabularyVersion: digest.nullish().default(null)`. `validHistoricalCues` runs under the row's vocabulary from an optional `vocabularies: ReadonlyMap<string, ArtworkVocabulary>` option (bundled by default).
- Rows naming an unknown vocabulary stay countable but are bucketed as an excluded diagnostic, `unknown-vocabulary`, and are never silently dropped.
- Re-evaluation against the current catalogue uses the caller's active vocabulary.
- `demand-priority-rows.ts` passes the option through. `scripts/artwork-backlog.ts` gains `--vocabulary <file>` (repeatable), with every file validated by `parseArtworkVocabulary`.

### 2.8 Failure, edge and cancellation paths

- **Expected path:** a valid snapshot is published for staging. The next staging load fetches it, validates it, caches it and activates it before the catalogue parse. Reports carry `vocabularyVersion`, and the Worker accepts them and stores the column.
- **Errors:** an invalid, oversized or non-superset snapshot, a fingerprint mismatch, a timeout, offline, 5xx or a corrupt cache all lead to bundled, and nothing is thrown into artwork, generation or Adventure Mode. A Worker R2 failure omits that registry entry, so reports naming it get 400 and the client drops them, exactly as for any invalid report today.
- **Edges:**
  - Pointer changes between page loads: the client keeps its snapshot for the session. The previous snapshot stays accepted until `acceptUntil`; after that, stale-tab reports are rejected.
  - Hotfix to `main` that changes the seed: the `--check` gate catches it on the next staging deploy.
  - Tests: `resetActiveArtworkVocabulary()` in `afterEach` keeps them isolated.

## 3. Tasks (TDD first; each lands with its tests)

- [x] **Task 1: release pair grace window (ships alone, first PR).**
  - Tests: extend `apps/workers/oracle-proxy/src/artwork-demand.test.ts` ("origin demand v4": current pair 200, released pair 200, unknown matcher 400, unknown catalogue 400) and add `packages/adventure-artwork-engine/tests/demand-versions.test.ts`.
  - Code: new `src/demand-versions.ts`, re-exported from `demand-telemetry.ts`; edit `apps/workers/oracle-proxy/src/artwork-demand-v4.ts`; new `scripts/artwork-demand-versions.ts` with `scripts/artwork-demand-versions.test.ts` (pair from a fixture directory, `--check` failure message); edit `.github/workflows/deploy-worker.yml`; update the release-pair section of `docs/adventure-artwork-demand.md`, replacing the "deploy the Worker before the client" paragraph.
  - Record production's current pair with `--write --ref origin/main`.
- [x] **Task 2: freeze the baseline.**
  - Add `packages/adventure-artwork-engine/tests/vocabulary-baseline.test.ts` and the fixture `tests/fixtures/vocabulary-baseline.json`, generated from the **unmodified** code by a one-off generator kept in the test file behind `UPDATE_VOCABULARY_BASELINE=1`.
  - Commit before any refactor.
- [x] **Task 3: schema, fingerprint, validation and compile.**
  - Add `src/vocabulary/{schema,fingerprint,validate,compile,index}.ts`, `schemas/artwork-vocabulary-v1.schema.json` and the package export.
  - Tests in `tests/vocabulary.test.ts` cover:
    - a valid document;
    - each semantic rule failing on its own (duplicate word, synonym collision, mixed creature facets, missing rule word, non-superset);
    - a fingerprint mismatch and fingerprint stability across key order;
    - JSON Schema parity.
- [x] **Task 4: bundled document and active vocabulary.**
  - Generate `src/vocabulary/bundled.ts` from today's constants with a one-off script; do not commit the script.
  - Add `src/vocabulary/active.ts`. Refactor `cues.ts`, `creature-cues.ts` and `visual-cues.ts` to delegate, and change `apps/web/.../artwork-cue-summary.ts` to `resolveArtworkSynonym`.
  - Gates: the baseline test, all engine tests, `scripts/artwork-backlog.test.ts` and `matching-benchmark.test.ts` pass unchanged.
  - Add the pinned bundled fingerprint test and `withArtworkVocabulary` tests (restores on throw, rejects async callbacks).
  - Add the remote-word test: injected document plus injected test assets, matching versus bundled not matching.
- [x] **Task 5: Worker endpoint and registry.**
  - Add `apps/workers/oracle-proxy/src/artwork-vocabulary.ts` and its test (fake `BUCKET`).
  - Endpoint cases: 200 valid, 404 none, 404 invalid snapshot, CORS headers.
  - Registry cases: previous snapshot inside and outside `acceptUntil`, R2 throwing, 60-second memoisation.
  - Route it in `src/index.ts`.
- [x] **Task 6: protocol field.**
  - Add migration `0007_artwork_demand_vocabulary.sql` and edit `artwork-demand-v4.ts`, `artwork-demand-origin-query.ts` and `artwork-demand-query.ts`.
  - Engine: `demand-payload.ts`, `demand-origin.ts` types, the readiness field in `demand-telemetry.ts` (if that file crosses 500 lines, move `readyArtworkCatalogue`, `publicArtworkIds` and `validateDemandCatalogue` into `src/demand-catalogue.ts` and re-export them), `demand-replay.ts` and `demand-priority-rows.ts`.
  - Tests:
    - a known remote fingerprint gives 200 and the row stores the column;
    - an unknown fingerprint gives 400;
    - an expired previous snapshot gives 400;
    - a remote word under a bundled report (no field) gives 400, which is the privacy check;
    - a bundled report's signature is unchanged, using a fixture from the current test;
    - replay with an unknown vocabulary gives the `unknown-vocabulary` diagnostic.
- [x] **Task 7: browser loader.**
  - Add `apps/web/src/lib/services/adventure/artwork/artwork-vocabulary-loader.ts` and its test (vitest, injected fetch and storage).
  - Cases:
    - remote valid;
    - cached valid (no network wait, background refresh does not swap the active vocabulary);
    - invalid document, unreachable endpoint (rejecting fetch and timeout), 404, corrupt cache;
    - each failure resolves to bundled and never rejects.
  - Wire it into `default-artwork-catalogue.ts`, update `generator-artwork-report.ts` and `artwork-demand-reporter.ts` tests for `vocabularyVersion` passthrough, and update the entry-graph denylist.
- [x] **Task 8: CLI and docs.**
  - Add `--vocabulary` to `scripts/artwork-backlog.ts` with tests in `scripts/artwork-backlog.test.ts`.
  - Docs: the document, fallback and versioning sections in `docs/adventure-artwork-demand.md` and the CLI option in `docs/adventure-artwork-backlog.md`.
  - No changelog entry; there is no user-facing change.
- [x] **Task 9: local review.** Run `codex-review` on `git diff origin/staging...HEAD`, fix the findings, then `bun scripts/codex-review-stamp.mjs`.

## 4. Verification gate

```bash
bun run test:changed
bun run lint:changed
bun scripts/affected-workspaces.mjs --base origin/staging
(cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error)  # web is affected
(cd apps/web && bun scripts/check-entry-graph.mjs)                                # after a build
bun run fallow:audit
bun scripts/codex-review-stamp.mjs
```

## 5. Manual staging validation

1. **Task 1:**
   1. After the staging Worker deploy, confirm that the `--check` step passed in the run log.
   2. Post a v4 report with production's pair from `https://codexcryptica.com` and one with staging's pair from staging. Use synthetic payloads modelled on the test fixtures. Both should return `{"ok":true,"protocolVersion":4}`.
   3. Post one with `matcherVersion: 1` and confirm 400.
2. **No snapshot published:** `GET /api/artwork-vocabulary?env=staging` returns 404. Staging artwork behaves exactly as before, and reports carry no `vocabularyVersion`.
3. **Publish a snapshot by hand:**
   1. Build a document from bundled plus one word, for example `kobold` (ancestry) with synonym `kobolds`. Compute its fingerprint with the engine and validate it with `parseArtworkVocabulary`.
   2. Upload `snapshots/<fp>.json`, then `active-staging.json`, with `env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN bunx wrangler r2 object put --remote ...`.
   3. Within 5 minutes the endpoint serves it.
4. **Exercise the snapshot on staging:**
   1. Reload staging and open Adventure Mode with an NPC described as a kobold.
   2. Confirm the portrait is a silhouette: the new ancestry blocks an untagged human portrait, per #5881.
   3. Confirm the demand row has `knownCues` containing `kobold` and a `vocabularyVersion` equal to `<fp>`, via `GET /api/artwork-demand/v4` or the Admin export.
   4. Production, which has no pointer, keeps reporting without the field.
5. **Fallback:** overwrite the staging pointer with a fingerprint whose snapshot is missing. The endpoint returns 404, a fresh staging load (clear `codex-artwork-vocabulary:staging`) uses bundled, and nothing errors.
6. **Clean up:** delete both staging pointer objects.

## 6. Risks

- **Global mutable state:** the active vocabulary is process-global. This is mitigated by activating once per page load in the browser, by the synchronous-only `withArtworkVocabulary` in the Worker and in replay, and by `resetActiveArtworkVocabulary` in test teardown. A future async call inside a scope would be a bug; the thenable guard makes it fail loudly.
- **Hidden behaviour drift in the refactor:** module-load regex and set construction move to lazy compile. This is mitigated by the frozen baseline fixture and the unchanged corpus test and benchmark.
- **Released-pair claims judged by newer code:** a few reports may still be rejected; they are counted in Worker logs only. This is acceptable, because the alternative is keeping two matchers and catalogues in the Worker.
- **Forgotten `--write`:** this is now a failed staging deploy with the fix command, not silent data loss.
- **Remote words cannot match production assets until #5884:** the seed can only use bundled words, which is intentional. In 01/03 remote words feed demand (catalogue-gap rows), which is still useful.

## 7. Decisions (owner)

All seven questions are decided as follows.

1. **Facet model: decided.** `facets` is an array per entry, with the creature group split into four (`creature-species`, `creature-family`, `creature-size`, `creature-form`).
2. **Release pair source: decided.** A committed `RELEASED_DEMAND_VERSIONS` list. The release-pair check in `deploy-worker.yml` fails the deploy and prints the fix command.
3. **Stale production tabs: decided.** Keep up to 3 released pairs. No time-based expiry.
4. **Previous-snapshot grace: decided.** 7 days (`acceptUntil`).
5. **Pointers: decided.** Separate `active-staging` and `active-prod` pointers.
6. **Remote documents: decided.** In this issue they can only add words (superset rule).
7. **Matcher bump rule: decided.** Any edit to the bundled document requires an `ARTWORK_MATCHER_VERSION` bump, enforced by the pinned fingerprint test.

**Migration number: decided.** #5885 adds migration `0006_*`, so this issue's D1 migration is `0007_artwork_demand_vocabulary.sql`.

**Delivery.** Two PRs: PR A is Task 1 alone (the release-pair grace window, its check script and the deploy gate); PR B is everything else, on top of PR A.

**Finding while recording the pair (PR A).** `origin/main` (production, deployed 2026-12-11) has `ARTWORK_MATCHER_VERSION = 8` and no v4 endpoint or v4 client at all, so production currently sends only v2/v3 reports, which are never compared against the Worker's version. The recorded released pair is therefore production's real pair, `8:3a6d1c9b...`, and the gate protects the first production promotion that ships the v4 client. `validateDemandCatalogue` does not exist at `origin/main`, so the script computes the same fingerprint as `readyArtworkCatalogue(parseCatalogue(seedArtwork))`.

## 8. Implementation notes (deviations)

- **Delivery.** Task 1 shipped first as its own PR; everything else is a second PR that stacks on it.
- **Released pair.** Production (`origin/main`) is at matcher 8 and has no v4 endpoint or client yet, so the recorded pair is production's real pair; see the finding in section 7.
- **`validateDemandCatalogue` and `readyArtworkCatalogue` moved** into `src/demand-catalogue.ts` (re-exported from `demand-telemetry.ts`), because `demand-telemetry.ts` was at the size limit. They take an optional vocabulary version override.
- **GET cue filters.** The anonymous query has no cue filter parameter, so there was nothing to validate against a union of vocabularies. Instead each row's cues are read under the vocabulary the row names (bundled when it names none or an unknown one), which is what makes remote words visible in the export.
- **Rows under an unknown vocabulary.** In the priority ranking they appear under the `unknown-vocabulary` diagnostic (present only when non-zero, so existing output is unchanged). In the proposal backlog they are counted in `rejectedRows`.
- **`--vocabulary` tests** live in `scripts/artwork-backlog-vocabulary.test.ts`, so `scripts/artwork-backlog.test.ts` stays unchanged.
- **Baseline fixture** was generated from the pre-refactor code (the first commit of the PR). The probe list is sorted so the fixture does not depend on object key order.
