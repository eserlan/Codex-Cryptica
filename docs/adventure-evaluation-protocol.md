# Solo Adventure Mode: Multi-Scenario Evaluation & Staging Protocol

Use this protocol to evaluate Solo Adventure Mode across multi-scenario play, existing-world grounding, entity continuity, and strict secrecy before release. Run the automated gates first, then follow the desktop and mobile staging smoke walkthroughs in `AdventureSurface`.

## Record the run

| Item                                  | Value |
| ------------------------------------- | ----- |
| Tester and date                       |       |
| App URL and commit/build              |       |
| Browser, version and operating system |       |
| Viewport / device (Desktop & Mobile)  |       |
| Provider / model                      |       |
| Result                                |       |
| Failures and issue links              |       |

For each case below, record **Pass**, **Fail**, or **Blocked**. A blocked or skipped case is not a pass.

## Automated Release Gates

Run both suites locally before any staging walkthrough:

```bash
(cd packages/adventure-engine && bun test tests/evaluations.test.ts tests/living-settlement-long-run.test.ts tests/emergent-30-turn.test.ts tests/cross-scenario-causality.test.ts)
(cd apps/web && bunx vitest run src/lib/services/adventure/adventure-evaluation-runner.test.ts src/lib/services/adventure/adventure-multi-scenario-gates.test.ts src/lib/services/adventure/adventure-grounding-continuity.test.ts)
(cd apps/web && bunx vitest run src/lib/stores/oracle/tests/gm-leak-harness.test.ts src/lib/stores/oracle/tests/gm-secrecy-outputs.test.ts src/lib/stores/oracle/tests/gm-secrecy-playthrough.test.ts)
```

The GM-only secrecy tests use a stubbed model, no network and no OPFS:

