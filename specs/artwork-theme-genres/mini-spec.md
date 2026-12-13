# Artwork Genres for Every World Theme Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

Artwork cue matching recognises five genres (`neutral`, `fantasy`, `contemporary`, `science-fiction`, `horror`), but Codex Cryptica ships 19 world themes. Nine of them (`pirate`, `cyberpunk`, `apocalyptic`, `fallout`, `lancer`, `western`, `space-western`, `steampunk`, `superhero`) resolve to the catch-all `unsupported` in adventure play, so demand telemetry cannot tell us which genre needs art. Worse, three separate theme→genre mappings disagree, so the same vault theme gets different artwork depending on the surface.

| Theme           | Adventure (`artwork-resolver.ts`) | Library / generators (`library.ts` `genreFor`) |
| --------------- | --------------------------------- | ---------------------------------------------- |
| `workspace`     | `neutral`                         | `fantasy`                                      |
| `pirate`        | `unsupported`                     | `fantasy`                                      |
| `cyberpunk`     | `unsupported`                     | `science-fiction`                              |
| `lancer`        | `unsupported`                     | `science-fiction`                              |
| `space-western` | `unsupported`                     | `science-fiction`                              |
| `starwars` etc. | `science-fiction`                 | `science-fiction`                              |

`generator-demand.ts` has a third map, plus a hard-coded `cyberpunk → science-fiction` (NPC/location only) rule that is also repeated in `demand-origin.ts`.

### Scope & Boundaries

