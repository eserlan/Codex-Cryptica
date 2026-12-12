# Public generator artwork demand

[Issue #5867](https://github.com/eserlan/Codex-Cryptica/issues/5867) · Second part of [#5865](https://github.com/eserlan/Codex-Cryptica/issues/5865) · Builds on [the v4 contract](../5866-artwork-demand-origin/mini-spec.md)

## 1. Specification

A GM generating a cyberpunk bartender gives the catalogue team a reason to consider cyberpunk portraits, even when a science-fiction substitute works. Count eligible completed generations alongside Adventure encounters. Keep the two counts separate so [#5868](https://github.com/eserlan/Codex-Cryptica/issues/5868) can rank them transparently.

### Scope and reporting policy

The owner wants anonymous aggregate metrics on the free public generators. Use the existing operator flag `artworkDemandTelemetry` and honour applicable opt-outs. No new opt-in, banner, account or tracking identifier. This supersedes the separate affirmative permission proposed for public generators in #5866. Align the earlier mini-spec and [demand documentation](../../docs/adventure-artwork-demand.md) in the implementation PR. Leave vault storage, Adventure preferences and AI permissions unchanged.

Only reviewed v4 fields may leave the browser through this path. No names, titles, prompts, prose, arbitrary labels, URLs, private image paths, generator slugs, run keys or user, vault or session IDs. Omit credentials and referrers. The Worker sees connection metadata for abuse prevention. Keep it out of aggregates. Describe the actual fields and purpose in the public privacy information. Counts measure observations. They cannot establish unique users, acceptance or image views.

Include genuine staging and production runs by default. Preserve the Worker's Origin-derived environment and separate flags. Synthetic tests use disposable bindings. Defer retain, export and search signals until those actions can be distinguished from repeat clicks and generation itself. No new endpoints, migrations, artwork, AI calls, admin scoring or matching changes.

### Acceptance criteria

- [ ] Every public generator has a documented decision for each available local, AI, streaming and staged path. A missing decision fails a registry test.
- [ ] An explicit successful single run and a completed staged run each report eligible primary subjects. Preview chunks, intermediate stages, seeds, examples, SEO renders, visits, restored results, remixes opened without generating, rerenders, retries of the same result, failures, cancellation and stale results add zero observations.
- [ ] Each distinct canonical tuple counts once per run. A fresh explicit run producing the same tuple counts again. Propose a cap of three distinct observations per run, including bulk output. Verify the limit under duplicate-heavy inputs.
- [ ] A reviewed cyberpunk bartender using a science-fiction portrait yields one generated observation with effective quality partial at best. A native science-fiction request remains separate. Generic fallback stays fallback. An evaluated miss has null matched genre. Unknown evidence, private choices, unsupported mappings and unavailable metadata produce no false gaps.
- [ ] Flag off, unresolved flag, applicable opt-out or an ineligible environment produces zero demand POSTs. A failed catalogue, slow Worker or rejected POST leaves the result usable on desktop and mobile, including with AI disabled.
- [ ] Network inspection with synthetic sensitive strings shows only allowlisted values. Isolated D1 proves the counts and environment filters below.

## 2. Technical plan

### Capture the completed run once

Use `apps/web/src/lib/components/seo/GeneratorPageContent.svelte` to pass the typed route slug and semantic options actually used by the run through `SEOGeneratorLayout.svelte`. Capture them before generation. Some genre handlers map several choices to the same display theme. Read the original form option or a documented fixed genre. Skip an unknown choice.

In `layout/use-generator-session.svelte.ts`, inject an optional completion callback at the successful assignment in `handleGenerate`, after the current request and canonical path checks. Track explicit intent separately from `forceAI`, auto-generation and restored drafts. Use a transient run object shared by any retries of that result. Confirm a final usable result, including the actual terminal step for progressive generators. Skip aborted, superseded or disposed runs. Do not subscribe to `generatedData`, hub writes, analytics or image events. Keep render-only tools using the layout ineligible.

### Audit and project subjects

Use `generator-slugs.ts` as the inventory, including the random entry point. Reconcile it with route aliases, quick modes and `generator-page-generation.ts` handlers. Publish a matrix with one row per slug, actual completion boundary, supported modes, structured source fields, semantic genre, primary subject, adapter or exclusion reason and fixture. These are starting points for the audit.

| Family                                                      | Evidence to verify                                                                                                                                                                                  |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NPC, D&D NPC, villain, roster                               | Explicit role, ancestry and reviewed demographic fields. Use a bartender fixture mapped to the reviewed innkeeper cue. Exclude incidental contacts.                                                 |
| Creature and encounter                                      | Explicit creature anchors, species and form. Never substitute an NPC for a creature.                                                                                                                |
| Settlement, tavern, business, dungeon                       | Reviewed place or premises cues. An organisation alone does not establish a building. Inspect the final business document.                                                                          |
| Adventure, one-shot, point crawl, mystery                   | Only explicit primary people or places in completed structured records. Never classify the whole story, hooks or narrative mentions.                                                                |
| Faction, nomad clan, ship, star system and remaining routes | Check for a supported primary subject. Record unsupported organisation, vehicle, celestial body, abstract or text-only results individually. Random dispatch counts only its completed destination. |

Keep typed result adapters beside the public generator code. Pass only bounded structured evidence into pure helpers in `packages/adventure-artwork-engine/src/`. Share selection logic with `library.ts` and `services/library-artwork.ts`. The current display selector may use title words. Never infer demand from a name or title. If the actual public choice cannot be verified from safe evidence, skip that observation. Evaluate supported explicit subjects with the shared matcher even when no image renders. Preserve the distinction between no public match and unavailable catalogue metadata.

Use the validated catalogue, shared evidence assessment, classified demand validation and `attributeDemand`. Send `public-generator/generated` with `displayStatus=not-observed`. Record requested genre before fallback, matcher genre and verified matched genre. Use direct reviewed mappings and the v4 cyberpunk to science-fiction substitution for NPCs and locations only. Skip western, steampunk, post-apocalyptic and other unsupported substitutions. Document coverage gaps. Preserve raw outcome and let v4 derive effective quality. Test the portrait case with a synthetic approved asset in engine tests. Use real catalogue metadata for Worker checks.

### Delivery and failure handling

Create a constructor-injected browser reporter with eligibility, catalogue, proxy URL, transport and clock dependencies. Verify that public pages resolve the correct environment flag independently of vault boot. Stay disabled while unresolved. Load the reporter lazily after eligible success and isolate synchronous and asynchronous failures. Use Svelte 5 runes for lifecycle cleanup. No new UI or persistent queue.

Bound input inspection to the first 24 explicit subjects. Prefer the primary subject then alternate available subject types in stable order. Canonicalise reviewed cue sets, deduplicate by the complete v4 tuple including requested genre, and reserve slots before sending. Keep run state in memory only. Recheck eligibility before sending and retrying. Abort pending work on opt-out or disposal. Reuse v4 acknowledgement rules, with at most three attempts per tuple at least 60 seconds apart for 429 or confirmed pre-write retryable v4 503 only. Never replay an ambiguous response. Drop excess work.

## 3. Tasks and verification

- [ ] Write failing registry, adapter, lifecycle and transport tests first. Include wrong genre, insufficient cues, mixed bulk output, a late preview, route change, cancellation, opt-out during catalogue loading and an ambiguous write.
- [ ] Complete the coverage matrix against actual outputs. Implement shared projection and quality fixtures, then the single completion callback and bounded reporter. Keep modules focused and below 500 lines.
- [ ] Exercise local and AI flows with stubbed providers. Verify unchanged model call counts, private selection handling, mobile result actions and Worker rejection of extra fields. Update the reporting policy and public privacy information.
- [ ] On isolated staging D1, record a baseline, run one eligible generator with repeated identical subjects and verify a delta of one. Rerender, reload and retry the completed result for zero further increments. Generate again for a total delta of two. Filter by staging and generated signals. Verify production and Adventure totals remain unchanged. Test flag-off and rejected payloads. Record evidence and any unavailable environment explicitly.
- [ ] Run `bun run test:changed`, `bun run lint:changed`, affected workspace type checks and `bun run fallow:audit`. Check discovery intent ownership before public page edits and run `bun scripts/discovery-audit.mjs` for affected discovery pages. Before push or PR, run codex-review sweeps 0–8 on `git diff origin/staging...HEAD`, resolve findings and stamp with `bun scripts/codex-review-stamp.mjs`.
