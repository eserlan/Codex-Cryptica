# Usability and look-and-feel assessment — 6 December 2026

This is a fresh-eyes product, usability, and look-and-feel review of Codex Cryptica on `staging` (`e2475e4ed`), conducted after Epics `#5424` (visual quality and task-oriented IA), `#5426` (graph legibility at scale), and `#5427` (AI GM presentation and immersion) landed.

It sits beside [`usability-look-feel-assessment-2026-11-12.md`](./usability-look-feel-assessment-2026-11-12.md) and [`ia/final-rescore-2026-12.md`](./ia/final-rescore-2026-12.md). Where `final-rescore-2026-12.md` verified automated Playwright gates (target sizes, font sizes, contrast ratios, and scripted reachability), this assessment inspects **26 live rendered screens** across desktop (`1440 × 900`) and mobile (`390 × 844`) in _Ancient Parchment_, _Workspace_, and _Sci-Fi Terminal_—paired with a source-level trace of cold arrival, onboarding, Guided Mode, navigation chrome, entity workflows, and public discovery/generators.

## Verdict — Is Codex Cryptica as inviting and easy to use as it can be?

**Not yet.** The recent engineering wave paid down enormous structural debt (0 undersized touch targets, 0 WCAG contrast failures, 99%+ fewer graph label collisions at 250–750 nodes, and cohesive Table, Settings, Rolls & Decks, and `/explore` views), lifting the product from **2.0 / 4.0** (12 November) to a genuine **2.7 / 4.0** today.

Why `2.7` rather than the `3.0` recorded by the automated gates? Because mechanical checks measure _compliance_ (pixel bounds, font-size floors, contrast math), not **human invitation, first-run clarity, cognitive load, or visual calm**. Looking at the rendered pixels and walking the cold-visitor flow surfaces **8 concrete barriers** still standing between a curious GM and an effortless experience.

---

## 1. Candid Scorecard (0–4 Scale)

_Scale: **0** broken · **1** poor · **2** works with clear problems · **3** good · **4** excellent / effortless._

| Area            | Dimension                         | 12 Nov | Automated Re-score | **Fresh Visual Score** | Summary                                                                                                                                                                    |
| :-------------- | :-------------------------------- | :----: | :----------------: | :--------------------: | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Invitation**  | **First-run & onboarding warmth** |   —    |         —          |        **2.0**         | Welcome page sits inside dead workspace chrome; desktop CTAs clip at `900px`; modals and coachmarks stack over the world.                                                  |
| **Usability**   | **Finding things**                |   2    |         3          |        **2.5**         | Core reachability passes, **but** Guided Mode (new-user default) hides almost the entire product on desktop, while Full Toolbox and mobile rely on 13–26 unlabelled icons. |
| **Usability**   | **Effort for common tasks**       |   2    |         3          |        **3.0**         | Search, Create, Table filtering, and the AI GM 1-tap play bar are genuinely fast; mobile generators still bury `Create` / `Surprise Me` below long forms.                  |
| **Usability**   | **Feedback & recovery**           |   1    |         2          |        **2.5**         | `StateBanner`, truthful vault recovery copy, and AI-off explanations are major wins; empty Timeline and Canvas still lack clear starting actions.                          |
| **Usability**   | **Knowing where you are**         |   2    |         3          |        **3.0**         | Table, Timeline, Play, Rolls & Decks, and `/explore` orient you immediately; Map still lacks a header title and Graph shows `ARCHIVE / OVERVIEW`.                          |
| **Usability**   | **Wording & clarity**             |   2    |         3          |        **2.5**         | Destructive jargon (`Burn`/`Purge`) is gone, **but** raw `[[wikilinks]]`, `SYSTEM PROXY`, `**Demo Mode**`, `ARCHIVE DETAIL MODE`, and `{n} CHRONICLES` still leak.         |
| **Look & Feel** | **Visual hierarchy**              |   2    |         3          |        **2.5**         | Header has one primary CTA now, **but** Campaign Home buries entities under giant empty cover/briefing boxes, and Entity Panel has a competing gold button.                |
| **Look & Feel** | **Typography**                    |   2    |         3          |        **3.0**         | Sans body prose in Entity Panel and sentence-case controls made a night-and-day difference; a few legacy all-caps empty states remain.                                     |
| **Look & Feel** | **Spacing, density & clipping**   |   2    |         3          |        **2.5**         | Touch targets are 100% fixed, **but** `... More` clips off the desktop Entity Panel (`... Mo`) and `Stats` clips on the 390px mobile sheet (`S`).                          |
| **Look & Feel** | **Colour & theme character**      |   3    |         3          |        **3.5**         | _Ancient Parchment_, _Sci-Fi Terminal_, and `/explore` feel atmospheric, intentional, and distinctive without sacrificing WCAG AA contrast.                                |
| **Look & Feel** | **Polish**                        |   2    |         3          |        **2.5**         | Raw `[[brackets]]` in prose/tables, `"updates to the right"` on 390px mobile, and `Incomplete only (7)` on populated notes hurt perceived craft.                           |
| **Look & Feel** | **Cohesion**                      |   2    |         3          |        **3.0**         | Neutral appearance-owned chrome + shared `Button`/`StateBanner` brought the app much closer to one unified design language.                                                |

