# Generator CTA Placement Experiment Runbook (#5046)

This runbook defines the public-side analytics contract, segmentation, QA filtering, and interpretation rules for [#5046](https://github.com/eserlan/Codex-Cryptica/issues/5046) (Star System CTA placement experiment), building on the UX shipped in [#5134](https://github.com/eserlan/Codex-Cryptica/issues/5134) (near-result `Add to my Codex` CTA and post-submit scroll-to-output) and [#5135](https://github.com/eserlan/Codex-Cryptica/issues/5135) (compact mobile benefits card) as well as [#4624](https://github.com/eserlan/Codex-Cryptica/issues/4624) / [#4625](https://github.com/eserlan/Codex-Cryptica/issues/4625).

See [ZARAZ_ANALYTICS.md](../devops/ZARAZ_ANALYTICS.md) and [PUBLIC_GENERATOR_GROWTH_RUNBOOK.md](../devops/PUBLIC_GENERATOR_GROWTH_RUNBOOK.md) for the broader `(marketing)` analytics architecture and QA cohort definition.

---

## Event schema & funnel sequence

Preserve the strict distinction between exposure, intent click, public staging outcome, and outbound navigation:

| Stage                           | Event                                                                  | Fires when                                                                                                                                                                                                                                                                                                                         | Properties                                                              |
| :------------------------------ | :--------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------- |
| **1. Exposure**                 | `public_generator_cta_impression`                                      | An eligible, explicit-success result's `Add to my Codex` button (`#save-to-codex-btn`) enters the viewport (`IntersectionObserver`, threshold `0.5`). No-ops when `IntersectionObserver` is unavailable. Never fires for seed/example drafts, busy/loading states, streaming previews, failed generations, or `variant = "names"`. | `generator_type`, `placement`, `variant`                                |
| **2. Click intent**             | `public_generator_action_clicked` (`action = "save_to_codex"`)         | Visitor clicks the save CTA, **before** `localStorage` staging (double-clicks blocked by `isSaving`).                                                                                                                                                                                                                              | `generator_type`, `placement`, `variant`, `is_hub_batch`, `item_count`  |
| **2b. Alternative utility**     | `public_generator_action_clicked` (`action = "copy"`)                  | Visitor copies markdown, a section, an inline snippet, a diagram, or Session Hub detail. Valid utility outcome — never inflates `save_to_codex`.                                                                                                                                                                                   | `generator_type`, `copy_target`                                         |
| **3a. Public staging prepared** | `entity_saved` (+ inferred `vault_created` / `related_entity_created`) | Pending draft payload was written to `localStorage` (`__codex_pending_import`), before redirect.                                                                                                                                                                                                                                   | `generator_type`, `is_hub_batch`, `item_count`, `is_first_saved_entity` |
| **3b. Public staging failed**   | `generator_handoff_failed`                                             | Writing the pending draft to `localStorage` threw (e.g. blocked or full storage); `entity_saved` and `open_codex` do not fire.                                                                                                                                                                                                     | `generator_type`, `is_hub_batch`, `item_count_bucket`                   |
| **4. Outbound navigation**      | `public_generator_action_clicked` (`action = "open_codex"`)            | Automated redirect after staging succeeds (`source = "save_confirmation"`) or header link (`source = "header"`).                                                                                                                                                                                                                   | `generator_type`, `source`                                              |

All events inherit `first_touch`, `latest_touch`, and session-scoped `acquisition_*` properties from `apps/web/src/lib/services/analytics/zaraz-analytics.ts`.

### Impression deduplication

`observeCtaImpression` (`apps/web/src/lib/actions/observeCtaImpression.ts`) combined with `GeneratorOutputCard.svelte`'s `createCtaImpressionGuard()` deduplicates impressions in memory by `(resultIdentity, generatorType, placement)`:

- Scrolling out and back in, toggling `"How your local Codex stores this"` (`<details>`), copying, saving/error states, or in-place single-part edits (`replaceOutput`) **never** emit a second impression for the same result and placement.
- Generating a new explicit result (`resultVersion` increment in `useGeneratorSession`) or accepting a modal refinement resets cleanly and permits one fresh impression when visible.
- `IntersectionObserver` is disconnected immediately after the first threshold hit and on component unmount.

---

## Closed `placement` & `variant` vocabulary

All CTA instrumentation uses closed, low-cardinality enum values defined in `zaraz-analytics.ts` and `generator-continuation.ts`:

| `placement`      | `variant`               | Surface                                                                                                                | Emits impression?           |
| :--------------- | :---------------------- | :--------------------------------------------------------------------------------------------------------------------- | :-------------------------- |
| `result_actions` | `near_result_compact`   | Near-result `GeneratorContinuationCallout` (`placement: "near-result"`, including `star-system`, #5134 + #5135)        | Yes (explicit success only) |
| `benefits_card`  | `benefits_card_compact` | Post-document bottom `GeneratorContinuationCallout` (configs without `near-result`, #4624 + #5135)                     | Yes (explicit success only) |
| `draft_actions`  | `inline_save`           | Top toolbar `"Save to Codex"` button when continuation callout is inactive (seed/example drafts or unconfigured tools) | No                          |
| `session_hub`    | `hub_batch`             | `SessionHubWidget` batch actions (`"Save selected"` / `"Save all"`)                                                    | No                          |

---

## Strict privacy boundary

- Tracking is strictly scoped to public `(marketing)` generator routes.
- **Never** instrument OPFS, local vault creation, entity stores, `import-handler.ts`, or in-app routes.
- **Never** include result IDs, entity names, titles, summaries, prompts, error messages, or generated content in any event payload.
- Deduplication keys use in-memory integer sequence IDs (`resultVersion`) or `WeakMap` object references that never leave the browser.

---

## Historical inference limitations & baseline (Amplitude project `844195`)

Before interpreting pre/post numbers for `#5046`:

1. **`entity_saved` and `vault_created` are public-side inferred intent, not verified vault saves.** They fire after `localStorage` staging succeeds before the outbound redirect into the app; `vault_created` is inferred solely from a public-side `localStorage` flag (`codex-cryptica-has-saved-to-vault`). Nothing confirms whether the browser subsequently created or persisted an entity in OPFS.
2. **Baseline lacks CTA exposure.** Amplitude project `844195` (23 Oct–21 Nov 2026) recorded:
   - `seo_entry` to `/generators/star-system`: 73 events / 41 users (`organic_search`).
   - `generator_started`: 38 events / 24 users; `generator_completed`: 34 events / 20 users.
   - `public_generator_action_clicked` (`star-system`): 15 `open_codex` (7 users), 5 `save_to_codex` (4 users), 3 `copy` (1 user).
   - 7-day Google-organic ordered user funnel: 41 arrivals → 21 started → 17 completed → 3 reached `entity_saved` intent (7.3% entry-to-intent, not verified vault saves); separate 2 users reached `vault_created` intent.
3. **Do not treat the 7.3% figure as an exposed-CTA conversion rate.** No `public_generator_cta_impression` signal existed in the baseline window, sample sizes are small, and QA/bot exclusions in the baseline were incomplete.

---

## Amplitude reporting & segmentation setup

1. **QA / bot exclusion**: Apply the `Human Visitors (Excl. QA & Bots)` cohort/segment defined in [POINT_CRAWL_FUNNEL_RUNBOOK.md](../devops/POINT_CRAWL_FUNNEL_RUNBOOK.md) (excluding internal QA UTMs, test device IDs, and headless/crawler traffic) to every chart.
2. **Star System CTA funnel** (ordered, counted by Session / Device, `24h` conversion window, filtered to `generator_type = "star-system"`):
   - Step 1: `generator_started`
   - Step 2: `generator_completed`
   - Step 3: `public_generator_cta_impression` (group by `placement`, `variant`)
   - Step 4: `public_generator_action_clicked` (`action = "save_to_codex"`, group by `placement`, `variant`)
   - Step 5: `entity_saved` (monitor `generator_handoff_failed` in a companion breakdown)
   - Step 6: `public_generator_action_clicked` (`action = "open_codex"`, `source = "save_confirmation"`)
3. **Required slices & segments**:
   - **Google-organic vs all channels**: Compare `acquisition_channel = "organic_search"` AND `acquisition_search_engine = "google"` against all channels (`organic_search`, `ai_referral`, Unattributed). Never count `(none)` / unset as Google.
   - **Mobile vs desktop**: Break down funnel rates and `public_generator_cta_impression` → `save_to_codex` CTR by Amplitude device type (mobile vs desktop) to evaluate `#5134` and `#5135`.
   - **Pre- vs post-release windows**: Annotate deployment dates for `#5610` (`#5134` / `#5135` UX) and `#5046` Slice A instrumentation, and compare equal 7-day / 14-day post-release windows with sample sizes and uncertainty intervals rather than making causal claims from small counts.
   - **Alternative outcome**: Plot `public_generator_action_clicked` (`action = "copy"`) alongside `save_to_codex` so copy utility is visible without being misread as drop-off.
