# Codex-Cryptica Agent Instructions

This file is the Codex-facing instruction layer for this repository.

## Source Of Truth

- The Speckit command definitions in [`.gemini/commands`](./.gemini/commands) are the canonical command source for this repo.
- [`.codex/commands`](./.codex/commands) is a shared mirror for Codex CLI compatibility.
- Codex review is available through [`.codex/commands/code-review.md`](./.codex/commands/code-review.md); the canonical review skill and patterns live in [`.agent/skills/codex-review`](./.agent/skills/codex-review). The `.codex`, `.claude`, and `.agents` entries are compatibility adapters.
- Staging checkout & pull is available through [`.codex/commands/stg.md`](./.codex/commands/stg.md) and [`.gemini/commands/stg.toml`](./.gemini/commands/stg.toml). Trigger it whenever a request mentions `/stg`, "to stg n pull", or "pull stg" to verify tree cleanliness, switch to `staging`, pull `origin/staging`, and clean up any merged local feature branch.
- Community announcement drafting is available through [`.codex/skills/cc-announcer/SKILL.md`](./.codex/skills/cc-announcer/SKILL.md). Use it whenever a request concerns a Codex Cryptica Reddit post, devlog, release announcement, or community update.
- Keep command behavior synchronized in the canonical Speckit files first, then mirror any Codex-specific guidance here.
- Spec Kit is pinned to 1.4.0 with Gemini as the managed integration; maintenance and compatibility-copy rules are in [docs/speckit-maintenance.md](./docs/speckit-maintenance.md). Preserve the installed `constitution-sync` preset and repository policy overrides when upgrading.
- If these instructions ever conflict with [`.specify/memory/constitution.md`](./.specify/memory/constitution.md), the constitution wins.
- **Verify against the Constitution**: Always refer to the project constitution at [`.specify/memory/constitution.md`](./.specify/memory/constitution.md) to guide design/architecture decisions, and verify all implementation plans against it. To manage, update, or synchronize the constitution, refer to the [`.agent/workflows/sdd-constitution.md`](./.agent/workflows/sdd-constitution.md) workflow.

## How Codex Should Work Here

- Treat `speckit` commands as workflow steps, not as built-in Codex features.
- For spec-driven work, use the existing `.specify` scripts and artifacts:
  - `.specify/scripts/bash/check-prerequisites.sh`
  - `.specify/scripts/bash/create-new-feature.sh`
  - `.specify/scripts/bash/setup-plan.sh`
  - `.specify/scripts/bash/update-agent-context.sh`
- Read the relevant files before editing:
  - `spec.md`
  - `plan.md`
  - `tasks.md`
  - `checklists/requirements.md`
  - [`.specify/memory/constitution.md`](./.specify/memory/constitution.md)
  - [`.agent/workflows/sdd-constitution.md`](./.agent/workflows/sdd-constitution.md)

## Repository Rules