**Overall Today:** Usability **≈ 2.6 / 4.0** · Look & Feel **≈ 2.8 / 4.0** · **Combined ≈ 2.7 / 4.0** _(up from 2.0 in November, with a clear path to 3.5+)._

---

## 2. What Genuinely Shines Today

1. **Public `/explore` feels like an A-tier indie studio product:** Warm editorial serif display type, unhurried spacing, and crystal-clear task groupings (_Create_, _Get inspired_, _Find your campaign_, _Learn_, _My Stuff_), with `/tools` cleanly separated from `/generators`.
2. **Table (`/table`), Rolls & Decks (`/tables`), and Settings → Vault are calm and trustworthy:** Coloured type stripes, readable summaries, plain-English storage status (`Saved on this device`, `No cloud copy` / `Google Drive` / `Codex Cryptica Cloud`), no duplicated `Active Archive` block, and zero contrast issues.
3. **Graph at scale & AI GM storytelling:** Viewport-aware hub-priority label culling keeps 250–750 entity worlds readable without untangling layouts, and AI GM play now separates narrative prose from NPC dialogue with one-tap access to Discoveries, Situations, and Recap on phones.

---

## 3. The 8 Barriers Holding Back Invitation & Ease of Use

### F1 — Cold Arrival (`/`) Wraps a Marketing Pitch in Dead App Chrome and Clips Entry CTAs (High) — [#5620](https://github.com/eserlan/Codex-Cryptica/issues/5620) _(Closed via [#5632](https://github.com/eserlan/Codex-Cryptica/pull/5632))_

- **Dead shell chrome before a vault exists:** `apps/web/src/routes/(app)/+layout.svelte` mounts `AppHeader` and `ShellNav` _around_ `.marketing-layer` before `bootSystem()` has even initialized a vault (`No Vault Open ▾`). On a `390 × 844` phone, a first-time visitor is greeted by **three bars of app chrome** (`CC` + `+ Create`, a **7-icon top strip**, and a **4-icon bottom bar**) framing a marketing landing card.
- **Primary entry buttons still clip at `1440 × 900`:** In `apps/web/src/routes/(app)/+page.svelte`, `md:py-20` top padding + `xl:text-7xl` heading + the `448px` (`xl:h-[28rem]`) `WelcomeGraphPreview` push `Quick Start World`, `Explore Demo Vault`, and `Open Existing Vault` down to `y ≈ 904px`—just below the `900px` desktop fold (Nov U10 remains partially unresolved at `900px` height).
- **Fix:** Hide workspace chrome while `isLandingPageVisible` is true (render a clean minimal brand bar), and place the 3 primary entry CTAs **above** the interactive graph preview (or tighten hero vertical spacing so both CTAs and preview fit comfortably inside `900px`).

### F2 — Campaign Home (`FrontPage`) Buries Your World Under Giant Empty Boxes (High) — [#5621](https://github.com/eserlan/Codex-Cryptica/issues/5621) _(Closed via [#5628](https://github.com/eserlan/Codex-Cryptica/pull/5628))_

- **Populated vault without cover art or briefing:** When a vault has 7 real entities (`Mira Vale`, `Greywater`, etc.) but no uploaded cover image or written briefing yet, `apps/web/src/lib/components/world/FrontPage.svelte` renders a **260px-tall empty `WORLD IMAGE` dropzone** followed by a **210px-tall empty `No world briefing yet` card**, pushing **`RELEVANT ENTITIES` completely below the `900px` fold**.
- **Empty vault (`0` entities):** Below the `Start your world` card, the empty `No world briefing yet` card and `RELEVANT ENTITIES` container still render.
- **Fix:** When cover art or briefing is unset, collapse them into slim, quiet one-line prompts (`+ Add cover art` · `+ Write or generate world briefing`) near the header so _Relevant Entities_, _Resume Play_, and _Open Threads_ sit immediately above the fold. When `isEmpty` is true, hide the briefing and entities sections completely.

