# Codex Cryptica - Project Context

## Project Overview

**Codex Cryptica** is a local-first, AI-powered world-building and lore management application. It enables users to create, organize, and visualize their fictional worlds through a bidirectional text-to-graph sync system. The application features an AI "Oracle" (powered by Google Gemini) that helps users brainstorm, expand queries, and generate content while maintaining privacy through client-side processing.

### Core Features

- **AI Oracle**: Chat-based AI assistant for world-building queries with visual distillation capabilities
- **Visual Graph**: Interactive Cytoscape.js graph showing entity relationships
- **Local-First Storage**: Uses OPFS (Origin Private File System) for private, offline-capable data storage
- **Bidirectional Sync**: Real-time synchronization between text notes and graph visualization
- **Rich Text Editor**: Tiptap-based markdown editor with tables and task lists
- **Importer**: AI-powered extraction of structured data from uploaded documents

## Tech Stack

| Category         | Technology                      |
| ---------------- | ------------------------------- |
| **Framework**    | SvelteKit 2.x with Svelte 5     |
| **Styling**      | Tailwind CSS 4.x                |
| **Build System** | Turborepo (monorepo)            |
| **Runtime**      | Node.js 24+                     |
| **Graph Viz**    | Cytoscape.js with fCoSE layout  |
| **Editor**       | Tiptap + Milkdown               |
| **AI**           | Google Gemini API               |
| **Storage**      | OPFS + IndexedDB (Dexie)        |
| **Testing**      | Vitest (unit), Playwright (E2E) |

## Repository Structure

```
Codex-Arcana/
├── apps/
│   ├── web/                 # Main SvelteKit application
│   └── workers/             # Web workers for background tasks
├── packages/                # Shared libraries (Library-First Architecture)
│   ├── schema/              # Zod schemas for data validation
│   ├── vault-engine/        # Core vault management logic
│   ├── graph-engine/        # Cytoscape.js graph logic
│   ├── editor-core/         # Tiptap extensions
│   ├── oracle-engine/       # AI Oracle services
│   ├── sync-engine/         # Bidirectional sync logic
│   ├── search-engine/       # Search functionality
│   ├── chronology-engine/   # Timeline features
│   ├── map-engine/          # Map visualization
│   ├── dice-engine/         # Dice rolling utilities
│   ├── canvas-engine/       # Canvas utilities
│   ├── importer/            # Document import processing
│   └── proposer/            # Content proposal logic
├── docs/                    # Documentation (ADR, guides, reports)
├── scripts/                 # Build and maintenance scripts
├── .specify/                # Spec-driven development artifacts
├── .gemini/                 # Speckit command definitions (canonical)
└── .codex/                  # Codex CLI command mirror
```

## Building and Running

### Prerequisites

- Node.js 24+
- Bun (Recommended)

### Installation

```bash
# Clone and install dependencies
git clone <repository>
cd Codex-Arcana
bun install
```

### Development

```bash
# Start development server (all packages)
bun run dev
# or
turbo run dev

# Start only the web app
bun run --filter web dev
```

