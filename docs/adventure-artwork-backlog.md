# Demand-ranked adventure artwork curation (#5977 / #5399)

> **#5977 update:** Live gap triage now uses `GET /api/admin/artwork/gaps` (populated exclusively from public generator misses/fallbacks/partials via `POST /api/artwork-gaps`) and direct Studio publishing to D1 (`artwork_catalogue_assets`), replacing vocabulary draft releases and `/api/artwork-demand/v4` writes.

The backlog is a read-only developer tool over reviewed anonymous demand, not a generator, a live dashboard or a popularity ranking. It does not use AI, fetch images, call a worker, write observations, create issues or upload to R2.

## Attributed observations and unmet-demand ranking (#5868)

The Admin **Artwork → Unmet demand** view and `bun scripts/artwork-backlog.ts --priority` run the same calculation (`prioritiseArtworkDemand` in the artwork engine) over the admin export, which now contains legacy and v4 rows with `origin`, `signalKind`, `requestedGenre` and `matchedGenre`.

- **Score** = observations × signal weight × match deficiency, one factor per row, summed per subject (type, requested genre and reviewed cues). Defaults: generated 1×, encountered 3×; missing 100%, generic fallback 75%, partial 50%, exact 0% (fixed).
- **Current catalogue first.** Every row is re-evaluated against the supplied catalogue. A reviewed stand-in genre (cyberpunk → science fiction) earns at most partial. When an exact asset exists the subject leaves the queue and moves to the covered list; its observations stay in coverage.
- **Outside the score**, shown as diagnostics: historical or unknown origin, image delivery events, private or saved choices, vocabulary or detection gaps, unsupported genre mappings, non-evaluable and invalid rows. Since #5876 every world theme has its own genre; a request in a genre without art scores as missing unless a reviewed stand-in (for example science fiction for cyberpunk NPCs and places) gives partial credit. The view lists genres with no public art. Themes without a reviewed genre never report, which is not zero demand.
- **Raw and weighted together.** The view shows raw generated and encountered counts, the weighted contribution of each, the raw unmet top list next to the weighted top 20, generator share of the score, the largest single opportunity's share, and how the top list changes with equal weights, 2× and 5× encounters. Public generators send at most three observations per run, so a bulk generator is bounded per run and its influence stays visible.
- Counts are observations, not people, image views or accepted images. Weights change scores only; stored counts never change.

### Adjusting weights

Weights are hypotheses, not evidence. Change them in the Admin view or with `--weight-generated` / `--weight-encountered` and compare the sensitivity list before acting on a new ranking. Raise the encounter weight only when approved Adventure-led briefs prove more useful than generator-led ones; lower it if a few tables dominate. Retained/exported (3×) and unmet search (5×) remain hypotheses with no weight until those signals exist and repeat observations can be distinguished, so the same observation is never counted twice when it is upgraded.

```sh
curl --fail --silent --show-error 'https://oracle-proxy.espen-erlandsen.workers.dev/api/artwork-demand/v4?limit=100' > /tmp/artwork-demand-v4.json
bun scripts/artwork-backlog.ts /tmp/artwork-demand-v4.json --priority --format markdown
bun scripts/artwork-backlog.ts /tmp/artwork-demand-v4.json --priority --origin adventure --weight-encountered 2
```

The public v4 GET is capped at 100 rows; the Admin view reads up to 5,000 and reports totals over every row. The default CLI output (proposals) is unchanged and ignores the extra v4 fields.

### Vocabulary documents (`--vocabulary`)

Exported rows may name a reviewed vocabulary document (`vocabularyVersion`). Give the documents with `--vocabulary <file>` (repeatable); each is validated like the Worker validates it (schema, rules, fingerprint, superset of the bundled vocabulary), and an invalid file stops the run. Rows are judged under the document they name. Rows naming a document you did not supply are counted under the `unknown-vocabulary` diagnostic with `--priority`, and as rejected rows in the proposal report; they never produce proposals or scores.

```sh
bun scripts/artwork-backlog.ts /tmp/artwork-demand-v4.json --priority --vocabulary ./vocabulary.json
```

