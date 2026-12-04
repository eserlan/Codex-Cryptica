# Live-Session Player Shell Exits Mini-Spec (#5513)

Follow-up to #5461, part of #5424.

## 1. Specification (What & Why)

### Problem Statement

A live-session player can leave the shared view from ordinary shell links, without the confirmation and clean
disconnect of the Leave control (#5461).

### Decided behaviour

The Leave control is the one way out. For a live player (`isLiveSessionGuest()`):

| Control                                 | Live player                  | Published visitor, GM |
| --------------------------------------- | ---------------------------- | --------------------- |
| Header brand                            | shown, plain text, no action | unchanged             |
| Desktop header "Explore Worlds"         | not shown                    | unchanged             |
| Footer "Generators" and "Explore"       | not shown                    | unchanged             |
| Front page "Explore more public worlds" | not shown (same destination) | unchanged             |
| Footer Help, Privacy, Terms and Patreon | unchanged (modal or new tab) | unchanged             |

### Out of Scope (need a product decision)

Browser back and the Shift+Arrow shortcut's history fallback, links inside Settings and help articles, and vault
controls in the phone drawer.

### Acceptance Criteria

- [x] A live player has no header or footer control that navigates away.
- [x] A published-world visitor and a GM see the same controls as before.
- [x] Covered by component tests and a browser check at 360px and 1440px.

## 2. Technical Plan

Under `apps/web/src/lib/`: `components/layout/AppHeader.svelte`, `components/layout/HeaderBrand.svelte` (new, the brand), `components/layout/AppFooter.svelte`,
`components/world/FrontPage.svelte`; help text in `content/help/finding-your-way-around.md` and the
`help-engine` `app-navigation` entry. No new state or storage.

## 3. Tasks

- [x] Failing tests: `AppHeader.test.ts`, `AppFooter.test.ts`, `FrontPage.test.ts`.
- [x] Hide or disarm the controls.
- [x] Browser check in `apps/web/tests/live-player-exit.spec.ts`, help text.
- [x] Verification gate.

## 4. Verification Gate

```bash
bun scripts/lint-changed.mjs --base origin/staging
bun scripts/test-changed.mjs --base origin/staging
(cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error)
(cd apps/web && E2E_PORT=5181 bunx playwright test tests/live-player-exit.spec.ts --workers 1 --timeout 90000)
bunx fallow audit --format json --quiet --explain --gate-marker agent
```
