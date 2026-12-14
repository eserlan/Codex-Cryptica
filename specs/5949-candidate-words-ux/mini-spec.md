# Admin Artwork: Streamline Promoting Generator & AI Candidate Words Mini-Spec (#5949)

## 1. Specification (What & Why)

### Problem Statement

When public `/generators/*` tools or AI outputs produce an unrecognised `role` or `ancestry` word (such as `auditor`, `executive`, `netrunner`, or `aasimar`), it either gets dropped silently when absent from `visualCues` or lands in `artwork_candidate_words` mixed indiscriminately with one-off AI `visualCues` descriptors (`receipt-stacks`, `tapping-teeth`, `wire-rim-glasses`). Operators reviewing **Admin → Vaults → Artwork → Candidate words** must wade through visual-cue noise, manually select a facet (`specific-role` / `ancestry`) from an 18-item dropdown for every word, and risk silent drift whenever new themes, roles, or ancestries are added to `packages/generator-engine/src/public-npc-constants.ts`.

### Scope & Boundaries

- **In Scope**:
  - **Candidate word origin tagging**: Tag candidate words with `source` (`"role" | "ancestry" | "visual-cue" | "unknown"`) during extraction in `@codex/adventure-artwork-engine`, public `/generators/*` reporting in `apps/web`, and Worker ingestion/D1 persistence (`0011_artwork_candidate_source.sql`), keeping full backward compatibility with older clients that omit `sources` and existing D1 rows (default `"unknown"`).
  - **Structured role/ancestry extraction (public generators only)**: Extract unrecognised structured `role` / `ancestry` candidates from public generator outputs (`oneShot.npcs[].role`, `business.leadership.role`, `business.staff[].role`) and curated non-custom NPC/BBEG dropdown selections (`npc`, `dnd-npc`, `bbeg-generator`), while keeping `campaignContext` and custom user-typed `"Own option"` inputs strictly in the `userText` echo blocklist.
  - **Admin Candidate Words prioritisation & one-click quick-promote**: Prioritise structured `role` / `ancestry` candidates ahead of `visual-cue` / `unknown` rows in both Worker SQL ordering/filtering and Admin UI default sort/filter; display source badges; add one-click quick-promote into `artwork_vocabulary_words` with sensible pre-filled facets (`specific-role` / `ancestry` / `feature` / `setting` / `creature-species`); and pre-fill + filter synonym targets inside `<ArtworkCandidateAdd>`.
  - **Built-in generator vocabulary drift check**: Add pure drift-audit logic in `packages/adventure-artwork-engine`, a CLI check script in `scripts/check-generator-artwork-vocab.ts`, and a co-located test in `packages/generator-engine/src/public-npc-constants.test.ts` (using an explicit baseline ratchet for pre-existing unmapped constants) so any newly added unmapped role/ancestry in `public-npc-constants.ts` is caught immediately.
  - **Cross-layer contract test & documentation**: End-to-end SQLite D1 contract test covering extraction -> ingestion -> migration upgrade (`0006` -> `0011`) -> Admin candidate query -> vocabulary quick-promote, plus updates to `docs/adventure-artwork-demand.md` and `apps/web/src/lib/content/help/admin-artwork-curation.md`.
- **Out of Scope**:
  - Any telemetry or candidate-word reporting from in-app Vault or campaign generators (all telemetry remains strictly limited to public `/generators/*` pages).
  - Modifying `BUNDLED_ARTWORK_VOCABULARY` or bumping `ARTWORK_MATCHER_VERSION` / `ORIGIN_DEMAND_PROTOCOL`.
  - Automated or unreviewed promotion of candidate words into `artwork_vocabulary_words` without an operator action.
  - Changing the v4 demand payload (`/api/artwork-demand/v4`) or Adventure Mode `hasUnmappedPersonCue` behaviour.

### Acceptance Criteria

