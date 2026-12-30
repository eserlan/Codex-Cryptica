## 2026-11-25 - Public theme assertions

**Learning:** Public generator themes are applied through the document's `data-world-theme` bootstrap; visiting a page does not guarantee the persisted theme key is written.
**Action:** Assert the active document theme in public-route E2E tests instead of coupling them to localStorage.

## 2026-11-26 - Preserve visible wording in accessible names

**Learning:** An `aria-label` that replaces a control's visible label can fail `label-content-name-mismatch`, even when it describes the action.
**Action:** When adding action context, keep the visible wording, including responsive abbreviations, inside the accessible name.

## 2026-11-27 - Graph tests must dismiss the world page

**Learning:** `codex_skip_landing` and an idle vault can leave the front page covering the graph, which suspends Cytoscape rendering.
**Action:** Graph E2Es should wait for `waitForVaultReady`, call `dismissFrontPage`, then wait for the graph canvas before seeding entities.

## 2026-11-28 - Count expanded mobile hit areas

**Learning:** A mobile E2E scan based only on button bounds misses larger `::after` hit areas used to preserve compact layouts.
**Action:** Include computed pseudo-element extents when checking touch targets; use `touch-target` on controls without an expanded hit area.

## 2026-11-30 - Keep generator copy checks current

**Learning:** Intentional generator revisions can change intro copy, structured FAQ content and seeded examples while leaving the conversion flow intact.
**Action:** Update stale E2E expectations to the current canonical content and keep the route, generation and vault handoff checks.

## 2026-12-03 - Match Canvas locators to generated node types

**Learning:** A generator's Canvas node can use a shared renderer whose registry key differs from the emitted node type; Svelte Flow selectors follow the emitted type.
**Action:** In Canvas E2Es, target the generated node type and verify its renderer mapping when a selector stops matching.

## 2026-12-05 - Follow phone activity controls

**Learning:** On phones, Oracle opens from Prepare and Settings lives in Utilities; the desktop activity rail and legacy mobile drawer controls are unavailable.
**Action:** Mobile E2E helpers should follow the phone activity bar into the current sheet before opening a tool.

## 2026-12-08 - Dismiss the empty-vault page in onboarding E2Es

**Learning:** The goal invitation is intentionally hidden while the empty-vault FrontPage is visible, so onboarding tests must clear that first-run prompt before looking for the invitation.
**Action:** Wait for `onboardingStore`, then call `dismissFrontPage` before exercising the goal invitation or tour.

## 2026-12-11 - Use exact locators for overlapping UI copy

**Learning:** Playwright text and title locators match substrings by default, so responsive labels and modal close controls can make otherwise correct assertions ambiguous.
**Action:** Use exact matches when the UI intentionally exposes longer desktop labels or distinct close-control titles.

## 2026-12-16 - Drop images on the entity panel

**Learning:** The entity image intake replaced the old image-block drop zone with panel-wide drag and paste handling.
**Action:** E2E image-drop tests should dispatch onto the entity panel and assert the resulting entity image, not target a removed drop zone.

## 2026-12-28 - Seed IndexedDB before app startup

**Learning:** Deleting a database while the app is open can race its connection-close handler; the database may reopen at the app's current version before a legacy fixture is seeded.
**Action:** Seed same-origin IndexedDB fixtures from a static page before navigating into the app, then verify migration through the app.

## 2026-12-30 - Match stored label casing in Table E2Es

**Learning:** Table label chips display their stored casing, so uppercase E2E expectations become stale when labels are preserved verbatim.
**Action:** Assert the exact visible label values used by the imported entity.
