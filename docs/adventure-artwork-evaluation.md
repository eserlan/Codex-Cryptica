# Solo Adventure artwork evaluation (#5388)

This is a deliberately offline, deterministic diagnostic baseline for the artwork quality epic (#5387). It is **not** a live-model benchmark, a visual QA pass or a measure of production player satisfaction. No gameplay code, catalogue metadata or telemetry is changed by this work (Solo Adventure Mode emits zero network telemetry since #5977, and structured kebab-case cues match openly against D1 `artwork_catalogue_assets`).

## Reproduce

From the repository root, after `bun install --frozen-lockfile`:

```sh
bun scripts/artwork-eval.ts > /tmp/artwork-evaluation.json
bun test scripts/artwork-eval.test.ts
```

The first command evaluates the committed, entirely synthetic fixtures against the **current** approved seed catalogue using the same `summarizeArtworkCues`, `selectPresentNpcPortrait` and `currentPlaceSelection` functions as the app. It does not make network requests or submit demand. The second command gates the evaluation harness itself, including positive and negative paths; known product defects are **reported**, not CI failures in this first issue.

Each case declares a focal subject and expected visible subject count, required/optional/forbidden cues, independently labelled suitable asset IDs (or abstention), explicitly permitted fallback IDs, known incompatible cues/IDs, expected gap kind and a rationale. Inspect the individual results to see the actual selected ID, reported IDs, normalised and unmapped cues, missed/forbidden cues, hard conflicts, result layer, expected labels and reasons. The evaluation corpus is small and intentionally includes hard cases, rather than sampling typical production frequency.

- **Detection precision / recall**: correct focal subject slots divided by observed / expected focal slots. Wrong NPC/monster category counts penalise precision and recall; unrelated location/atmosphere slots in a focal NPC case are not assessed. Counts use a one-subject or absence case, with a deliberate repeated-identity case. Detection by itself does not establish usable visual details.
- **Required cue recall**: required cues recovered from the diagnostic's known, unmapped or demographic fields divided by authored required cues. Unmapped cues are evidence of detection, not proof that the matcher uses them. Forbidden cues are separately counted.
- **Suitable selection**: independently labelled suitable candidate among selections made; permitted fallbacks and abstention are not credited as suitable selections. At the original baseline scene/atmosphere results were diagnostic-only and creatures used the NPC selector. The follow-ups now evaluate the real shared environment and creature resolution paths; these are still not proof that images loaded.
- **Direct asset reuse**: suitable candidates among cases with a labelled direct catalogue asset present and approved. This separates asset availability from suitability. Private image, unsupported genre, insufficient information and absence are excluded. When the catalogue evolves, update independent labels after reviewing new image content; do not blindly mark engine outputs as suitable.
- **Hard conflict / fallback**: selections with fixture-labelled incompatible cues/IDs or a monster receiving a humanoid portrait, and selections that are permitted fallbacks or a cross-type location scene fallback, respectively. A fallback can still be unsuitable; a scene hit must not be credited to a location asset.
- **Selection decision accuracy**: either suitable direct selection, permitted fallback/abstention for a gap, or correct abstention in an absence case. This is deliberately separate from detection; no monster selections can be appropriate abstention without being successful monster detections.
- **Pre-classification pass**: exact expected count and category, all required/no forbidden cues, expected resolved genre, correct selection decision and no selector/diagnostic disagreement. Gap-reason accuracy is not yet measurable because the current app exposes only matched ID or null; the report returns zero classification coverage and null accuracy, not a guessed classification. Zero denominators yield null.
- Genre groups use independently labelled expectations, including unsupported/unknown separate from neutral. They are **not** broad real-world genre benchmarks. Results are deterministic for a fixed catalogue and fixtures; names and image paths are synthetic, and private selection sources are reported generically.

## Baseline, 30 November 2026

Staging base `ee16975868618e4c02dafd28f4c6e6dca2ae89e3`: 138 approved seed assets (73 NPC, 43 location, 6 scene, 16 atmosphere, 0 monster). 39 authored cases. Ratios give numerator/denominator; dash means no denominator.

| Focal subject |  Cases | Detection precision | Detection recall | Cue recall | Suitable selected | Hard conflicts | Fallbacks | Correct selection decision | Pre-classification pass |
| ------------- | -----: | ------------------: | ---------------: | ---------: | ----------------: | -------------: | --------: | -------------------------: | ----------------------: |
| NPC           |     15 |               14/15 |            14/14 |      23/25 |              6/11 |           3/11 |      1/11 |                      11/15 |                    7/15 |
| Monster       |      5 |                 3/5 |              3/5 |        0/5 |                 — |              — |         — |                        5/5 |                     0/5 |
| Location      |      9 |                 9/9 |              9/9 |      14/15 |               5/7 |            2/7 |       0/7 |                        7/9 |                     6/9 |
| Scene         |      4 |                 3/4 |              3/3 |        2/5 |               2/4 |            0/4 |       1/4 |                        3/4 |                     0/4 |
| Atmosphere    |      6 |                 5/5 |              5/5 |      10/10 |               3/3 |            0/3 |       0/3 |                        6/6 |                     6/6 |
| **Total**     | **39** |           **34/38** |        **34/36** |  **49/60** |         **16/25** |       **5/25** |  **2/25** |                  **32/39** |               **19/39** |

| Expected genre  | Cases | Detection precision | Detection recall | Cue recall | Suitable selected | Pre-classification pass |
| --------------- | ----: | ------------------: | ---------------: | ---------: | ----------------: | ----------------------: |
| Fantasy         |    29 |               24/28 |            24/26 |      34/45 |             10/19 |                   10/29 |
| Contemporary    |     2 |                 2/2 |              2/2 |        3/3 |               2/2 |                     2/2 |
| Science fiction |     2 |                 2/2 |              2/2 |        3/3 |               1/1 |                     2/2 |
| Horror          |     2 |                 2/2 |              2/2 |        3/3 |               2/2 |                     2/2 |
| Neutral         |     3 |                 3/3 |              3/3 |        5/5 |               1/1 |                     3/3 |
| Unsupported     |     1 |                 1/1 |              1/1 |        1/1 |                 — |                     0/1 |

Fourteen of sixteen directly covered cases selected their labelled catalogue image. Two mismatched catalogue images (foggy-dawn forest selection and NPC role), five total hard-conflict selections, two omitted creature slots and one selector/diagnostic disagreement expose opportunities independent of catalogue growth. Gap-reason coverage: **0/39**; accuracy unavailable.

### Counterexamples to preserve

| Fixture                                                  | Observed                                                     | Expected / follow-up                                                                 |
| -------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| npc-orc-wizard                                           | Elf wizard                                                   | Abstain rather than contradict ancestry (#5391)                                      |
| npc-female-dwarf-smith                                   | Human smith                                                  | Abstain; missing ancestry/role combination (#5391, #5395)                            |
| npc-other-person-role                                    | Human wizard                                                 | Human smith; do not attribute another person's role (#5392)                          |
| npc-negated-ancestry                                     | `orc` extracted despite negation                             | No orc cue (#5392)                                                                   |
| npc-unmapped-smuggler                                    | Merchant fallback; smuggler cue lost                         | Retain archetype, distinguish fallback and vocabulary gap (#5392, #5394)             |
| npc-vault-image                                          | Vault portrait selected; diagnostic reports catalogue worker | Shared subject and provenance (#5389)                                                |
| npc-repeated-identity                                    | Two diagnostic entries for one canonical record              | One subject (#5389)                                                                  |
| location-forest-fog-dawn                                 | Daytime forest                                               | Existing dawn/fog forest (#5391)                                                     |
| location-town-hall                                       | Industrial workshop                                          | Uncovered civic hall distinct from workshop (#5391, #5394)                           |
| location-unknown-theme                                   | Resolved neutral                                             | Explicit unsupported/unknown genre (#5391)                                           |
| monster-wolf-prose, monster-giant-spider                 | Classified as NPC                                            | Creature subjects (#5393)                                                            |
| monster-ooze, monster-canonical-dragon, monster-skeleton | Creature slot but actual species cue absent                  | Preserve useful generic creature archetypes (#5393)                                  |
| scene-ritual, scene-ambush                               | Suitable ID but event cue absent                             | Distinct structured event detected and actually rendered (#5396)                     |
| scene-ordinary-temple                                    | Ritual despite no ritual                                     | Abstain from specific scene (#5396)                                                  |
| scene-town-fallback                                      | Location artwork recorded as scene                           | Explicit fallback provenance, preserve actual event cue (#5394, #5396)               |
| atmosphere-fantasy-fog-night                             | No atmosphere                                                | Record genuine gap or approved compatible neutral fallback, not a hit (#5391, #5396) |

The baseline freezes the **observations in this document**, not the defects in the tests. Subsequent PRs should add an enforced regression assertion for their fixed case(s), run the corpus, and record the before/after counts with catalogue revision. Do not loosen case expectations merely because the matcher disagrees. The corpus alone does not verify GM output quality, catalogue-load timing or actual rendering/demand delivery.

## Follow-up: unified subject resolution (#5389)

Same 39 synthetic fixtures and the same 138 eligible seed assets as the baseline above (no scoring or catalogue changes).

| Metric                             | #5388 baseline | #5389 |
| ---------------------------------- | -------------: | ----: |
| Pre-classification passes          |          19/39 | 21/39 |
| Suitable selections                |          16/25 | 16/25 |
| Selection/diagnostic disagreements |              1 |     0 |

Repeated linked NPC facts now resolve once, and a private portrait is reported as a private selection instead of a catalogue candidate. Operational abstentions (disabled, dismissed, invalid/missing source, unavailable saved choice) are excluded from demand rather than sent as missing catalogue images. Catalogue candidacy is shown separately from local selection; neither indicates successful delivery. Catalogue readiness, ranking, monster and scene quality remain separate issues.

## Follow-up: typed compatibility and genre resolution (#5391)

Replayed staging commit `b895d36` before modification and the new matcher against the unchanged 138 approved seed assets (seed blob `6e32b4c934d5103b425b80e2b1c55140b596d2b3`).
The updated corpus adds one unsupported Pirate world case, distinguishes an unknown theme from a known unsupported style, and normalises the existing town-hall expectation to the new reviewed `town-hall` cue. The suitability labels and assets remain unchanged.

| Metric                             | Before | After |
| ---------------------------------- | -----: | ----: |
| Correct selection decisions        |  32/39 | 37/40 |
| Pre-classification passes          |  21/39 | 27/40 |
| Suitable selections                |  16/25 | 17/23 |
| Direct asset reuse                 |  14/16 | 15/16 |
| Fixture-labelled hard conflicts    |   5/25 |  1/23 |
| Genre resolution                   |  38/39 | 40/40 |
| Selection/diagnostic disagreements |      0 |     0 |

New enforced seed replays cover the orc wizard, female dwarf smith, misty dawn forest, civic hall, fantasy market, unknown and unsupported style, and neutral fog. The matcher abstains for explicitly incompatible identities and requires primary overlap; a generic candidate with missing identity or context is marked partial in local match evidence. A location fallback is not a suitable scene.

Remaining failures still include reference/negation errors in older prose-derived NPC cues (#5392), a generic goblin merchant candidate without matching ancestry evidence, missing monster and scene-specific vocabulary, and no quality/gap classification. These are not correctness claims or reasons to relax the labelled expectations. Scene/atmosphere still have diagnostic-only results; this replay is not a live-model or visual-delivery test.

### Matching contract

- Role, ancestry and location type are primary; settlement context, framing, mood and weather/time are distinct dimensions. Atmosphere uses mood/weather as its primary anchor. Specific unknown civic halls must not borrow an industrial asset merely because both are in town.
- Single, explicit contradictory ancestry, gender or age and non-overlapping known specific roles exclude an NPC candidate. Unlabelled metadata is not proof of compatibility: the evidence reports missing requested cues and additional primary cues. A single named non-human ancestry also excludes a portrait with no ancestry label, since untagged portraits show humans in practice; the caller then falls back to a silhouette (matcher version 10). Untagged portraits still serve human or unspecified subjects. A further reviewed role on a portrait does not make it partial once the requested role matched; an extra ancestry, or an extra role when no role was requested, still does. Conflicting/ambiguous query identity does not establish a single hard constraint.
- Use the semantic vault world theme (the same `genreForTheme` mapping used for adventure grounding), never the app appearance or an inferred private setting. Sessions currently have no independent persisted genre field. Workspace is neutral; missing/unrecognised theme is unknown; recognised styles without reviewed visual correspondence are unsupported (including Pirate, Western, Steampunk, Lancer, Cyberpunk, Space Western, Superhero and Post-Apocalyptic). The supported fantasy, contemporary, science-fiction and horror styles use their reviewed catalogue genres. Only explicitly neutral atmospheres can fall back across genres; an exact genre match takes precedence. Unsupported/unknown genre observations are not posted as demand.
- Score evidence is deterministic and tied by asset ID. It describes a catalogue candidate only, not overall quality, an effective saved choice, or successful image delivery. Existing explicitly saved artwork intent and private images are not rewritten. Matcher version 2 distinguishes new observations from earlier versions.

## Staging smoke checklist (manual, no CI live model)

Use a disposable synthetic adventure in staging; do not export or post a real player's private campaign text. Record catalogue/build and GM model versions, actual structured visible output, and observed (not simulated) result per step. Do not enable additional telemetry or change production flags to run this check.

1. Start a fantasy adventure with a linked canonical character with an existing vault image and an explicitly described NPC (e.g. elf ranger). Ask to encounter them, commit the turn, and record the visible cues/identity and actual image shown. Open Adventure tools and compare matching details to the real selection.
2. Encounter an orc wizard and a dwarf smith. Capture whether the actual portrait contradicts ancestry, whether the diagnostic candidate agrees, and whether a catalogue gap is identified rather than merely recording a hit.
3. Visit a daytime forest, then a misty forest at dawn; compare selected asset IDs/visuals. Visit a town hall and check incorrect or honest fallback. Verify the linked location's existing private image is not displaced.
4. Commit an ordinary temple visit and a ritual; then a road ambush. Compare scene cue and actual rendered artwork, not only a location image or diagnostic match. Repeat on mobile and desktop; check the inline transcript/sidebar without duplication.
5. Encounter a wolf, an ooze and a canonical Creature; ensure a generic visual subject is detected and a creature is not rendered as an unrelated humanoid. Leave the location and verify it no longer appears present.
6. Trigger a slow catalogue load/reload, repeat a subject, and toggle artwork off. Inspect the existing opt-in demand network payload/result only where enabled; confirm no false miss before readiness, appropriate deduplication, type/genre/outcome (when implemented), no private names, paths or identifiers. Read back anonymised aggregate observations without claiming individual user/session counts.
7. Check neutral/workspace and unknown themes. Compare a reference-supported scene with genuine missing artwork; distinguish vocabulary and detection errors from actual catalogue gaps. Record explicit limitations of the current UI/result schema rather than guessing.

This checklist is a release-evaluation recipe for later epic work, not a claim that the current five-subject UI pipeline passes it.

## Follow-up: reviewed NPC metadata (#5395)

The parent seed contains 138 approved assets, including 73 NPC portraits. All 146 published NPC preview/display variants were reviewed and verified against their SHA-256, size and dimensions. The metadata-only transition retained every existing ID, version, variant, credit and review record. See [catalogue coverage](ADVENTURE_ARTWORK_CATALOG.md) for the actual genre, role, ancestry and apparent presentation/age gaps. The two nonhuman portraits with uncertain presentation and age remain unlabelled; other ambiguous dimensions remain unspecified.

Replay of the same 40 independently labelled fixtures (parent `e922f868`, suitability set corrected only for the two exchanged contemporary ranger/archivist illustrations):

| Metric                         | Before | After |
| ------------------------------ | -----: | ----: |
| Correct selection decisions    |  38/40 | 38/40 |
| Pre-classification passes      |  34/40 | 34/40 |
| Suitable selections / selected |  18/23 | 18/22 |
| Direct asset reuse             |  16/16 | 16/16 |
| Hard-conflict selections       |   0/23 |  0/22 |
| Fallback selections            |   3/23 |  2/22 |
| Gap reason accuracy            |  38/40 | 38/40 |

The explicit unknown smuggler descriptor now abstains instead of substituting a role based only on ancestry; its vocabulary gap remains visible. The regression cases additionally exercise real duplicate role/age/presentation variants and the corrected contemporary security, archivist and medic portraits. Existing unknown/partial demographic inputs and saved image overrides remain supported.

## Follow-up: committed scene and atmosphere artwork (#5396)

The same 40 labelled cases now exercise the real environment selector, not a diagnostics-only scene/atmosphere path. The six scene pictures have event anchors distinct from their setting; all 44 preview/display variants of the 22 scene and atmosphere assets were visually inspected and verified. No image bytes or saved choices were modified.

| Metric                         | Before | After |
| ------------------------------ | -----: | ----: |
| Correct selection decisions    |  38/40 | 39/40 |
| Pre-classification passes      |  34/40 | 38/40 |
| Suitable selections / selected |  18/22 | 18/21 |
| Direct asset reuse             |  16/16 | 16/16 |
| Hard-conflict selections       |   0/22 |  0/21 |
| Fallback selections            |   2/22 |  2/21 |
| Gap reason accuracy            |  38/40 | 40/40 |
| Scene selection decisions      |      — |   4/4 |
| Atmosphere selection decisions |      — |   6/6 |

The remaining selection error is the existing goblin merchant portrait gap. These deterministic fixtures do not measure live GM output accuracy. Regression tests cover structured and legacy beats, unknown atmosphere vocabulary, explicit clears, place persistence, private fallback, committed transcript replay, disabled artwork and display failures. Chromium component smoke (actual current and transcript components, local test image loader) verified desktop 1440 × 900 and mobile 390 × 844 layouts, event → atmosphere → private location transitions and no horizontal overflow. This is not a production or live-model end-to-end test.

## Follow-up: compatible monster catalogue and creature artwork (#5397)

The released seed remains 138 reviewed assets, including zero monsters. Against that unchanged seed, the 40-case replay retains 39/40 correct selection decisions, 16/16 direct asset reuse, 0/21 hard conflicts and 40/40 correct gap classifications. All five monster cases detect the subject and abstain appropriately (5/5), so the released seed cannot demonstrate stock monster reuse. Separate synthetic fixtures prove genuine wolf/spider catalogue selection, strict species/family/size/form/genre compatibility, shared selection and diagnostics, private Vault precedence, disabled/dismissed artwork, safe historical presence and stable subject identity, plus image failure handling. Synthetic asset records are test-only, not published catalogue entries.

## Follow-up: demand-ranked curation (#5399)

The same 138 reviewed assets and 40 synthetic fixtures retain 39/40 correct selection decisions, 16/16 direct asset reuse, 0/21 hard-conflict selections and 40/40 correct gap classifications. See [the curation workflow and anonymous legacy sample baseline](adventure-artwork-backlog.md). Curation introduces no matching or generation-time changes; the tool converts corrected observations into reviewable briefs, not automatic art generation. Staging real-play verification and a classified aggregate sample remain release follow-ups.

## Follow-up: identity-aware matching and end-to-end representation coverage (#5964)

Matcher version `12` extends NPC matching (`packages/adventure-artwork-engine/src/identity-matching.ts`, `matching.ts`, `matching-score.ts`, `demand-replay.ts`, and `identity-demand-replay.ts`) to consume approved/adjusted `#5963` identity metadata (`provenance.intendedIdentity` for explicit fictional `nationality`/`culturalHeritage` and `review.identityReview.visibleFeatures` for reviewed `complexion`/`hairColour`/`hairTexture`), while keeping the `138` frozen `seedArtwork` assets unchanged (`73` NPC portraits, all `unlabelled` for `identityReview`).

### Bounded offline reproduction

```sh
bun scripts/artwork-identity-eval.ts > /tmp/artwork-identity-evaluation.json
bun test scripts/artwork-identity-eval.test.ts
```

Optional flags `--identity-export <path>` and `--catalogue <path>` evaluate an approved admin D1 identity export (`GET /api/admin/artwork/demand/identity`) and reviewed catalogue JSON completely offline. Zero live synthetic telemetry is transmitted and zero images are generated.

### Before / after comparison (baseline vs. `#5955` generic diversity vs. `#5964`)

| Dimension                                                                                   | `#5399` / `#5955` baseline (`v11`)                                                                       | `#5964` identity-aware (`v12`)                                                                                                                            |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Existing 40-case seed baseline (`evaluateArtworkCorpus`)                                    | `37/40` selection decisions, `16/16` direct reuse, `0/23` hard conflicts                                 | `37/40` selection decisions, `16/16` direct reuse, `0/23` hard conflicts (no regression)                                                                  |
| Synthetic E2E identity suite (`7` fixtures across `6` scenarios)                            | `3/7` parity only (ignored `intendedIdentity` and `visibleFeatures`; claimed exact on unlabelled legacy) | `7/7` pass, `0` hard conflicts, `0` PII leaks                                                                                                             |
| Explicit visual feature conflict (e.g. `dark-brown`/`coily` vs. reviewed `pale`/`straight`) | Selected contradictory portrait or broke ties by asset ID                                                | Excludes explicit reviewed contradiction; selects compatible portrait or abstains (`null` → silhouette)                                                   |
| Cultural context (`nationality` / `culturalHeritage`) vs. appearance                        | Discarded after `#5963` curation                                                                         | `intendedIdentity` ranks matching context (`+5`) ahead of unlabelled (`0`) and mismatched (`-2`) without ever hard-rejecting                              |
| Unlabelled legacy NPCs under explicit identity requests                                     | Claimed `"complete"` / `"exact"` coverage                                                                | Remain usable as `"partial"` fallback (`identityCoverage: "unlabelled"`), never claiming `"exact"` identity coverage                                      |
| `#5955` generic facial diversity vs. demand-driven `#5964`                                  | Varied faces across generic portraits without tracking unmet identity demand                             | Preserves requested cultural/visual identity through `#5959`→`#5960`→`#5961`→`#5963`→`#5964` while keeping generic diversity when demand is `unspecified` |

### Failure cases & epistemic guardrails

- **Visual review cannot verify nationality or ethnicity**: Human `identityReview` verifies only observable `visibleFeatures` (`complexion`, `hairColour`, `hairTexture`, `apparentAge`, `presentation`). Fictional `nationality` and `culturalHeritage` live strictly in `provenance.intendedIdentity` and never infer or conflict with skin/hair features.
- **Abstention over misrepresentation**: When only reviewed portraits with explicitly incompatible `visibleFeatures` exist for an explicit visual request (for example `pale`/`straight` vs. `dark-brown`/`coily`), v12 abstains (`null` → silhouette) rather than displaying a contradictory face.
- **Unverified or prose-only records**: `reviewState === "unverified"` and `provenance.visualIdentity` LLM prose are ignored by `readApprovedAssetIdentity`; those assets remain usable as unlabelled fallbacks until reviewed.
- **Hard-facet precedence**: `specificRole`, `genericRole`, `fantasyAncestry` (including `orc`/`dwarf` non-human abstention), `gender`, and `age` always outrank all identity bonuses. Private `entity.image` and saved `ArtworkAssociation` overrides remain untouched.

### Go / no-go recommendation

**Go (conditional on human `identityReview` gating for new releases):** Ship `ARTWORK_MATCHER_VERSION = 12` (recording production's `v11` pair in `RELEASED_DEMAND_VERSIONS`). Existing unlabelled seed assets suffer zero regressions and now report honest `"partial"` coverage under explicit identity requests, while new D1 Studio portraits gain identity-aware ranking and visual-contradiction protection once their `review.identityReview` is marked `"approved"` or `"adjusted"`. Do **not** auto-mark `identityReview` from LLM output (`provenance.visualIdentity`).

### Documented remaining gaps

1. **Individual NPC portrait fidelity**: Catalogue matching selects reusable archetype and reviewed visual-trait bands, not bespoke individual likenesses, specific scar/eye/outfit combinations, or cross-scene continuity (which remain private Vault image / snapshot workflows).
2. **Legacy unreviewed seed (`73` NPC portraits)**: All `73` NPC portraits in the `138`-asset frozen seed lack `intendedIdentity` and `identityReview`, so they serve as `"partial"` generic fallbacks (`identityCoverage: "unlabelled"`) until reviewed in D1.
3. **Suppressed & excluded demand**: `#5960` suppresses rare cells (`< 5` observations or `< 2` UTC days) and excludes Solo Adventure, Vault, and in-app campaign generation; zero D1 rows do not imply zero demand.
4. **Unbundled specific roles**: Specific roles outside `BUNDLED_ARTWORK_VOCABULARY` (such as `forensic-accountant`) require candidate promotion into a dynamic vocabulary release and tagged assets before direct role matching resolves without fallback.
5. **Multi-facet intersectionality**: Single-facet D1 aggregation (`artwork_identity_demand`) prevents re-identification, leaving multi-facet cross-tabs (`age` × `complexion` × `hairTexture` × `nationality`) verified via synthetic fixtures and operator review rather than D1 cross-tabs.