### F3 — Guided Mode (New-User Default) Hides Almost the Entire Product on Desktop (High) — [#5622](https://github.com/eserlan/Codex-Cryptica/issues/5622) _(Closed via [#5633](https://github.com/eserlan/Codex-Cryptica/pull/5633))_

- `apps/web/src/lib/stores/ui/guided-mode.svelte.ts` defaults **Guided Mode ON (`true`)** for every new browser session.
- On desktop, `apps/web/src/lib/components/layout/shell-nav.ts` unmounts **both** `<ActivityBar />` and `<SidebarPanelHost />` while `isGuidedMode` is true. A new desktop user cannot see _Map, Table, Timeline, Canvas, Play / AI GM, Generators, Rolls & Decks_, or even open the _Lore Oracle_ sidebar unless they click the neutral `Full Toolbox` pill in the header.
- On mobile (`< 768px`), Guided Mode behaves asymmetrically: `PhoneActivityBar` and `WorldSwitcher` stay mounted with all 11 icons visible.
- **Fix:** Make Guided Mode show a **short, text-labelled core rail** (_Graph, Table, Map, Play, Oracle_) rather than unmounting navigation altogether—or default desktop to an expanded labelled rail so newcomers can see what Codex Cryptica offers.

### F4 — The "Wall of Icons" Tax Compensated by Tutorial Popups (High) — [#5623](https://github.com/eserlan/Codex-Cryptica/issues/5623) _(Closed via [#5634](https://github.com/eserlan/Codex-Cryptica/pull/5634))_

- **Mobile (`390px`):** `PhoneActivityBar.svelte` (4 bottom icons) and `WorldSwitcher.svelte` (7 top-strip icons) put **13 unlabelled shell icons** on screen simultaneously (including header hamburger and search). Because none have text labels, a 3-step `WHERE TO GO` coachmark popup has to explain in prose: _"World, Prepare, Play and Utilities are in the bar at the bottom. The row at the top switches between Graph, Map and the other views."_
- **Stacked first-run prompts:** Skipping the welcome screen into a fresh vault mounts `FrontPage` (`Start your world`) and the blurred `What would you like to do first?` (`GoalInvitation.svelte`) modal **simultaneously on top of each other**.
- **Desktop Full Toolbox & Empty Canvas:** Full Toolbox + Graph shows **26+ icon-only buttons** at once (14–15 rail + 12 graph toolbar). Empty Canvas (`CanvasWorkspace.svelte` + `CanvasHUD.svelte`) shows **13 icon-only controls** around a blank dark void with no empty-state card.
- **Fix:**
  1. Add `11–12px` labels under the **4 mobile bottom-bar icons** (`World · Prepare · Play · More`)—standard mobile tab-bar UX that makes the `WHERE TO GO` popup unnecessary.
  2. Offer an **expanded-with-labels mode** on the desktop rail (default for new users, 1-click collapsible to icons).
  3. Suppress `GoalInvitation` whenever `FrontPage` empty state is already visible.
  4. Add a calm `EmptyState` card to an empty Canvas (`+ Add entity from vault` / `+ Add sticky note`).

### F5 — Entity Side Panel & Mobile Sheet Clipping + Structural Duplication (Medium) — [#5624](https://github.com/eserlan/Codex-Cryptica/issues/5624) _(Closed via [#5629](https://github.com/eserlan/Codex-Cryptica/pull/5629))_

- **`... Mo` clipped on desktop (`1440px`):** `flex-nowrap` on `apps/web/src/lib/components/entity-detail/EntityActionBar.svelte` pushes `... More` past the right edge of the `384px` side panel (`Edit  Find in graph  Expand  ... Mo`).
- **`S[tats]` clipped on mobile (`390px`):** On the mobile entity sheet, the 7-tab row slices `Stats` in half (`Overview  Connections  Map  Chats  Family  S`) with no overflow fade or compact grouping.
- **Duplicated Connections & competing primary CTA:** `Connections` is the second tab, yet `Connections (+ ADD)` also renders inline inside `Overview`; at the bottom of the panel, `Generate related` uses a solid gold primary fill that visually competes with header `+ Create`.