- **Style Guide Adherence**: ALWAYS read and adhere to [docs/STYLE_GUIDE.md](file:///home/espen/proj/remotecodexarcana/docs/STYLE_GUIDE.md). All UI components MUST use Svelte 5 Runes, Tailwind 4 semantic tokens (e.g., `text-theme-primary`), and follow the documented DI (Dependency Injection) and transition/animation patterns.
- **Icon Usage**: NEVER use `lucide-svelte` components. ALWAYS use the Iconify utility pattern: `class="icon-[lucide--name] h-4 w-4"`.
- Follow the constitution's library-first, TDD, privacy, DI, and documentation principles.
- Do not commit implementation changes without tests for the affected behavior.
- When adding or updating tests for changed behavior, cover both the expected success path and at least one meaningful negative, cancellation, or failure path.
- Use constructor-based dependency injection for services and stores.
- **Oracle Store Architecture**: The monolithic `OracleStore` is decomposed into 6 reactive managers (`ui`, `chat`, `context`, `actions`, `settingsManager`, `reconciliation`). When extending Oracle functionality, identify the correct manager in `apps/web/src/lib/stores/oracle/` instead of bloating the facade.
- Prefer local-first and client-side solutions when the architecture allows it.
- Keep user-facing language clear and plain.
- **User-Facing Changelogs**: Keep all entries in the changelog (`apps/web/src/lib/content/changelog/releases.json`) strictly focused on high-impact, user-facing features. Do not list under-the-hood technical refactors, code optimization, or architectural decomposition updates in the changelog highlights.
- Create a new branch for code changes, fixes, or refactors.
- Prefer the GitHub app/MCP tools for structured GitHub work such as PR metadata, comments, labels, reviews, file patches, and PR edits.
- Create regular ready-for-review pull requests by default; never create draft PRs unless the user explicitly asks for a draft.
- Prefer `gh` for CI and Actions debugging, raw check/log inspection, or other terminal-native GitHub workflows.
- Use `gh` as the fallback when the connector does not expose the needed GitHub action cleanly.
- **No Baseline Tests / Impacted-Only Validation**: NEVER run repository-wide test suites (`bun run test`), repository-wide linters (`bun run lint`), or repository-wide typechecks (`bun run lint:types`) across the entire repository during development or PR verification. ALWAYS validate only the impacted/changed code:
  - Lint: `bun run lint:changed` (or `bun scripts/lint-changed.mjs`)
  - Tests: `bun run test:changed` (or `bun scripts/test-changed.mjs`)
  - Type-check: Scoped to the affected workspace (e.g. `bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error` inside `apps/web`) or affected workspaces via `bun scripts/affected-workspaces.mjs`.
- **Run Repo Scripts with Bun**: ALWAYS execute repository scripts using `bun`, NEVER `node` (e.g., `bun scripts/lint-changed.mjs`, `bun scripts/test-changed.mjs`).
- **Image Asset Storage (R2 / Cloudflare Only)**: NEVER commit generated or uploaded image assets (such as OpenGraph cards, screenshots, blog illustrations, or demo portraits) to the local git repository. All marketing, social share, and content image assets belong exclusively in Cloudflare R2 (`codex-cryptica-statics` bucket served via `https://assets.codexcryptica.com/`). Any local image files created temporarily during generation must be deleted immediately after uploading to R2.
- **Blog Posts**: Blog posts ship through the `blog` branch, never `staging`. Branch from `origin/blog`, add only the post under `apps/web/src/lib/content/blog/`, and open the PR with base `blog`; merging deploys production from `main`. Use the [`add-blog-post`](./.agent/skills/add-blog-post/SKILL.md) skill and [docs/BLOG_DEPLOYMENT.md](./docs/BLOG_DEPLOYMENT.md).
- **Discovery Intent Governance** (Constitution XIII): Before adding or materially repositioning any public, indexable discovery page — `/for`, `/answers`, `/examples`, `/solutions`, `/vs`, `/import`, generator or tool landing pages, evergreen reference blog posts — consult the discovery intent registry at `apps/web/src/lib/content/discovery/`:
  1. Check whether the intent already has an owner (`findIntentOwner`, or read the audit output).
  2. If it does, extend that page or record the new phrasing as an **alias**. Do not create a second URL for a synonym or word-order variant.
  3. If it does not, add an entry with a canonical path, primary intent, user job and unique-value rationale **before** building the page.
  4. Run `bun scripts/discovery-audit.mjs`. Deterministic findings are errors; overlap warnings need a judgement call, recorded via `acknowledgedOverlap` with a reason if the overlap is intentional.
  - The registry constrains the public surface; it is never a source for generating pages from keywords. See [docs/discovery-intent-registry.md](./docs/discovery-intent-registry.md).
- **Semantic approval for `AGENTS.md` edits**: Agents may maintain _factual/descriptive_ technology notes, dependency listings and implementation descriptions through ordinary reviewed PRs without a separate content-approval escalation. Human approval is required when an edit changes architectural principles, storage or sync contracts, security/privacy rules, agent permissions, governance, or behavioural defaults, even if presented as documentation. Escalate ambiguous cases. This policy does **not** bypass the existing PR quality gate, factory workflow or human merge/review process. See [Review-and-Fix escalation guidance](./docs/devops/REVIEW_AND_FIX_AGENT.md#agent-documentation-change-authority).
- **Imported adventure architecture**: Follow [ADR 021](./docs/adr/021-adventure-sources-playthrough-continuity.md) for immutable source packages, independent playthrough state, layered canon, source fidelity and per-playthrough adaptation. This is target architecture; do not claim future capabilities are shipped.
- **Adventure evaluation & release gates**: Run `packages/adventure-engine/tests/evaluations.test.ts` and `living-settlement-long-run.test.ts` (`bun test`) plus `apps/web/src/lib/services/adventure/adventure-evaluation-runner.test.ts` and `adventure-multi-scenario-gates.test.ts` (`vitest`) for multi-scenario rubric scoring and AI entry-point gates; see [docs/adventure-evaluation-protocol.md](./docs/adventure-evaluation-protocol.md) for the manual staging walkthrough and live-model baseline template. Conversion QA is scored offline with `packages/adventure-engine/tests/adventure-json/conversion-score.test.ts`, `bun scripts/score-adventure-conversion.ts`, and the report in [docs/adventure-conversion-qa.md](./docs/adventure-conversion-qa.md). GM-only secrecy across recaps, streamed narration previews, and other player-facing outputs is checked with a stubbed model by `apps/web/src/lib/stores/oracle/tests/gm-secrecy-outputs.test.ts` and `gm-secrecy-playthrough.test.ts` (`vitest`; the shared leak harness is `gm-leak-harness.ts`).
- **PR Slicing & Review Escalation**: Keep non-mechanical feature PRs scoped to `<= 15–20` non-mechanical files and max 1 UI/persistence surface per PR (pause and split whenever a change exceeds 20 non-mechanical files, spans more than one UI/persistence surface, or crosses engine + UI + multi-store persistence/export, per the [`mini-spec`](./.agent/skills/mini-spec/SKILL.md) skill), and escalate review-fix loops to a senior/high-effort (`pro`) architectural pass if not converged within 2 rounds — or if findings increase or keep recurring in `data-integrity` or `security-privacy` (per [`pr-claim`](./.agent/skills/pr-claim/SKILL.md)).
- **PR Quality Gate**: Never create or open a Pull Request unless:
  1. Type-checking for affected workspaces passes with 0 errors (e.g., `bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error` in `apps/web` or affected workspaces via `bun scripts/affected-workspaces.mjs`).
  2. Changed-file lint passes with 0 errors (`bun run lint:changed` or `bun scripts/lint-changed.mjs`).
  3. Impacted tests pass with 0 errors (`bun run test:changed` or `bun scripts/test-changed.mjs`).
  4. Fallow audit passes with 0 introduced findings (`bun run fallow:audit`).
  5. The changes pass an independent read-only reviewer subagent running `codex-review` (Sweeps `0`–`8`; never self-stamped by the implementer), with the structured v1 receipt recorded via `bun scripts/codex-review-stamp.mjs --reviewer subagent:<id> --report-stdin --base origin/staging` (plus `--sweeps 0,1,2,3,4,5,6,7,8` if `REPORT_JSON` omits `sweeps`).
  6. `bun scripts/discovery-audit.mjs` passes, if the PR touches a public discovery page.
- **Pre-PR Invariants Checklist**: Before opening a PR, audit the diff against these recurring review failure modes and include at least one adversarial test for any invariant touched:
  1. **Async & post-`await` state re-checks**: After every `await`, assume active vault, route/component mount state, authorization grants, and queued/pending mutations may have changed. Re-check or bind to a token/epoch before mutating state, clearing queues, or showing errors.
  2. **Early bounds & linear complexity**: Enforce count, edge, byte-size, and DOM-node caps _before or during_ collection/rendering — never after materializing an unbounded snapshot. Avoid O(n²) linear scans inside per-item import/mutation loops; use a lookup map or index.
  3. **Scoping & identity normalization**: Key per-vault caches, queues, and outcome histories by `vaultId` (and identity scope where applicable), clear them on vault switch and permanent vault deletion, and do not over-normalize keys (e.g. `.toLowerCase()`) when case-distinct user labels are visibly distinct.
  4. **GM-only privacy & fail-closed durability**: Never expose hidden/GM-only entities, links, or queued text through player projections, guest exports, duplicate-key merges, or unwarned deletion flows. On multi-owner or storage failures, fail closed and roll back atomically without leaving orphaned local state.
  5. **UI, accessibility & Help hygiene**: Verify contrast on disabled/error states, restore keyboard focus when closing modals whose trigger may unmount, delay `URL.revokeObjectURL` past download start, and update in-app Help copy whenever adding user-facing warnings or workflows.
  6. **PR hygiene**: Never hand-write line-count diff stats in the PR body (they drift after follow-up commits).
  7. **Cross-context critical sections & fail-closed coordination**: Lock the full `read → plan/validate → write` span across every writer to a shared key across `Window ↔ second tab ↔ Service Worker ↔ Web Worker`. When `navigator.locks` or `BroadcastChannel` is unavailable or throws, return `"unknown"` and fail closed (or use a durable cross-tab lock); never fall back to a module-local `Map` or `"not held"` boolean.
  8. **Multi-stage async buffer & capacity lifetimes**: Attach one continuous cancellation, byte-zeroing, and slot-capacity handle from start across every `await` to terminal `finally` (including rejections and early returns), rather than point-fixing individual `await`s.
  9. **Injective storage-path encoding**: Never derive storage keys or filenames solely via lossy character replacement (e.g. stripping punctuation or lowercasing). Append a collision-free hash suffix or use reversible escaping, and include a collision test for two distinct inputs that would collide under lossy replacement.
  10. **Code ↔ Help limit/format parity**: Whenever changing limits, `<` vs `<=` boundaries, MIME types, or refusal reasons, `rg` `apps/web/src/lib/content/help/` and update matching Help copy in the same PR.

## Implementation Guardrails

Shared with Antigravity's `GEMINI.md`; keep the two in step.

- **Think first**: Before changing code, state the goal, assumptions and any uncertainty. Do not silently guess when the request is ambiguous.
- **Simple solutions**: Solve only the requested problem. No extra features, abstractions or "future-proofing" unless clearly needed (YAGNI).
- **Surgical changes**: Touch only the files and code required. Do not refactor, reformat or "clean up" unrelated code.
- **Verify everything**: Define success criteria up front, run the relevant impacted checks, and state what was and was not verified.
- **Cross-layer contract test**: A feature that crosses package, worker or proxy boundaries, or touches persisted schemas or GM-only secrecy rules, needs at least one real cross-layer contract test, not only isolated mocked unit tests.
- **Reactive snapshots**: Use `$state.snapshot(obj)` when passing state to non-reactive logic or async handlers.
- **Svelte 5 reactivity**: Do not initialise `$state` from props (`let x = $state(prop)`). Use `$derived` for data that must stay in sync, or make a local copy's intent explicit.
- **Unused variables**: Prefix unused parameters and variables with `_` (e.g. `_evt`).
- **Tailwind 4 syntax**: Use `@reference`, `@theme` and `@apply` correctly in Svelte `<style>` blocks; ignore generic CSS-linter warnings for these at-rules.
- **Package type safety**: Include `node` types in a package's `tsconfig.json` when it uses Node globals (`Buffer`, `process`, `fs`).
- **DI defaults**: Services and stores take constructor dependencies with sensible defaults and export both the class and a default singleton.

## Setup, Dev Server and Validation

- **Fresh checkout**: `bun install --frozen-lockfile` at the repo root (this also runs `svelte-kit sync`). No env file is required; `apps/web/.env.example` lists only optional keys.
- **Dev server on a given port**: `cd apps/web && bunx vite dev --port <port> --strictPort`.
- **Entry graph check**: `bun scripts/check-entry-graph.mjs` (run in `apps/web` after a build; it also runs inside `bun run build`) lists what `/` loads up front and fails if a denylisted module or worker is on it. Add new entries for things to keep off `/` to its `ENTRY_GRAPH_DENYLIST`.
- **Validation** (what `factory/checks.sh` runs, against `origin/staging`): `bun scripts/lint-changed.mjs --base origin/staging`; `bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error` in `apps/web` when `web` is affected (`bun scripts/affected-workspaces.mjs --base origin/staging`); `bun scripts/test-changed.mjs --base origin/staging`; and the Fallow audit gate.

## Software factory

`/factory run` (in Claude Code via `.claude/skills/factory/SKILL.md`, in
Antigravity (`agy`) via `.agent/skills/factory/SKILL.md` and
`factory/bin/agy_workflow.py`, or in Muse via
`.agents/skills/factory-muse/SKILL.md` and `factory/bin/muse_workflow.js` —
invoked there as `/factory-muse run`) builds every open GitHub issue labeled
`factory` through intake → spec → build → gate → review → approve, one PR per
issue. State is in `factory/jobs/` (gitignored); `factory/bin/job` is its only
writer, and all runtimes can resume jobs started by another. Checks: `factory/checks.sh`.
Dashboard: `cd factory && python3 -m http.server`, then open
http://localhost:8000/dashboard.html.

The factory never merges. After review the approver's decision is posted on the
PR, the PR is marked ready and both the PR and the issue are labeled
`factory:needs-human` (review bots should not merge a PR with that label); the
review-and-fix loop and a person take it from there. Merging the PR on GitHub
finishes the job.

Each job works in its own git worktree, a full checkout of the repo at
`.worktrees/<job-id>` (gitignored). A tool run from the repo root that doesn't
read `.gitignore` sees those copies too; exclude `.worktrees/` in its config
(ESLint, Oxlint, oxfmt and Fallow already do).

## Maintenance Rule

- If Speckit command behavior changes, update the command files in [`.gemini/commands`](./.gemini/commands) first, then refresh the Codex mirror at [`.codex/commands`](./.codex/commands).
- Then update this file only for Codex-specific behavior or repository-wide guidance.
- Avoid duplicating long command scripts here; link back to the canonical files instead.

<!-- SPECKIT START -->

For additional context about technologies to be used, project structure,
shell commands, and other important information, read the [current plan](./specs/181-adventure-artwork/plan.md).

<!-- SPECKIT END -->

## Active Technologies

- TypeScript 6.0.3, Bun 1.3.14 + `@codex/adventure-engine` `preflightAdventureJson` (`src/adventure-json/preflight.ts`) and `scripts/preflight-adventure-json.ts`: an offline, read-only wrapper around `validateAdventureJson` that tags findings as parse, schema or integrity. No new dependency, storage or schema change. (074-adventure-import-qa-19)

- TypeScript 6.0.3, Bun 1.3.14 + Staged-conversion checkpoint manifest (`kind: "codex-cryptica.adventure-checkpoint"`, `manifestVersion: 1`): Draft 2020-12 schema `apps/web/static/schemas/adventure-checkpoint/v1.json`, pure `checkStagedChunks` in `apps/web/src/routes/(marketing)/adventure-import/staged-conversion.ts` (with a copyable check script), and fixture `fixtures/adventures/staged-manifest/`. It is a separate checkpoint file, never part of Adventure JSON v1. No storage change. (5003-staged-checkpoint-manifest)

- TypeScript 6.0.3, Svelte 5 Runes, SvelteKit 3, Bun 1.3.14 + `@codex/adventure-engine` (`buildCreatureProposals`, `buildCreatureEntryText` in `src/adventure-json/creature-proposals.ts`), `schema` (one optional `adventureSource` provenance field on `EntitySchema`), `vault.createEntity`, `saveEntityImageFile`, and the `AdventureCreatureImportDialog` opened from approved package versions. Proposes Creature entries from actors referenced by encounters, with a review and preview before anything is written. No new third-party dependency. (059-adventure-import-create-encounter)
- Created Creature entries carry optional `adventureSource` (package id/version/hash, actor and encounter ids, source credit), stripped from guest exports by `GuestExporter`; GM-only encounter links go in `lore`; hidden entries get the `hidden` label and `visibility: "hidden"`. Existing entries are reused, never modified. No IndexedDB, OPFS or migration change. (059-adventure-import-create-encounter)

- TypeScript 6.0.3, Bun 1.3.14 + `zod`, `chronology-engine` (`workspace:*`), `@codex/adventure-engine` (`src/historical-anchor*.ts`): versioned `HistoricalAnchor` (`version: 1`, `preserve` | `alternate` | `discover` policies), precision-preserving chronology alignment & era formatting, revision-checked progress/drift transitions, GM-only vs. player-safe projections, and additive `AdventureSession.historicalAnchor` persistence (keeping `CURRENT_ADVENTURE_SCHEMA_VERSION = 3`). (4556-adventure-engine-historical)
- TypeScript 6.0.3, Svelte 5 Runes, SvelteKit 3, Bun 1.3.14 + `AdventureJsonV1` primary import UX (`AdventureEntryChoices.svelte`, `AdventureImportReview.svelte`, `AdventureSurface.svelte`, `/adventure-import` link, drag-and-drop `.json`, experimental `.md`/`.pdf` convenience normalization via `adventureSourcePackageToAdventureJson`), immutable SHA-256 hash-addressed Vault storage (`.codex/adventures/packages/<hash>.json` via `saveApprovedAdventureJson` / `loadStoredAdventurePackage` / `listApprovedAdventurePackages` with legacy `AdventureSourcePackage` read compatibility), and optional backward-compatible `AdventureSession.sourcePackage` (`packageId`, `version`, `formatVersion`, `hash`) pinning and start/resume flow. (4873-adventure-import-ux)

- TypeScript 6.0.3, Bun 1.3.14 + `zod`, Web Crypto SHA-256 (`globalThis.crypto.subtle.digest`), `ajv` v8 (`devDependency` for Draft 2020-12 parity tests), `@codex/adventure-engine` (`src/adventure-json/`): `AdventureJsonV1Schema`, Draft 2020-12 JSON Schema (`getAdventureJsonV1JsonSchema`, `adventure-json-v1.schema.json`), semantic validator (`validateAdventureJson`), canonical serialization & SHA-256 hashing (`canonicalizeAdventureJson`, `computeAdventureJsonHash`), and `AdventureSourcePackage` adapter (`adventureSourcePackageToAdventureJson`). (4872-adventure-json-v1)

- TypeScript 6.0.3, Svelte 5 Runes, SvelteKit 3, Bun 1.3.14 + `pdfjs-dist` (local-only, lazy-loaded via dynamic `import(...)` with Vite `?url` worker asset; zero external CDN), `@codex/adventure-engine` (`parseAdventurePdf`, `SectionAnchorSchema` `pageNumber`/`pageEnd`, `importMethod: "pdf"`), `AdventureEntryChoices.svelte`, `AdventureImportReview.svelte`, `AdventureSurface.svelte`. (4834-adventure-import-text)
- Approved PDF-derived `AdventureSourcePackage` JSON files persisted under `.codex/adventures/packages/<documentHash>.json` using the same Vault OPFS storage and SHA-256 deduplication as Markdown packages. No new IndexedDB object store or schema migration. (4834-adventure-import-text)

- TypeScript 6.0.3, Svelte 5 Runes, SvelteKit 3, Bun 1.3.14 + `@codex/adventure-engine` (`AdventureSourcePackageSchema` status `"draft" | "approved"`, `approveAdventurePackage`), `AdventureImportReview.svelte`, Tailwind 4 semantic tokens, Iconify utilities. No new third-party dependency. (4833-adventure-import-review)
- Approved `AdventureSourcePackage` JSON files persisted as immutable baselines under `.codex/adventures/packages/<documentHash>.json` via `AdventurePackageFileIO` (on-device Vault storage; imported packages are not currently included in Codex Cryptica Cloud Backup). No new IndexedDB object store or schema migration. (4833-adventure-import-review)

- TypeScript 6.0.3, Bun 1.3.14 + `zod`, Web Crypto SHA-256 (`globalThis.crypto.subtle.digest`), `@codex/adventure-engine` (`src/source-package/`): `AdventureSourcePackageSchema`, deterministic offline Markdown import parser, and bounded scene retrieval (`MAX_ADVENTURE_RETRIEVAL_CHARS = 4000`). No new third-party dependency. (4832-adventure-import)
- Draft `AdventureSourcePackage` JSON files persisted under `.codex/adventures/packages/<documentHash>.json` via dependency-injected `AdventurePackageFileIO` with SHA-256 deduplication and atomic failure rollback. No new IndexedDB object store or schema migration. (4832-adventure-import)
- TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 3, Bun 1.3.14 + Existing `schema` (`trait-package.ts`; optional `traitPackage` and `traitSelections` on `EntitySchema`), `@codex/stat-sheet-engine` (`trait-packages.ts`, `resolveFieldByKeyOrId`), `vault.updateEntity`, Tailwind 4 semantic tokens, Iconify utilities. No new third-party dependency. (038-reusable-trait-packages-species)
- Species/Ancestry definitions on Creature entities and per-character selections (a source link plus a trait snapshot) live in entity frontmatter, so they travel with vault save, export/import and Shelf copies. Effective stat values are computed at display time; `statSheet` base values are never rewritten. No IndexedDB, OPFS layout or migration change. (038-reusable-trait-packages-species)

- TypeScript 6.0.3, Svelte 5 Runes, SvelteKit 3 (current repository), Bun 1.3.14. + Existing `zod`, `schema`, `@codex/adventure-engine`, `@codex/vault-engine`, `@codex/runtime`, browser CacheStorage/fetch/Web Crypto, existing modal/DI patterns, Tailwind 4 semantic tokens and Iconify utilities. New internal package `packages/adventure-artwork-engine`; no new third-party dependency. (181-adventure-artwork)
- Optional `adventureArtwork` on existing entity records; optional artwork/people/scene fields in existing `.codex/adventures/<id>.json`; private immutable snapshots under existing Vault `images/`; disposable `codex-adventure-artwork-v1` CacheStorage and device-local preference/cache index via injected storage. Cloud backup gains optional `adventures` collection behind explicit inclusion consent. No new database/object-store migration. (181-adventure-artwork)

- TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14 + Existing `hex-crawl-engine` (extended with `region/`), `map-engine` (`getHexNeighbors`, `getHexRange`, `hexDistance`, `hexToPoint`, `getHexCorners`), `zod`, the existing `HexCrawlStore`, `HexTerrainPicker`, Tailwind 4 semantic tokens, Iconify classes. No new third-party dependency. (4659-hex-region-generation)
- One optional additive field, `generated`, on existing hex records in `.codex/maps.json` (synced, backed up and exported with maps; removed from guest exports with the rest of `hexCrawl`). One device-local `localStorage` key, `codex-hex-region:<mapId>`. No IndexedDB, OPFS layout or migration change. (4659-hex-region-generation)

- TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14 + Existing `schema` (one optional `biome` field on `EntitySchema`), the existing `vault` store (`createEntity`/`updateEntity`), `ClipboardService`, the entity `image` path, `@codex/ai-engine` (`aiClientManager`) for one optional AI action, Floating UI, `zod`, Tailwind 4 semantic tokens, Iconify classes. New internal package `packages/biome-engine`. No new third-party dependency. (180-biome-explorer)
- Profiles are Note entities (`kind: "biome"`) carrying an optional structured `biome` field plus generated Markdown `content`; the catalogue is bundled data and images are hosted on R2. Device-local: `codex-biome-explorer-view` and one AI-notice hint key. No IndexedDB, OPFS layout or migration change. (180-biome-explorer)

- TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14; Cloudflare Workers runtime for `apps/workers/oracle-proxy` (179-in-app-feedback)

- TypeScript 6.0.3, Svelte 5 Runes, SvelteKit 3, Bun 1.3.14 + Public Adventure JSON conversion guide route `/adventure-import` (`apps/web/src/routes/(marketing)/adventure-import/+page.svelte` and `conversion-guide.ts`), static Draft 2020-12 JSON Schema at `apps/web/static/schemas/adventure-json/v1.json` (aliased at `apps/web/static/schemas/adventure/v1.json`), static example fixtures (`minimal.v1.json`, `reference-one-shot.v1.json`), multi-model conversion fixtures under `fixtures/adventures/conversions/`, Discovery Intent Governance entry in `entries/migration.ts`, and `llms.txt` / `llms-full.txt` indexing. (4874-adventure-json-docs)
- The Adventure JSON v1 reference contract lives in `packages/adventure-engine/src/adventure-json/reference-contract.ts` and drives semantic validation, the conversion prompt and the guide table. Regression coverage is in `adventure-json-validator.test.ts` and `adventure-import.test.ts`. (#5005)
- Conversion conventions: external LLMs convert user-owned adventures into `adventure-json/v1` off-platform using the canonical prompt; Codex Cryptica processes the resulting JSON strictly on-device, never invents missing facts (`epistemicStatus`), and requires `visibility: "gm-only"` on all `secrets`. (4874-adventure-json-docs)

- TypeScript 6.0.3, Svelte 5 Runes, SvelteKit 3, Bun 1.3.14 + `@codex/adventure-engine` (`diffAdventureJsonVersions`, `selectAdventureJsonPredecessor`, `compareAdventureJsonVersion`, `isAdventureJsonVersionGreater`, `ADVENTURE_CORRESPONDENCE_EXTENSION_KEY` in `src/adventure-json/diff.ts`; `SaveAdventureJsonResult.status: "created" | "deduplicated"`), `AdventureImportReviewDiff.svelte`, `AdventureSurface.svelte` grouped approved-package versions and per-version `AdventurePackageRepository.removeApproved`, conversion-guide correspondence/versioning docs. No new third-party dependency. (4835-adventure-json-versioning)
- Versioning: logical identity is package `id`, `version` is its label, canonical SHA-256 hash is exact content identity; identical re-imports deduplicate without a write, changed same-`id` content becomes a new reviewed version diffed against the predecessor, correspondence comes only from stable IDs or the `codex-cryptica.adventure-correspondence` extension (splits/merges/unmapped stay unresolved), sessions stay pinned to their starting hash, and in-use removal is refused. No new IndexedDB store, lineage record, format/schema, or migration. (4835-adventure-json-versioning)

- TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14 + Existing `map-engine` (hex maths; + `parseHexLabel`), `random-source-engine` (offline rolling), `session-journal-engine` (+ `formatHexExplored`), `schema` (`MapSchema` + optional `grid`, `hexCrawl`), `vault-engine` `GuestExporter` (strips `hexCrawl`), `@codex/ai-engine` (`aiClientManager`), `generator-engine` `formatCampaignContextBlock`, the exported `extractJsonObject`, `@codex/events` (`JOURNAL:CAPTURE`), Floating UI, `zod`, Tailwind 4 semantic tokens, Iconify classes. New internal package `packages/hex-crawl-engine`. No new third-party dependency. (178-hex-crawl-mode)
- Optional additive fields on the existing map records in `.codex/maps.json`: `grid` and `hexCrawl`. They are synced, backed up, exported and restored with maps. One new device-local display preference, `showTerrainIcons`, joins the existing per-map display settings. One device-local "AI notice dismissed" hint key. No IndexedDB, OPFS layout or migration change. (178-hex-crawl-mode)

- TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14 + Existing `onboarding-journey-engine` (extended), `help-engine` (`QUICK_PROMPT_SETS`, `FEATURE_REGISTRY`, `HelpArea`), `JourneyStore` (read-only outcome), `OnboardingStore` (`chosenGoal`, `goalInvitation`), `helpAssistant` and `cifPopout` (open and ask), `isHelpAssistantAvailable`, `helpStore` (tour), `modalUIStore` (dialogs), Floating UI (already a dependency), Tailwind 4 semantic tokens, Iconify classes. No new third-party dependency. (176-cif-contextual-tips)
- `localStorage` through the injected `StorageLike`: `codex-cif-tips` (preference, opt-in answer, tip history; device-wide). `sessionStorage`: `codex-cif-tips-session` (a tip was shown this session). No IndexedDB, OPFS or vault schema change, so no migration. (176-cif-contextual-tips)

- TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14 + Existing `help-engine` (guidance action schema, catalogue, `validateAction`, quick prompts; extended with shell controls and `extraAvailable`), `HelpActionRunner` and `HelpHighlightService`, `onboarding-orchestrator` (extended), `OnboardingStore`, `helpStore` tour, `GettingStartedChecklist`, `vaultEventBus`, `@codex/events` app bus (`JOURNAL:CAPTURE`), `categories` store, `zod`. New internal package `packages/onboarding-journey-engine`. No new third-party dependency. (175-cif-guided-onboarding)
- `localStorage` through the injected `StorageLike`: `codex-onboarding-journey:<vaultId>` (journey progress), `codex_goal_invitation` and `codex_chosen_goal` (device-wide choice). `sessionStorage`: `codex-onboarding-journey-active` (reload rule). No IndexedDB, OPFS or vault schema change, so no migration. (175-cif-guided-onboarding)

- TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14 + Existing `map-engine` (hex maths, renderer), `session-journal-engine` (capture, promote), `@codex/events` (`JOURNAL:CAPTURE`), `help-engine`, Tailwind 4 semantic tokens. No new third-party dependency. (171-solo-map-play)
- Existing per-map settings in `localStorage` (`soloFog`, `visionRange`; unchanged); existing IndexedDB `session_journals` (one optional field, `captureMapMoves`; no migration). Travel tally in memory only. (171-solo-map-play)

- TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14 + Canvas 2D API, `@codex/spatial-engine`, Tailwind 4 semantic tokens, Lucide Iconify utility classes (170-hex-crawling-maps)
- Browser-local OPFS (for standard 2D map mask WebP/PNG persistence) and `localStorage` / vault settings (for per-map grid settings). Zero new databases or external schemas required. (170-hex-crawling-maps)

- TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14 + `packages/chronology-engine` (internal framework-free package), Tailwind 4 semantic tokens, Floating UI, `@codex/events`. No new third-party dependency. (3717-calendar-eras)
- Browser-local IndexedDB via existing `calendarStore` configuration persistence. No new database store or migration needed. (3717-calendar-eras)

- TypeScript 6.0.3, Svelte 5 Runes, SvelteKit 2, Bun 1.3.14 + Existing `apps/workers/oracle-proxy` LLM pipeline and session guard, `discoveryPolicyStore` (AI Disabled gate), existing help content; new internal workspace package `packages/help-engine` (framework-free); no new third-party dependency (3427-contextual-ai-help-assistant)
- Product knowledge is a build-time JSON bundle generated from `packages/help-engine` and `apps/web/src/lib/content/help` (not committed); the help conversation is in memory only; no new vault storage (3427-contextual-ai-help-assistant)

- TypeScript 6.0.3, Svelte 5 Runes, SvelteKit 2, Bun 1.3.14 + Existing `schema` (Zod, `GENERIC_TEMPLATES`), `@codex/ai-engine` (`configureAIEngine`), `writeOpfsFile`/`runtime-deps`; new internal workspace package `packages/entity-template-engine` (framework-free); no new third-party dependency (167-entity-template-management)
- Vault OPFS files: `.codex/templates/{id}.json` and `.codex/templates/defaults.json`; legacy `.cc/templates/{type}.md` and `.codex/templates/{type}.md` read-only; no new IndexedDB store (167-entity-template-management)

- TypeScript 6.0.3, Svelte 5 Runes, SvelteKit 2, Bun 1.3.14 + Existing `@codex/vault-engine` (`vault.createEntity`/`updateEntity`), `@codex/canvas-engine` (canvas nodes/edges), `schema` (Zod `Entity` type), existing `ZenView`/`modalUIStore.openZenMode`, existing `ClipboardService` (+ `marked`/`dompurify`, already a dependency per 2815-smart-copy), Cytoscape (Graph view selection, already used by `SelectionConnector.svelte`). **No new third-party dependency.** (166-canvas-entity-reports)
- Existing browser-local IndexedDB/OPFS vault. A report is an ordinary Note-category entity (`kind: "report"`) with an additive optional `report` provenance field on `EntitySchema` — no new persistence format, no new object store. (166-canvas-entity-reports)

- TypeScript 6.0.3, Svelte 5 Runes, SvelteKit 2, Bun 1.3.14 + Existing `idb` (via `apps/web/src/lib/utils/idb.ts`), existing `vault-registry.svelte.ts`; new internal workspace package `packages/session-journal-engine` (framework-free); no new third-party dependency (163-session-journal)
- Browser-local IndexedDB via the shared `CodexDB` schema (new `session_journals` object store, `by-vault` index) — not a new database, not Dexie (163-session-journal)

- TypeScript 6.0.3, Svelte 5.55.9 Runes, SvelteKit 2.60.1, Bun 1.3.14 + Existing browser Clipboard API, `marked` 18.0.4, `dompurify` 3.4.2, existing generator document-layout helpers; no new dependency (2815-smart-copy)
- N/A — clipboard payloads are transient and browser-local (2815-smart-copy)

- TypeScript 6.0.3, Svelte 5.55.9 Runes, SvelteKit 2, Bun 1.3.14 + Existing `@codex/ai-engine`, `@codex/oracle-engine`, `@codex/vault-engine`, `dice-engine`, `schema`/Zod, `idb`/Dexie, and `@codex/events`; no new third-party dependency (160-solo-adventure-mode)
- One versioned JSON document per session at `.codex/adventures/<session-id>.json`; transient cross-tab lease in existing IndexedDB `appSettings`; vault records remain canonical Markdown/metadata (160-solo-adventure-mode)

- TypeScript 6.0.3, Svelte 5 Runes, SvelteKit 2, Bun 1.3.14 + Existing `chronology-engine`, Svelte components/stores, Playwright performance harness, Vitest (2147-timeline-agenda-bounded-rendering)
- N/A; deterministic benchmark data is synthetic and transient (2147-timeline-agenda-bounded-rendering)

- TypeScript, Cloudflare Workers runtime (no Node built-ins) + None new — Workers runtime `fetch`/`crypto` globals only, same as today's Gemini forwarding (`apps/workers/oracle-proxy` has no `package.json` of its own; built via Bun workspaces path resolution) (153-llm-model-registry)
- N/A — model registry is static in-code config, no database, no persistence this slice (FR-014) (153-llm-model-registry)

- TypeScript 6.0.3, Svelte 5 Runes, SvelteKit 2, Bun 1.3.14 + Existing `fflate` archive parsing, `@codex/vault-engine`, Svelte 5, existing notification confirmation UI (1826-vault-file-import)
- Browser-local OPFS vault directories and IndexedDB-backed vault registry; no new persistence format (1826-vault-file-import)

- TypeScript 6.0.3, Svelte 5 Runes, SvelteKit 2, Bun 1.3.14 + Zod/schema, `@codex/stat-sheet-engine`, existing (150-stat-sheet-marketplace)
- R2 for public listing/package records; IndexedDB vault-scoped (150-stat-sheet-marketplace)

- TypeScript 6.0.3, Bun 1.3.14 + Svelte 5 (Runes), SvelteKit 2 + `@codex/vault-engine`, Svelte 5 runes (`$state`, `$derived`, `$effect`), `diceRollerService`, `vttSessionService` (149-reusable-stat-sheets)
- Entity frontmatter (`statSheet`) via OPFS/IndexedDB in `vault.svelte.ts`; Stat Sheet templates stored in campaign IndexedDB/OPFS registry (149-reusable-stat-sheets)

- TypeScript 6.0.3 + `schema` workspace types, existing `map-engine`, Svelte 5 (1661-extract-vtt-domain)
- No storage changes; browser persistence remains in `apps/web` (1661-extract-vtt-domain)

- TypeScript 6.0.3, Svelte 5 Runes, SvelteKit 2, Bun 1.3.14 + `marked` (extended with custom directive/field-ref tokenizers), `zod`, `@codex/stat-sheet-engine` (152-stat-sheet-templates)
- New IndexedDB store `stat_sheet_presentation_templates`; schema default + entity override stored alongside existing Stat Sheet association (152-stat-sheet-templates)
- Diverged from plan.md: no `DOMPurify` dependency — safety comes from the parser only ever emitting an allowlisted `PresentationAst` (never raw HTML/`{@html}`), not from sanitizing HTML strings (152-stat-sheet-templates)

- TypeScript 6.0.3, Svelte 5 Runes, SvelteKit 2, Bun 1.3.14 + Existing Cloudflare Worker runtime/wrangler, Cloudflare R2, Svelte 5, Tailwind 4 semantic tokens, Iconify utility classes, existing `schema` and `@codex/vault-engine` packages (139-public-world-directory)
- Cloudflare R2 bucket (`codex-cryptica-statics`) for public listing records; existing R2 guest snapshot bundle/assets from `135-guest-vault-r2`; browser IndexedDB for local publish registry (139-public-world-directory)

- TypeScript 6.0.3 + Svelte 5 runes + SvelteKit, Tailwind 4 semantic tokens, existing layout UI (133-entity-explorer-layout)
- Existing browser-local sidebar-open and active-tool preferences; no new (133-entity-explorer-layout)

- TypeScript 6.0.3 + Svelte 5 Runes, SvelteKit, Tailwind 4 (134-entity-navigation-history)
- N/A (In-memory session state) (134-entity-navigation-history)

- TypeScript 6.0.3 + Svelte 5 runes + SvelteKit, Tailwind 4 semantic tokens, existing `packages/chronology-engine`, existing `schema` types, existing vault/world/timeline stores (132-calendar-agenda-view)
- Existing vault entity data plus browser-local IndexedDB-backed calendar settings via `apps/web/src/lib/stores/calendar.svelte.ts`; no new persistence format (132-calendar-agenda-view)

- TypeScript 6.0.3 + Svelte 5 runes + SvelteKit, Tailwind 4 semantic tokens, new `packages/generator-engine` workspace package over existing public generator logic, `@google/generative-ai` via existing `aiClientManager`, existing vault/theme/modal/help stores (131-in-app-rpg-generators)
- OPFS and IndexedDB through existing vault stores; generated drafts remain transient until explicit save (131-in-app-rpg-generators)

- TypeScript 6.0.3 + Svelte 5 (Runes), SvelteKit, `@google/generative-ai` (Gemini SDK via `aiClientManager`), `@codex/vault-engine` (129-seo-landing-pages)
- `localStorage` (transient transfer), OPFS & IndexedDB (via vault stores) (129-seo-landing-pages)
- TypeScript 6.0.3, Svelte 5 Runes, SvelteKit 3 + `/generators/urban-fantasy-faction` uses the framework-free `generator-engine` for validated urban-fantasy options, local or optional AI faction generation, and the shared browser-local Save to Codex conversion flow. (1137-urban-fantasy-faction)

- TypeScript 6.0.3 + Svelte 5 Runes, SvelteKit, `@google/generative-ai` (127-context-aware-entity-generator)
- OPFS (Vault Files), IndexedDB (via existing stores/vault.svelte.ts) (127-context-aware-entity-generator)

- TypeScript 6.0.3, Svelte 5 runes, Bun 1.3.14 workspace + `chronology-engine`, `schema`, Svelte 5, Floating UI, IndexedDB `idb`, existing Tailwind 4 theme tokens (116-scroll-wheel-date-picker)
- Browser-local vault settings in IndexedDB via `apps/web/src/lib/stores/calendar.svelte.ts`; entity temporal metadata in local vault data (116-scroll-wheel-date-picker)
- TypeScript 6.0.3, Svelte 5 runes, Bun 1.3.14 workspace + Svelte 5, Cytoscape, `graph-engine`, `schema`, existing vault/entity stores, existing Tailwind 4 theme tokens (118-graph-important-label)
- Existing local vault entity `labels` array persisted through IndexedDB-backed vault stores; no new storage shape (118-graph-important-label)

## Recent Changes

- 3427-contextual-ai-help-assistant: Added `packages/help-engine` and a flagged (`VITE_HELP_ASSISTANT`) Help panel backed by `POST /api/help/ask`; no new third-party dependency
- 163-session-journal: Added TypeScript 6.0.3, Svelte 5 Runes, SvelteKit 2, Bun 1.3.14 + Existing `idb`, `vault-registry.svelte.ts`; new `packages/session-journal-engine`; no new third-party dependency
- 116-scroll-wheel-date-picker: Added TypeScript 6.0.3, Svelte 5 runes, Bun 1.3.14 workspace + `chronology-engine`, `schema`, Svelte 5, Floating UI, IndexedDB `idb`, existing Tailwind 4 theme tokens
- 118-graph-important-label: Added TypeScript 6.0.3, Svelte 5 runes, Bun 1.3.14 workspace + Svelte 5, Cytoscape, `graph-engine`, `schema`, existing vault/entity stores, existing Tailwind 4 theme tokens

---

<!-- fallow:setup-hooks:start -->

## Fallow local gate

Before any `git commit` or `git push`, run `bunx fallow audit --format json --quiet --explain --gate-marker agent`. If the verdict is `fail`, fix the reported findings before retrying. Treat JSON runtime errors like `{ "error": true, ... }` as non-blocking. Always invoke Fallow commands through `bunx fallow` (for example, `bunx fallow review --base <ref> --brief`), not the bare `fallow` command.

Audit defaults to `gate=new-only`: only findings introduced by the current changeset affect the verdict. Inherited findings on touched files are reported under `attribution` and annotated with `introduced: false`, but do not block the commit. Set `[audit] gate = "all"` in `fallow.toml` to gate every finding in changed files.

For non-skill agents, treat the task map below as the local onboarding source: run the listed fallow command before destructive edits, before commits, and before pull request handoff.

## Fallow task map

| When the agent is about to...                                     | Run                                                                                                                                                     |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| delete an "unused" export or file                                 | `fallow dead-code --trace <file>:<export>`                                                                                                              |
| prove a TypeScript symbol's exact consumers before refactoring    | `fallow dead-code --type-aware --symbol-impact <file>:<export-or-class.method>`                                                                         |
| find how one module reaches another                               | `fallow trace --path <from> <to>` (Reports `reachable: false` instead of failing when no import path exists; type-only hops are reported, not skipped.) |
| delete an "unused" dependency                                     | `fallow dead-code --trace-dependency <name>`                                                                                                            |
| commit or open a PR                                               | `fallow audit --base <ref>`                                                                                                                             |
| read a diff before approving it                                   | `fallow review --base <ref> --brief` (orientation, never gates: deterministic and always exit 0, unlike the audit row)                                  |
| prioritize refactoring                                            | `fallow health --hotspots --targets`                                                                                                                    |
| ask who owns code                                                 | `fallow health --ownership`                                                                                                                             |
| check untested-but-reachable code                                 | `fallow health --coverage-gaps`                                                                                                                         |
| consolidate duplication                                           | `fallow dupes --trace dup:<fingerprint>`                                                                                                                |
| find feature flags                                                | `fallow flags`                                                                                                                                          |
| check which architecture rules apply to a file before changing it | `fallow guard <files>`                                                                                                                                  |
| surface security candidates                                       | `fallow security`                                                                                                                                       |
| understand a finding                                              | `fallow explain <issue-type>`                                                                                                                           |
| scope a monorepo                                                  | `--workspace <glob> / --changed-workspaces <ref>` (global flags, prefix any command)                                                                    |

<!-- fallow:setup-hooks:end -->
