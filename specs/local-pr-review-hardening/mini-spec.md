# Local PR Review & Pre-PR Quality Gate Hardening Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

PR #6856 (`bf468b06`) added a 6-point Pre-PR Invariants Checklist to `AGENTS.md` and `GEMINI.md`, complementing `scripts/check-ui-patterns.mjs` and `docs/local-pr-checks.md`. Across the 13 PRs reviewed afterwards (`#6851` rounds 3–7, `#6857`–`#6868`), UI contrast, focus, and PR-stat defects dropped to zero and 8 single-layer PRs cleared Round 1 cleanly. Four defect classes still caused multi-round `gpt-6-luna` (`xhigh`) reviews:

1. **Rubber-stamped local review stamps**: agents invoked `bun scripts/codex-review-stamp.mjs` directly after editing, recording only a bare commit SHA with no independent read-only reviewer subagent or sweep evidence.
2. **Four post-#6856 invariant gaps**: cross-context critical sections and fail-closed coordination (`navigator.locks` / `BroadcastChannel`), continuous multi-stage async buffer and capacity lifetimes, injective storage-path encoding, and code-to-Help limit/format parity.
3. **Two `scripts/test-changed.mjs` blind spots**: edits under `apps/web/src/lib/content/help/**` did not run `packages/help-engine/tests/` (27 files, 587 tests backing `.github/workflows/help-coverage.yml`) or `apps/web/src/lib/content/help-registry.test.ts`; and edits to `apps/workers/mcp-relay/*.{js,ts}` or `chat-bridge*` / `cloud-backup*` modules skipped co-located `*.contract.test.{ts,js}` files (for example `pause-on-vault-switch.contract.test.js`).
4. **No mechanical check for cross-context fail-open or `Map` fallbacks**: silent unlocked pass-throughs, `"not held"` / `false` fallbacks on `BroadcastChannel` probes, and module-local `Map` lock fallbacks on `navigator.locks` were left entirely to manual review.

### Scope & Boundaries

- **In Scope**:
  - Upgrading `scripts/codex-review-stamp.mjs` to write and verify structured v1 JSON review receipts while keeping `.husky/pre-push`, CI (`HUSKY=0`), `factory/bin/codex_workflow.py` (`core.hooksPath=/dev/null`), and human WIP bypass (`SKIP_CODEX_REVIEW=1`) compatible.
  - Extending `scripts/test-changed.mjs` to trigger `packages/help-engine/tests/*.test.ts` + `apps/web/src/lib/content/help-registry.test.ts` on Help content edits, and co-located `*.contract.test.{ts,js}` files for `apps/workers/mcp-relay/` and `chat-bridge*` / `cloud-backup*` production modules.
  - Adding a new extracted checker `scripts/check-concurrency-patterns.mjs` wired into `scripts/lint-changed.mjs` (changed lines and untracked files only), flagging cross-context fail-open returns, unlocked pass-throughs, and module-local `Map` lock fallbacks on `navigator.locks` / `BroadcastChannel` unless explicitly annotated.
  - Updating agent rules, review skills, command mirrors, the `mini-spec` overlay, and `docs/local-pr-checks.md` to require an independent read-only reviewer subagent before stamping and to document the 4 post-#6856 invariants.
- **Out of Scope**:
  - Modifying existing production fallback code in `packages/runtime/src/index.ts` or `apps/web/src/lib/services/chat-bridge-vault-lock.ts` (those are pre-existing sites untouched by changed-lines-only linting; migrating them belongs in separate feature/fix PRs).
  - Refactoring `scripts/check-ui-patterns.mjs` (875 lines) or `.agent/skills/codex-review/references/patterns.md` (1,028 lines).
  - Cryptographic attestation or server-side verification of local review stamps (the stamp remains local Git metadata in `<git-dir>/codex-review-stamp` to prevent accidental self-stamping and enforce structured evidence).
  - Rewriting historical review records under `docs/devops/`, `docs/refactoring/`, `docs/plans/`, or `specs/`.
  - Changing `.husky/pre-push`, `.github/workflows/*.yml`, or `factory/` scripts.

### Acceptance Criteria