## Run a review

1. Export the corrected aggregate rows using the existing anonymous GET endpoint. After the classified worker and matcher are released, for example:

   ```sh
   curl --fail --silent --show-error 'https://oracle-proxy.espen-erlandsen.workers.dev/api/artwork-demand?source=versioned&status=all&displayStatus=not-observed&matcherVersion=8&limit=100' > /tmp/artwork-demand.json
   bun scripts/artwork-backlog.ts /tmp/artwork-demand.json --format markdown
   bun scripts/artwork-backlog.ts /tmp/artwork-demand.json > /tmp/artwork-backlog.json
   ```

   Use the **deployed** matcher version; the report records its own version and catalogue fingerprint. A query of 100 rows may be truncated: the API has a 100-signature limit and no pagination. Collect disjoint type/genre samples from the same period using `type=monster&genre=fantasy`, and so on, if a group dominates the global export. Do not mix overlapping exports taken at different times; duplicate equal signatures collapse, and conflicting records for a signature are rejected. Never use raw adventure snapshots for this tool. Older endpoints may contain unreviewed labels; the parser rejects the unsafe rows instead of copying those labels.

2. Supply another validated public catalogue with `--catalogue public-assets.json` if appropriate (default is checked-in seed). Filter proposals and review findings using `--type npc`, `--genre fantasy`, `--reason generate`, or another listed reason. The JSON evidence and aggregate sample totals remain complete for the supplied files; filters only affect the lists. `--limit 10` is the default (1–100). `--min-observations 5` is the default positive threshold; use a lower value only for exploration, e.g. synthetic fixture evaluation.
3. Review each proposed brief, including its mandatory cues, optional common context, estimated coverable observations, remaining incompatible variants, latest observation and reviewed assets with the same archetype/genre. Inspect actual existing artwork before approving. JSON preserves the safe supporting signatures, counts, observed classification and current direct candidate (plus a suitable alternative where ranking overlooked it).
4. Mark a decision by copying the stable proposal key into a local JSON map:

   ```json
   { "npc:fantasy:smith:human+smith:female": "approved" }
   ```

   Run with `--reviews decisions.json` to retain approval, deferral or rejection. The allowed states are `pending`, `approved`, `deferred`, and `rejected`. Approval does not generate or publish anything. Deferred/rejected proposals sort below actionable ones. A materially different set of mandatory cues has a different key and needs a fresh decision.

5. Generate **only approved** briefs via the repository's existing adventure artwork workflow, review the actual art and metadata, and register the approved asset. Re-run this same tool against the updated validated catalogue: adequately covered observed demand is retired from the generation queue; the original observations are never rewritten. Check the remaining variants again rather than generating the same asset twice.

## Candidate words (#5885)

Admin → Vaults → Artwork → **Candidate words** lists unknown structured concepts (`Role` and `Ancestry`) and AI `Visual cue` words. Structured `Role` and `Ancestry` candidates appear after 1 run on 1 UTC day; `Visual cue` and `Legacy` words appear only after 5 runs on 2 or more distinct UTC days. Environments are combined by default; use the environment filter to separate staging from production.

1. Open the view and sort by runs, or by **Art in genre** to find words where matching images could plausibly exist.
2. Judge each word. **Ignore** hides noise or anything inappropriate (use **Restore** to undo).
3. For a word worth keeping choose **Add to vocabulary**, pick a facet and copy the snippet. It names the file (`cues.ts` or `creature-cues.ts`) and the collections to extend. Words with no facet yet produce issue text instead.
4. Open a PR with the vocabulary change, tag catalogue assets that show it and bump `ARTWORK_MATCHER_VERSION`. Deploy the Worker before the client.
5. Once the PR is merged, choose **Mark as added**. This only records the decision (audited); it changes no vocabulary. Showing the word in the vocabulary in one flow comes with #5884.

## Interpreting evidence and ranking