- **In Scope**:
  - One canonical theme→artwork-genre table in `@codex/adventure-artwork-engine`, used by adventure, library/generator and generator-demand paths.
  - Widen the genre vocabulary so every world theme family has its own genre: add `pirate`, `cyberpunk`, `post-apocalyptic`, `western`, `steampunk`, `superhero`, `mecha`, `space-western`.
  - A reviewed **genre fallback** table (borrow another genre's art, optionally restricted by subject type), generalising the existing `cyberpunk → science-fiction` rule. Fallback matches rank below exact matches and are reported as their own evidence kind.
  - Widen the demand telemetry genre allowlist (`ARTWORK_DEMAND_GENRES`) and the worker's validation, so demand is recorded per real genre.
  - The admin curation genre filter picks up the new genres (it derives from report data; verify only).
  - An `AWAITING_ART_GENRES` list and a CI check that every genre has at least one catalogue asset or is listed as awaiting art.
- **Out of Scope**:
  - Generating, commissioning or uploading new artwork. This is a separate follow-up per genre using the `adventure-artwork` skill, prioritised by demand data. Order: locations, NPCs and monsters first, then scenes and atmospheres.
  - Re-tagging existing catalogue assets with new genres (a later curation pass; assets may already list several genres).
  - Splitting `starwars`, `space-opera-resistance` or `startrek` out of `science-fiction`, or `cosmic_horror` out of `horror`.
  - Silhouette selection, the art-direction catalogue and the vault artwork-mode setting.

### Acceptance Criteria

- [ ] Every id in `THEMES` (with `_light` / `_dark` stripped) maps to a genre other than `unsupported` or `unknown`. A test enumerates `THEMES`, so adding a theme without a mapping fails CI.
- [ ] Adventure, library/generator and generator-demand paths return the same genre for the same theme (single table; no regex or per-file maps left).
- [ ] With today's catalogue, `cyberpunk`, `lancer` and `space-western` keep sci-fi art for NPCs and locations (reviewed fallback). `workspace` keeps fantasy art in generators (reviewed fallback below neutral matches). No theme loses an exact match it has today.
- [ ] **Accepted regression**: `pirate` vaults stop borrowing fantasy art in generators and show silhouettes until pirate art exists (decided 2026-12-12).
- [ ] A fallback match is never chosen over an exact-genre match of comparable cue coverage, and is tagged `genre: "reviewed-fallback"` in match evidence.
- [ ] Every genre has at least one catalogue asset or appears in `AWAITING_ART_GENRES`. A test enforces this, and removing a genre from the list once it has art is part of the follow-up.
- [ ] Themes with no exact or fallback art (`pirate`, `post-apocalyptic`, `western`, `steampunk`, `superhero`) fall back to genre-neutral atmospheres and then to silhouettes, as `unsupported` does today.
- [ ] Demand telemetry for a `steampunk` vault records `genre: "steampunk"`, and the worker accepts and aggregates it. Old clients sending the five original genres keep working.
- [ ] The seed catalogue still parses (`parseCatalogue`), and the schema accepts the new genre values.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/adventure-artwork-engine/src/genres.ts` (**new**, small): `ARTWORK_GENRES` (the full list), `THEME_ARTWORK_GENRE: Record<themeId, ArtworkGenre>`, `artworkGenreForThemeId(themeId)` (strips `_light`/`_dark`, `workspace → neutral`, unknown id → `unknown`), and `GENRE_FALLBACKS: Partial<Record<ArtworkGenre, readonly { genre; types? }[]>>`.
  - `packages/adventure-artwork-engine/src/catalogue.ts`: the asset `genres` enum uses `ARTWORK_GENRES`.
  - `packages/adventure-artwork-engine/src/matching.ts` (443 lines, near the review trigger): in `compatibleGenre`, add a `reviewed-fallback` branch after the exact check, using `GENRE_FALLBACKS` and the asset type. Extend the `ArtworkMatchEvidence["genre"]` union and the ordering in the comparator (exact > reviewed-fallback > neutral-fallback). Keep the fallback lookup in `genres.ts` so `matching.ts` does not grow.
  - `packages/adventure-artwork-engine/src/library.ts`: replace the regex `genreFor` with `artworkGenreForThemeId`.
  - `packages/adventure-artwork-engine/src/generator-demand.ts` and `demand-origin.ts`: derive the label→genre map from the canonical table and drop the hard-coded `cyberpunk` special cases (now covered by `GENRE_FALLBACKS`). `RequestedGenre` becomes `ArtworkGenre`.
  - `packages/adventure-artwork-engine/src/demand-telemetry.ts`: `ARTWORK_DEMAND_GENRES = ARTWORK_GENRES`. Bump `ARTWORK_MATCHER_VERSION` (matching semantics change, as its comment requires).
  - `apps/web/src/lib/services/adventure/artwork/artwork-resolver.ts`: `artworkGenreForTheme` delegates to the engine. Extend `artworkThemeForGenre` (offline genre → theme) to the new genres.
  - `apps/web/src/lib/services/adventure/world-style.ts`: unchanged. Its GM genre labels stay separate from artwork genres.
  - `apps/workers/oracle-proxy/src/artwork-demand*.ts`: no logic change expected, since `isDemandGenre` reads the shared allowlist. Verify the aggregation keys and query filters accept the new values.
- **Data Contracts & State Flow**:
  - The catalogue is bundled (`@codex/adventure-artwork-engine/seed`), not fetched, so widening the enum cannot break an older client reading a newer catalogue.
  - Demand telemetry is additive vocabulary. A new client talking to an old worker would have new-genre payloads rejected (dropped, not errored), so **deploy the worker before the web app**. Decide during implementation whether `ARTWORK_DEMAND_PROTOCOL` needs bumping. Prefer not to, if the worker treats the genre list as an allowlist and stores by value.
  - No IndexedDB, OPFS or vault schema change.
- **UI & Design Tokens**: none. The admin curation filter is data-derived.

### Key Technical Decisions & Tradeoffs

- **Own genre per theme family, not a mapping to the nearest existing genre.** Telemetry and curation see real demand per genre. Borrowing art is an explicit, reviewable fallback rule instead of being hidden in the mapping.
- **Genre-level fallback table, with optional per-type restriction.** This preserves today's library behaviour (pirate → fantasy, cyberpunk/lancer/space-western → sci-fi) without re-tagging assets. Promoting an asset to an exact match stays a curation action: add the genre to `asset.genres`.
- **Proposed theme → genre table** (for review):

  | Theme(s)                                                  | Genre              | Fallback (types)                       |
  | --------------------------------------------------------- | ------------------ | -------------------------------------- |
  | `workspace`                                               | `neutral`          | `fantasy` (all), below neutral matches |
  | `fantasy`                                                 | `fantasy`          | none                                   |
  | `scifi`, `starwars`, `space-opera-resistance`, `startrek` | `science-fiction`  | none                                   |
  | `modern`                                                  | `contemporary`     | none                                   |
  | `horror`, `cosmic_horror`                                 | `horror`           | none                                   |
  | `pirate`                                                  | `pirate`           | none (own art)                         |
  | `cyberpunk`                                               | `cyberpunk`        | `science-fiction` (npc, location)      |
  | `lancer`                                                  | `mecha`            | `science-fiction` (npc, location)      |
  | `space-western`                                           | `space-western`    | `science-fiction` (npc, location)      |
  | `apocalyptic`, `fallout`                                  | `post-apocalyptic` | none (own art)                         |
  | `western`                                                 | `western`          | none                                   |
  | `steampunk`                                               | `steampunk`        | none                                   |
  | `superhero`                                               | `superhero`        | none (own art)                         |

- **Decisions (grilled 2026-12-12)**:
  1. `workspace` is `neutral` everywhere, with a reviewed fallback to `fantasy` ranked below neutral matches.
  2. `pirate`, `post-apocalyptic` and `superhero` get their own art and no borrowed fallback. The pirate regression in generators is accepted.
  3. The `lancer` and `space-western` sci-fi fallback is limited to NPCs and locations, the same as `cyberpunk`.
  4. The Lancer genre is named `mecha`.
  5. `starwars`, `space-opera-resistance` and `startrek` stay on `science-fiction`. Split them only if demand data shows a misfit.
  6. Ranking: an exact genre always wins when it is above the minimum match threshold. A fallback only fills gaps.
  7. Telemetry: no `ARTWORK_DEMAND_PROTOCOL` bump if the worker stores genres by value. Bump `ARTWORK_MATCHER_VERSION` and deploy the worker first.
  8. Art production is a separate follow-up, prioritised by demand: locations, NPCs and monsters first.
  9. CI requires each genre to have an asset or an explicit awaiting-art entry.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: a `cyberpunk` vault NPC with cues matching a reviewed sci-fi NPC gets that art, with `reviewed-fallback` evidence. Demand records `cyberpunk`.
- **Negative / Error Path**: a `cyberpunk` vault **scene** has no fallback (type restriction), so it gets neutral atmosphere or a silhouette. An unknown or removed theme id gives `unknown`, which behaves as today. A worker receiving a genre outside the allowlist rejects the record.
- **Edge Case**: an asset tagged both `fantasy` and `pirate` matches a pirate vault as `exact`, never as a fallback. An exact match above the minimum threshold beats any fallback regardless of coverage (pin with a test). A pirate vault NPC with no pirate art gets a silhouette, not fantasy art (regression test for the accepted change). Light/dark theme variants resolve identically.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Tests (TDD)**
  - `genres.test.ts`: every `THEMES` id maps to a known genre; variants strip; `workspace`/unknown behaviour; fallback table entries reference valid genres and types.
  - `matching` tests: exact beats `reviewed-fallback`; the type restriction blocks a cyberpunk scene; a theme with no fallback reaches neutral atmosphere only.
  - `library` tests: cyberpunk/lancer/space-western NPCs and locations still select today's illustrations. Workspace still gets fantasy art. Pirate and steampunk return no illustration.
  - Catalogue coverage test: every genre in `ARTWORK_GENRES` has at least one seed asset or is in `AWAITING_ART_GENRES`, and no awaiting genre already has assets.
  - Demand tests: a `steampunk` request records `steampunk`; the removed `cyberpunk` special case is still honoured through the fallback.
  - **Cross-layer contract test** (worker): a payload built by the engine for a new genre is accepted by `artwork-demand.ts` validation and filterable in `artwork-demand-query.ts`, and an unknown genre is rejected.
- [ ] **Task 2: Engine**: add `genres.ts`, widen the catalogue enum, add the fallback branch and evidence ordering, switch `library.ts` / `generator-demand.ts` / `demand-origin.ts` to the canonical table, widen the telemetry allowlist and bump `ARTWORK_MATCHER_VERSION`.
- [ ] **Task 3: Web integration**: `artwork-resolver.ts` delegates; extend `artworkThemeForGenre`; confirm the admin curation filter lists new genres from report data.
- [ ] **Task 4: Edge cases & polish**: remove the now-dead maps and regex. Update `artwork-cue-assessment` snapshots if the evidence union changed. Record the worker-first deploy order in the PR description.
- [ ] **Task 5: Local Review (`codex-review`)**: Sweeps 0–8 on `git diff origin/staging...HEAD`. Pay particular attention to the sibling sweep: every theme → genre consumer and every genre allowlist. Then `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 6: Verification Gate**: below. Then deploy the worker (`deploy-worker` skill) before the web app is promoted.

---

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
bunx svelte-check --tsconfig ./tsconfig.json --threshold error # in apps/web
bun scripts/affected-workspaces.mjs                            # type-check engine + worker workspaces too
bun run fallow:audit
# Run codex-review (Sweeps 0-8) on git diff origin/staging...HEAD, then stamp:
bun scripts/codex-review-stamp.mjs
```
