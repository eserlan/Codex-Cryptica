# WS3 Measurement and Gate Mini-Spec (#5522)

Part of #5521 (WS3 of #5424).

## 1. Specification (What & Why)

### Problem

The WS3 findings were measured once by a throwaway script, which also missed the entity panel and phone Settings.
Without a repeatable measure, fixes cannot be shown and regressions go unnoticed.

### Scope

- **In**: counts per surface, width and theme; a committed baseline; a check that fails when a count rises; entity
  panel, full entity view and Settings; a write-up of the first numbers.
- **Out**: fixing anything measured (#5523 to #5527); image comparison (owner decision 1 on #5521).

### Measures (lower is better)

| Measure           | Counts                                                                                    |
| ----------------- | ----------------------------------------------------------------------------------------- |
| `smallTargets`    | reachable controls under 44px at 360, 24px at 1440; inline links in running text excluded |
| `smallText`       | text elements and painted graph node names under 12px on screen                           |
| `capsControls`    | controls with text forced to capitals                                                     |
| `contrast`        | axe `color-contrast` nodes                                                                |
| `otherViolations` | all other axe WCAG A and AA nodes                                                         |
| `cutText`         | text or input placeholders cut off without an ellipsis                                    |
| `coveredControls` | controls with three or more of five sample points under something else                    |
| `coveredNodes`    | graph nodes, with their names, overlapping a graph button                                 |
| `sideScroll`      | 1 if the page scrolls sideways                                                            |

### Acceptance

- [x] Every surface is measured at both widths in the three baseline themes, and each run proves it opened.
- [x] Baseline recorded with its commit.
- [x] Comparison tested for better, equal, worse and missing.
- [x] Two runs of one build give the same numbers.
- [x] Entity view findings written up.

## 2. Plan

- `apps/web/scripts/screenshots/quality.ts` (pure) with `quality.test.ts`.
- `apps/web/tests/screenshots/quality.spec.ts`, using the existing capture helpers.
- `apps/web/scripts/screenshots/quality-baseline.json`; update with `QUALITY_UPDATE=1`.
- `.github/workflows/quality-measures.yml`: daily and manual; on pull requests only when the measurement changes.
- `docs/ia/ws3-baseline.md`.

**Decision**: daily rather than on every pull request, because the production build takes about ten minutes. A
regression is therefore reported the next day, not blocked at merge.

**Edge cases**: a surface that does not open fails the run; a new surface without a baseline fails; numbers may
differ between machines because system fonts differ, so the CI run is the one that counts.

## 3. Tasks

- [x] Comparison tests, then module.
- [x] Browser measurement and baseline.
- [x] Repeat run.
- [x] Workflow, README, write-up.
- [x] Gate: `lint-changed`, `test-changed`, `svelte-check`, Fallow, `codex-review`.