- [ ] Bare `bun scripts/codex-review-stamp.mjs` exits `1` with actionable usage instructions showing `--reviewer` plus `--report-stdin`, `--report-json`, or `--verdict` flags, and mentioning `SKIP_CODEX_REVIEW=1 git push` for human WIP pushes.
- [ ] `bun scripts/codex-review-stamp.mjs --check` exits `0` only when `<git-dir>/codex-review-stamp` parses as valid v1 receipt JSON matching the current 40-char `HEAD` SHA, with `verdict: "clean"`, `findingsCount: 0`, all sweeps `"0"`–`"8"`, non-empty `reviewer` (prefixed `subagent:`, `human:`, or `dev-agents:`), valid ISO-8601 `reviewedAt`, and valid `baseRef`/`baseSha`.
- [ ] Legacy bare-SHA stamps, stale SHAs, dirty tracked trees (on write), `"findings"` verdicts, non-zero `findingsCount`, missing sweeps, and self-stamp reviewer names (`self`, `implementer`, `author`) are all rejected with exit code `1`.
- [ ] `.husky/pre-push` continues calling `bun scripts/codex-review-stamp.mjs --check` unchanged, and `scripts/pre-push-hook.test.ts` passes with an additional check confirming a v1 receipt rejection propagates its non-zero exit status.
- [ ] Editing any file under `apps/web/src/lib/content/help/` causes `scripts/test-changed.mjs` to include all `packages/help-engine/tests/*.test.ts` files and `apps/web/src/lib/content/help-registry.test.ts` (if present). Editing unrelated markdown (for example `docs/local-pr-checks.md`) does not trigger them.
- [ ] Editing a production file in `apps/workers/mcp-relay/` selects co-located `*.contract.test.{ts,js}` files in that directory; editing a `chat-bridge*` or `cloud-backup*` production module selects same-family `*.contract.test.{ts,js}` files in the same directory without pulling unrelated contract families.
- [ ] `scripts/check-concurrency-patterns.mjs` flags changed/untracked production files (`.ts`, `.js`, `.mjs`, `.cjs`, `.svelte` under `apps/` and `packages/`, excluding test/mock paths) for `lock-map-fallback`, `locks-fail-open`, and `broadcast-channel-fail-open`, and honours `// cross-context-fallback-ok: <reason>` or `// ui-check-ignore: <reason>` (with non-empty reason) on the line or line above.
- [ ] Across all 29 existing production `navigator.locks` / `BroadcastChannel` target files on `staging` (47 total including 18 skipped test/mock files), the checker produces **0 false positives** (only the 2 genuine pre-existing module-local `Map` lock fallbacks in `packages/runtime/src/index.ts` and `apps/web/src/lib/services/chat-bridge-vault-lock.ts` match, and neither blocks unrelated PRs because checking is diff-scoped).
- [ ] `scripts/lint-changed.mjs` stays strictly under 500 lines (`452` → `~475` lines). Every new file is under 500 lines.
- [ ] `AGENTS.md`, `GEMINI.md`, `.agent/skills/codex-review/SKILL.md`, new `references/post-6856-invariants.md`, `.agent/skills/pr-claim/SKILL.md`, `.agent/skills/pr-fix/SKILL.md`, `.agent/skills/write-generator-guide/SKILL.md`, `.skillagen/mini-spec.md`, `.gemini/commands/code-review.toml`, `.codex/commands/code-review.md`, `.agents/skills/review-and-fix/SKILL.md`, and `docs/local-pr-checks.md` consistently document the independent read-only reviewer requirement, structured stamp command, and 4 post-#6856 invariants.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

#### PR 1 — Mechanical Gates & Impacted Test Mapping (9 files under `scripts/`)

| File                                         | Current Lines | Projected Lines | Responsibility                                                                                                                                                                                                                                                                                                                                                           |
| -------------------------------------------- | ------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `scripts/codex-review-stamp.mjs`             | 56            | ~195            | v1 JSON receipt schema, validator, `DEV_AGENTS_REVIEW_REPORT` parser, `--reviewer`/`--report-stdin`/`--report-json`/`--verdict`/`--sweeps`/`--base` write modes, `--check` verification, bare-invocation rejection                                                                                                                                                       |
| `scripts/codex-review-stamp.test.ts`         | 29            | ~210            | Success + adversarial tests for write/check, stdin block parsing, file parsing, legacy bare-SHA rejection, stale SHA, dirty tracked tree, missing sweeps, `"findings"` verdict, non-zero findings, invalid reviewer                                                                                                                                                      |
| `scripts/pre-push-hook.test.ts`              | 132           | ~155            | Keep hook contract tests green; add check verifying non-zero exit propagation when `--check` rejects a legacy or invalid receipt (no change needed to `.husky/pre-push`)                                                                                                                                                                                                 |
| `scripts/test-changed.mjs`                   | 281           | ~340            | Add `findHelpCorpusTests` and `findDirectoryContractTests` invoked inside `findCoLocatedTests` (reusing `TEST_EXTENSIONS` / `isUnitTestFile` and existing `resolveWorkspaceCommand` for `help-engine` and `@codex/mcp-relay`)                                                                                                                                            |
| `scripts/test-changed.test.ts`               | 162           | ~255            | Temp-fixture and repo-path tests for Help corpus fan-out, unrelated `.md` exclusion, `mcp-relay` contract fan-out, same-family `chat-bridge*`/`cloud-backup*` matching, test-file non-fan-out, and deleted-file safety                                                                                                                                                   |
| `scripts/check-concurrency-patterns.mjs`     | new           | ~220            | Standalone diff-scoped checker importing `changedLines`, `normalizeRepoPath`, and `problemTouchesChangedLines` from `./check-ui-patterns.mjs` (no edits to the 875-line `check-ui-patterns.mjs`); implements `lock-map-fallback`, `locks-fail-open`, `broadcast-channel-fail-open`, and reasoned ignore handling                                                         |
| `scripts/check-concurrency-patterns.test.ts` | new           | ~220            | Hit cases + full bypass table per `patterns.md` (`Regex Checks Over Source Code`): comments, unrelated `new Map`, IndexedDB fallback (`vault-config.ts` shape), notification-only `BroadcastChannel` returning `null`/no-op, `"unknown"` probe (`chat-bridge-tab-handoff.ts` shape), excluded mock/test paths, same/previous-line ignores, empty-reason ignore rejection |
| `scripts/lint-changed.mjs`                   | 452           | ~475            | Add `filterConcurrencyPatternFiles(files, root)` (includes `.ts`, `.js`, `.mjs`, `.cjs`, `.svelte` under `apps/` and `packages/`; excludes tests, specs, mocks) and register step in `addContentLintSteps`                                                                                                                                                               |
| `scripts/lint-changed.test.ts`               | 175           | ~215            | Cover `filterConcurrencyPatternFiles` inclusion of `apps/workers/mcp-relay/*.js` and `.svelte`, and exclusion of `*.test.*`, `*.spec.*`, `apps/web/src/tests/mocks/web-locks.ts`, `scripts/`, and deleted files                                                                                                                                                          |