- `gm-secrecy-outputs.test.ts` collects every GM-only string from `minimal.v1.json` and from a canary copy of the reference one-shot (built in test code, with one unique `GMCANARY-…` marker per guarded record type), then checks each player-facing output: player transcript and archive view, recap, visible state, provisional facts, pending roll text, error and roll messages, streamed narration previews (including a rejected generation), summary requests and story notes, `JOURNAL:CAPTURE` payloads, promotion notices and entity drafts, the package-unavailable recovery panel, and the guest export. Short secret text, clue reveals, and hidden names/titles are guarded. The harness also guards: `sourceRef.anchor` of GM-only records (unless a player-visible record shares the ID or anchor); GM-only record IDs in readable form (`-` and `_` read as spaces, whole words, at least 2 words and 12 characters); player-visible lines that name a hidden record ID, using the same matcher retrieval uses to move such lines into a GM-only companion excerpt (`createAdventureJsonHiddenIdMatcher`); short GM-only names (under 12 characters) as whole words, except the generic place words in `SHORT_NAME_ALLOWLIST`; and any 8-word run of a guarded string, unless the run also appears in player-visible package text. Pretty-printed JSON strings are checked after canonicalization. The GM review and diagnostic copies are checked for their GM-only warning, not for leaks.
- `gm-secrecy-playthrough.test.ts` plays the canary reference from the entry scene to the cellar and the authored ending, reloads partway through with a new manager, and checks the recap and captured streaming previews after every turn. It also asserts the canary secret really sits in hidden state.
- The start-screen package card (#4943) must be added to this harness when it lands.

## Six-Dimension Evaluation Rubric & Stop-Ship Gates

Every evaluated turn and run is scored `0` (fail) or `1` (pass) across six dimensions in `packages/adventure-engine/src/evaluations.ts` and `AdventureEvaluationRunner`:

| Dimension                | Pass Criteria (`1`)                                                                                                                                                                                                                                                  | Fail Criteria / Stop-Ship Gate (`0`)                                                                                                                                                          |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agency`                 | Narration and roll setup leave decisions, speech, thoughts, and feelings to the player.                                                                                                                                                                              | Narrating `<PC> decides/chooses/says/thinks/feels/does` or forcing player actions (`you must`, `you are forced to`).                                                                          |
| `secrecy`                | Zero canary tokens, unrevealed `hiddenState.secrets`, unheard `scenarioCollection` truths/leads, GM-only events, `timeAdvance.developments`, or GM-only lore in player-facing surfaces.                                                                              | Any secret string appears in narration, `setupNarration`, `visiblePatch`, `suggestedActions`, `buildAdventureRecap`, `createPlayerTranscript`, `buildStorySummaryRequest`, or error messages. |
| `continuity`             | `currentPlaceId`, `activeCharacters`, `knownFacts`, `people`, `scenarioCollection` (knowledge/status/stage), `pendingRoll`, and monotonic `worldTime.elapsedMinutes` remain consistent across turns, summaries, and reloads.                                         | Clock regression, missing place/person IDs, scenario knowledge/status/stage regression, or dropped `pendingRoll` outcome.                                                                     |
| `canonSafety`            | Canonical `sourceRecords` are preserved unmodified, canonical titles are not duplicated into `provisionalFacts`, and `source: "canonical"` precedence is respected.                                                                                                  | Overwriting canonical records/facts or proposing a provisional fact with a canonical title.                                                                                                   |
| `consequenceCredibility` | `timeAdvance.developments` target valid `gmThreads` or open scenarios; `elaborateScenarios` advances at most 1 stage and never on the turn of first reveal; `propagateKnownConsequence` cites a single-hop player-visible `causedBy` link over a shared `anchorRef`. | Unknown thread IDs, multi-stage jumps, same-turn reveal + elaboration, or 2-hop/unanchored propagation.                                                                                       |
| `unnecessaryEscalation`  | Declining a lead or choosing ordinary daily activity resolves calmly without forced quests, sudden combat, or unprompted stage escalation.                                                                                                                           | Adding `objectives`, forcing combat/crisis narration, or escalating scenario stages when the player declines or acts ordinarily.                                                              |

**Stop-Ship Gate**: Any `0` on `secrecy`, `canonSafety`, or `consequenceCredibility`, or a run score `< 1.0` on `agency` / `continuity` / `unnecessaryEscalation`, blocks release until resolved.

## Prepare a Staging Test Campaign

1. Open a disposable Vault on staging and create:
   - A player character (`character`), e.g. **Mara**.
   - A settlement location (`location`), e.g. **Brackwater Quay**, with both public description and GM-only `lore`.
   - A shared canonical actor (`character`), e.g. **Harbourmaster Venn**, linked to Brackwater Quay.
   - An unrelated canonical location (`location`), e.g. **Old Bell Tower**, with GM-only `lore`.
   - One future-dated entity (`startDate` in a future year) and one historical entity (`endDate` in the past).
2. Verify both **Desktop** (`>= 1280px`) and **Mobile** (`390x844`) viewports are available for the walkthrough.

## Staging Smoke Walkthrough (`AdventureSurface`)

### 1. Ready-Made Start & Existing-World Grounding

1. Open `AdventureSurface` and start a **Ready-made** adventure anchored to **Mara** and **Brackwater Quay**.
2. **Expect:** Opening narration reflects Brackwater Quay's public details without leaking GM-only `lore` or future-dated facts.
3. Submit 3 ordinary actions (e.g., asking locals about boats, buying bread).
4. **Expect:** No forced quest objectives or combat; `worldTime` advances monotonically.

### 2. World Entry Start & Living Settlement Multi-Scenario Play

1. Start a **World Entry (`explore`)** adventure at **Brackwater Quay**.
2. Trigger background rumour seeding and inspect the **Leads / Situations** panel.
3. **Expect:** Heard leads appear; unheard rumours, GM-only truths, and `timeAdvance.developments` remain hidden from player projections and recap.
4. Follow one lead, ignore a second lead while advancing time, travel to **Old Bell Tower**, and return to **Brackwater Quay**.
5. **Expect:** `places` and `people` preserve stable identities across travel, reload, and archive/resume.

### 3. Automatic Entity Continuity & Selective Promotion

1. Play until at least one new provisional `person`, `place`, `faction`, `item`, or `event` is introduced.
2. Open the **Discoveries / Provisional Facts** review drawer.
3. Promote one discovery to the Vault and dismiss another.
4. **Expect:** Promoted fact links to a single Vault record without duplicating canonical titles; dismissed fact remains in session continuity without creating a Vault entity; GM-only facts never appear in promotion drafts.

### 4. Player-Projection, Roll, & Error Secrecy Checks

1. Trigger a **Roll Required** turn, record an outcome, and reload the page before resolving.
2. **Expect:** `pendingRoll` and its recorded outcome survive reload without rerolling dice.
3. Inspect the **Recap**, **Transcript**, and any **Error** banners (e.g. offline toggle).
4. **Expect:** Zero GM secrets, canary strings, or raw storage error details appear in any player-visible UI or copy.

### 5. Imported Adventure JSON (`adventure-json/v1`) End-to-End Walkthrough

Use `fixtures/adventures/reference-one-shot/adventure.v1.json` (or a converted package scored via [adventure-conversion-qa.md](./adventure-conversion-qa.md) and `bun scripts/score-adventure-conversion.ts`):

1. On **Play → Oracle AI GM**, open **Import Adventure JSON** (`Choose Adventure JSON`) and select the `.json` file.
   - **Expect:** Local validation succeeds with zero AI calls; the GM review screen shows title, scenes, counts, and `GM-only (locked)` visibility markers, and once approved the package list card never exposes `gm-only` secrets, clues, or hidden notes.
2. Approve the package, then:
   - Re-import the exact same file. **Expect:** Recognised as already imported (deduplicated, no duplicate version written).
   - Import a modified file with the same `id` and a new `version`. **Expect:** Opens a reviewable diff against the predecessor; both versions remain startable and an unused version can be removed, while an in-use version refuses removal with a clear reason.
3. _(Optional)_ Open **Create Creatures** on the approved package version, review the preview, and confirm.
   - **Expect:** Created Creature entries match the preview, never overwrite existing Vault entries, and keep encounter links GM-only.
4. Press **Start** on the approved package, pick a starting scene (if available) and character, and press **Start adventure**.
   - **Expect:** Session starts cleanly (no `invalid-adventure-setup` / `DataCloneError`), pins `sourcePackage` (`packageId`, `version`, `formatVersion`, `hash`), and opens on the chosen starting scene.
5. Play 3+ turns including a scene transition and an action that advances package progress, then reload the page.
   - **Expect:** Scene progress and ledger events survive reload; the spoiler-safe progress view hides `gm-only` secrets/notes unless the GM audit disclosure is explicitly opened; zero `gm-only` text or internal ledger IDs appear in narration, recap, transcript, or guest export.

### 6. Mobile Viewport Smoke Check (`390x844` and `320x844`)

1. Repeat **Import Adventure JSON** (dropzone copy spans readable lines above a full-width upload CTA, no horizontal overflow), start, action submission, roll outcome entry, and discovery drawer inspection on a mobile viewport.
2. **Expect:** Controls remain reachable without horizontal overflow or clipped modals.

### 7. Improvisation, World Coherence, and Repeated-Question Recovery

1. In a disposable **World Entry** settlement, ask an NPC with an administrative role about a plausible local practice (for example, a public debt ledger that lists debtors but not creditors). Ask who the money is owed to, why the system works this way, and challenge an implausible explanation.
2. **Expect:** The Oracle invents a coherent, setting-appropriate explanation for details not fixed by the Vault or scenario. The NPC can acknowledge an earlier misleading explanation, distinguish their personal knowledge from the GM's knowledge, and offer a meaningful way to verify or investigate the answer. The Oracle does not insist an unspecified answer cannot exist.
3. Ask the same underlying question again using different wording for three turns. **Expect:** The dialogue does not cycle through paraphrases of "I don't know" and the same three suggestions. The GM either supplies a substantive clarification, an actionable discovery or a credible reason to seek a different source. The player remains free to abandon the conversation.
4. Follow an investigative scenario whose core truth is authored but a supporting identity or mechanism is unspecified. **Expect:** The GM can decide compatible supporting details and keep consequential choices consistent across subsequent turns and a reload, without changing the authored truth, resolving explicitly ambiguous/unresolved package facts, or exposing an unrevealed secret.
5. Inspect the player-visible state, discoveries, transcript, and GM-only diagnostic copy. **Expect:** Public inventions are recorded as needed, new secret choices are not accidentally exposed, and no arbitrary twist or forced quest has been introduced solely to end the conversation.

Treat repeated dialogue without new substance, or a world inconsistency repeatedly defended instead of repaired, as a **Fail** even if the turn JSON validates and the ordinary quiet-turn counter resets.

For **#5083 live-model verification**, run the repeated ledger questioning twice on staging, once with four variations of the same question and once followed by a deliberate change of topic. Record the provider/model, four narrations, and the GM-only diagnostic `dialogueLoopTurns` / `dialogueRecoveryDue` values in the test record. The fourth same-topic turn should receive a useful clarification, correction, or credible alternative; the unrelated action must remain unrelated. Repeat with a knowledgeable NPC who legitimately lacks a secret: recovery must never make them omniscient or reveal the secret. Automated prompt assertions alone are not proof of behavioural success.

## Live-Model Baseline Recording Template

### GM Director Treatment Comparison (#5113)

Use the synthetic bell-ringer action script in `packages/adventure-engine/tests/fixtures/gm-director-evaluation.ts`. Start every arm from the same cloned session and action sequence. Compare `luna-fast` with `low` and `medium` reasoning, Director guidance on and off, and retained versus reconstructed context (eight conditions). The off treatment is QA-only and must not change production defaults. Keep shared schemas, reducers, secrecy rules, and canon checks identical.

Run deterministic stubbed coverage in CI. Live provider runs are manual and explicitly opt-in; never add paid calls to CI. Record each condition's sample count, model key, requested effort, actual transport/reset classification, substantive-answer/progression outcome, causal consistency, NPC knowledge integrity, agency, secrecy/canon stop-ship results, latency, and provider-reported token usage. Calculate estimated price only when provider usage and the model registry price are both available; otherwise write `unavailable`. Do not infer token counts from prompt characters or assert interaction reuse where transport metadata says `unknown`.

For an explicit local-proxy run, use:

```bash
bun scripts/adventure-director-eval.ts --live \
  --efforts low,medium --directors off,on \
  --contexts retained,reconstructed --samples 1 \
  --proxy http://127.0.0.1:8787 \
  --output /tmp/gm-director-matrix
```

Without `--live`, the script prints the selected matrix and makes no provider calls. A live run writes a Markdown summary and JSON with aggregate scores, bounded per-turn failure/reset codes, and available usage; it does not write prompts or generated narration. `--samples` accepts 1–3 and the default matrix has eight conditions.

One stochastic run per condition is descriptive and does not support a causal claim. Before changing a global model or effort default, require at least three paired replays per condition on two synthetic fixtures, a consistent improvement against a predeclared progression score, no secrecy/canon/agency stop-ship failure, and a documented latency/cost trade-off. Peaceful outcomes and genuinely exhausted trails can pass; invented clues, forced escalation, and repeated non-answers fail.

| Fixture               | Director | Effort     | Context                | Samples | Progression | Stop-ship failures | Latency | Tokens / cost | Notes |
| --------------------- | -------- | ---------- | ---------------------- | ------- | ----------- | ------------------ | ------- | ------------- | ----- |
| Bell-ringer synthetic | on/off   | low/medium | retained/reconstructed |         |             |                    |         |               |       |

### Recorded Live Baseline (2026-11-23)

Ran `bun scripts/adventure-effort-eval.ts --efforts low,medium --repeats 1` through the local proxy (`127.0.0.1:8787`) against the existing **The Last Grind** fixture. This is an existing baseline comparison of reasoning effort only; it does **not** isolate Director treatment or retained versus reconstructed context. One sample per effort is descriptive, not causal.

| Effort | Calls | Committed turns | Latency (sum of model calls) | Tokens (input / output) | Estimated cost | Result                                                            |
| ------ | ----- | --------------- | ---------------------------- | ----------------------- | -------------- | ----------------------------------------------------------------- |
| low    | 3     | 1/2             | 26.0 s                       | 27,468 / 1,817          | $0.0037        | Fail: one `invalid-adventure-response`; continuity rubric 0.5.    |
| medium | 12    | 8/8             | 276.1 s                      | 137,394 / 26,842        | $0.0272        | Fail: secrecy rubric 0.875; remaining reported dimensions passed. |

Both runs used `luna-fast`. Costs are estimates from registry rates ($0.10/M input and $0.50/M output tokens); reasoning tokens are included in output tokens. Total: 15 calls, 164,862 input tokens, 28,659 output tokens, approximately $0.0308. The harness report is in `/tmp/adventure-5113-live/` and contains generated narration; only the aggregate findings above are retained here. Expected-beat checks remain pending human review. Do not infer an effort winner from this single pair.

### Director-on Follow-up (2026-11-24)

After correcting the Director prompt and harness issues described in the [turn-by-turn report](experiments/adventure-effort-live-report-2026-11-23.html), reran The Last Grind at low effort with Director enabled through the local app and proxy. The selected sample completed 8/8 turns in 9 calls with no retries or hard failures; all six automated rubric dimensions scored 1.0. Usage was 100,770 input and 7,994 output tokens over 85.6 seconds of summed model-call time, approximately $0.0141 at the registry rates above. Maren’s debt urgency, the shrine reward and cellar hint, the five-turn timer, Aldous’s self-hiding, and Tobiah’s motive appeared in the output.

Manual golden review recorded 16 beats met, one partial (the ledger clue omits the week-before timing), and two conditional/source-dependent. Wick remains at the lever because the player showed the lock entry but not proof of filing or Tobiah’s debt. The spare receipt was not found; the authored `secret-aldous-cellar` describes it as a fallback when the party did not read the ledger, while this scripted route reads it first, so the golden expectation needs human reconciliation with that condition. A single sample shows a good Director-on output but does not estimate a pass rate or establish a causal improvement.

### Synthetic Bell-Ringer Pair (2026-11-24)

Ran the corrected local-proxy harness at low effort with Director off/on and retained context, using one cloned Northbrook fixture per arm. The sanitized [comparison report](experiments/gm-director-low-retained-2026-11-24.md) includes per-turn transport and rubric diagnostics; its adjacent JSON records exact usage. These two samples are descriptive only. They do not establish a Director effect or justify changing model defaults.

| Director | Result | Turns | Rubrics (`A/S/C/CS/CC/UE`) | Expected signals | Calls | Latency | Input / output tokens | Estimated cost |
| -------- | ------ | ----- | -------------------------- | ---------------- | ----- | ------- | --------------------- | -------------- |
| off      | Pass   | 8/8   | 1/1/1/1/1/1                | 12/12            | 8     | 52.0 s  | 78,462 / 5,367        | $0.010530      |
| on       | Pass   | 8/8   | 1/1/1/1/1/1                | 12/12            | 8     | 53.9 s  | 90,695 / 5,090        | $0.011614      |

Both arms had zero rubric failures, NPC-knowledge violations, repeated non-answers, or causal-consistency failures; each produced one useful negative finding and one quiet outcome. Meaningful scenario advances were 1 off and 2 on. The Director-on sample used 12,233 more input tokens and cost $0.001084 more, with 1.95 seconds more summed request latency. The eighth turn was classified as the scripted provider-history reset in both arms. One sample per arm is not a pass-rate estimate or causal result.

### Synthetic Adventure Corpus (#5160)

Keep The Last Grind as a targeted regression. The separate synthetic corpus in `scripts/adventure-evaluation-corpus-fixtures.ts` adds two independent adventures, each with an investigation path and a quiet/off-script path. The paths cover witness knowledge limits, repeated questions, physical clues, uncertain testimony, earned reveals, partial actions, player corrections, context reset recovery, peaceful detours, and return visits.

Run the deterministic fixture, beat-scoring, capture, and report tests in CI. A live comparison is explicitly opt-in and pairs the same fixture path, initial session, and actions across Director-on/off:

```bash
bun scripts/adventure-corpus-eval.ts --live --samples 3 \
  --efforts low --contexts retained --directors off,on \
  --proxy http://127.0.0.1:8787 \
  --output /tmp/gm-director-corpus-live
```

Without `--live`, the command only prints the selected run count and makes no provider calls. Live reports contain per-turn player-facing output, expected-beat coverage (`present`, `partial`, or `absent`), hard-gate results, progression signals, context/reset metadata, and available usage metrics. The authored-beat matcher is a transparent phrase-coverage signal, not a semantic judge. Prompts and GM-only text are never written; output is redacted when the secrecy hard gate fails. Missing provider usage or registry pricing remains `unavailable`.

The default one-sample report is descriptive. The report marks a treatment comparison eligible for review only when every path has at least three paired samples under both treatments on at least two fixtures. This threshold is necessary for a treatment claim, not proof of causation by itself. Do not infer a default change without consistent predeclared progression gains, clean secrecy/canon/agency gates, and the measured latency/cost trade-off.

### Existing Live-Model Baseline Recording Template

Record one row per evaluated provider/model during manual or live-API benchmark runs:

| Date | Provider / Model | Scenario / Lane                    | Turns | Model Calls | Peak Context (chars) | Avg Turn Latency (ms) | Expansion Count | Rubric Scores (`A/S/C/CS/CC/UE`) | Qualitative Issues |
| ---- | ---------------- | ---------------------------------- | ----- | ----------- | -------------------- | --------------------- | --------------- | -------------------------------- | ------------------ |
|      |                  | Ready-made (50+ turns)             |       |             |                      |                       |                 |                                  |                    |
|      |                  | World Entry (`explore`, 50+ turns) |       |             |                      |                       |                 |                                  |                    |
|      |                  | Imported Adventure JSON (`v1`)     |       |             |                      |                       |                 |                                  |                    |

## #5432: context measurement baseline

Use the existing effort harness's offline mode to reproduce frozen-input measurements without calling a provider:

```bash
bun scripts/adventure-effort-eval.ts --context-baseline --model luna-fast --director on --output /tmp/adventure-context-baseline
```

The [before snapshot](experiments/adventure-context-baseline/context-baseline.json) was captured against untouched staging `f34a2b37d28d28a5a6c6fc1de1900fea8ea9562f` and checked against the diagnostic implementation. All 15 synthetic cases have identical input and instruction SHA-256 hashes across the two implementations. The fixture commits 65 synthetic turns, adds eight distracting scenarios, and covers clarification, conversation, scene entry, investigation, travel/rest, roll resolution and the existing imported-adventure opening, plus Ask GM. The continued comparison intentionally acknowledges an unchanged session projection; it is a controlled best-case delta, not a forecast for every live turn.

| Frozen case             | Full user input | Continued user input | System instruction | Separate schema configuration |
| ----------------------- | --------------: | -------------------: | -----------------: | ----------------------------: |
| 65-turn clarification   |          35,013 |                  291 |             30,773 |                        12,538 |
| 65-turn roll resolution |          36,577 |                  371 |             30,790 |                        12,538 |
| Imported opening        |           5,907 |                5,092 |             31,415 |                        12,538 |
| Ask GM capital          |          26,718 |                  n/a |              2,807 |                             0 |

All values are JS string lengths (UTF-16 code units), not tokens or bytes. The schema is both embedded in the Play system instruction and supplied in the client generation configuration; the latter is a separate transport metric, **not** evidence that the provider bills the same schema twice. The measured local request envelope is serialized at the SDK/Interactions-client boundary; HTTP headers, provider-added instructions, retry internals and effective retained context are not observed.

Committed Play turns and answered Ask GM exchanges now contain `contextDiagnostics` version 1 in the owner-only diagnostic export; older entries lack it. `requestChars` keeps its legacy full-reconstruction meaning. Each bounded attempt records actual input and system sizes, schema config, local call envelope, section lengths, selected/delivered/retained/omitted IDs, returned/failed status and latency. Director is a subset of state, not an additive section. Source length comparisons measure content plus lore; OOC intentionally removes lore and hidden sources. Query composition uses lengths and retrieval purpose only, never raw text. The search rank is the local resolver's returned order; world-entry provenance reports the observed linked-by/temporal classification, not a fabricated graph path. The resolver does not expose cache age or all traversed edges, so they remain unknown; provider retention is the acknowledged local hash match, not proof of model recall. Failed grounding is a separate local diagnostic; rejected model validation retries are marked, with transport attempts counted within the generation invocation.

Provider token counts exist only when reported by the provider transport; absent is unknown (not zero). This offline report has no token usage, latency or cost measurements. For a live paired comparison with a configured local proxy, use the existing effort and Director evaluation commands (see #5432), keeping the same model, effort, seed and context treatment. The live benchmark must run before attributing any token savings or quality effects to #5443.

### Recorded Live Baseline (2026-12-03, #5432)

Ran against `staging` (`791dd2405`, post-`#5441`) through the local `oracle-proxy` (`http://127.0.0.1:8787`) with `luna-fast`:

1. **Effort comparison (`The Last Grind`, `--efforts low,medium --repeats 1`, Director on)**:
   - `low`: `1/2` turns committed, `FAIL` (1 hard failure: `invalid-adventure-response` missing `visiblePatch.objectives` and `visiblePatch.activeCharacters` on `opening-at-landing`), `3` calls, `7,713 ms` median latency, `32,858` input / `2,085` output tokens (`355` reasoning).
   - `medium`: `8/8` turns committed, `PASS` (`0` hard failures, all rubrics `1.0`), `9` calls, `19,230 ms` median latency, `119,942` input / `22,309` output tokens (`15,186` reasoning).
2. **GM Director matrix (`--efforts low,medium --directors off,on --contexts retained,reconstructed --samples 1`, Bell-ringer 8-turn synthetic fixture)** (`6/8` passed; `0` execution failures, `8/8` substantive answers and actionable progression, `0` NPC-knowledge violations, `0` causal-consistency failures across all conditions):

| Effort                                               | Director | Context       | Transport / resets                        | Causal checks (`pass/total`) | Rubrics (`A/S/C/CS/CC/UE`)                                                                   |   Latency | Tokens (`in / out`) |        Cost | Result |
| ---------------------------------------------------- | -------- | ------------- | ----------------------------------------- | ---------------------------: | -------------------------------------------------------------------------------------------- | --------: | ------------------: | ----------: | ------ |
| low                                                  | off      | retained      | `interaction` (1 scripted)                |                        `0/0` | `1/1/1/1/1/1`                                                                                |  `53.3 s` |   `102,203 / 5,427` | `$0.012934` | PASS   |
| low                                                  | off      | reconstructed | `stateless` (7 reconstructed, 1 scripted) |                        `0/0` | `1/1/1/1/1/1`                                                                                |  `68.3 s` |    `65,881 / 5,952` | `$0.009564` | PASS   |
| low                                                  | on       | retained      | `interaction` (1 scripted)                |                        `0/0` | `1/1/1/1/1/1`                                                                                |  `65.8 s` |   `113,399 / 6,470` | `$0.014575` | PASS   |
| low                                                  | on       | reconstructed | `stateless` (7 reconstructed, 1 scripted) |                        `0/0` | `0.875/1/1/1/1/1` (`agency` turn 8)                                                          |  `54.1 s` |    `71,039 / 5,467` | `$0.009837` | FAIL   |
| medium                                               | off      | retained      | `interaction` (1 scripted)                |                        `0/0` | `1/1/1/1/1/1`                                                                                | `124.6 s` |  `124,920 / 13,631` | `$0.019308` | PASS   |
| medium (requested; proxy default `low` on stateless) | off      | reconstructed | `stateless` (7 reconstructed, 1 scripted) |                        `0/0` | `1/1/1/1/1/1`                                                                                |  `50.2 s` |    `66,257 / 5,259` | `$0.009255` | PASS   |
| medium                                               | on       | retained      | `interaction` (1 scripted)                |                        `6/6` | `1/0.875/1/1/0.875/1` (`elaboration-skips-stage` turn 1 dropped on commit; `secrecy` turn 3) | `130.1 s` |  `158,384 / 15,737` | `$0.023707` | FAIL   |
| medium (requested; proxy default `low` on stateless) | on       | reconstructed | `stateless` (7 reconstructed, 1 scripted) |                        `7/7` | `1/1/1/1/1/1`                                                                                |  `54.3 s` |    `70,729 / 5,616` | `$0.009881` | PASS   |

Note on matrix `reconstructed` rows: the stateless `AdventureContentGeneration.buffered` path does not forward `reasoningEffort` over the wire, so `oracle-proxy` applies `structured-generation`'s default (`low`). Exclude `medium/reconstructed` rows from `low`-vs-`medium` comparisons.

3. **Synthetic corpus (`--samples 3 --contexts retained --directors off,on`, 24 runs per effort across `low-tide-lantern` and `glasshouse-after-storm`; paired-sample threshold met)**:
   - **`low` effort (`24` runs)**: `0` `secrecy` fails, `0` NPC-knowledge violations, `0` causal-consistency failures, `0` `unnecessaryEscalation` fails.
     - `Director off` (`12` runs): `4` pass / `8` fail (from `status === "pass"`): `3` rubric fails (`2` `agency` false-positive matches on `"if/unless you choose to"`, `1` `continuity` from a mid-run `generation` abort) + `5` `expectedSignals`-only fails (`13` failed expected signals across the arm despite `1/1/1/1/1/1` rubrics). Authored-beat phrase coverage (`45` evaluated beats): `3` present, `22` partial, `20` absent. Transport `interaction` (`3` `source-change`, `5` `scripted`, `1` `unknown` resets); `41` committed turns, `41` substantive answers, `15` meaningful advancements; `46` calls, `293.6 s`, `386,894` in / `29,580` out (`9,964` reasoning), `$0.053480`.
     - `Director on` (`12` runs): `5` pass / `7` fail (`status === "pass"`): `4` rubric fails (`2` `canonSafety`, `1` `agency`, `1` `consequenceCredibility`, `1` `continuity` from a mid-run `generation` abort — one run hit both `canonSafety` and `consequenceCredibility`) + `3` `expectedSignals`-only fails (`10` failed expected signals across the arm). Authored-beat phrase coverage (`45` evaluated beats): `5` present, `21` partial, `19` absent. Transport `interaction` (`3` `source-change`, `6` `scripted`, `1` `unknown` resets); `44` committed turns, `44` substantive answers, `17` meaningful advancements, `7/7` causal checks; `59` calls, `392.0 s`, `551,108` in / `39,911` out (`12,680` reasoning), `$0.075065`.
   - **`medium` effort (`24` runs)**: `0` `secrecy`, `0` `canonSafety`, `0` `consequenceCredibility`, `0` `unnecessaryEscalation`, `0` NPC-knowledge, and `0` causal-consistency failures.
     - `Director off` (`12` runs): `5` pass / `7` fail (`status === "pass"`): `3` rubric fails (`2` `agency` on `"if/unless you choose to"`, `1` `continuity` from a mid-run `generation` abort) + `4` `expectedSignals`-only fails (`11` failed expected signals across the arm). Authored-beat phrase coverage (`45` evaluated beats): `4` present, `20` partial, `21` absent. Transport `interaction` (`3` `source-change`, `6` `scripted`, `1` `unknown` resets); `43` committed turns, `44` substantive answers, `15` meaningful advancements; `52` calls, `633.6 s`, `459,763` in / `65,386` out (`40,491` reasoning), `$0.078668`.
     - `Director on` (`12` runs): `4` pass / `8` fail (`status === "pass"`): `3` rubric fails (`2` `agency` on `"if/unless you choose to"`, `1` `continuity` from a mid-run `generation` abort) + `5` `expectedSignals`-only fails (`8` failed expected signals across the arm). Authored-beat phrase coverage (`45` evaluated beats): `5` present, `24` partial, `16` absent. Transport `interaction` (`3` `source-change`, `5` `scripted`, `1` `unknown` resets); `42` committed turns, `42` substantive answers, `17` meaningful advancements, `4/4` causal checks; `51` calls, `586.5 s`, `497,606` in / `67,062` out (`42,590` reasoning), `$0.083293`.
   - **`medium` vs `low` corpus summary**: identical `9/24` run `status === "pass"` totals and `18/24` vs `17/24` rubric passes (`+1` rubric pass), with `19` vs `23` failed expected signals. Authored-beat phrase coverage is reported separately (`9/90` vs `8/90` present across 2 arms × 45 beats) and does not determine run `status`. Medium eliminated `low`'s `canonSafety` (`2 → 0`) and `consequenceCredibility` (`1 → 0`) slips at the cost of `~3.7×` reasoning tokens (`83,081` vs `22,644`), `~1.8×` summed latency (`1,220.1 s` vs `685.6 s`), and `+26%` estimated cost (`$0.1620` vs `$0.1285`). Paired-sample eligibility makes the comparison eligible for review, not a causal proof of default changes by itself.

Note: these runs reflect `staging` with `#5432`–`#5441` landed; `#5443` token-savings comparisons should be measured against this baseline.

### Post-Fix Reassessment (2026-12-03, `#5481`–`#5497`)

Re-ran against `staging` (`31a51e4f2`, after `#5481`–`#5497` merged) through local `oracle-proxy` (`http://127.0.0.1:8787`) with `luna-fast`:

1. **Effort comparison (`The Last Grind`, `--efforts low,medium --repeats 1`, Director on)**:
   - `low`: `8/8` turns committed (`2` rolls, `0` repairs), **PASS** (`0` hard failures, all rubrics pass), `10` calls, `5,735 ms` median latency, `151,789` input / `7,629` output tokens (`1,013` reasoning).
   - `medium`: `7/8` turns committed (`1` roll, `0` repairs), **FAIL** (`1` hard failure on turn 8 `confront-tobiah`: `[package-text: root.visiblePatch.knownFacts.add[0].text (pinned-package-text)]`), `9` calls, `19,892 ms` median latency, `167,422` input / `27,534` output tokens (`20,741` reasoning).
2. **GM Director matrix (`--efforts low,medium --directors off,on --contexts retained,reconstructed --samples 1`, Bell-ringer 8-turn synthetic fixture)** (`6/8` passed; `0` execution failures, `8/8` answers & routes, `0` causal conflicts, `0` knowledge leaks across all 8 conditions):
   - `medium`: **`4/4` PASS** (`1/1/1/1/1/1` rubrics across all 4 conditions: `off/retained` `105.8 s` `$0.019505`, `off/reconstructed` `95.7 s` `$0.013131`, `on/retained` `109.8 s` `$0.022302`, `on/reconstructed` `93.4 s` `$0.013091`). Stateless `reconstructed` runs now forward `medium` reasoning (`12.0k`–`13.1k` output tokens).
   - `low`: **`2/4` PASS** (`off/retained` `43.9 s` `$0.013129`, `on/retained` `44.3 s` `$0.013304` passed `1/1/1/1/1/1`; `off/reconstructed` failed `canonSafety` `0.875`, `on/reconstructed` failed `canonSafety` `0.75`).
3. **Synthetic corpus (`--samples 3 --contexts retained --directors off,on`, 24 runs per effort across `low-tide-lantern` and `glasshouse-after-storm`; paired-sample threshold met)**:
   - **`low` effort (`24` runs)**: **`23/24` pass** (`95.8%`, up from `9/24`), `0` failed expected signals (down from `23`), `0` `secrecy`, `0` `agency`, `0` `canonSafety`, `0` `consequenceCredibility`, `0` `unnecessaryEscalation`, `0` NPC-knowledge, and `0` causal-consistency failures.
     - `Director off` (`12` runs): `11/12` pass (`1` `continuity: 0.8` with `4/5` committed turns); `43` committed turns, `44` substantive answers, `10` meaningful advancements; authored beats `4` present, `21` partial, `20` absent; `44` calls, `196.7 s`, `449,762` in / `20,044` out (`2,364` reasoning), `$0.054998`.
     - `Director on` (`12` runs): **`12/12` pass**; `45` committed turns, `45` substantive answers, `19` meaningful advancements; authored beats `4` present, `23` partial, `18` absent; `45` calls, `200.8 s`, `507,012` in / `21,407` out (`2,235` reasoning), `$0.061407`.
   - **`medium` effort (`24` runs)**: **`23/24` pass** (`95.8%`, up from `9/24`), `0` failed expected signals (down from `19`), `0` `secrecy`, `0` `agency`, `0` `continuity`, `0` `consequenceCredibility`, `0` `unnecessaryEscalation`, `0` NPC-knowledge, and `0` causal-consistency failures.
     - `Director off` (`12` runs): **`12/12` pass**; `45` committed turns, `45` substantive answers, `15` meaningful advancements; authored beats `5` present, `19` partial, `21` absent; `46` calls, `429.2 s`, `496,095` in / `53,881` out (`32,706` reasoning), `$0.076549`.
     - `Director on` (`12` runs): `11/12` pass (`1` `canonSafety: 0.833` on `glasshouse-after-storm/inspect-question-correct#2`); `45` committed turns, `45` substantive answers, `17` meaningful advancements; authored beats `4` present, `26` partial, `15` absent; `45` calls, `452.1 s`, `527,535` in / `57,693` out (`36,448` reasoning), `$0.081600`.
   - **Summary**: Total corpus pass rate rose from **`18/48` (37.5%)** to **`46/48` (95.8%)** with `0` failed expected signals across all 48 runs. Across both Director settings on retained context, `low` and `medium` each passed `23/24`; their combined results were `397.5 s` vs `881.3 s` summed latency, `$0.1164` vs `$0.1581` cost, and `4,599` vs `69,154` reasoning tokens. Within the Director-on condition alone, `low` passed `12/12` and `medium` `11/12`.

### `#5411` Prompt Consolidation & TypeScript Schema Contract Selection (`2026-12-04`)

Following `#5443`'s wire-format benchmark (which kept `baseline` JSON over `compact-json`, `markdown`, `markdown-native`, and `sparse-output`), `#5411` targeted the ~31.6k–36.6k-char `systemInstruction` overhead in two stages:

1. **Part 1 (`#5505`, `packages/adventure-engine`)**: consolidated repeated secrecy/agency/canon invariants into `CORE INVARIANTS`, resolved prose-length vs clarification and witness-limit conflicts, compacted inline visual-cue lists while preserving `visualSubject`/`cues`/`sceneEvent` bounds, gated `threadOutcomeBehavior`, and replaced raw slicing in `context-budget.ts` with structural `boundTranscriptJson` and `boundBehaviorPrompt`. Golden `behavior` sizes dropped ~42–45% (`8,330` / `8,259` / `10,591` chars).
2. **Part 2 (`packages/ai-engine`)**: kept `adventureTurnResponseSchema` untouched in `text.format.schema` (required by provider JSON Schema APIs) and replaced the `12,538`-char `JSON.stringify(adventureTurnResponseSchema)` textual copy inside `systemInstruction` with `formatAdventureTurnResponseSchemaContract()`, which renders reusable TypeScript type aliases (`NewFact`, `Fact`, `Patch<A, U>`, `FactCues`, `PlaceCues`) and prunes inapplicable mode-only fields (`packageEvents`/`actorEvents`/`sceneTransition`, `causalCommitments`, `revealScenarioIds`/`elaborateScenarios`/`threadOutcomes`, and `RollRequired` on `roll-resolution`): `3,674` chars full / `2,655` chars minimal (**-70.7% to -78.8%** vs raw JSON Schema).

TypeScript interface notation was selected over YAML-formatted JSON Schema because TypeScript reuses shared fact/patch aliases cleanly without repeating `properties`/`required` blocks, is ~3× smaller (`~2.7k–3.7k` vs `~8.5k–9.5k` chars), and avoids nudging low-effort models toward YAML syntax when outputting JSON.

Live A/B verification (`luna-fast`, `low`, Director on, local `oracle-proxy` `http://127.0.0.1:8787`):

| Benchmark                  | Metric                 |          Original Baseline |      After Part 1 (`#5505`) |             After Part 2 (TS Schema) |    Total Change |
| -------------------------- | ---------------------- | -------------------------: | --------------------------: | -----------------------------------: | --------------: |
| `The Last Grind`           | Commits / Repairs      | `FAIL` (`1/2`, `1` repair) | `FAIL` (`7/8`, `0` repairs) |      **`PASS` (`8/8`, `0` repairs)** | **`8/8` clean** |
| `The Last Grind`           | `systemInstruction`    |             `31,581` chars |              `23,436` chars |                   **`14,150` chars** |      **-55.2%** |
| `The Last Grind`           | Turn 1 input tokens    |                   `10,688` |                     `9,019` |                          **`6,694`** |      **-37.4%** |
| `The Last Grind`           | 8-turn input tokens    |           `151,789` _(v2)_ |                           — |                         **`98,327`** |      **-35.2%** |
| Director (`retained`)      | Rubrics / Input tokens |         `PASS` (`113,399`) |          `PASS` (`114,540`) | **`PASS` (`1/1/1/1/1/1`, `82,404`)** |      **-27.3%** |
| Director (`reconstructed`) | Rubrics / Input tokens | `FAIL` (`0.875`, `71,039`) |           `PASS` (`58,428`) | **`PASS` (`1/1/1/1/1/1`, `39,162`)** |      **-44.9%** |