- **Generate / vary**: current-matcher classified semantic catalogue gap, still uncovered after direct replay, sufficiently identified and above the minimum estimated coverable observation count. Existing same-archetype/genre assets make a meaningful, incompatible mandatory-facet gap a variation. A single high-count signature may still come from repeat play: more distinct signatures strengthen the evidence but do not establish independent players.
- **Review metadata**: the same-role NPC candidate lacks explicit ancestry/presentation/age metadata; inspect the artwork and add or correct labels if the image actually fits before making another picture. Do not label a conflicting image merely to increase matching.
- **Review vocabulary**: reviewed taxonomy is insufficient. The anonymous export intentionally does not contain unknown private labels. A reviewer can inspect their own local visible-state diagnostics and decide whether a concept such as diplomat warrants a new reviewed role or synonym; an incidental detail such as a blue headscarf normally does not warrant a distinct image. Neither can be reconstructed from anonymous records. This tool does not expand the vocabulary or upload local text.
- **Improve resolver / investigate detection**: an otherwise suitable direct image exists but the same-version resolution missed it, another approved candidate meets required facets but was outranked, or evidence is ambiguous/insufficient. A historical scene that only mentions a temple is not evidence of a missing ritual image. A classified explicit ritual with location fallback can be a real scene gap.
- **Defer**: low-volume or insufficiently reusable proposal; not an automatic generation request. **Resolved** means a former current-matcher catalogue gap is now supported by an adequate direct candidate under a new catalogue. Legacy, other-matcher, invalid, private/saved selections, and terminal delivery records are separate dispositions; none drives new generation. A historical direct candidate is not proof the old issue was genuine or resolved.

Archetypes use the same typed, reviewed cue partition as the matcher. NPCs group by specific role (or a generic role when there is no specific role), creatures by species or specific family, scenes by event, locations by physical destination or landscape, and atmospheres by weather/lighting/mood/time. Setting and incidental context do not turn a smith or wolf into many independent requests. Hard ancestry, presentation, age, creature size/form, and other mandatory matcher facets remain distinct. For each archetype and genre the tool considers at most 32 highest-count **observed** variants. It picks the variant estimated to cover the greatest number of still-uncovered observations using compatible mandatory cues, including less-specific requests, and reports remaining observations and search truncation. It does not merge incompatible variants or multiply counts. Optional context is common to the covered requests; visual coverage must be checked on the actual generated image. One brief per archetype per run keeps the queue small, with actionable briefs ranked by estimated coverable observations, distinct signatures, latest seen and stable key. No fabricated recent-window counts are inferred from the aggregate's last-seen timestamp.

Counts are **observations**, not people, sessions, render events or unique requests. The absolute and relative unmet-cue metric covers only the supplied current-matcher catalogue-evaluable sample: covered + resolved + unresolved required-facet gaps (including possible metadata fixes). Inconsistent resolver and detection/vocabulary evidence do not enter that denominator. Historical and display observations are counted separately. A zero denominator yields null/n/a, never 0% unmet demand. This is not a sample of all player activity or a confidence probability; sparse, capped or old exports may be unrepresentative. Zero monster rows are not proof of zero creature demand.

## Baseline and verification, 1 December 2026

Read-only anonymous GET `status=all&limit=100` against the then-deployed Oracle Proxy returned 41 legacy signatures, no classified/versioned fields. Nine rows failed safe replay validation. Of the 32 accepted signatures (120 historical observations), 36 observations had a suitable direct public candidate on current seed replay and 84 had no adequate candidate. All were **historical**; current-matcher catalogue-evaluable denominator was zero, unmet share n/a, and zero generation-ready proposals were emitted. No raw response, unknown label or private identifier is included in this report. This is a legacy export sample, not a measure of true unmet demand. The requested classified GET v3 route returned HTTP 405.