Open [http://localhost:5173](http://localhost:5173) to view the application.

### Building

```bash
# Build all packages
bun run build
# or
turbo run build
```

### Testing

```bash
# Run all unit tests
bun run test

# Run tests with coverage
bun run test:coverage

# Run E2E tests (Playwright)
bun run test:e2e

# Test specific workspace
bun run --filter @codex/vault-engine test
```

### Linting & Formatting

```bash
# Lint all packages
bun run lint

# Format code
bun run format
```

## Development Conventions

### Gitmoji Commit Messages

All commits must start with a [gitmoji](https://gitmoji.dev/) emoji:

```bash
# Examples
✨ Add new feature
🐛 Fix bug
♿ Improve accessibility
🎨 Style/UI improvement
🔧 Configuration change
```

Use `bunx gitmoji -c` for interactive commit with emoji selection.

### Pre-commit Hooks

Husky + lint-staged automatically runs on commit:

- `oxlint --fix` on staged TS and JS files, `eslint --fix` on staged Svelte files
- `oxfmt` on every staged file
- Commit message validation (gitmoji required)

Bypass with `--no-verify` (not recommended).

### Code Style

- **TypeScript**: Strict mode with comprehensive types
- **Formatting** (oxfmt): 2-space tabs, double quotes, trailing commas, semicolons required
- **Svelte**: formatted by oxfmt, linted by ESLint
- **Tailwind**: Follow Tailwind CSS 4.x syntax

### Testing Practices

**Constitutional Requirements** (from `.specify/memory/constitution.md`):

| Component Type   | Coverage Goal | Enforced Floor   |
| ---------------- | ------------- | ---------------- |
| Shared Utilities | 80%           | 80%              |
| Core Engines     | 70%           | Package baseline |
| State Stores     | 50%           | 45-50%           |

**TDD Mandate**: No code logic committed without corresponding unit tests. Follow Red-Green-Refactor cycle.

### Dependency Injection

All services and stores must use **constructor-based DI**:

```typescript
// Export both class and singleton
export class MyService {
  constructor(private dependency = otherServiceSingleton) {}
}

export const myService = new MyService();
```

This enables testability by allowing mocks to be injected during testing.

### Architecture Principles

1. **Library-First**: Major features must be standalone packages in `packages/`
2. **Privacy**: Client-side processing preferred; data never leaves device except for AI inference
3. **Simplicity (YAGNI)**: Use established libraries over custom solutions
4. **AI-First**: Oracle is primary engine for unstructured→structured transformation
5. **Documentation**: Major features need user-facing help content
6. **Natural Language**: User-facing text should be clear and accessible

## AI Agent Guidelines

When working with AI coding assistants:

1. **Unused Variables**: Prefix with `_` to avoid lint errors
2. **Svelte 5**: Use `$derived` instead of `$state(prop)` to avoid stale state warnings
3. **Tailwind 4**: Use modern syntax (no `@apply`, prefer utility classes)
4. **Type Safety**: Provide comprehensive type definitions in packages
5. **Spec-Driven**: For feature work, use `.specify` scripts and read `spec.md`, `plan.md`, `tasks.md`

## Key Configuration Files

| File                              | Purpose                                  |
| --------------------------------- | ---------------------------------------- |
| `turbo.json`                      | Turborepo pipeline configuration         |
| `package.json`                    | Root workspace configuration             |
| `.oxfmtrc.json`                   | Code formatting rules                    |
| `.commitlintrc.json`              | Gitmoji commit validation                |
| `eslint.config.js`                | ESLint configuration                     |
| `.specify/memory/constitution.md` | Engineering principles (source of truth) |
| `AGENTS.md`                       | AI agent instructions                    |

## Deployment

The application builds as a **static site** deployed to GitHub Pages. The Oracle AI uses:

- **User API Key**: Stored in IndexedDB (secure, local)
- **Shared Key**: public, rate-limited access to Lite tier (restricted via Referrer Policy)

## Important Directories

- **`.specify/`**: Spec-driven development system with scripts and memory
- **`.gemini/commands/`**: Canonical Speckit command definitions
- **`.codex/commands/`**: Codex CLI command mirror
- **`docs/adr/`**: Architecture Decision Records
- **`vault-test/`**: Sample vault data for testing

## Common Workflows

### Adding a New Feature

1. Create spec in `.specify/` or `specs/`
2. Run `.specify/scripts/bash/create-new-feature.sh`
3. Implement with TDD (tests first)
4. Add user documentation in `apps/web/src/lib/config/help-content.ts`
5. Ensure coverage goals are met

### Fixing a Bug

1. Write failing test
2. Implement fix
3. Verify tests pass
4. Commit with gitmoji (e.g., `🐛 fix: description`)

### Code Review Checklist

- [ ] Tests added/updated
- [ ] Coverage maintained or improved
- [ ] Follows constitution principles
- [ ] User documentation updated
- [ ] Gitmoji commit message

## Git Workflow

- Before committing, run `bun run lint` and `bun run test` to catch errors early
- If commitlint fails, use `git reset --soft HEAD~1` to amend rather than creating new commits
- When addressing PR comments, reference the specific comment thread in your commit message

## Code Review Checklist (Extended)

- Verify all imported methods exist in the codebase before using them
- Check for safe object spreading with null/undefined checks on metadata objects
- Run existing tests before proposing changes to catch regressions

## Testing Guidelines

- For AI-dependent tests, create mock fixtures that don't require real API keys
- Always run tests after modifying auth-related files or API integration code
- Document test limitations in comments when real API calls can't be mocked

## Active Technologies

- TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14 + Existing `hex-crawl-engine` (extended with `region/`), `map-engine` (`getHexNeighbors`, `getHexRange`, `hexDistance`, `hexToPoint`, `getHexCorners`), `zod`, the existing `HexCrawlStore`, `HexTerrainPicker`, Tailwind 4 semantic tokens, Iconify classes. No new third-party dependency. (4659-hex-region-generation)
- One optional additive field, `generated`, on existing hex records in `.codex/maps.json` (synced, backed up and exported with maps; removed from guest exports with the rest of `hexCrawl`). One device-local `localStorage` key, `codex-hex-region:<mapId>`. No IndexedDB, OPFS layout or migration change. (4659-hex-region-generation)

- TypeScript 6.0.3, Svelte 5 (Runes), SvelteKit 2, Bun 1.3.14; Cloudflare Workers runtime for `apps/workers/oracle-proxy` (179-in-app-feedback)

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

- TypeScript 6.0.3, Svelte 5 Runes, SvelteKit 2, Bun 1.3.14 + Existing `chronology-engine`, Svelte components/stores, Playwright performance harness, Vitest (2147-timeline-agenda-bounded-rendering)
- N/A; deterministic benchmark data is synthetic and transient (2147-timeline-agenda-bounded-rendering)

- TypeScript, Cloudflare Workers runtime (no Node built-ins) + None new — Workers runtime `fetch`/`crypto` globals only, same as today's Gemini forwarding (`apps/workers/oracle-proxy` has no `package.json` of its own; built via Bun workspaces path resolution) (153-llm-model-registry)
- N/A — model registry is static in-code config, no database, no persistence this slice (FR-014) (153-llm-model-registry)

- TypeScript 6.0.3, Svelte 5 Runes, SvelteKit 2, Bun 1.3.14 + Zod/schema, `@codex/stat-sheet-engine`, existing (150-stat-sheet-marketplace)
- R2 for public listing/package records; IndexedDB vault-scoped (150-stat-sheet-marketplace)

- TypeScript 6.0.3, Bun 1.3.14 + Svelte 5 (Runes), SvelteKit 2 + `@codex/vault-engine`, Svelte 5 runes (`$state`, `$derived`, `$effect`), `diceRollerService`, `vttSessionService` (149-reusable-stat-sheets)
- Entity frontmatter (`statSheet`) via OPFS/IndexedDB in `vault.svelte.ts`; Stat Sheet templates stored in campaign IndexedDB/OPFS registry (149-reusable-stat-sheets)

- TypeScript 6.0.3 + Svelte 5 Runes, SvelteKit, Tailwind 4 (134-entity-navigation-history)
- N/A (In-memory session state) (134-entity-navigation-history)

- TypeScript 6.0.3 + Svelte 5 (Runes), SvelteKit, `@google/generative-ai` (Gemini SDK via `aiClientManager`), `@codex/vault-engine` (129-seo-landing-pages)
- `localStorage` (transient transfer), OPFS & IndexedDB (via vault stores) (129-seo-landing-pages)

- TypeScript 6.x, Svelte 5, Bun 1.3.x package workflow + SvelteKit, Tailwind CSS 4 semantic tokens, Vitest, Playwright, Cytoscape, workspace `schema` and `graph-engine` packages (113-neutral-world-theming)
- Existing browser persistence: `localStorage`, IndexedDB settings, and per-vault OPFS config. Add app-appearance preference as global browser preference; keep world theme per vault. (113-neutral-world-theming)
- TypeScript 6.x, Svelte 5, Bun 1.3.x package workflow + SvelteKit, workspace `schema`, existing Oracle/image generation services, existing vault/entity/category stores, Vitest, Playwright (115-default-art-prompts)
- No new settings storage. Shipped defaults live in code/shared package definitions. User-authored art direction remains ordinary vault content using existing entity/note persistence. (115-default-art-prompts)
- TypeScript 6.0.3 + Svelte 5 Runes, SvelteKit, `@google/generative-ai` (127-context-aware-entity-generator)
- OPFS (Vault Files), IndexedDB (via existing stores/vault.svelte.ts) (127-context-aware-entity-generator)

- TypeScript (as project standard) + Svelte 5 (UI), existing `map.svelte.ts` (base map), existing P2P host-service/client-adapter (sync) (079-vtt-light)
- In-memory session state; optional vault persistence via OPFS for encounter snapshots (079-vtt-light)

- TypeScript 6.0.2 + Svelte 5.54, SvelteKit 2.55, @codex/canvas-engine, @codex/graph-engine (076-add-canvas-context-menu)
- OPFS (Origin Private File System) via canvas-engine (076-add-canvas-context-menu)

## Recent Changes

- 076-add-canvas-context-menu: Added TypeScript 6.0.2 + Svelte 5.54, SvelteKit 2.55, @codex/canvas-engine, @codex/graph-engine

## Qwen Added Memories

- Always run playwright test with --last-failed --max-failures=5 --reporter=line when iterating on fixes. --last-failed only reruns previously failed tests. --max-failures=5 stops after 5 failures (fail-fast). --reporter=line gives terse output. Only applies when invoking bunx playwright test directly; bun run test:e2e already has default flags.
