# Admin-editable artwork vocabulary and catalogue tags, published as versioned snapshots

Implements [#5884](https://github.com/eserlan/Codex-Cryptica/issues/5884) (Artwork Vocabulary 02/03), part of epic [#5886](https://github.com/eserlan/Codex-Cryptica/issues/5886). It builds on #5883 (PR #5890: vocabulary document, loader, endpoint, `vocabularyVersion`, migration 0007) and takes over one acceptance criterion from #5885 (PR #5889): adding a candidate word to the vocabulary in one flow.

**Merge dependencies**

- Everything here depends on **PR #5890** being merged. This spec cites its code as it stands on `feat/5883-vocabulary-document`.
- The candidate one-step add (Task 3.6) and the decision write in Task 2.3 depend on **PR #5889** (migration 0006, `admin-artwork-candidates.ts`, `ArtworkCandidateWords.svelte`, `artwork-candidates.ts`).
- Migration numbers: 0006 (#5885), 0007 (#5883), **0008 (this issue)**.

## 1. Specification

### Problem

#5883 turned the cue vocabulary into a versioned document, but only by hand. A snapshot is uploaded with `wrangler r2 object put`, and it can only add words (the superset rule in `packages/adventure-artwork-engine/src/vocabulary/validate.ts`, `supersetIssues`). A new word is also useless until images carry it, and the tags still live in `packages/adventure-artwork-engine/src/catalogue/seed.ts` (138 assets, 219 KB as JSON). So every useful vocabulary change still needs a PR and two deploys. Reviewers need to add, rename and retire words, retag existing assets, see what that does to matching, and publish or roll back from Admin.

### Boundaries

**In scope**

1. **A `feature` facet** for NPC visual features such as "scarred", with an optional `featureCues` tag field on NPC assets and a soft matching bonus. The issue's acceptance criterion needs it ("facet: visual feature") and #5883's facet list has no such facet. Matcher rules are code, so this is the one matcher change here (`ARTWORK_MATCHER_VERSION` 10 → 11).
2. **One release document** holding the vocabulary _and_ the asset tag overrides. It is version 2 of the #5883 document, so `vocabularyVersion` (its fingerprint) names both. It also lists retired words.
3. **Retire and rename** for words, replacing #5883's add-only rule with a release rule that keeps historical rows readable.
4. **D1 draft storage** (migration 0008): word edits, tag overrides, releases, publish events and a per-change history with who and when.
5. **Worker Admin endpoints**: read the draft, edit words, edit tags, publish to staging, promote to production, roll back. All use the existing admin token, bounded bodies and audit log.
6. **Worker consumers**: the public endpoint and registry accept v2 documents, demand claims are validated against the release's effective tags, and replay can load any historical snapshot that a row names.
7. **Client loading**: the browser applies the release's tag overrides to the bundled seed and falls back to the bundled pair (vocabulary and seed) when anything fails.
8. **Admin UI**: a vocabulary editor, tag editing, an impact preview built on `replayArtworkDemand` plus test subjects, publish, promote and rollback, and a real one-step "Add to vocabulary" from the candidate list.
9. Docs: `docs/adventure-artwork-demand.md`, `docs/ADVENTURE_ARTWORK_CATALOG.md` and the help page `apps/web/src/lib/content/help/admin-artwork-curation.md`.

**Out of scope**

- Adding _new_ assets from Admin. New images still go through ArtworkStudio's `seed.ts` snippet. Only the tag fields of existing assets become data. Type, genres, alt text, variants, provenance and review stay in code.
- New facets from Admin. A facet is a matcher rule, so it stays a code change.
- Per-person identity or roles. "Reviewer" means a holder of the existing admin token (`admin-access.ts`); see decision 1 (section 8).
- A scheduled cleanup of old releases. Snapshots are never deleted.

### Acceptance criteria

- [ ] **Scarred, end to end:**
  - A reviewer adds `scarred` (facet `feature`, synonym `scar-faced`), tags two NPC portraits with it and publishes to staging.
  - After the next staging load, a public NPC generator result with `visualCues: ["scarred"]` picks one of those two portraits over an otherwise equal untagged portrait of the same role.
  - No code deploy is needed.
  - Covered by an engine test (two equal portraits, one tagged) and by manual staging validation.
- [ ] **Invalid edits are refused** at edit time (400 with an issue code) and again at publish:
  - a new word with two facets;
  - a synonym equal to a word, or owned by two words;
  - a tag that is not an active vocabulary word, or that sits in the wrong field;
  - retiring a rule word (`RULE_REQUIRED_WORDS`);
  - changing the facets of a bundled word;
  - a draft whose effective catalogue fails `parseCatalogue`.
- [ ] **Retire keeps history:**
  - Rows that name a snapshot containing a retired word are still parsed and replayed, from any age of snapshot, not only active and previous.
  - Rows with no `vocabularyVersion` replay under bundled as before.
  - Tests cover a row naming a snapshot that is now three releases old.
- [ ] **Rename keeps matching:**
  - The old word becomes a synonym of the new word.
  - Assets tagged with the old word (seed or override) are normalised to the new word.
  - Replay re-evaluation of old rows gives the same candidate as before the rename.
- [ ] **Releases:**
  - Snapshots are immutable and content-addressed (`artwork-vocabulary/snapshots/<fingerprint>.json`, written only if absent).
  - Each new content gets the next release number.
  - Rollback moves the environment pointer to an earlier release, or to bundled. The release it moved away from stays accepted for 7 days.
- [ ] **Production gate:** production can only be given a release that has been live on staging.
- [ ] **Fallback:**
  - The browser uses the bundled vocabulary and the bare seed when the release is missing, invalid, unreachable or times out.
  - It also falls back when the seed plus overrides does not parse under the release.
  - It never rejects, and never delays the catalogue by more than the #5883 timeout (1500 ms).
- [ ] **Audit:**
  - Every edit, publish and rollback writes a D1 change row with the reviewer name and time, plus an R2 audit entry.
  - No reviewer name appears in any public response or snapshot.
- [ ] **Candidate one-step add:**
  - "Add to vocabulary" on a candidate row (#5889) adds the word to the draft and marks the candidate `added` in one request.
  - The snippet and "Mark as added" are removed.
- [ ] **Matcher version:**
  - Publishing, retiring, renaming or retagging never needs an `ARTWORK_MATCHER_VERSION` bump.
  - `RELEASED_DEMAND_VERSIONS` and the deploy gate (`scripts/artwork-demand-versions.ts`) are unaffected. A test shows that `catalogueVersion` is the seed fingerprint whatever the overrides.

## 2. Technical plan

### 2.1 Current state (verified on `feat/5883-vocabulary-document`)

- **Vocabulary document:** `src/vocabulary/schema.ts`. It is strict, `schemaVersion: 1`, with entries `{ word, facets[1..3], synonyms[≤24] }` and at most 1000 entries. Word `^[a-z]+(?:-[a-z]+)*$` (2–32 characters), synonym 2–40 characters, label ≤ 64.
- **Fingerprint:** `fingerprint.ts` hashes `{ kind, schemaVersion, entries }`.
- **Validation:** `validate.ts` checks unique words and synonyms, creature facets that are not mixed, exclusive identity facets, `RULE_REQUIRED_WORDS`, and the superset rule against a baseline.
- **Worker:** `apps/workers/oracle-proxy/src/artwork-vocabulary.ts`.
  - `loadSnapshot` parses with `baseline: BUNDLED_ARTWORK_VOCABULARY` (line 68).
  - The pointer is `{ fingerprint, previous? }`.
  - `loadVocabularyRegistry` (line 90) holds bundled, the active and previous snapshot per environment, memoised for 60 s.
- **Replay registry:** `artwork-demand-query.ts:62` `registryForRows` loads the same registry. So after `acceptUntil` a row naming an older snapshot becomes `unknown-vocabulary`. That breaks "retire keeps history" and must change (Task 2.5).
- **Browser:** `artwork-vocabulary-loader.ts` parses with the same baseline (line 51), is cache-first, activates once and never rejects. `default-artwork-catalogue.ts` awaits it, then imports the seed.
- **Demand claims:** `artwork-demand-v4.ts:76` and `artwork-demand.ts:169` read the module-level `publicAssets` built from the seed (`artwork-demand-public.ts`). `validSuitableClaim` (`demand-telemetry.ts:334`) re-runs `matchArtworkWithEvidence` against the asset's cues. **So tag overrides change claim validity, and the Worker must validate under the release's tags.**
- **Catalogue fingerprint:** `catalogueVersion` is SHA-256 over the sorted asset JSON (`demand-catalogue.ts`, `readyArtworkCatalogue`). v4 admission compares the `(matcherVersion, catalogueVersion)` pair against current plus `RELEASED_DEMAND_VERSIONS` (`demand-versions.ts`).
- **Catalogue limits:** `parseCatalogue` (`catalogue.ts`): at most 256 KiB, at most 200 assets, at most 24 cues per asset, and every cue must pass `isArtworkCue` (or a creature cue for monsters).
- **Admin:** auth is one bearer token (`admin-access.ts`, `cloud-backup-auth.ts` `isAdmin`), answering 404 on a miss. The audit log is append-only R2 (`admin-audit.ts`) with actions in `packages/schema/src/admin-moderation.ts` and no actor field. `admin-artwork.ts` is 449 lines. `admin-routes.ts` `routeArtwork` already carries a Fallow complexity warning after #5889.
- **Matcher:** `matching.ts` is 489 lines. `scoreEvidence` (line 340) gives NPC primary cues 8, 64 or 256, demographics 12, setting and time 4, mood 2. `untaggedAncestryConflict` (line 110) treats a portrait with no ancestry tag as human (#5881).
- **Generator path:** `generator-artwork-subjects.ts:102` passes `visualCues` with the labels. `resolveLibraryArt` and the reporter reach the catalogue through `defaultArtworkCatalogue`.

### 2.2 The `feature` facet (one-time code change, PR A)

- `schema.ts`: add `"feature"` to `ARTWORK_VOCABULARY_FACETS`. `validate.ts`: `feature` cannot be combined with any other facet.
- `compile.ts`: a `facets.feature` set, `isNpcFeatureCue` in `cues.ts`, and `promptFacets.feature` so #5882's NPC prompt can list features.
- `catalogue.ts`: an optional `featureCues: z.array(cue).max(4)`, allowed only on `npc` assets, every entry `isNpcFeatureCue`, and counted in the 24-cue cap.
- `visual-cues.ts` `partitionVisualCues`: `TypedVisualCues` gains `featureCues`, filled only for `npc`. `person-visual-cues.ts` already passes non-identity cues through.
- `matching.ts`:
  - The query gets a `feature` set and the evidence gets `matchedFeature`.
  - The score adds **6 per matched feature**. That is below a demographic (12), so a feature never outranks identity, role, gender or age.
  - Features never count as missing, never conflict and never change coverage or outcome, so demand classification is unchanged.
  - Move the scoring helpers to `src/matching-score.ts` to keep `matching.ts` under 500 lines (Constitution XIV).
- `demand-telemetry.ts`: `ARTWORK_MATCHER_VERSION = 11`. Re-pin the bundled fingerprint test in `tests/vocabulary.test.ts` under the new version; the bundled document itself is unchanged.
- **Why a bump here and never again:** scoring changes only here. After this, adding a `feature` word is data.
- The seed has no `featureCues`, so its JSON, and therefore `catalogueVersion`, is unchanged and production's released pair stays valid.

### 2.3 Release document (schema version 2)

```ts
const tagOverride = z.strictObject({
  id: identifier.max(100),
  version: z.number().int().positive(),
  primaryCues: z.array(word).max(24),
  settingCues: z.array(word).max(24),
  moodCues: z.array(word).max(24),
  timeCues: z.array(word).max(24),
  demographicCues: z.array(word).max(8).optional(),
  featureCues: z.array(word).max(4).optional(),
  excludes: z.array(word).max(24),
});
export const ArtworkVocabularyDocumentV2Schema = z.strictObject({
  kind: z.literal(ARTWORK_VOCABULARY_KIND),
  schemaVersion: z.literal(2),
  label: z.string().trim().min(1).max(64), // "admin-r<release>"
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  entries: z.array(entry).min(1).max(1000),
  retired: z.array(word).max(1000), // deliberately removed words
  assetTags: z.array(tagOverride).max(200),
});
```

- `ArtworkVocabularyDocumentSchema` becomes a discriminated union on `schemaVersion` (1 | 2), so the bundled document and any v1 snapshot published by hand under #5883 still parse. The bundled document stays v1, and its fingerprint is unchanged.
- **Fingerprint:** v2 hashes `{ kind, schemaVersion, entries, retired, assetTags }` with the same canonical JSON. `assetTags` are sorted by `id` before hashing, so edit order cannot change the version.
- **Version pairing:** one fingerprint, one `vocabularyVersion`, names both words and tags. No new protocol field, no new endpoint and no new D1 column.
- **`catalogueVersion` keeps meaning "the bundled seed".** A production client applies the overrides to production's seed and the Worker to staging's. Hashing the _effective_ catalogue would give a value the shared Worker cannot predict for production. So the effective catalogue is identified by the pair `(catalogueVersion, vocabularyVersion)`, and `RELEASED_DEMAND_VERSIONS` and the deploy gate are untouched.
- **JSON Schema:** commit `schemas/artwork-vocabulary-v2.schema.json`, with a parity test as for v1.
- **Size limits:**
  - #5883's limits are kept: 1000 entries, 24 synonyms per entry, the length limits above, and the 8192-byte report body.
  - New: a serialised release document is at most **128 KiB**, checked at build and by every parser before the schema.
  - At most 200 overrides (the catalogue's asset limit) and at most 24 cues per asset.

**Applying overrides** (`src/vocabulary/tags.ts`, pure, synchronous):

`applyArtworkTagOverrides(seed, vocabulary)` returns new asset objects. The seed is never mutated. It runs in three steps:

1. An override replaces the seven tag fields of the seed asset with the same `id` **and** `version`. An override for a missing id or another version is skipped and reported as `stale-override`. A code-side retag should bump the asset `version`, so code wins over an old override.
2. Every remaining tag is normalised through the release: a synonym becomes its word (a renamed word follows its new name), and a word in `retired` is removed. This also covers assets added to `seed.ts` after the release was published.
3. The caller parses the result with `parseCatalogue` inside `withArtworkVocabulary(release, …)`. A failure means "this release does not fit this build", and the caller falls back to bundled.

`compileArtworkVocabulary` keeps `assetTags` (`Map<"id@version", override>`) and `retired` on the compiled object. `effectiveArtworkAssets(seed, vocabulary)` memoises per compiled vocabulary in a `WeakMap`.

**Release rule** (replaces `supersetIssues`, `validate.ts`). Against the bundled baseline, for every bundled word, exactly one of the following must hold:

1. It is present with identical facets. It may gain synonyms but keeps every bundled synonym, unless that synonym's word was renamed.
2. It is listed in `retired`, and it is not a `RULE_REQUIRED_WORDS` word.
3. It is a synonym of a present word with identical facets. This is a rename.

New words, and words only in remote documents, are unconstrained apart from the existing rules.

Retired words may not appear as words, synonyms or tags. For a v1 document with no `retired`, rule 3 is the only relaxation compared with #5883.

`parseArtworkVocabulary(raw, { baseline })` keeps its signature. Only the baseline check changes, so the Worker endpoint, the registry and the browser loader pick up the new rule without call-site changes.

**Readiness:** `readyArtworkCatalogue(assets, vocabularyVersion?, fingerprintAssets = assets)` gains a third parameter. Effective assets supply `publicAssets`; the seed supplies `catalogueVersion`. `ArtworkCatalogueService` gains `readiness()`, and its callers switch to it: `generator-artwork-report.ts:47`, `adventure-focus-artwork.svelte.ts:37` (`versionCatalogue`) and `ArtworkCuration.svelte:58`. A test asserts that the fingerprint equals the seed's with and without overrides.

### 2.4 Retire, rename and the grace window

- **Retire:**
  - The D1 word row gets `status = 'retired'`. It is never deleted.
  - The word leaves `entries`, joins `retired`, and its tags are dropped by normalisation.
  - Guards:
    - A rule word is refused.
    - An `ancestry` word still tagged on any effective asset is refused. Dropping it would turn those portraits into the human default (`untaggedAncestryConflict`, `matching.ts:110`), so the reviewer retags first.
    - Any other word still in use needs `confirmRemoveFrom: <count>` equal to the server's count, so the reviewer sees the blast radius.
  - Reinstate is the reverse.
- **Rename `old` → `new`:**
  - `new` takes `old`'s position, facets and synonyms, plus `old` itself as a synonym unless the reviewer unticks "keep old word as synonym". In that case `old` is treated as retired.
  - Tags follow through normalisation, so no override rows are written.
  - Renaming a rule word is refused. Renaming onto an existing word or synonym is refused.
- **Historical rows:**
  - A row stores the fingerprint it was produced under (`vocabulary_version`, #5883). Snapshots are immutable and never deleted.
  - Replay and the Admin export therefore load **every** snapshot that rows name, not only the active ones (Task 2.5), and validate each with the schema, the rules and the fingerprint but **without** the baseline, because an old snapshot can predate today's bundled words.
  - Rows with `NULL` replay under the bundled document of their matcher, as today.
  - Re-evaluation against the current catalogue runs under the caller's active release:
    - a renamed cue normalises to its new word, so the outcome is unchanged;
    - a retired cue is no longer understood and drops out of the query.

    `demand-replay.ts` reports the second case as a new non-scoring diagnostic, `retired-cue`, and never drops the row silently.
- **Grace window (7 days, as in #5883):**
  - Reports produced under a release that has since been replaced keep validating under that release (its words, retired or not, and its own tags) until `acceptUntil`. After that they get 400, as in #5883.
  - #5883's pointer has one `previous`, so a second publish within a week would cut off the first. The pointer therefore gains `recent: [{ fingerprint, acceptUntil }]` (newest first, at most 5, expired entries pruned on write).
  - `previous` is still written as `recent[0]`, so #5883 readers keep working.
  - The registry reads `recent` when present.
  - Rollback adds the release it moves away from to `recent`, exactly like a publish.
- **Matcher version:**
  - Publishing never needs a bump:
    - Rules are facet-driven.
    - Rule words cannot be retired, renamed or refaceted.
    - Bundled words keep their facets.
    - Rows are kept apart by `vocabularyVersion`.
    - `catalogueVersion` and the released pair do not change.
  - The bump rule from #5883 (any edit to the _bundled_ document needs a bump) is unchanged; Admin never edits the bundled document.

### 2.5 D1 schema (`apps/workers/oracle-proxy/migrations/0008_artwork_vocabulary_admin.sql`)

The draft is stored as **deltas against the Worker's bundled document**. Untouched bundled words always come from code, so a code deploy that adds words reaches the draft without a sync step.

```sql
-- Words an operator touched: added, edited (extra synonyms), retired or renamed.
CREATE TABLE artwork_vocabulary_words (
  word TEXT PRIMARY KEY CHECK (length(word) BETWEEN 2 AND 32 AND word NOT GLOB '*[^a-z-]*'),
  facets TEXT NOT NULL,                 -- JSON array, exactly one facet for origin 'admin'
  synonyms TEXT NOT NULL DEFAULT '[]',  -- JSON array
  status TEXT NOT NULL CHECK (status IN ('active','retired','renamed')),
  renamed_to TEXT,                      -- set when status = 'renamed'
  origin TEXT NOT NULL CHECK (origin IN ('bundled','admin')),
  seq INTEGER NOT NULL,                 -- order for admin words (after bundled ones)
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
-- Tag overrides for existing seed assets.
CREATE TABLE artwork_asset_tags (
  asset_id TEXT NOT NULL,
  asset_version INTEGER NOT NULL,
  tags TEXT NOT NULL,                   -- JSON of the seven tag fields
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  PRIMARY KEY (asset_id, asset_version)
);
-- One row per distinct published content; release number = rowid.
CREATE TABLE artwork_vocabulary_releases (
  release INTEGER PRIMARY KEY AUTOINCREMENT,
  fingerprint TEXT NOT NULL UNIQUE CHECK (length(fingerprint) = 64),
  matcher_version INTEGER NOT NULL,
  word_count INTEGER NOT NULL,
  override_count INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL
);
-- Pointer moves. R2 pointers are the truth for what is live; this is history.
CREATE TABLE artwork_vocabulary_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  environment TEXT NOT NULL CHECK (environment IN ('staging','prod')),
  action TEXT NOT NULL CHECK (action IN ('publish','rollback')),
  release INTEGER REFERENCES artwork_vocabulary_releases(release), -- NULL = bundled
  replaced_fingerprint TEXT,
  at TEXT NOT NULL,
  by TEXT NOT NULL
);
-- Who changed what and when (edits only; publish history is above).
CREATE TABLE artwork_vocabulary_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_kind TEXT NOT NULL CHECK (target_kind IN ('word','asset')),
  target_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('add','update','rename','retire','reinstate','retag','reset')),
  before TEXT,                          -- JSON, NULL for add
  after TEXT,                           -- JSON, NULL for reset
  at TEXT NOT NULL,
  by TEXT NOT NULL
);
CREATE INDEX idx_artwork_vocabulary_changes_at ON artwork_vocabulary_changes (at);
CREATE TABLE artwork_vocabulary_meta (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
-- 'draft_revision', bumped in the same batch as every edit.
```

**Build** (`src/vocabulary/release.ts`, pure). `buildArtworkRelease({ bundled, words, tags, seed, release })` returns `{ document, issues }`:

1. Start from bundled entries in order. Apply word rows: an edit replaces the entry, `renamed` swaps in the new word at the same position, and `retired` removes the entry and adds it to `retired`.
2. Append admin words by `seq`.
3. Add the tag rows as `assetTags`.
4. Validate (2.6), compute the fingerprint and set `label: "admin-r<n>"`.

The Worker and the Admin preview call the same function, so what is previewed is what gets published.

A D1 row that conflicts with a newer bundled document is reported as an issue and blocks publishing until resolved. Two cases:

- a bundled word that now exists with other facets (code later added the word an operator had added);
- a bundled synonym that collides with an admin synonym.

The editor offers "use the bundled definition", which deletes the admin row.

### 2.6 Validation rules

Each issue is `{ code, message, target }`. The Worker runs every rule on edit (for the touched entry, against the whole resulting draft) and again at publish. The Admin runs them live while typing.

| Code                                                     | Rule                                                                                                                                                                                                                           |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `word-shape`, `synonym-shape`                            | #5883 regexes and lengths. A #5885 candidate with an apostrophe is refused with "use letters and hyphens only".                                                                                                                |
| `facet-count`                                            | A word added in Admin has exactly one facet. Bundled multi-facet words (`snow`: setting + weather) keep theirs.                                                                                                                |
| `facet-locked`                                           | The facets of a bundled word cannot change.                                                                                                                                                                                    |
| `word-duplicate`, `synonym-is-word`, `synonym-collision` | #5883 rules 1–3, including creature aliases (creature entries are entries).                                                                                                                                                    |
| `rule-word-locked`                                       | A `RULE_REQUIRED_WORDS` word cannot be retired, renamed or refaceted.                                                                                                                                                          |
| `retired-in-use`, `ancestry-in-use`                      | Section 2.4 guards.                                                                                                                                                                                                            |
| `tag-unknown`                                            | Every tag is an active word of the draft (synonyms are not accepted as tags).                                                                                                                                                  |
| `tag-field`                                              | Fields match facets as `parseCatalogue` already requires: demographic only gender/age (one of each), monster settings only setting, `featureCues` only feature on npc, at most 24 cues, no duplicates, valid monster identity. |
| `catalogue-invalid`                                      | `parseCatalogue(applyArtworkTagOverrides(seed, draft))` under the draft fails. The catch-all.                                                                                                                                  |
| `stale-override`                                         | Warning only: an override whose `id@version` is no longer in the seed. "Remove" deletes the row.                                                                                                                               |
| `too-large`                                              | The document exceeds 128 KiB, 1000 entries or 200 overrides.                                                                                                                                                                   |

### 2.7 Worker endpoints

All live under `/api/admin/artwork/vocabulary/`, behind `checkAdminAccess` (wrong token answers 404). `admin-routes.ts` `routeArtwork` gains one line, `if (id === "vocabulary") return routeArtworkVocabulary(request, env, rest)`. The routing table lives in the new module, so `routeArtwork` does not grow (it already has a Fallow warning).

Path words are checked with the word regex and asset ids with `ARTWORK_ID_PATTERN`.

Bodies are read with the existing bounded reader (`readJson`, exported from `admin-artwork.ts` by #5889):

- at most **8 KiB** for edits;
- at most **1 KiB** for publish and rollback.

Every write carries:

- `reviewer` (trimmed, 1–64 characters, letters, digits, spaces and `.'-`), stored in `updated_by` / `by`;
- `expectedRevision` for row edits or `expectedDraftRevision` for publish. A mismatch answers 409 "Changed by someone else; reload".

| Method and path                      | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/admin/artwork/vocabulary`  | The draft: merged word list (each with origin, status, revision, `updatedBy`, `updatedAt`, and the count of effective assets using it), tag overrides, the built draft document, its fingerprint and issues, `draftRevision`, and for each environment the live pointer (release number, fingerprint, `recent`) with a health flag (does it still parse against this Worker's seed?). Also the last 50 releases and events, and the last 100 changes.                                                                                                                                                                                                                                                                                                                                                 |
| `PUT .../words/{word}`               | Add, or update synonyms. Body `{ facets, synonyms, reviewer, expectedRevision?, fromCandidate? }`. With `fromCandidate: true`, the same D1 `batch` upserts `artwork_candidate_word_decisions (word, 'added')` (#5889). A synonym-only add from a candidate is a `PUT` of the base word with the candidate appended to its synonyms.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `POST .../words/{word}/rename`       | Body `{ to, keepAsSynonym, reviewer, expectedRevision }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `POST .../words/{word}/retire`       | Body `{ confirmRemoveFrom, reviewer, expectedRevision }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `POST .../words/{word}/reinstate`    | Undoes retire or rename. Refused if the word is now taken.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `PUT .../tags/{assetId}`             | Body `{ version, primaryCues, settingCues, moodCues, timeCues, demographicCues?, featureCues?, excludes, reviewer, expectedRevision? }`. `version` must equal the seed's.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `DELETE .../tags/{assetId}?version=` | Reset to the seed tags.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `GET .../snapshots/{fingerprint}`    | Any stored snapshot, for diffs and for the Admin replay of historical rows.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `POST .../publish`                   | Body `{ environment, source, expectedPointer, expectedDraftRevision?, reviewer }`. `source` is `"draft"` or a release number. Steps: (1) Build and validate; any error answers 400 with the issues. (2) Write the snapshot only if absent (`put` with `onlyIf: { etagDoesNotMatch: "*" }`; the content address makes a repeat a no-op). (3) Insert or find the release row by fingerprint. Identical content keeps its release number. (4) Compare-and-swap the pointer (`expectedPointer` is the fingerprint the UI saw, plus R2 `etagMatches`, as in `saveReviewChanges`): the new fingerprint becomes current, the replaced one goes to `recent` with `acceptUntil = now + 7 days`. (5) Insert the event, then audit. **Production** accepts only a release number with a staging `publish` event. |
| `POST .../rollback`                  | Body `{ environment, release \| "bundled", expectedPointer, reviewer }`. The target must be a release previously live in that environment, or `"bundled"`, which writes a `{ bundled: true, recent }` pointer so clients fall back while the replaced release stays accepted (2.11). No snapshot is written.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

Failure ordering: the R2 pointer move is the commit point. A failed D1 event insert or audit write after it answers 200 with `historyFailed` or `auditFailed`, the existing `withAudit` pattern. A failed snapshot write aborts before the pointer moves.

**Audit:**

- Actions in `packages/schema/src/admin-moderation.ts`: `artwork.vocabulary-edit`, `artwork.tags-edit`, `artwork.release-publish`, `artwork.release-rollback`.
- Target `kind: "artwork"`, with ids `word:<word>`, `asset:<id>` and `release:<n>@<env>` (or `bundled@<env>`).
- `AdminAuditEntrySchema` gains an optional `actor` (at most 64 characters). It stays optional for read compatibility and is set by these routes only. `AdminAuditLog.svelte` shows it.
- **Preview has no endpoint:** it runs in the browser (2.9) on rows and snapshots the Admin already fetches, so the Worker does no replay work.

**Public read (unchanged path):**

- `GET /api/artwork-vocabulary?env=prod|staging` serves the active release (v1 or v2) with the same caching (`max-age=300`, `ETag` = fingerprint) and 404 `{ bundled: true }` fallback.
- The only behaviour change is that `loadSnapshot` uses the release rule.
- A browser on the #5883 build rejects `schemaVersion: 2` and stays on bundled, which is safe.

**Registry and claims** (`artwork-vocabulary.ts`, `artwork-demand-public.ts`, `artwork-demand-v4.ts`, `artwork-demand.ts`):

- `loadVocabularyRegistry` also reads `pointer.recent`.
- A new `loadHistoricalVocabularies(env, fingerprints)` loads any snapshot named by rows, validated without the baseline. It is capped at 32 distinct fingerprints per call (more answer `unknown-vocabulary`) and memoised per isolate.
- `registryForRows` (`artwork-demand-query.ts:62`) uses it.
- `publicAssets.get(id)` (lines 76 and 169) becomes `publicAssetFor(id)`, which reads `effectiveArtworkAssets(seed, getActiveArtworkVocabulary())`. That is the seed for bundled, the seed plus overrides for a release. It is safe because parsing already runs synchronously inside `withArtworkVocabulary`.
- A release whose overrides no longer parse against this Worker's seed is left out of the registry (logged). Its reports answer 400 "Unknown artwork vocabulary", and Admin shows the environment as unhealthy.
- v4 admission (`isAcceptedDemandVersion` on the seed pair) is unchanged.

### 2.8 Client loading

`artwork-vocabulary-loader.ts` gains an optional `validate(vocabulary) => boolean` dependency. `resolve()` runs it on a cached or fetched release **before** activating. If it fails, the loader activates bundled and leaves the cache as it is: a newer build may fit the release, and the background refresh replaces it anyway.

`default-artwork-catalogue.ts` becomes:

```ts
new ArtworkCatalogueService(async () => {
  const { seedArtwork } = await import("@codex/adventure-artwork-engine/seed");
  const { vocabulary } = await artworkVocabularyLoader.resolve({
    validate: (v) => fitsCatalogue(seedArtwork, v), // parseCatalogue under v, never throws
  });
  return {
    assets: effectiveArtworkAssets(seedArtwork, vocabulary),
    fingerprintAssets: seedArtwork,
  };
});
```

- `ArtworkCatalogueService` keeps `get()` returning the effective assets, and stores `fingerprintAssets` for `readiness()`.
- The seed import moves before `resolve()`. Both already ran on this path, inside the same 1500 ms timeout budget, so nothing new reaches `/`. Run `bun scripts/check-entry-graph.mjs` to confirm.
- **Pickup timing:** the loader is cache-first, so a browser that has a cached release uses it for that load and refreshes in the background. A new or rolled-back release reaches a returning browser on its **second** load, and the CDN `max-age=300` can add up to 5 minutes. The Admin publish dialog says so (Risk 2).

### 2.9 Admin UI

The Admin "Artwork" tab (`ArtworkCuration.svelte`) gets a third view, "Vocabulary", beside Proposals and Unmet demand. Only the view switch and props are added there, so the file stays bounded.

New components, Svelte 5 runes, Tailwind 4 semantic tokens, Iconify classes, every value rendered as text (never `{@html}`):

- **`ArtworkVocabularyEditor.svelte`**:
  - A searchable table of words: word, facet(s), synonyms, origin (bundled/admin), status, "used by N assets", last change (who, when).
  - Actions: Add word (facet select with plain labels, for example "Visual feature (NPC)"; synonyms as chips), Edit synonyms, Rename (with "keep old word as synonym", ticked by default), Retire (shows the asset count and asks for it to be confirmed, refused for ancestry words in use and rule words, each with the reason), Reinstate.
  - Issues show inline as you type, using the shared engine validator.
- **`ArtworkTagEditor.svelte`**:
  - Pick an asset (filter by type and genre, preview thumbnail from `variants.preview.url`), see the seed tags and the draft tags side by side, and edit each field with a picker limited to draft words valid for that field.
  - "Reset to seed" removes the override.
  - Bulk action from a word row: "Tag assets with this word", a multi-select of assets of the right type.
- **`ArtworkVocabularyRelease.svelte`**:
  - Shows the draft against what is live in staging and in production: added, renamed and retired words, and retagged assets.
  - **Impact preview:**
    - The engine's pure `compareArtworkReleaseImpact(rows, seed, from, to, vocabularies)` (`src/vocabulary/impact.ts`) runs `replayArtworkDemand` once under each release (`withArtworkVocabulary` plus `effectiveArtworkAssets`). It lists the demand subjects whose candidate or quality changes, with hit counts, before and after, sorted by hits. It also lists `retired-cue` rows.
    - The rows are the Admin's existing `GET /api/admin/artwork/demand` export. Historical snapshots come from `GET .../snapshots/{fp}`.
    - **Test subjects:** a small form (type, genre, cue list) runs `matchArtworkWithEvidence` under both releases. This matters because a brand-new word has no demand rows yet, as with "scarred".
  - Publish to staging, Promote to production (enabled only for a release live on staging), and Roll back (a list of previous releases plus "Bundled"). Each needs a confirmation that names the environment, the release number and the pickup timing.
  - A non-empty error list disables Publish.
- **Reviewer name:** required once, remembered in `localStorage` (`codex-admin-reviewer-name`) through the injected `StorageLike`, and sent as `reviewer`. The UI says plainly that it is recorded for history and is not a sign-in.
- **Client service:** `apps/web/src/lib/services/admin/artwork-vocabulary.ts`, `ArtworkVocabularyService extends AdminConsoleService`, constructor-injected the same way `VaultInventory.svelte` does for `ArtworkCurationService`.
- **Proposals and Unmet demand** build their catalogue as `effectiveArtworkAssets(seed, <live production release>)`, falling back to bundled, so proposals reflect live tags.

**Candidate one-step add (needs #5889):**

- `ArtworkCandidateAdd.svelte` is rewritten as a small form: facet select (the vocabulary facets, plus "Synonym of an existing word" with a word picker), optional synonyms, and an "Add to vocabulary" button.
- The button sends `PUT .../words/{word}` with `fromCandidate: true`, then reloads the candidate list. The row moves to "Added" with the note "in draft, not yet published".
- `vocabularySnippet`, the file and set targets in `CANDIDATE_FACETS`, and the "Mark as added" button are removed from `artwork-candidates.ts` and the component. "Ignore" and "Restore" stay.
- A candidate whose shape is not a valid vocabulary word (an apostrophe) shows the reason and only offers Ignore.

### 2.10 Privacy and security

- **Access:** every route is behind the existing admin token (404 on a miss). The public endpoint stays read-only.
- **Public data:** snapshots and the public endpoint contain words, facets, synonyms, retired words, asset ids, versions and tags, and the label `admin-r<n>`. They never contain reviewer names, change history or candidate counts. A test asserts that no `updated_by`/`by` value appears in the built document.
- **Candidate words:** only a person can turn one into a vocabulary word, and the add copies only the word. Candidate aggregation, thresholds and retention from #5885 are unchanged.
- **Telemetry:** still carries only words of the named, reviewed release. #5883's Worker check (cue validation under the named vocabulary) is unchanged. `feature` words are reported like any other reviewed NPC cue (decision 3), so the backlog shows gaps such as "scarred" and a feature word never leaves the browser unless the named release holds it.
- **Inputs:** regex-checked words and synonyms, id patterns, bounded bodies, `JSON.parse` only, parameterised D1 statements, and R2 keys built only from a validated fingerprint.
- **Concurrency:** row revisions, a draft revision and pointer compare-and-swap. A conflict is a 409, never a silent overwrite.
- **Bounds:** 128 KiB per document, 200 overrides, 1000 entries, 5 `recent` entries per pointer and 32 historical snapshots per replay request, so Worker memory and R2 reads stay bounded.

### 2.11 Failure, edge and cancellation paths

- **Expected path:** edit, then preview, then publish to staging. Staging browsers pick it up on their next load (second load if cached), match and report with `vocabularyVersion`, and the Worker accepts them. Then promote to production.
- **Errors:**
  - Invalid edit: 400 with issues.
  - Concurrent edit: 409.
  - R2 snapshot write failure: 500, the pointer is not moved.
  - D1 unavailable: 500 "Database unavailable", and the public read path is unaffected because it never touches D1.
  - Pointer CAS lost: 409.
  - A release that does not fit a client's seed: that client uses bundled.
  - A release that does not fit the Worker's seed: reports naming it get 400, and Admin shows it as unhealthy and offers rollback.
- **Edges:**
  - A code deploy adds a word that an operator already added: the draft shows a conflict and blocks publish until resolved.
  - An asset re-reviewed in code (version bumped): its override goes stale and is ignored.
  - Rollback to bundled: a deleted pointer could not carry `recent`, so the release would stop being accepted at once. Rollback to bundled therefore writes a pointer `{ bundled: true, recent }` instead of deleting it. The endpoint and registry treat `bundled: true` as "serve 404, keep accepting `recent`".
  - Publishing identical content twice: same release number, the pointer is unchanged, no event.

## 3. Tasks (TDD first; each task lands with its tests)

### PR A: engine and consumers (after #5890 merges)

- [ ] **Task 1.1: `feature` facet and matcher.**
  - Tests first, in `tests/matching.test.ts` (or a new `tests/feature-cues.test.ts`):
    - two equal-role portraits, one tagged `scarred`: the tagged one wins;
    - a feature never beats a role or ancestry match;
    - features do not change coverage or outcome;
    - `parseCatalogue` refuses `featureCues` on non-NPC assets, unknown words and more than 4.
  - Edit `src/vocabulary/schema.ts`, `validate.ts`, `compile.ts`, `cues.ts`, `catalogue.ts`, `visual-cues.ts` and `matching.ts`. New `src/matching-score.ts`.
  - Bump `ARTWORK_MATCHER_VERSION` to 11 in `demand-telemetry.ts` and re-pin in `tests/vocabulary.test.ts`.
  - The frozen baseline (`tests/vocabulary-baseline.test.ts`), `scripts/artwork-backlog.test.ts` and `matching-benchmark.test.ts` stay green: no seed asset has features.
- [ ] **Task 1.2: release document v2.**
  - Tests in `tests/vocabulary-release.test.ts`:
    - v1 and v2 both parse;
    - the fingerprint is stable across override order;
    - the 128 KiB limit;
    - the release rule (present, retired, renamed-as-synonym all pass; missing without retirement, changed facets, retiring a rule word, a retired word used as a synonym or tag all fail);
    - JSON Schema parity for `schemas/artwork-vocabulary-v2.schema.json`.
  - Edit `schema.ts`, `fingerprint.ts` and `validate.ts` (replace `supersetIssues`).
- [ ] **Task 1.3: overrides and readiness.**
  - New `src/vocabulary/tags.ts` (`applyArtworkTagOverrides`, `effectiveArtworkAssets`, `fitsCatalogue`).
  - Tests:
    - override applied by `id@version`;
    - stale override skipped;
    - synonym normalisation (rename) and retired removal on a seed asset with no override;
    - the seed is not mutated;
    - an asset left without a valid identity makes `fitsCatalogue` false.
  - `demand-catalogue.ts`: the `fingerprintAssets` parameter, plus a test that `catalogueVersion` equals the seed's with overrides.
- [ ] **Task 1.4: build and impact.**
  - New `src/vocabulary/release.ts` (`buildArtworkRelease`, issue codes from 2.6) and `src/vocabulary/impact.ts` (`compareArtworkReleaseImpact`, test-subject comparison).
  - Tests: each issue code once; a bundled-conflict row; a reviewer name never in the output; impact lists a changed subject and a `retired-cue` row; an unchanged draft gives an empty diff.
  - `demand-replay.ts`: the `retired-cue` diagnostic.
- [ ] **Task 1.5: Worker consumers.**
  - `artwork-vocabulary.ts`:
    - read `recent` and `bundled: true` pointers;
    - add `loadHistoricalVocabularies` with its cap.
  - `artwork-demand-query.ts`: `registryForRows` uses it.
  - `artwork-demand-public.ts`: `publicAssetFor`. `artwork-demand-v4.ts` and `artwork-demand.ts` use `publicAssetFor`.
  - Tests in `artwork-vocabulary.test.ts` and `artwork-demand.test.ts`:
    - a v2 release served;
    - a claim valid only under the release's tags gets 200 under it and 400 when no vocabulary is named;
    - a release that does not fit the seed is left out;
    - three releases in a week, all inside `acceptUntil`, are accepted;
    - an expired one gets 400;
    - an Admin export row naming an old snapshot is readable.
- [ ] **Task 1.6: browser loading.**
  - `artwork-vocabulary-loader.ts`: the `validate` dependency.
  - `catalogue-service.ts`: `fingerprintAssets` and `readiness()`.
  - `default-artwork-catalogue.ts`.
  - Call sites: `generator-artwork-report.ts`, `adventure-focus-artwork.svelte.ts`, `ArtworkCuration.svelte`.
  - Tests (vitest):
    - a v2 release activates and assets carry the overrides;
    - `validate` false gives bundled with an untouched cache;
    - 404, timeout and invalid all give bundled, and the loader never rejects;
    - readiness `catalogueVersion` equals the seed's.
  - Run `bun scripts/check-entry-graph.mjs`.

### PR B: Worker Admin (after PR A, and after #5889 for the candidate decision write)

- [ ] **Task 2.1: migration** `apps/workers/oracle-proxy/migrations/0008_artwork_vocabulary_admin.sql` (2.5).
- [ ] **Task 2.2: D1 store** `src/admin-artwork-vocabulary-store.ts`: read the draft, row upserts with revision checks, change rows, draft revision, releases and events. Tests use a fake D1 in the style of #5889's `src/__tests__/admin-artwork-candidates.test.ts`.
- [ ] **Task 2.3: edit handlers** in `src/admin-artwork-vocabulary.ts` (routing table and handlers):
  - `GET`, word PUT/rename/retire/reinstate, tag PUT/DELETE.
  - Tests:
    - success for each;
    - 400 for each issue code in the acceptance criteria;
    - 409 on a stale revision;
    - 404 with a wrong token (through `admin-routes.test.ts`);
    - oversized body 413;
    - `fromCandidate` writes the decision in the same batch, and with a failing batch neither is written.
- [ ] **Task 2.4: publish and rollback** in `src/admin-artwork-vocabulary-publish.ts`:
  - Snapshot write-if-absent, release numbering (identical content reuses the number), pointer CAS with `recent` and the `previous` mirror, the production gate, rollback to a release and to bundled (`bundled: true` pointer), the R2-first ordering, and `historyFailed`/`auditFailed`.
  - Tests:
    - publish to staging;
    - promote to production;
    - production refused for a release never on staging;
    - CAS conflict 409;
    - snapshot write failure leaves the pointer unchanged;
    - rollback keeps the replaced release accepted;
    - the public endpoint returns 404 after rollback to bundled.
- [ ] **Task 2.5: routing and audit.**
  - `admin-routes.ts` (one line).
  - `packages/schema/src/admin-moderation.ts`: four actions and the optional `actor`.
  - `admin-audit.ts`: write `actor`.
  - Tests in `admin-routes.test.ts` and `admin-audit.test.ts`: old entries without `actor` still read.
- [ ] **Task 2.6: docs** `docs/adventure-artwork-demand.md`: release document, retire and rename, pointer `recent`, `catalogueVersion` meaning, why no matcher bump. `docs/ADVENTURE_ARTWORK_CATALOG.md`: tags as overrides; bump `version` on code retags.

### PR C: Admin UI (after PR B and #5889)

- [ ] **Task 3.1: client service** `apps/web/src/lib/services/admin/artwork-vocabulary.ts` and its tests (request shapes, 409 mapped to a readable error).
- [ ] **Task 3.2: `ArtworkVocabularyEditor.svelte`.** Component tests: add a word, a refused two-facet edit shows the issue, retire asks for the count, the ancestry-in-use refusal.
- [ ] **Task 3.3: `ArtworkTagEditor.svelte`.** Tests: the field pickers only offer valid words; reset to seed.
- [ ] **Task 3.4: `ArtworkVocabularyRelease.svelte`.** Tests: the impact list renders the changed subjects; a test subject shows before and after; Publish is disabled with errors; Promote is disabled until the release is on staging; the rollback confirmation names the environment and release.
- [ ] **Task 3.5: wiring.** `ArtworkCuration.svelte` gets the Vocabulary view and uses the live release for proposals. `VaultInventory.svelte` injects the service. Reviewer-name storage goes through `StorageLike`.
- [ ] **Task 3.6: candidate one-step add.** Rewrite `ArtworkCandidateAdd.svelte` and trim `artwork-candidates.ts`. Update `ArtworkCuration.test.ts` and `artwork-candidates.test.ts`: the add calls the vocabulary service with `fromCandidate`, the row moves to Added, an invalid shape offers only Ignore, and a failure keeps the row and shows the error.
- [ ] **Task 3.7: help text** in `apps/web/src/lib/content/help/admin-artwork-curation.md`. No changelog entry: Admin only.

### Every PR

- [ ] Run `codex-review` (Sweeps 0–8) on `git diff origin/staging...HEAD`, fix the findings, then `bun scripts/codex-review-stamp.mjs`.
- [ ] Run the verification gate below.

## 4. Verification gate

```bash
bun run test:changed
bun run lint:changed
bun scripts/affected-workspaces.mjs --base origin/staging
(cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error)  # PR A, PR C
(cd apps/web && bun scripts/check-entry-graph.mjs)                                # PR A, after a build
(cd packages/adventure-artwork-engine && bun test)                                # PR A
bun run fallow:audit
bun scripts/codex-review-stamp.mjs
```

## 5. Test plan summary

| Area          | Success                                                              | Negative                                                                                                          |
| ------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Feature facet | Tagged portrait preferred among equals                               | Never beats identity; non-NPC `featureCues` refused                                                               |
| Release rule  | Retire, rename and add pass                                          | Missing bundled word, facet change, rule word, retired word reused                                                |
| Overrides     | Applied by `id@version`; rename and retire normalise seed tags       | Stale override skipped; unfit release means bundled                                                               |
| Fingerprints  | `catalogueVersion` = seed's; v2 stable across order                  | Size limit; fingerprint mismatch                                                                                  |
| Worker edits  | Each endpoint 200 with change row and audit                          | Each issue code 400, stale revision 409, wrong token 404, oversized 413                                           |
| Publish       | Staging publish, promote, rollback, identical content reuses release | Production without staging refused, CAS 409, snapshot write failure leaves the pointer, D1 down 500               |
| Demand        | Release-tag claim accepted; three releases in grace accepted         | Expired release 400; unfit release 400; remote word without a named release 400 (#5883 privacy check still green) |
| Replay        | Old snapshot rows readable; rename keeps the outcome                 | `retired-cue` diagnostic; more than 32 snapshots gives `unknown-vocabulary`                                       |
| Browser       | v2 release activates with overrides                                  | 404, timeout, invalid, `validate` false all give bundled; never rejects                                           |
| Admin UI      | Add, tag, preview, publish, rollback; candidate add in one step      | Errors disable Publish; invalid candidate shape offers only Ignore; request failure keeps state                   |
| Privacy       | —                                                                    | No reviewer name in snapshot or public response                                                                   |

## 6. Manual staging validation

Use the Admin on staging. Remote D1 and R2 are shared with production, so publish **only to staging** until step 7.

1. Confirm that `GET /api/artwork-vocabulary?env=staging` returns 404, or the hand-published #5883 document.
2. Admin → Artwork → Vocabulary:
   1. Add `scarred` (Visual feature, synonym `scar-faced`).
   2. Try to add `scarred` with two facets and confirm it is refused.
   3. Try adding `forest` as a synonym and confirm it is refused.
3. Tag two NPC portraits of the same role, for example two `guard` portraits, with `scarred`. Try tagging a location with it and confirm it is refused.
4. In the preview, add a test subject `npc / fantasy / guard, scarred`. Before: an untagged guard or one of them by id order. After: a tagged one.
5. Publish to staging. Confirm:
   1. the endpoint serves `admin-r1` within 5 minutes;
   2. a fresh staging browser (clear `codex-artwork-vocabulary:staging`) generating an NPC whose output has `visualCues: ["scarred"]` shows a tagged portrait;
   3. the demand row carries `vocabularyVersion` equal to the release fingerprint.
6. Rename `scarred` to `scar` in the draft, confirm the preview shows no change for the test subject, then undo it. Then:
   1. retire `scarred`;
   2. confirm the asset count prompt;
   3. publish;
   4. confirm the step 5 demand row still appears in Admin → Unmet demand and replays.
7. Roll back staging to `admin-r1`, then to Bundled. Confirm the endpoint returns 404 and a fresh load behaves exactly as before.
8. Leave production untouched, or promote only with the owner's agreement. Check the R2 audit log and the D1 change history for the reviewer name and times.

## 7. Risks

1. **Shared Worker, two seeds.** The Worker validates release claims against staging's seed plus overrides. A production client on an older seed can claim an asset that staging changed, and that report is rejected. This is the same accepted loss as #5883's released pair: small and visible in logs.
2. **Slow pickup and rollback.** Cache-first loading plus `max-age=300` means a returning browser sees a new release, or a rollback, on its second load. The 7-day acceptance keeps their reports valid. If an urgent rollback must be faster, the loader would need to revalidate the cache before using it, which costs latency on every load (decision 5).
3. **Retiring flips matches.** Removing a tag can broaden matches, and an ancestry tag would flip portraits to human. This is mitigated by the ancestry guard, the count confirmation and the impact preview.
4. **Draft against code drift.** Storing deltas means a code deploy can conflict with admin rows. The draft shows each conflict and blocks publishing until it is resolved, rather than publishing something ambiguous.
5. **Self-declared reviewer names.** The audit trail is only as honest as the token holders. True identity needs per-person auth (decision 1).
6. **Size.** Snapshots are small (the vocabulary is about 15 KB, every asset overridden about 27 KB), well inside 128 KiB and the catalogue's 256 KiB parse limit.

## 8. Owner decisions (were open questions)

All seven were answered by the owner and are now part of this spec.

1. **Who is a reviewer?** Decided: a typed-in reviewer name is enough. Per-person identity is out of scope.
2. **Feature facet:** Decided, accepted as specified: facet `feature` (label "Visual feature (NPC)"), weight 6, at most 4 per asset, NPC only.
3. **Feature words in demand:** Decided: feature words **are** included in demand reports, so model visual cues can grow the gallery from actual use and the backlog shows gaps like "scarred". Only reviewed vocabulary words are still sent. Consequences, all in PR A:
   - `classifiedPublicCues` accepts feature words for NPCs (so the browser reporters, the Worker validation, replay and the backlog CLI agree);
   - the generator reporter and the Adventure cue summary pass `featureCues` into `knownCues`;
   - the claim check re-matches with the features, which never change coverage or outcome, so classification is unchanged;
   - `curationIdentity` lists features as optional cues, so they never create another archetype.
4. **Production gate:** Decided: a release must have been live on staging before production (as specified).
5. **Rollback speed:** Decided: second-load pickup is fine; the loader stays cache-first.
6. **Admin words with two facets:** Decided: one facet for words added in Admin; bundled multi-facet words (`snow`) keep theirs.
7. **Retired words in the document:** Decided: fine, they are public in the snapshot.