Synthetic verification uses the 40 independently labelled visible-state fixtures and the actual shared live resolver/public payload contract; the separate disposable in-memory D1 integration test verifies real classified POST/GET shape, count retention, duplicate replay and a five-observation wolf proposal (synthetic, not live user demand). See [artwork evaluation](adventure-artwork-evaluation.md). The retrospective 39-case baseline in #5388 had 32/39 correct selection decisions, 14/16 direct reuse, 5/25 hard conflicts and no observable gap classification. The current 40-case corpus has 39/40 correct decisions, 16/16 direct reuse, 0/21 hard conflicts and 40/40 correct gap classification; detection precision/recall are both 37/37, compared to baseline 34/38 and 34/36. The one new fixture means the denominators are not identical. The unchanged 138 reviewed assets include zero monsters. These synthetic results are not a measure of live AI or visual quality.

**Remaining staging gate:** #5398 merged while this branch was in development; corrected classified telemetry was not available from the sampled deployed endpoint during verification. Do not deploy or send test observations to shared staging/production D1 as part of this PR. After the corrected worker/client are released, use the disposable representative real-play walkthrough in [artwork evaluation](adventure-artwork-evaluation.md#staging-smoke-checklist-manual-no-ci-live-model) with isolated test aggregation (or separately authorised existing opt-in telemetry), capture only the corrected anonymous aggregate above, and rerun the report. Record build/catalogue/matcher and the sample limitations. No real-play or live-model verification is claimed here.

## Portrait composition diversity & targeting underrepresented compositions (#5944)

### Root cause of earlier repetition

Earlier character (`npc`) generation prompts converged on nearly identical chest-up/half-body portraits because of two gaps in the curation pipeline:

1. **Hardcoded framing boilerplate**: `housePrompt()` (`apps/web/src/lib/services/admin/artwork-curation.ts`), `curation-proposals.ts`, and `.agent/skills/adventure-artwork/SKILL.md` prepended `"expressive bust or half-body"` to every NPC prompt, locking models into repetitive frontal bust crops.
2. **Missing axis guidance**: Prompts did not specify pose/action, framing, camera angle, expression, age, physique, gender presentation, or lighting mood when the proposal left them open, allowing models to fall back to default adult, eye-level, neutral-expression stances.

### How underrepresented compositions are targeted

`planNpcPortraitComposition()` (`packages/adventure-artwork-engine/src/portrait-diversity.ts`) replaces the fixed bust boilerplate for `npc` proposals with collection-aware, deterministic planning across all 8 axes (`pose`, `framing`, `cameraAngle`, `expression`, `age`, `physique`, `genderPresentation`, `lightingMood`):

- **Role-compatible, genre-appropriate pools**: Each mapped role draws from 3–4 compatible poses (with a 6-pose general fallback pool for unmapped roles) and adapts wording between tech/modern genres (`cyberpunk`, `science-fiction`, `contemporary`, `mecha`, `space-western`, `superhero`, `post-apocalyptic`) and historical/fantasy genres.
- **Collection-aware anti-clustering**: `inspectPortraitCollectionCoverage(catalogue, genre)` counts active NPC assets in the target genre. When `provenance.intendedComposition` is present, its recorded axes and `(pose, framing)` / `(cameraAngle, framing)` pairs are tallied directly; for legacy assets without `intendedComposition` (such as `seedArtwork`), heuristics detect bust/half-body boilerplate (`medium-close` / `waist-up`), `eye-level` defaults, and demographic `adult` bias so new prompts actively shift toward underrepresented crops, angles, ages, and presentations.
- **Explicit-description precedence**: Explicit cues in the proposal (`elder`, `aged`, `young`, `male`, `female`, `androgynous`, `dwarf`, `elf`, `bearded`, `armoured`, `sunlit`, `exterior`, `neon-lit`, etc.) lock compatible choices and are never overridden, contradicted, or awkwardly duplicated.
- **Deterministic cycling & provenance**: Repeated calls with the same `(proposal, catalogue, variantIndex, seed)` produce the exact same plan; clicking **Vary composition** in Artwork Studio increments `variantIndex` to cycle through underrepresented combinations. Studio snapshots the requested composition at generation time into `provenance.intendedComposition` for `npc` assets only—keeping _requested_ composition distinct from observed matcher cues (`demographicCues`, `featureCues`) without assuming automatic prompt compliance.
