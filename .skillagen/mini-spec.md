# mini-spec overlay (Codex Cryptica)

Project rules for the shared [`mini-spec`](../.agent/skills/mini-spec/SKILL.md) skill, which is synced from [eserlan/skillagen](https://github.com/eserlan/skillagen). Edit this file for project rules; change the skill itself upstream and re-sync.

## Location

Write mini-specs to `specs/<issue-or-feature-slug>/mini-spec.md` unless the user names a path.

## Guardrails (mandatory)

1. **Constitution II (Test-Driven Development)**: Every behavioural change MUST include unit tests covering both the expected success path and at least one meaningful failure, cancellation or error path.
2. **Impacted-only validation**: Never suggest or run repository-wide test, lint or type-check suites (`bun run test`, `bun run lint`, `bun run lint:types`). Always use `bun run test:changed`, `bun run lint:changed` and a type-check scoped to the affected workspace.
3. **Pre-PR `codex-review` gate**: Before pushing or opening a PR, spawn an independent read-only reviewer subagent to run `codex-review` (Sweeps `0`–`8`) on `git diff origin/staging...HEAD` (never self-stamp), resolve findings, and record the structured v1 receipt with `bun scripts/codex-review-stamp.mjs --reviewer subagent:codex-reviewer --report-stdin --sweeps 0,1,2,3,4,5,6,7,8 --base origin/staging`.
4. **UI patterns**:
   - Always Svelte 5 Runes (`$state`, `$derived`, `$effect`).
   - Tailwind 4 semantic tokens (`bg-theme-surface`, `text-theme-primary`, etc.).
   - Icons MUST use Iconify utility classes: `class="icon-[lucide--name] h-4 w-4"`. NEVER import from `lucide-svelte`.
5. **Dependency injection**: Constructor-based DI for services and stores.
6. **Oracle store**: Extend the right manager in `apps/web/src/lib/stores/oracle/` (`ui`, `chat`, `context`, `actions`, `settingsManager`, `reconciliation`), not the facade.
7. **Language and prose**: British English spelling (`behaviour`, `colour`, `organise`). Clear, direct prose without AI marketing fluff.
8. **Bounded responsibility (Constitution XIV)**: Avoid growing files beyond 500 lines; decompose when approaching review triggers.
9. **PR slice budget and review escalation**: Follow the `AGENTS.md` rule (`<= 15–20` non-mechanical files and one UI/persistence surface per PR; escalate review-fix loops after 2 rounds). Slice in Section 3 at plan time, not after review.
10. **Cross-layer contract test**: When a feature crosses package, worker or proxy boundaries, or touches persisted schemas or GM-only secrecy rules, include at least one real cross-layer contract test, not only isolated mocked unit tests.
11. **Blast-radius caller check**: When changing a shared helper, contract, or default feature flag, grep/query callers and tests outside the edited package (e.g. `apps/web` consumers of `packages/*`) and list any impacted files or tests in Section 2 before implementation. Because `pr-gate` (`scripts/test-changed.mjs`) only runs tests for changed paths and co-located counterparts, require the plan to either update/add the impacted consumer tests so they are selected or explicitly run those listed tests in the Verification gate so cross-workspace regressions are caught.
12. **Discovery pages**: If the work adds or repositions a public discovery page, plan the registry entry and `bun scripts/discovery-audit.mjs` (Constitution XIII).
13. **Constitution**: Check the plan against [`.specify/memory/constitution.md`](../.specify/memory/constitution.md); the constitution wins on conflict.

## Template specifics

- **Data contracts & state flow**: name the Svelte 5 Runes, store managers or schema types, and the persistence (IndexedDB, OPFS, `localStorage` or transient session state). Say if a migration is needed.
- **UI conventions**: Tailwind 4 semantic tokens and Iconify classes, per guardrail 4.
- **Task 5 (local review)**: independent read-only reviewer subagent runs `codex-review` (Sweeps `0`–`8`) on `git diff origin/staging...HEAD`, then record the structured v1 receipt via `bun scripts/codex-review-stamp.mjs --reviewer subagent:codex-reviewer --report-stdin --sweeps 0,1,2,3,4,5,6,7,8 --base origin/staging`.

## Verification gate

```bash
bun run test:changed
# plus any impacted cross-workspace consumer tests listed in Section 2 (not auto-selected by test:changed)
bun run lint:changed
bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error # in apps/web; `bun run lint:types` inside any other affected workspace
bun run fallow:audit
# Independent read-only reviewer subagent runs codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then pipe DEV_AGENTS_REVIEW_REPORT into:
bun scripts/codex-review-stamp.mjs --reviewer subagent:codex-reviewer --report-stdin --sweeps 0,1,2,3,4,5,6,7,8 --base origin/staging
bun scripts/codex-review-stamp.mjs --check
```