### F6 — Raw `[[Wikilink]]` Brackets & Leftover Technical / Flavour Copy (Medium) — [#5625](https://github.com/eserlan/Codex-Cryptica/issues/5625) _(Closed via [#5631](https://github.com/eserlan/Codex-Cryptica/pull/5631))_

- **Raw `[[...]]` brackets leak in 3 places:**
  1. **Entity Panel prose:** Rendered links still display literal `[[` and `]]` around the link text (`smuggles goods north along [[The Salt Road]].`).
  2. **Table `Summary` column:** `stripMarkdown()` in `apps/web/src/lib/components/table/entityTableSnippet.ts` strips `[label](url)` links but never strips `[[Target]]` or `[[Target|Alias]]`.
  3. **FrontPage entity cards:** `getExcerpt()` in `packages/vault-engine/src/services/ActivityService.ts` + `EntityCard.svelte` pass raw `[[wikilinks]]` and leading `##` headings straight through `marked.parseInline`.
- **Leftover internal/RP copy:**
  - `☁️ SYSTEM PROXY` pill in `OracleStatus.svelte` and `AISettings.svelte` (prefer `"Free shared AI"`).
  - Literal `**Demo Mode**` asterisks inside `<p>` under `"Transmuting Exploration into Reality"` in `VaultSettings.svelte`.
  - `"ARCHIVE DETAIL MODE"`, `"Chronological Synchrony Active"`, and `"Neural Layout Synthesis Processing..."` hardcoded across all themes in `GraphHUD.svelte`.
  - `"The Archives are Open / Greetings, Seeker"` hardcoded in neutral _Workspace_ theme (`OracleChat.svelte`).
  - Header entity counter still swaps `{n} CHRONICLES` / `{n} DATA NODES` (`VaultControls.svelte`) inside neutral app chrome.

### F7 — Mobile Public Generator Ergonomics (`390px`) (Medium) — [#5626](https://github.com/eserlan/Codex-Cryptica/issues/5626) _(Closed via [#5630](https://github.com/eserlan/Codex-Cryptica/pull/5630))_

- On `390 × 844`, public generators (e.g. `/generators/star-system`) display **`"→ Set your inputs — your draft updates to the right"`** even though the layout is single-column stacked (the draft is _below_, not to the right).
- Mobile visitors must scroll past the intro copy and 6 parameter dropdowns before seeing **Surprise Me** or **Create**, and the mobile marketing header turns `Generators` and `Explore` into unlabelled `sparkles` and `compass` icons flanking `Open Codex`.
- **Fix:** Change mobile helper copy to `"updates below"`, and surface a compact `Surprise Me` quick-roll button near the top of mobile generator forms.

### F8 — Remaining Empty-State & Audit Consistency Gaps (Low–Medium) — [#5627](https://github.com/eserlan/Codex-Cryptica/issues/5627) _(Closed via [#5635](https://github.com/eserlan/Codex-Cryptica/pull/5635))_

- **Map (`/map`):** Lacks a page header title (unlike `Table`, `Timeline`, `Play`, and `Rolls & Decks`), and its empty state still uses legacy all-caps `NO ACTIVE MAP` / `UPLOAD WORLD IMAGE` instead of `EmptyState.svelte`.
- **Timeline (`/timeline`):** Empty state says `NO MATCHING EVENTS` (all caps) with **no primary action button** (`+ Create dated event` or `Set campaign start date`).
- **Table `Incomplete only (7)`:** Entities that already have prose, GM notes, and graph connections are flagged as `Incomplete` when they lack an optional image or explicit summary field, making a healthy vault look full of warnings.

---

## 4. Prioritised Roadmap to Reach 3.5+ / 4.0