#### PR 2 — Agent Workflow, Skills & Documentation (12 files; note semantic approval required for `AGENTS.md`)

| File                                                            | Current Lines | Projected Lines | Responsibility                                                                                                                                                                                                                                                                                   |
| --------------------------------------------------------------- | ------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `AGENTS.md`                                                     | 309           | ~328            | Expand Pre-PR Invariants Checklist from 6 → 10 items (4 post-#6856 invariants); update PR Quality Gate step 5 to require an independent read-only reviewer subagent + structured `codex-review-stamp.mjs` receipt                                                                                |
| `GEMINI.md`                                                     | 300           | ~319            | Mirror the exact same 4 invariants and independent reviewer / structured stamp rule (shared with `AGENTS.md`)                                                                                                                                                                                    |
| `.agent/skills/codex-review/SKILL.md`                           | 166           | ~210            | Mandate spawning an independent read-only reviewer subagent for local pre-PR sign-off; replace bare `bun scripts/codex-review-stamp.mjs` with `--reviewer` + `--report-stdin` receipt command; note optional additive `sweeps` field in `REPORT_JSON`; link `references/post-6856-invariants.md` |
| `.agent/skills/codex-review/references/post-6856-invariants.md` | new           | ~160            | Focused reference (avoids expanding the 1,028-line `references/patterns.md`): concrete anti-patterns, preferred patterns, and adversarial test cases for the 4 post-#6856 invariants                                                                                                             |
| `.agent/skills/pr-claim/SKILL.md`                               | 53            | ~62             | Require independent read-only reviewer + structured receipt stamp before pushing fix rounds (`.agents/skills/pr-claim` and `.claude/skills/pr-claim` are symlinks here)                                                                                                                          |
| `.agent/skills/pr-fix/SKILL.md`                                 | 159           | ~170            | Add independent read-only reviewer + structured receipt stamp requirement in Step 6/7 before push (`.codex/skills/pr-fix` is a symlink here)                                                                                                                                                     |
| `.agent/skills/write-generator-guide/SKILL.md`                  | 98            | ~103            | Update Step 9 from bare `bun scripts/codex-review-stamp.mjs` to independent review + structured receipt invocation                                                                                                                                                                               |
| `.skillagen/mini-spec.md`                                       | 44            | ~50             | Update Guardrail 3, Template specifics, and Verification gate from bare stamp command to independent review + structured receipt                                                                                                                                                                 |
| `docs/local-pr-checks.md`                                       | 77            | ~130            | Document `scripts/check-concurrency-patterns.mjs`, the updated `scripts/test-changed.mjs` mappings (Help corpus + co-located `*.contract.test.*`), ignore annotations, and v1 review receipt workflow                                                                                            |
| `.gemini/commands/code-review.toml`                             | 40            | ~46             | Canonical command: reference the 4 post-#6856 invariants and independent-reviewer structured stamp workflow                                                                                                                                                                                      |
| `.codex/commands/code-review.md`                                | 46            | ~52             | Mirror `.gemini/commands/code-review.toml` (per `AGENTS.md` Maintenance Rule)                                                                                                                                                                                                                    |
| `.agents/skills/review-and-fix/SKILL.md`                        | 126           | ~134            | Reconcile line 32 (`"Run it at low effort, inline, no agent fan-out"`) so local pre-PR stamping requires an independent read-only reviewer subagent, while leaving explicit user-requested inline checks clearly labelled as non-stamping                                                        |

Thin pointers `.claude/skills/codex-review/SKILL.md`, `.codex/skills/codex-review/SKILL.md`, and `.agents/skills/codex-review/SKILL.md` (11 lines each) simply redirect to `.agent/skills/codex-review/SKILL.md` and require **zero edits**.

### Data Contracts & State Flow

#### Review Receipt v1 (`<git-dir>/codex-review-stamp`)

```json
{
  "version": 1,
  "headSha": "<40-char lowercase hex>",
  "baseRef": "origin/staging",
  "baseSha": "<40-char merge-base hex>",
  "reviewedAt": "2027-01-02T09:30:00.000Z",
  "reviewer": "subagent:codex-reviewer",
  "verdict": "clean",
  "sweeps": ["0", "1", "2", "3", "4", "5", "6", "7", "8"],
  "findingsCount": 0,
  "categoriesChecked": ["concurrency", "bounds", "privacy"],
  "validation": ["bun run lint:changed", "bun run test:changed"]
}
```

- **Accepted CLI write modes** (all require `--reviewer <prefix>:<id>` where prefix is `subagent`, `human`, or `dev-agents`, rejecting bare self-stamp tokens such as `self`, `implementer`, or `author`):
  1. `--report-stdin`: reads `DEV_AGENTS_REVIEW_REPORT_BEGIN` … `REPORT_JSON: {...}` … `DEV_AGENTS_REVIEW_REPORT_END` from stdin (primary path from reviewer subagent output).
  2. `--report-json <path>`: reads a raw `REPORT_JSON` object or a file containing the delimited report block.
  3. `--verdict clean --sweeps 0,1,2,3,4,5,6,7,8 --categories <csv> [--validation <csv>]`: explicit structured flags for independent human reviews.
- **`--sweeps` handling**: accepts `report.sweeps` if present in `REPORT_JSON`, otherwise requires `--sweeps` on the CLI. Normalises entries to strings, deduplicates, and fails unless all required sweeps `"0"` through `"8"` are present.
- **Additive compatibility with `dev-agents`**: `REPORT_JSON` keeps its 5 required fields (`verdict`, `findings`, `categories_checked`, `validation`, `fixes`) untouched; `sweeps` is purely optional and additive so no existing `dev-agents` parser breaks.
- **Check mode (`--check`)**: reads `<git-dir>/codex-review-stamp`, rejects missing/non-JSON/legacy bare-SHA files, verifies schema v1, `headSha === resolveHeadSha()`, `verdict === "clean"`, `findingsCount === 0`, all sweeps `"0"`–`"8"`, valid `reviewer` prefix, valid ISO-8601 `reviewedAt`, and 40-char `baseSha`.
- **Write cleanliness check**: before writing, checks `git status --porcelain --untracked-files=no` is empty so uncommitted tracked edits cannot be stamped against an older `HEAD`. `--check` does not fail on local untracked scratch files.
- **No persistence migration**: `<git-dir>/codex-review-stamp` remains local Git metadata outside the working tree and repository (isolated per worktree).

#### `scripts/test-changed.mjs` Mapping Rules

- **`findHelpCorpusTests(filePath, root)`**:
  - Trigger: `normalized.startsWith("apps/web/src/lib/content/help/")`.
  - Adds every `*.test.ts` file inside `packages/help-engine/tests/` (sorted via `readdirSync`, skipped if directory absent in synthetic test roots) plus `apps/web/src/lib/content/help-registry.test.ts` (if present), mirroring `.github/workflows/help-coverage.yml`.
  - Note on measured runtime: `packages/help-engine/tests/` contains 27 files / 587 tests (2,227 assertions). Reported local runtime on fast workstations is ~1.2 s; measured runtime in this constrained remote VM container was **46.19 s** (`bun run --cwd packages/help-engine test`).
- **`findDirectoryContractTests(filePath, root)`**:
  - Trigger: non-test production file matching either:
    - direct child of `apps/workers/mcp-relay/` ending in `.js`, `.ts`, or `.mjs` → adds all `*.contract.test.{js,ts}` in `apps/workers/mcp-relay/`.
    - basename matching `/^(chat-bridge|cloud-backup)/` under `apps/` or `packages/` → adds same-family (`chat-bridge*.contract.test.{ts,js}` or `cloud-backup*.contract.test.{ts,js}`) files in `dirname(normalized)` so editing `cloud-backup-payload.ts` does not pull in all `chat-bridge-*.contract.test.ts` files.
  - Existing `resolveWorkspaceCommand` routes `packages/help-engine` through `bun run --filter help-engine test -- ...` and `apps/workers/mcp-relay` (`@codex/mcp-relay`) through `bun run --filter @codex/mcp-relay test -- ...` (both have `package.json` manifests). Verify during PR 1 that `bun run --filter @codex/mcp-relay test -- <file>` passes cleanly with Vitest and `bun run --filter help-engine test -- <files>` passes cleanly with `bun test`.

#### `scripts/check-concurrency-patterns.mjs` Rules

Three line-scoped AST rules run on changed lines (and full untracked files) for `.ts`, `.js`, `.mjs`, `.cjs`, `.svelte` under `apps/` and `packages/`, excluding `*.test.*`, `*.spec.*`, `*.mock.*`, `/tests/`, `/test/`, `/__tests__/`, and `/mocks/`:

1. **`lock-map-fallback`**: flags a module-local `new Map<...Promise...>` (or `fallback*Lock*` / `inMemory*Lock*` `Map`) referenced inside a file that calls `navigator.locks` (or `navigator?.locks`) in a missing-locks fallback branch.
2. **`locks-fail-open`**: flags a `navigator.locks` / `locks.request` unavailability guard or `catch` block that calls `operation()` / `fn()` / `callback()` directly unlocked or returns `false` / `"free"` / `"not-held"` instead of failing closed (`throw`, `Promise.reject`, `"unknown"`, or a durable cross-tab lock such as `withIndexedDbLock`).
3. **`broadcast-channel-fail-open`**: flags a `BroadcastChannel` unavailability guard or `catch` block that returns `false`, `"free"`, `"not-held"`, or `{ held: false }` (claiming no other tab/worker holds ownership) instead of `"unknown"` or throwing/rejecting.

Ignore annotation: `// cross-context-fallback-ok: <non-empty reason>` or `// ui-check-ignore: <non-empty reason>` (also `/* ... */`) on the flagged line or the line immediately above; regex requires non-whitespace after `:` (`/\b(?:cross-context-fallback-ok|ui-check-ignore):\s*\S/`).

**Notification-only `BroadcastChannel` rule**: empty `catch {}` blocks or `return null` / `return () => undefined` / bare `return;` are intentionally **not** flagged because notification channels do not assert lock freedom.

#### Staging False-Positive Audit (all 29 production target files; 47 total including 18 skipped test/mock files)

| Category                                            | Existing Files                                                                                                                                                                                                                                                                                                                                                                                                                                                | Expected Checker Result                                                                                     |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Test mocks & test suites (18 files)                 | `apps/web/src/tests/mocks/web-locks.ts` and 17 `*.test.*` / `*.spec.*` files                                                                                                                                                                                                                                                                                                                                                                                  | Excluded by path filter (`/tests/mocks/`, `*.test.*`, `*.spec.*`)                                           |
| Fail-closed Web Lock                                | `apps/web/src/lib/services/adventure/adventure-package-pin-lock.ts`, `apps/web/src/lib/services/adventure/artwork/artwork-entity-lock.ts`, `apps/web/src/lib/services/adventure/artwork/browser-cache-lock.ts`, `apps/web/src/lib/stores/cloud-backup-artwork-runtime.ts`                                                                                                                                                                                     | 0 hits (throws when Web Locks are unavailable)                                                              |
| Durable IndexedDB lock fallback                     | `apps/web/src/lib/utils/vault-config.ts`                                                                                                                                                                                                                                                                                                                                                                                                                      | 0 hits (`pendingWrites` is pre-lock ordering; fallback is `withIndexedDbLock`)                              |
| Delegated pending-changes lock wrapper              | `apps/web/src/lib/stores/chat-bridge-changes-lock.ts`                                                                                                                                                                                                                                                                                                                                                                                                         | 0 hits (delegates to `withFallbackQueueLockByName`; fails closed when `requireCrossContext` is true)        |
| Fail-closed `BroadcastChannel` probe                | `apps/web/src/lib/services/chat-bridge-tab-handoff.ts`                                                                                                                                                                                                                                                                                                                                                                                                        | 0 hits (returns `"unknown"`)                                                                                |
| DI pass-through (no fallback)                       | `cloud-backup-config.ts`, `create-artwork-loader.ts`, `vault-portrait-snapshot.ts`                                                                                                                                                                                                                                                                                                                                                                            | 0 hits                                                                                                      |
| Notification-only / unrelated `Map`                 | `chat-answers.ts`, `oracle.worker.ts`, `folder-mirror.svelte.ts`, `discovery-policy.svelte.ts`, `oracle.svelte.ts`, `messenger.ts`, `chat-bridge-changes.svelte.ts`, `chat-bridge-grants.svelte.ts`, `adventure-control-coordinator.ts`, `pending-import-claim.ts`, `chat-bridge-vault-types.ts`, `cif-popout-protocol.ts`, `chat-bridge-tabs.ts`, `chat-bridge-background.ts`, `oracle-settings.svelte.ts`, `GDriveSyncService.ts`, `CrossTabBroadcaster.ts` | 0 hits (return `null`, `() => undefined`, or `void`; unrelated `new Map` instances are not lock fallbacks)  |
| Legacy in-tab `Map` lock fallbacks (true positives) | `packages/runtime/src/index.ts`, `apps/web/src/lib/services/chat-bridge-vault-lock.ts`                                                                                                                                                                                                                                                                                                                                                                        | Flagged only if those lines are newly added/edited (diff-scoped); untouched lines never block unrelated PRs |

#### Four Post-#6856 Invariants (PR 2 content summary)

1. **Cross-context critical sections & fail-closed coordination**: lock the full `read → plan/validate → write` span across every writer to a shared key across `Window ↔ second tab ↔ Service Worker ↔ Web Worker`. When `navigator.locks` or `BroadcastChannel` is unavailable or throws, return `"unknown"` and fail closed (or use a durable cross-tab lock); never fall back to a module-local `Map` or `"not held"` boolean.
2. **Multi-stage async buffer & capacity lifetimes**: attach one continuous cancellation + byte-zeroing + slot-capacity handle from start across every `await` to terminal `finally` (including rejections and early returns), rather than point-fixing individual `await`s.
3. **Injective storage-path encoding**: never derive storage keys or filenames solely via lossy character replacement (e.g. stripping punctuation or lowercasing). Append a collision-free hash suffix or use reversible escaping, and include a collision test for two distinct inputs that would collide under lossy replacement.
4. **Code ↔ Help limit/format parity**: whenever changing limits, `<` vs `<=` boundaries, MIME types, or refusal reasons, `rg` `apps/web/src/lib/content/help/` and update matching Help copy in the same PR.

### Blast-Radius Caller Check

Inspected every caller across the repository:

- `codex-review-stamp.mjs`: called only by `.husky/pre-push` (`--check`), `scripts/codex-review-stamp.test.ts`, and `scripts/pre-push-hook.test.ts`. No calls inside `factory/` (`factory/bin/codex_workflow.py:702` pushes with `git -c core.hooksPath=/dev/null push`) or `.github/workflows/` (workflows set `HUSKY: 0`). Documentation callers: `.agent/skills/codex-review/SKILL.md`, `.agent/skills/write-generator-guide/SKILL.md`, `.skillagen/mini-spec.md` (all updated in PR 2).
- `scripts/lint-changed.mjs` and `scripts/test-changed.mjs`: called by `package.json`, `scripts/pr-gate.mjs`, `.husky/pre-push`, `factory/checks.sh`, and `.github/workflows/deploy.yml`. None require CLI flag changes.
- `scripts/check-ui-patterns.mjs`: exports `changedLines`, `normalizeRepoPath`, and `problemTouchesChangedLines` cleanly behind `if (import.meta.main)` with zero import-time file reads, so `scripts/check-concurrency-patterns.mjs` can reuse them with zero edits to `check-ui-patterns.mjs`.
- Skill adapters: `.agents/skills/pr-claim` and `.claude/skills/pr-claim` symlink to `.agent/skills/pr-claim`; `.codex/skills/pr-fix` symlinks to `.agent/skills/pr-fix`; `.claude/skills/codex-review`, `.codex/skills/codex-review`, and `.agents/skills/codex-review` are thin 11-line pointers to `.agent/skills/codex-review/SKILL.md`. `.agents/skills/review-and-fix/SKILL.md` currently directs inline low-effort review and is reconciled in PR 2 so it does not contradict the independent reviewer rule.
- `AGENTS.md` semantic approval policy: PR 2 modifies review governance and behavioural defaults in `AGENTS.md` (and `GEMINI.md`), so PR 2 requires explicit human review and merge approval.

### Key Technical Decisions & Tradeoffs

1. **Extract `scripts/check-concurrency-patterns.mjs` instead of editing `scripts/check-ui-patterns.mjs`**: `check-ui-patterns.mjs` is already 875 lines (above the 500-line Constitution XIV threshold). Extracting a ~220-line module keeps both files bounded and reuses diff parsing cleanly.
2. **Keep `references/patterns.md` untouched; add `references/post-6856-invariants.md`**: `patterns.md` is already 1,028 lines. Adding a focused ~160-line reference keeps review guidance easy to scan and avoids growing a god reference doc.
3. **Structured v1 receipt instead of bare SHA, without cryptographic signing**: local Git metadata cannot defend against deliberate forgery, but rejecting bare self-stamping and requiring structured `DEV_AGENTS_REVIEW_REPORT` fields, sweeps `0`–`8`, a clean tracked tree, and an explicit non-author `--reviewer` identifier eliminates accidental rubber-stamping while staying zero-dependency and fast.
4. **Same-family matching for `chat-bridge*` / `cloud-backup*` contract tests**: `apps/web/src/lib/services/` and `apps/web/src/lib/stores/` host both families alongside unrelated services. Same-family matching avoids dragging in 14+ unrelated contract suites per edit, while `apps/workers/mcp-relay/` runs all `*.contract.test.js` files in that cohesive worker directory.
5. **Regex stop-rule transparency**: per `patterns.md` (`Regex Checks Over Source Code`), text-based concurrency checks cannot follow aliases or cross-file imports; document this limitation in `check-concurrency-patterns.mjs` and `docs/local-pr-checks.md`, and flag conservative ambiguous shapes inside the same guard block rather than guessing.
6. **Do not include `apps/workers/mcp-relay` in `filterUiPatternFiles`**: keep `check-ui-patterns.mjs` scoped to UI/TS files and let `filterConcurrencyPatternFiles` cover `.ts`, `.js`, `.mjs`, `.cjs`, and `.svelte` under `apps/` and `packages/`.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**:
  - Independent read-only reviewer subagent finishes Sweeps `0`–`8` with zero findings, emits `DEV_AGENTS_REVIEW_REPORT_BEGIN…END`, caller pipes it into `bun scripts/codex-review-stamp.mjs --reviewer subagent:codex-reviewer --report-stdin --sweeps 0,1,2,3,4,5,6,7,8`, `.husky/pre-push` passes `--check`.
  - Editing `apps/web/src/lib/content/help/cloud-backup.md` triggers `packages/help-engine/tests/*.test.ts` + `apps/web/src/lib/content/help-registry.test.ts`.
  - Editing `apps/workers/mcp-relay/paused.js` triggers `apps/workers/mcp-relay/pause-on-vault-switch.contract.test.js` (and sibling relay contract tests).
  - Editing a changed line with `// cross-context-fallback-ok: single-tab preview cache only` passes `check-concurrency-patterns.mjs`.
- **Negative / Error Path**:
  - Bare `bun scripts/codex-review-stamp.mjs` fails (`exit 1`) without writing a stamp.
  - `--report-stdin` with missing delimiters, invalid JSON, `verdict: "findings"`, non-empty `findings`, missing sweep (e.g. missing `"6"`), disallowed reviewer (`self`), or dirty tracked working tree fails (`exit 1`) without overwriting any existing stamp.
  - `--check` fails (`exit 1`) on missing file, legacy plain-SHA file, corrupted JSON, mismatched `headSha`, or invalid receipt fields.
  - New unannotated `new Map` lock fallback, unlocked `return fn()` fallback on `!navigator.locks`, or `return false` / `"free"` fallback on `!BroadcastChannel` fails `check-concurrency-patterns.mjs` (`exit 1`).
  - `// cross-context-fallback-ok:` with no reason text fails (`exit 1`).
- **Cancellation / Edge Cases**:
  - Deleted Help/relay/source files do not crash `test-changed.mjs` or `lint-changed.mjs` (`existsSync` guards).
  - Passing an already-test file (for example `pause-on-vault-switch.contract.test.js`) returns only that file without fanning out to sibling contracts.
  - Synthetic temp roots missing `packages/help-engine/tests/` do not throw in `findHelpCorpusTests`.
  - Empty `git diff` / no matching changed lines passes `check-concurrency-patterns.mjs` with `exit 0`.
  - `SKIP_CODEX_REVIEW=1 git push`, `HUSKY=0`, and `factory/bin/codex_workflow.py` remain unaffected.

---

## 3. Tasks & Execution Sequence (When)

### PR Slice Plan

Two sequential, independently mergeable PRs (`9` files and `12` files; single surface per PR; every new/edited code file `< 500` lines):

#### PR 1 — Mechanical Gates & Impacted Test Mapping (`scripts/`, 9 files)

- [ ] **Task 1.1: Tests first — review stamp v1** — Extend `scripts/codex-review-stamp.test.ts` and `scripts/pre-push-hook.test.ts` to cover v1 receipt creation/verification (stdin report block, `--report-json`, explicit flags) and negative cases (bare invocation, legacy SHA, stale SHA, dirty tracked tree, `"findings"` verdict, non-zero findings, missing sweeps, self-stamp reviewer, hook failure propagation).
- [ ] **Task 1.2: Implement `scripts/codex-review-stamp.mjs` v1** — Add receipt validator, `DEV_AGENTS_REVIEW_REPORT` parser, atomic write only after validation passes, `--check` verification, and clear bare-invocation error message.
- [ ] **Task 1.3: Tests first — `test-changed.mjs` blind spots** — Extend `scripts/test-changed.test.ts` with temp-fixture and repo-path tests for Help corpus fan-out (`packages/help-engine/tests/*.test.ts` + `help-registry.test.ts`), unrelated `.md` non-fan-out, `apps/workers/mcp-relay/*.js` contract fan-out, same-family `chat-bridge*` / `cloud-backup*` contract discovery, test-file non-fan-out, and deleted files.
- [ ] **Task 1.4: Implement `scripts/test-changed.mjs` mapping updates** — Add `findHelpCorpusTests` and `findDirectoryContractTests`, keeping `scripts/test-changed.mjs` under 350 lines. Verify `bun run --filter help-engine test -- <files>` and `bun run --filter @codex/mcp-relay test -- <files>` execute cleanly.
- [ ] **Task 1.5: Tests first — `scripts/check-concurrency-patterns.test.ts` & `scripts/lint-changed.test.ts`** — Add hit tests, full bypass table (`patterns.md`), ignore-reason validation, mock/test path exclusions, and `filterConcurrencyPatternFiles` unit tests.
- [ ] **Task 1.6: Implement `scripts/check-concurrency-patterns.mjs` & wire into `scripts/lint-changed.mjs`** — Extract standalone checker (~220 lines) reusing `check-ui-patterns.mjs` diff helpers; add `filterConcurrencyPatternFiles` and step registration in `scripts/lint-changed.mjs` (confirm strictly `< 500` lines). Run a one-off read-only check across all 29 existing production `navigator.locks` / `BroadcastChannel` target files on `staging` (47 total including 18 skipped test/mock files) to confirm 0 false positives (only the 2 known legacy `Map` lock fallbacks match).
- [ ] **Task 1.7: PR 1 local review & verification gate** — Run PR 1 verification commands in Section 4, spawn an independent read-only reviewer subagent running `codex-review` (Sweeps `0`–`8`) on `git diff origin/staging...HEAD`, fix any findings, and record the v1 stamp via the new `--reviewer subagent:... --report-stdin` flow.

#### PR 2 — Agent Workflow, Skills & Documentation (`AGENTS.md`, `GEMINI.md`, skills, commands, docs; 12 files; base `staging` after PR 1 merges)

- [ ] **Task 2.1: Add focused reference & update `codex-review` skill** — Create `.agent/skills/codex-review/references/post-6856-invariants.md` (~160 lines) and update `.agent/skills/codex-review/SKILL.md` (independent read-only reviewer requirement, structured stamp invocation, optional additive `sweeps` note on `REPORT_JSON`, links to new reference). Leave the 3 thin pointer adapters untouched.
- [ ] **Task 2.2: Update `AGENTS.md` and `GEMINI.md` in lockstep** — Expand Pre-PR Invariants Checklist from 6 → 10 items with the 4 post-#6856 invariants and update PR Quality Gate to require independent read-only reviewer + structured v1 stamp. Flag PR 2 explicitly for human semantic approval per `AGENTS.md`.
- [ ] **Task 2.3: Update command mirrors & workflow skills** — Update `.gemini/commands/code-review.toml` first, then mirror `.codex/commands/code-review.md`; update `.agent/skills/pr-claim/SKILL.md`, `.agent/skills/pr-fix/SKILL.md`, `.agent/skills/write-generator-guide/SKILL.md`, `.skillagen/mini-spec.md`, and reconcile `.agents/skills/review-and-fix/SKILL.md` line 32.
- [ ] **Task 2.4: Update `docs/local-pr-checks.md`** — Document `scripts/check-concurrency-patterns.mjs` (rules, ignore comments, regex stop-rule limits), updated `scripts/test-changed.mjs` mappings, and v1 receipt stamping.
- [ ] **Task 2.5: PR 2 local review & verification gate** — Run PR 2 verification commands in Section 4, verify no stale bare `bun scripts/codex-review-stamp.mjs` instructions remain in live skills/docs (`rg` check excluding historical `docs/devops/`, `docs/refactoring/`, `docs/plans/`, `specs/`), spawn an independent read-only reviewer subagent running `codex-review` (Sweeps `0`–`8`), fix findings, and stamp `HEAD` via `--reviewer subagent:... --report-stdin`.

---

## 4. Verification Gate

Run per PR slice (impacted-only — never run repository-wide `bun run test`, `bun run lint`, or `bun run lint:types`):

```bash
# Pre-PR size check (PR 1: 9 files; PR 2: 12 files)
git diff --shortstat origin/staging...HEAD

# Impacted lint (includes check-ui-patterns, check-concurrency-patterns after PR 1, and oxfmt)
bun run lint:changed

# Impacted tests (PR 1 runs the script tests below; PR 2 verifies no broken links/formatting)
bun run test:changed

# PR 1 explicit script checks
bun test scripts/codex-review-stamp.test.ts scripts/pre-push-hook.test.ts scripts/test-changed.test.ts scripts/lint-changed.test.ts scripts/check-concurrency-patterns.test.ts
wc -l scripts/lint-changed.mjs scripts/check-concurrency-patterns.mjs scripts/test-changed.mjs scripts/codex-review-stamp.mjs

# PR 1 workspace check: confirm bare invocation fails & --check rejects legacy bare SHA
bun scripts/codex-review-stamp.mjs # expect exit 1

# Fallow audit (zero introduced findings)
bun run fallow:audit

# Independent read-only reviewer subagent runs codex-review (Sweeps 0-8) on git diff origin/staging...HEAD
# then record the structured receipt (PR 1 uses the new script; PR 2 runs it against origin/staging):
bun scripts/codex-review-stamp.mjs \
  --reviewer subagent:codex-reviewer \
  --report-stdin \
  --sweeps 0,1,2,3,4,5,6,7,8 \
  --base origin/staging
bun scripts/codex-review-stamp.mjs --check
```

PR 2 touches no TypeScript/Svelte workspaces; `bun scripts/affected-workspaces.mjs --base origin/staging` confirms whether any workspace type-check applies.