- [ ] `extractCandidateEntries()` in `packages/adventure-artwork-engine/src/candidate-words.ts` tags extracted candidates as `"role"`, `"ancestry"`, or `"visual-cue"`, prioritises `"role"` and `"ancestry"` ahead of `"visual-cue"` within `MAX_CANDIDATE_WORDS` (4), lowercases mixed-case structured inputs safely before shape/known checks, and preserves `extractCandidateWords()` compatibility.
- [ ] `parseCandidateReport()` accepts both legacy `{ protocol: 1, type, requestedGenre, words }` payloads (mapping each word to `source: "unknown"`) and tagged `{ protocol: 1, type, requestedGenre, words, sources }` payloads (`sources.length === words.length`), deduplicating conflicts in priority order (`role > ancestry > visual-cue > unknown`) and rejecting malformed `sources` with HTTP 400.
- [ ] Public `/generators/*` reporting (`generator-artwork-subjects.ts` + `generator-artwork-report.ts`) captures unrecognised structured roles/ancestries from `one-shot-adventure-generator`, `business`, and curated (non-custom) `npc` / `dnd-npc` / `bbeg-generator` runs, while user-typed `campaignContext` and custom `"Own option"` inputs remain in `userText` and are never transmitted; in-app campaign generators emit zero telemetry.
- [ ] Migration `apps/workers/oracle-proxy/migrations/0011_artwork_candidate_source.sql` adds `source TEXT NOT NULL DEFAULT 'unknown' CHECK (source IN ('role', 'ancestry', 'visual-cue', 'unknown'))` to `artwork_candidate_words`; existing rows remain `"unknown"`, and `ON CONFLICT DO UPDATE` upgrades `source` monotonically (`role > ancestry > visual-cue > unknown`) without downgrading structured origins when an older client reports `"unknown"`.
- [ ] `GET /api/admin/artwork/candidates` accepts optional `source=all|structured|role|ancestry|visual-cue|unknown` (default `"all"`, invalid -> 400), returns `source` per item and slice, and orders structured `role` / `ancestry` rows ahead of `visual-cue` / `unknown` before applying `LIMIT 201` so noise never truncates missing roles.
- [ ] Admin **Candidate Words** (`ArtworkCandidateWords.svelte` + `ArtworkCandidateAdd.svelte`) shows each candidate's source badge, defaults to prioritising structured `role` / `ancestry` candidates first with a source filter (`All`, `Roles & ancestries`, `Roles`, `Ancestries`, `Visual cues`, `Legacy`), provides a one-click quick-promote button (`Quick add: <FacetLabel>`) pre-filled to `specific-role` (`role`) or `ancestry` (`ancestry`), and pre-fills the same facet plus searchable/facet-prioritised synonym suggestions in the expandable `"Add to vocabulary"` form.
- [ ] Built-in generator drift check (`scripts/check-generator-artwork-vocab.ts` + `packages/generator-engine/src/public-npc-constants.test.ts`) detects all missing roles/ancestries in `packages/generator-engine/src/public-npc-constants.ts` (including `"alias-needed"` vs `"promotable"` classification), supports checking against an exported/live vocabulary snapshot (`--vocabulary <path>` / `--strict` / `--json`), and fails CI/tests if any new unacknowledged role/ancestry is introduced without vocabulary coverage.
- [ ] Real cross-layer contract test (`apps/web/src/lib/components/seo/generator-artwork-contract.test.ts`) verifies public generator extraction -> `GeneratorArtworkReporter` -> Worker `/api/artwork-demand/candidates` -> `0006` + `0011` D1 migration upgrade & legacy client compatibility -> Admin `GET /api/admin/artwork/candidates` -> Admin `PUT /api/admin/artwork/vocabulary/words/{word}` quick-promote batch.

## 2. Tasks & Execution Sequence

- Task 1: `packages/adventure-artwork-engine` (`candidate-words.ts`, `generator-vocab-drift.ts`, unit tests).
- Task 2: `apps/workers/oracle-proxy` (`0011_artwork_candidate_source.sql`, `artwork-candidates.ts`, `admin-artwork-candidates.ts`, `vocabulary-admin-fixtures.ts`, tests).
- Task 3: `apps/web/src/lib/components/seo` (`generator-artwork-subjects.ts`, `generator-artwork-report.ts`, tests).
- Task 4: `apps/web/src/lib/services/admin` & `components/admin` (`artwork-curation.ts` < 500 lines, `artwork-candidates.ts`, `ArtworkCandidateWords.svelte`, `ArtworkCandidateAdd.svelte`, tests).
- Task 5: `scripts/check-generator-artwork-vocab.ts` + `scripts/check-generator-artwork-vocab.test.ts` + `packages/generator-engine/src/public-npc-constants.test.ts` + `package.json` (`check:generator-artwork-vocab`, `@codex/adventure-artwork-engine` devDependency in `packages/generator-engine` + `bun install --ignore-scripts`).
- Task 6: Cross-layer contract tests (`generator-artwork-contract.test.ts`, `artwork-vocabulary-contract.test.ts`) & docs (`docs/adventure-artwork-demand.md`, `apps/web/src/lib/content/help/admin-artwork-curation.md`).
- Task 7: `codex-review` (Sweeps 0–8), verification gate, stamp `HEAD`, open PR, run `pr-claim`.
