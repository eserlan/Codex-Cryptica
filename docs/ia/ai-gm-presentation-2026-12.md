# AI GM Presentation Verification — December 2026 (#5602)

Parent: #5427 (Workstreams 1 & 5).
Scope: Presentation-only polish for resume summary cards, completion next-step hierarchy, and seeded Playwright presentation verification across reference themes and viewports. Zero Director, prompt, or session-contract changes; zero committed screenshots.

## Before / After Summary

### 1. Resume Summary (`AdventureArchiveEntryDisplay.svelte` & `adventure-session-repository.ts`)

- **Before**: Archive cards displayed only the adventure title, status pill, and optional imported package metadata. Returning players had to open or resume a session to recall where they left off.
- **After**: Archive cards render a compact, strictly player-visible resume summary (`data-testid="archive-entry-resume-summary"`) showing:
  - Last known location (`visibleState.location.text`) with `icon-[lucide--map-pin]`.
  - Brief 2-line recap snippet (last non-empty turn narration, falling back to `visibleState.situation.text` or `premise`).
  - Open thread count and up to 2 top player-visible threads/objectives (`visibleState.objectives` + open `emergentThreads`).
  - Never reads `hiddenState`, `causalCommitments`, or `turn.hiddenPatch`. Omitted cleanly for minimal or unreadable entries.

### 2. Completion Next-Step Hierarchy (`AdventureCompletionPanel.svelte` & `AdventureFocusStory.svelte`)

- **Before**: Completion actions were rendered in a single flat button row with no explicit return-to-workspace path.
- **After**: Completion actions are grouped under a clear `Next step` section with:
  - Primary CTA: `Continue exploring` (`bg-theme-primary text-theme-on-primary`, `min-h-11` on phone / `sm:min-h-10` on desktop).
  - Secondary actions: `Promote to Vault`, `Find another adventure`, `Related adventures` (when available), `Finish for now` (when writable).
  - Explicit workspace exit: `Return to workspace` (`data-testid="adventure-completion-return-workspace"`, wired to `manager.close()`).

### 3. Seeded Playwright Presentation Suite (`apps/web/tests/ai-gm-presentation.spec.ts`)

- Verified at **`390x844` (phone)** and **`1440x900` (desktop)** across **Fantasy**, **Workspace**, and **Sci-Fi** themes with `reducedMotion: "reduce"`.
- Verified:
  - Start entry view: zero horizontal overflow across all 3 themes.
  - Mid-session play: opening narration renders above the fold on `390px`, zero horizontal overflow across all 3 themes, no hidden-secret canary leaked.
  - Resume flow: exiting to `/adventure` displays `archive-entry-resume-summary` with last location (`North Pier Gatehouse`), recap snippet (`flooded causeway`), and open thread count (`1 open thread`); clicking `Resume` re-enters active play cleanly.
- Result: `2 passed (56.9s)` (`bunx playwright test tests/ai-gm-presentation.spec.ts --reporter=list`).

## Quality & Secrecy Gates

- `AdventureArchive.test.ts` & `AdventureCompletionPanel.test.ts` — passed.
- `gm-secrecy-outputs.test.ts` & `gm-secrecy-playthrough.test.ts` — passed.
- Impacted lint, type-check, test-changed, and `fallow:audit` — passed with 0 errors.
