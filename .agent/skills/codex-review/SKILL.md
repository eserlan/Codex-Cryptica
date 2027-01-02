---
name: codex-review
description: Specialist Codex-Cryptica review layered on the canonical general code-review skill.
---

# Codex Review

This skill provides a meticulous code review process tailored specifically for the Codex-Cryptica architecture. It focuses on defects that generic review can miss; it does not replace the general review pass.

## Review Workflow

Before the project-specific checklist, read and apply
[`../code-review/SKILL.md`](../code-review/SKILL.md). Keep its general findings distinct from the
project-specific findings below.

1. **Examine Reactivity, Worker Safety & Component Mount Boundaries**: Verify Svelte 5 Runes usage. Ensure props aren't used to initialize `$state` directly, that `$derived` is used for synchronized data, and that any module calling runes uses the `.svelte.ts` extension instead of plain `.ts`. **CRITICAL**: Never reference Svelte compiler keywords (like `$state` or `$state.snapshot`) in files bundled into Web Workers (e.g. `oracle.worker.ts`). When worker bundles change, run `bun run --cwd apps/web build`, which executes `apps/web/scripts/check-compiled-runes.js`. **Component Mount Hierarchy**: Audit where contexts, help surfaces, or listeners are mounted. Never register persistent view-level contexts inside child tabs or sub-components (such as `ZenContent.svelte` mounted only inside the Overview tab of `ZenView.svelte`) that unmount during tab navigation, as this tears down context while the view is active.
2. **Check for Race Conditions, Stale Async & Timers**: Audit all async event handlers in `.svelte` files (e.g., `handleCommit`, `handleSave`). Ensure `isCommitting` guards are present. For debounced rescaling or delay timers (`setTimeout`, e.g. `SHARPEN_DELAY_MS`), ensure timers are cancelled on unmount and covered by fake-timer unit tests.
3. **Verify AI Grounding, Parser Strictness & Untrusted Markdown Sanitization**: In `oracle-parser.ts`, ensure regex patterns for deterministic commands use `\s*$` to prevent matching when additional user descriptions are provided. **Untrusted Markdown & Privacy (Constitution IV)**: Model output, external imports, and guest data rendered via Markdown (`renderMarkdown`, DOMPurify) MUST explicitly forbid remote resource fetches (`<img>`, `<video>`, `<audio>`, `@import`, or arbitrary `https:`, `data:`, `blob:` image URLs) to prevent tracking pixels, SSRF, or IP leakage in this local-first application. Cross-check help guides and prompt instructions to ensure documented capabilities do not contradict code reality (e.g. claiming Demo mode is read-only).
4. **Audit Worker Proxies**: If a new AI method is added to `TextGenerationService`, verify it is correctly exposed in `oracle.worker.ts` and bound in `OracleStore`.
5. **Enforce Performance Heuristics, Frame Budgets & Premise Inversion**: Ensure synchronous AI processing in loops (like auto-archive) is bounded, and check that simple selection/click gestures do not trigger unconditional disk/database writes. **Canvas 2D / 60 FPS Render Budgets**: On hot paths (`requestAnimationFrame`, canvas panning/zooming, hull overlays), avoid `O(N)` full-canvas `clearRect` and `drawImage` passes. Composite directly onto the target canvas in a single pass. **Adversarial Premise Inversion**: When a change optimizes calculations under an assumption (e.g. "fit-bounds doesn't need labels because it's zoomed out"), test the inverse condition (sparse graphs with 2–3 nodes where zoom is high, e.g. `zoom >= 0.5`). Ensure labels and curved edges are not clipped.
6. **Check Accessibility & Multi-Theme Optical Contrast**: Ensure `Autocomplete` components have `ariaLabel`, action buttons have explicit `type="button"`, and icons follow the Iconify class pattern (`class="icon-[lucide--name] ..."`). Decorative icons must have `aria-hidden="true"`. Transition elements that fade out or hide must dynamically receive `aria-hidden` or `inert`. **Theme Tokens**: every new `theme-*` utility must exist as `--color-theme-*` in `apps/web/src/app.css` (there is no `theme-error`; use `theme-danger`). **Multi-Theme Contrast**: compute, do not estimate. Run the contrast check in [patterns.md](references/patterns.md#multi-theme-text-and-control-contrast) over every theme and light/dark variant: 4.5:1 for normal-size text (badges and `text-sm` button labels included), 3:1 for icons, control boundaries and large text. `bg-theme-primary text-theme-bg` fails in Horror; use `text-theme-on-primary`. Focus & Escape precedence: dialogs move focus in and restore it for **every** opener path; for any new `Escape` handler or inline panel, verify `Escape` works from the primary composer/input, active `aria-modal="true"` dialogs still take precedence over the inline panel, and reduced motion skips movement as well as transitions.
7. **Verify HTML, Numeric Semantics & Pointer Displacement**: Ensure coordinate/number fallbacks use nullish coalescing (`??`) rather than logical OR to prevent falsy `0` bugs, avoid user-agent sniffing, and ensure highly-interactive canvas or map dragging interfaces use pointer displacement gates (e.g. 5px threshold) when a click could mutate coordinates.
8. **Run Constitution, Privacy, Test Completeness & Delivery Checks**: Audit the branch against `.specify/memory/constitution.md` and `docs/STYLE_GUIDE.md`. Check privacy and security boundaries, including credentials, owner tokens, entity values, vault identifiers, asset paths, validation, authorization, and public response projections. **Streaming & Projection Secrecy Parity**: verify that streamed previews, recaps, Director outputs, and new UI panels apply the same secrecy filter (`detectHiddenTextLeakage` / `player-visible` filter) and strip GM-only IDs (such as commitment or secret IDs) just like the final commit gate. **Outbound Telemetry & Consent Gate**: any `fetch` or worker endpoint receiving session-derived data must have explicit informed opt-in consent, erasure/opt-out, and strict allowlist-only vocabulary tokens (never raw entity or place names). **Assertion Completeness (Not Just "Tests Pass")**: Verify that every newly added configuration key (e.g. in `localStorage` or IndexedDB), feature flag, or debounce timer has dedicated unit test assertions exercising its loading, saving, default fallback, and invalidation. Passing test counts do not prove new code paths are tested. Cover meaningful failure, cancellation, and negative paths, and keep documentation and spec artifacts synchronised.

## Sweeps Before Handoff

The PR reviewer (dev-agents "Luna") repeatedly finds the defects below after this review passes.
Run these sweeps on every review; they are where most second and third review rounds come from.

0. **Mechanical checks first**: Run `bun run lint:changed`. Besides Oxlint (TS/JS), ESLint (Svelte) and oxfmt it runs:
   - `scripts/check-ui-patterns.mjs` on changed lines (theme contrast including `danger`/`warning`,
     `state-contrast` on `hover:`/`disabled:`/`focus-visible:`, `border-contrast` on outlined
     interactive controls, `modal-focus` on raw `aria-modal`/`role="dialog"`, `renderMarkdown`
     without `allowImages: false`, responsive `order-*`, `setTimeout` without cleanup, root-path
     `goto`/`redirect` without `resolve()`).
   - `scripts/check-concurrency-patterns.mjs` (TypeScript AST-based) on changed
     production lines during `bun run lint:changed`, and untracked files in full
     only when passed via `--files <path>` (`lock-map-fallback`, `locks-fail-open`,
     `broadcast-channel-fail-open`).
   - The discovery audit when discovery content changes (`test:changed` covers the sitemap against
     the discovery registry, Help corpus tests on `apps/web/src/lib/content/help/` edits, and
     co-located `*.contract.test.*` suites for `mcp-relay`, `chat-bridge*`, and `cloud-backup*`).
     See [docs/local-pr-checks.md](../../../docs/local-pr-checks.md) and
     [post-6856-invariants.md](references/post-6856-invariants.md). Do not re-derive by hand what
     these already compute, though UI pattern rules are regex heuristics and AST concurrency checks
     cannot follow cross-file aliases: a pass is not proof. See
     [Regex Checks Over Source Code](references/patterns.md#regex-checks-over-source-code-local-lint-rules).
1. **Revert check (tests)**: For each changed hunk, name the test that fails if the hunk is
   reverted. No name means a missing or non-discriminating test. See
   [The Revert Check](references/patterns.md#the-revert-check-would-any-test-fail) for the recurring
   ways a green suite proves nothing. For services wrapping `generateDraft` / AI generators,
   include a negative test with the real generator's multi-item or malformed output shape (not
   only clean mocked items) and assert `options.genre` / theme propagation.
2. **Sibling sweep**: When a defect or a fix applies to one instance, enumerate the siblings and
   check each: every button with the same contrast pair, every model field interpolated into the
   same Markdown, every AI entry point (retry, regenerate) behind the disclosure, every opener path
   that needs focus restore, every article repeating the same claim, every field holding a merged id.
   Fallback branches count as siblings: a fallback keeps the main path's filters and exclusions
   (the deploy-notice fallback dropped the back-merge filter, PR #4364; the concept fallback
   dropped `avoidIds`, PR #4365).
   For a new function or option, enumerate its input space (every culture, theme, mode, entity
   kind, empty and maximum case) and check the sibling functions that take the same input.
   For multi-item selectors over `AdventureSession`, verify every player-visible source collection
   on the schema is covered (e.g. `ScenarioItem.events` with `visibility === "player"`, not only
   `outcome.unresolvedConsequences`) and test that distinct candidates do not reuse the same
   primary `sourceRecordIds`.
   **Renames and moves**: when a file, export, component or route moves or is renamed, search
   the whole repository, tests and scripts included, for the old path and name (`git grep`).
   Tests that read source files from disk break silently: after PR #6022 moved the header into
   `LayoutHeader.svelte`, `chrome-shield.test.ts` still checked `+layout.svelte` and failed on
   staging.
3. **Model-output guards**: Check each parse/validation guard in the diff against
   [Model-Output Shape Guards](references/patterns.md#model-output-shape-guards-that-let-junk-through)
   (`null`/array/`{}`, `NaN`, unescaped `RegExp`, duplicate ids, missing maximum, graph
   reachability, silent truncation). Every new validator, user-input or config parser included,
   gets a bad-input table in its test: repeats, a missing field, an unknown id, a duplicate id,
   empty input and the over-limit case, each with the expected outcome. When calling `generateDraft`
   with an existing `generatorId` (e.g. `"rumour"`), inspect the real prompt and options in
   `packages/generator-engine` (`public-rumour.ts`, `campaign-generator-registry.ts`): reject
   multi-item tables or GM-note markers rather than `.slice()`-truncating `content`, and pass
   `options.genre` explicitly so unmapped `themeId`s (e.g. `"workspace"`) do not fall back to
   `"Classic Fantasy"`.
4. **Heuristic checks**: Any regex over generated prose needs a counterexample table in its test
   (flagged and not-flagged, with unrelated clauses, lists and punctuation). See
   [Heuristic Prose Checks](references/patterns.md#heuristic-prose-checks-regex-validators).
   When a regex, keyword list or rule table has gaps, work through the whole input space once
   and report every gap in a single finding with the full counterexample table. Do not report
   one missing case per round (PRs #6010 and #6024 each took several rounds this way).
5. **Async and persistence**: For each await, ask what the user can change meanwhile (captured
   state written back, superseded request, double-click on a per-item button, map switch), what
   the real persistence adapter returns on failure (it may resolve `false`), and what earlier
   steps are left if a later step fails. For abortable work, follow the `AbortSignal` all the way
   to `fetch`, and check that `pointercancel` cancels rather than completes a gesture.
   For recovery and streaming changes, follow the actual action through the real adapter or
   save handler using [Recovery and partial results](references/patterns.md#recovery-and-partial-results).
   For session-level UI state or acknowledgements, trace **Save → `end()` (archive) → `resumeArchived()`** and verify paired IDs (e.g. an emergent thread linked to a scenario) cannot replay or duplicate work.
6. **Worst-case budgets**: Compute per-frame work from the supported extremes (minimum zoom,
   minimum cell size, large viewport), not a typical map; caps must not silently drop items.
   For prompt/session changes, verify a maximal schema-valid durable session still builds `buildAdventurePrompt` under `MAX_SERIALIZED_STATE_CHARS` without throwing or dropping `focusedScenarioId`.
   For retrieval, proposal, and list changes, trace work before the output cap: reject O(N²)
   lookups (`find`/`includes`/`JSON.stringify` inside loops, and `detectHiddenTextLeakage(session, ...)`
   inside loops since it rebuilds the hidden-state needle map per call—precompute a matcher once
   per session instead) and unbounded DOM lists over imported/user data (require pagination or
   virtualization), and require a scale/overflow unit test (e.g. 400+ records or cap+overflow
   items) that asserts both latency and schema validity.
   Check decode, hash, sort, allocation and rendered rows on both the initial path and retry. See
   [Bounds before expensive work](references/patterns.md#bounds-before-expensive-work).
7. **Claims**: Every capability, rule, number and privacy claim in changed content, help copy, or
   the PR description has a code path or a cited source. Evergreen blog posts go through the
   discovery registry. The PR description matches `git diff origin/staging...HEAD --stat`.
   A new user-facing workflow or control has a Help entry (`apps/web/src/lib/content/help`, and
   the `help-engine` feature registry when the in-app assistant should know it).
8. **Re-review the fix**: A fix is new code. Re-run the relevant sweep over the fix itself and
   sweep **every sibling in the touched module** (every loop for O(N²), every interactive state for
   contrast, every `await` for vault/dismissal races, every imported string for Markdown/URL
   escaping) before pushing. For heuristics, re-run the whole counterexample table. Most
   second-round findings are defects in the first round's fix or missed siblings in the same file.
   Automated fixer commits go through the same gates (sweep 0, tests, type-check) before they are
   pushed.
   **A fix must not weaken the feature.** Before proposing or accepting a remediation, check
   that ordinary input still gets the feature's behaviour. The PR #6016 fix matched
   `they|them|their` anywhere in the campaign context, so any context mentioning "their"
   switched off the random gender variety the PR added.

For applicable sweeps, record the concrete case, the code path or check used, and the
observed result in the review notes. For a UI change, include the worst rendered contrast
pair and state when contrast applies. For a recovery or data boundary change, include the
failing or edge input and what reaches the real sink. Say when a check could not be run.

### Independent Reviewer & Structured Stamp (Pre-PR Sign-Off)

For local pre-PR sign-off, **spawn an independent read-only reviewer subagent** (never self-stamp as the implementer) to run `code-review` and `codex-review` (Sweeps `0`–`8`) against `git diff origin/staging...HEAD`, fix any findings, and record the structured v1 receipt on a clean tracked working tree (`git status --porcelain --untracked-files=no` empty):

```bash
bun scripts/codex-review-stamp.mjs \
  --reviewer subagent:codex-reviewer \
  --report-stdin \
  --sweeps 0,1,2,3,4,5,6,7,8 \
  --base origin/staging
```

(`--sweeps 0,1,2,3,4,5,6,7,8` may be omitted on the CLI when `REPORT_JSON` already includes `"sweeps":["0","1","2","3","4","5","6","7","8"]`. Also supported: `--report-json <path>` or `--reviewer human:<id> --verdict clean --sweeps 0,1,2,3,4,5,6,7,8 --categories <csv>`. Self-stamp IDs `self`, `implementer`, and `author` are rejected. `.husky/pre-push` runs `bun scripts/codex-review-stamp.mjs --check` against `<git-dir>/codex-review-stamp`.)

## Review Output Guidelines

When executing a code review under this skill, strictly follow these constraints for the output:

- **No Compliments or Filler**: Do not list things that are "correct," "good," or "well-done." Avoid general praise or introductory/concluding pleasantries.
- **Attention Items Only**: List _only_ specific defects, gaps, bugs, potential runtime failures, style-guide violations, or security/performance issues that need attention or fixing.
- **Severity Follows Likelihood**: A defect that only occurs with malformed or hand-edited model output, a hand-edited file, or a near-impossible collision (such as every one of 99 id suffixes already taken) is at most `low` severity. Report it, but do not rate it `medium` or `high`, and do not file it under `security-privacy` unless untrusted input can actually reach a sensitive sink.
- **Concrete Code Proposals**: For every single issue identified, you must provide a concrete, exact code proposal (using diff blocks or clear replacements) that resolves the issue.

## Reference Patterns

For detailed examples of anti-patterns and preferred implementations, refer to:

- [patterns.md](references/patterns.md) — general Svelte 5, Oracle, privacy, UI contrast, lifecycle, and review-evidence patterns
- [post-6856-invariants.md](references/post-6856-invariants.md) — post-#6856 invariants (cross-context critical sections & fail-closed coordination, continuous multi-stage async buffer/capacity lifetimes, injective storage-path encoding, and code-to-Help limit/format parity)

## Example Commands

- "Perform a /codex-review of these changes."
- "Review my Svelte 5 component for race conditions."
- "Check if my new AI command parser is robust."
- "Run the general code-review pass and then codex-review on my branch changes."

## Machine-readable Result

After the human-readable review and any fixes, print this exact block so the
automation can persist and summarize the result:

```text
DEV_AGENTS_REVIEW_REPORT_BEGIN
FINDINGS: <short human-readable summary, or none>
FIXES: <short human-readable summary, or none>
REPORT_JSON: {"verdict":"clean|findings","findings":[],"categories_checked":[],"validation":[],"fixes":[],"sweeps":["0","1","2","3","4","5","6","7","8"]}
DEV_AGENTS_REVIEW_REPORT_END
```

The JSON must be valid and contain the 5 required keys (`verdict`, `findings`,
`categories_checked`, `validation`, `fixes`). The `"sweeps"` array is optional
and additive for `dev-agents` compatibility (required by
`scripts/codex-review-stamp.mjs` unless `--sweeps 0,1,2,3,4,5,6,7,8` is passed
on the CLI). Each finding must include string fields `severity`, `category`,
`location`, `impact`, and `remediation`; each fix must include string fields
`location` and `summary`. Use empty arrays when there are no findings or fixes.
Do not include credentials, tokens, private user data, or other secrets.