| Priority | Slice                                                                      | Tracked Issues                                                                                                                                                                                                                                                                                                                                                                                                            | Target Outcome                                                                                                                                                                                                                                                         |  Effort   |
| :------: | :------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------: |
|  **P1**  | **1. Clean Cold Welcome & Single First-Run Prompt**                        | [#5620](https://github.com/eserlan/Codex-Cryptica/issues/5620) _(Closed, [#5632](https://github.com/eserlan/Codex-Cryptica/pull/5632))_, [#5623](https://github.com/eserlan/Codex-Cryptica/issues/5623) _(Closed, [#5634](https://github.com/eserlan/Codex-Cryptica/pull/5634))_                                                                                                                                          | Hide workspace shell chrome while `/` welcome hero is visible; bring the 3 entry CTAs above the `900px` desktop fold; suppress `GoalInvitation` when `FrontPage` empty state is already visible.                                                                       | Small–Med |
|  **P1**  | **2. Rethink Guided Mode & Label Core Navigation**                         | [#5622](https://github.com/eserlan/Codex-Cryptica/issues/5622) _(Closed, [#5633](https://github.com/eserlan/Codex-Cryptica/pull/5633))_, [#5623](https://github.com/eserlan/Codex-Cryptica/issues/5623) _(Closed, [#5634](https://github.com/eserlan/Codex-Cryptica/pull/5634))_                                                                                                                                          | Surface the 5 core tools in Guided Mode on desktop via a compact icon-only rail with `aria-label`/`title` tooltips and a `Full Toolbox` toggle, while keeping navigation chrome lightweight.                                                                           |  Medium   |
|  **P1**  | **3. Slim Unset Campaign Home (`FrontPage`)**                              | [#5621](https://github.com/eserlan/Codex-Cryptica/issues/5621) _(Closed, [#5628](https://github.com/eserlan/Codex-Cryptica/pull/5628))_                                                                                                                                                                                                                                                                                   | Collapse empty Cover Image and World Briefing into compact one-line actions when unset (and hide them on `0`-entity vaults) so _Relevant Entities_, _Resume Play_, and _Open Threads_ sit above the fold.                                                              |   Small   |
|  **P1**  | **4. Strip Raw `[[Wikilinks]]`, Fix Entity Panel Clipping & Scrub Jargon** | [#5624](https://github.com/eserlan/Codex-Cryptica/issues/5624) _(Closed, [#5629](https://github.com/eserlan/Codex-Cryptica/pull/5629))_, [#5625](https://github.com/eserlan/Codex-Cryptica/issues/5625) _(Closed, [#5631](https://github.com/eserlan/Codex-Cryptica/pull/5631))_                                                                                                                                          | Strip `[[` `]]` in Entity Panel prose, Table summaries, and FrontPage cards; fix `... Mo` desktop clipping and `S[tats]` mobile tab clipping; make `Generate related` secondary; replace `SYSTEM PROXY`, `**Demo Mode**`, `ARCHIVE DETAIL MODE`, and `{n} CHRONICLES`. | Small–Med |
|  **P2**  | **5. Empty Canvas/Map/Timeline Cohesion & Mobile Generator Quick-Roll**    | [#5623](https://github.com/eserlan/Codex-Cryptica/issues/5623) _(Closed, [#5634](https://github.com/eserlan/Codex-Cryptica/pull/5634))_, [#5626](https://github.com/eserlan/Codex-Cryptica/issues/5626) _(Closed, [#5630](https://github.com/eserlan/Codex-Cryptica/pull/5630))_, [#5627](https://github.com/eserlan/Codex-Cryptica/issues/5627) _(Closed, [#5635](https://github.com/eserlan/Codex-Cryptica/pull/5635))_ | Adopt `EmptyState` on empty Canvas, Map (with `Map` title), and Timeline (with `+ Create dated event` CTA); fix `"updates to the right"` on mobile generators and add a top `Surprise Me` quick-roll button on phones.                                                 | Small–Med |

---

## 5. Post-Fix Verification (7 December 2026)

All 8 issues (`#5620`–`#5627`) were implemented and merged to `staging` (`#5628`–`#5635`), and locked down with an automated end-to-end Playwright regression suite:

- **Spec:** [`apps/web/tests/ux-polish-regression.spec.ts`](../apps/web/tests/ux-polish-regression.spec.ts)
- **Result:** `9 passed (1.7m)` (`0` failed, `0` flaky) covering F1 (`1440×900` and `390×844` cold `/`), F2 (populated demo vault `FrontPage`), F3 (desktop Guided Mode compact core rail), F4 (empty `/canvas` `EmptyState`), F5 (desktop Entity Side Panel action bar fit at `1440×900`), F6 (demo vault `FrontPage`, `Table`, and Entity Panel copy/wikilink hygiene), F7 (`/generators/star-system` mobile helper copy + above-the-fold quick-roll CTA at `390×844`), and F8 (empty `/map` and `/timeline` sentence-case `EmptyState` + primary CTAs).
- **Navigation label preference (F3/F4):** By product preference, the desktop Guided Mode core rail and mobile shell retain compact icon-only navigation controls with accessible `aria-label`/`title` attributes rather than expanded text labels, preserving workspace canvas area while keeping the 5 core tools immediately reachable.
