# Navigation and look-and-feel final re-score (Epic #5424)

Part of #5424. This document records the final measurements and rubric re-score after Workstreams WS1–WS6 landed on `staging`, compared against the [WS1 baseline](./baseline-results-2026-12.md) (`f34a2b37d`), the [WS2 results](./ws2-results-2026-12.md) (`8730fca75`), and the [WS3 quality baseline](./ws3-baseline.md) (`f6233045d`).

- **Commit measured:** `origin/staging` `40533f893c363fb073e216434fa36ab9969f94fb` (`40533f893`), production build (`bun run build` + `vite preview`), 2026-12-06.
- **Test run:** `apps/web/tests/screenshots/` (`reachability.spec.ts`, `walkthrough.spec.ts`, `quality.spec.ts`) — **85 of 85 Playwright tests passed** (0 failures, 0 regressions against `quality-baseline.json`).
- **Evidence artifact:** [Final screenshots and raw measurements](https://github.com/eserlan/Codex-Cryptica/actions/runs/47658193116/artifacts/15991915965) (`final-rescore-evidence`, generated from commit `7d0bc0641f063345c3b889799a9ca8c48c301c6d`, product tree measured at `40533f893c363fb073e216434fa36ab9969f94fb`; retained for 90 days). It contains the reachability, walkthrough, and quality outputs. No images are committed to git (per R2-only and #5424 rules).

## Independence limitation

The rubric scores in §5 are **not independent**: they were authored by the same AI agent family/session that implemented Workstreams WS3–WS6. Measured facts (§1–§3), judgements (§5), and assumptions / unmeasured areas (§6) are kept separate below so the owner can audit every score against the raw numbers and screenshots. Before closing #5424, the owner (or an independent reviewer) should confirm the rubric judgements—especially for `Finding things` and `Cohesion`.

---

## 1. Reachability: Graph, Search and Create (measured)

Probed with the small vault at 360px and 1440px, with nothing opened first (`reachability.spec.ts`). Every standard view—now including `/decks` (#5510)—meets the one-tap rule for Graph, Search, and Create.

| View      | Width | WS1 Baseline (`f34a2b37d`) | Final (`40533f893`) | Change |
| --------- | ----- | -------------------------- | ------------------- | ------ |
| graph     | 360   | yes / yes / yes            | yes / yes / yes     | —      |
| graph     | 1440  | yes / yes / yes            | yes / yes / yes     | —      |
| table     | 360   | yes / yes / **no**         | yes / yes / **yes** | Fixed  |
| table     | 1440  | yes / yes / yes            | yes / yes / yes     | —      |
| map       | 360   | yes / yes / **no**         | yes / yes / **yes** | Fixed  |
| map       | 1440  | yes / yes / yes            | yes / yes / yes     | —      |
| timeline  | 360   | yes / yes / **no**         | yes / yes / **yes** | Fixed  |
| timeline  | 1440  | yes / yes / yes            | yes / yes / yes     | —      |
| canvas    | 360   | yes / yes / yes            | yes / yes / yes     | —      |
| canvas    | 1440  | yes / yes / yes            | yes / yes / yes     | —      |
| play      | 360   | yes / yes / **no**         | yes / yes / **yes** | Fixed  |
| play      | 1440  | yes / yes / yes            | yes / yes / yes     | —      |
| tables    | 360   | yes / yes / **no**         | yes / yes / **yes** | Fixed  |
| tables    | 1440  | yes / yes / yes            | yes / yes / yes     | —      |
| decks     | 360   | not measured               | yes / yes / **yes** | Added  |
| decks     | 1440  | not measured               | yes / yes / **yes** | Added  |
| adventure | 360   | yes / yes / **no**         | yes / yes / **yes** | Fixed  |
| adventure | 1440  | yes / yes / yes            | yes / yes / yes     | —      |

**Summary:** 6 missing Create targets at 360px in WS1 → **0 missing across all 18 probed view/width combinations**.

---

## 2. Task walkthrough (measured)

All **44 of 44** walkthrough runs (11 tasks × phone/desktop × AI on/off) complete in `walkthrough.spec.ts`, matching the WS2 results and improving on the WS1 baseline (where 8 of 44 stopped partway).

| Task                              | Form    | AI  | WS1 Baseline    | Final (`40533f893`) |
| --------------------------------- | ------- | --- | --------------- | ------------------- |
| T1 Find an entity                 | phone   | on  | 3 (done)        | 3 (done)            |
| T1 Find an entity                 | phone   | off | 3 (done)        | 3 (done)            |
| T1 Find an entity                 | desktop | on  | 3 (done)        | 3 (done)            |
| T1 Find an entity                 | desktop | off | 3 (done)        | 3 (done)            |
| T2 Create an entity               | phone   | on  | 2 (done)        | **1 (done)**        |
| T2 Create an entity               | phone   | off | 2 (done)        | **1 (done)**        |
| T2 Create an entity               | desktop | on  | 1 (done)        | 1 (done)            |
| T2 Create an entity               | desktop | off | 1 (done)        | 1 (done)            |
| T3a Prepare content: generator    | phone   | on  | 2 (done)        | 2 (done)            |
| T3a Prepare content: generator    | phone   | off | 2 (done)        | 2 (done)            |
| T3a Prepare content: generator    | desktop | on  | 1 (done)        | 1 (done)            |
| T3a Prepare content: generator    | desktop | off | 1 (done)        | 1 (done)            |
| T3b Prepare content: random table | phone   | on  | 2 (step-failed) | **3 (done)**        |
| T3b Prepare content: random table | phone   | off | 2 (step-failed) | **3 (done)**        |
| T3b Prepare content: random table | desktop | on  | 1 (step-failed) | **2 (done)**        |
| T3b Prepare content: random table | desktop | off | 1 (step-failed) | **2 (done)**        |
| T4 Open a map or the VTT          | phone   | on  | 1 (done)        | 1 (done)            |
| T4 Open a map or the VTT          | phone   | off | 1 (done)        | 1 (done)            |
| T4 Open a map or the VTT          | desktop | on  | 1 (done)        | 1 (done)            |
| T4 Open a map or the VTT          | desktop | off | 1 (done)        | 1 (done)            |
| T5 Start or resume solo play      | phone   | on  | 2 (done)        | **1 (done)**        |
| T5 Start or resume solo play      | phone   | off | 2 (done)        | **1 (done)**        |
| T5 Start or resume solo play      | desktop | on  | 1 (done)        | 1 (done)            |
| T5 Start or resume solo play      | desktop | off | 1 (done)        | 1 (done)            |
| T6 Start or resume AI GM play     | phone   | on  | 3 (done)        | **2 (done)**        |
| T6 Start or resume AI GM play     | phone   | off | 2 (step-failed) | **2 (done)**        |
| T6 Start or resume AI GM play     | desktop | on  | 2 (done)        | 2 (done)            |
| T6 Start or resume AI GM play     | desktop | off | 1 (step-failed) | **2 (done)**        |
| T7 Ask Cif for help               | phone   | on  | 1 (done)        | 2 (done)\*          |
| T7 Ask Cif for help               | phone   | off | 0 (step-failed) | **2 (done)**        |
| T7 Ask Cif for help               | desktop | on  | 1 (done)        | 1 (done)            |
| T7 Ask Cif for help               | desktop | off | 0 (step-failed) | **1 (done)**        |
| T8 Ask the Lore Oracle a question | phone   | on  | 1 (done)        | 1 (done)            |
| T8 Ask the Lore Oracle a question | phone   | off | 1 (done)        | 1 (done)            |
| T8 Ask the Lore Oracle a question | desktop | on  | 1 (done)        | 1 (done)            |
| T8 Ask the Lore Oracle a question | desktop | off | 1 (done)        | 1 (done)            |
| T9 Find Settings                  | phone   | on  | 2 (done)        | 2 (done)            |
| T9 Find Settings                  | phone   | off | 2 (done)        | 2 (done)            |
| T9 Find Settings                  | desktop | on  | 1 (done)        | 1 (done)            |
| T9 Find Settings                  | desktop | off | 1 (done)        | 1 (done)            |
| T10 Roll dice                     | phone   | on  | 1 (done)        | 2 (done)\*          |
| T10 Roll dice                     | phone   | off | 1 (done)        | 2 (done)\*          |
| T10 Roll dice                     | desktop | on  | 1 (done)        | 2 (done)\*          |
| T10 Roll dice                     | desktop | off | 1 (done)        | 2 (done)\*          |

\*Accepted trade-offs from WS2 navigation map decisions (map decision 6 for phone Cif; map decision 3 for Roll dice via Play).

---

## 3. WS3 quality metrics: before vs after (measured)

Measured by `quality.spec.ts` across all 60 combinations (10 surfaces × 2 widths × 3 themes: Ancient Parchment, Workspace, Sci-Fi Terminal). All three themes produced identical counts for every surface and width. Lower is better.

| Surface               | Width | Small targets (WS3 → Final) | Small text (WS3 → Final) | Capitals on controls (WS3 → Final) | Contrast  | Other axe (WS3 → Final) | Cut text / Covered / Side scroll |
| --------------------- | ----- | --------------------------- | ------------------------ | ---------------------------------- | --------- | ----------------------- | -------------------------------- |
| graph                 | 1440  | 7 → **0**                   | 12 → **4**               | 10 → **3**                         | 0 → 0     | 0 → 0                   | 0 → 0                            |
| graph                 | 360   | 0 → **0**                   | 7 → 7                    | 2 → **1**                          | 0 → 0     | 1 → 1                   | 0 → 0                            |
| table                 | 1440  | 40 → **0**                  | 17 → **0**               | 8 → **0**                          | 0 → 0     | 0 → 0                   | 0 → 0                            |
| table                 | 360   | 18 → **0**                  | 0 → 0                    | 2 → **0**                          | 0 → 0     | 1 → 1                   | 0 → 0                            |
| timeline              | 1440  | 6 → **0**                   | 12 → **0**               | 11 → **0**                         | 0 → 0     | 0 → 0                   | 0 → 0                            |
| timeline              | 360   | 4 → **0**                   | 0 → 0                    | 5 → **0**                          | 0 → 0     | 1 → 1                   | 0 → 0                            |
| canvas                | 1440  | 6 → **0**                   | 8 → **0**                | 8 → **0**                          | 0 → 0     | 0 → 0                   | 0 → 0                            |
| canvas                | 360   | 9 → **0**                   | 0 → 0                    | 2 → **0**                          | 0 → 0     | 1 → 1                   | 0 → 0                            |
| map                   | 1440  | 6 → **0**                   | 8 → **0**                | 8 → **1**                          | 0 → 0     | 0 → 0                   | 0 → 0                            |
| map                   | 360   | 0 → **0**                   | 0 → 0                    | 2 → **1**                          | 0 → 0     | 1 → 1                   | 0 → 0                            |
| play                  | 1440  | 6 → **0**                   | 8 → **0**                | 7 → **0**                          | 0 → 0     | 0 → 0                   | 0 → 0                            |
| play                  | 360   | 1 → **0**                   | 0 → 0                    | 1 → **0**                          | 0 → 0     | 1 → 1                   | 0 → 0                            |
| tables                | 1440  | 10 → **0**                  | 18 → **0**               | 16 → **0**                         | 0 → 0     | 0 → 0                   | 0 → 0                            |
| tables                | 360   | 11 → **0**                  | 0 → 0                    | 11 → **1**                         | 0 → 0     | 1 → 1                   | 0 → 0                            |
| entity-panel          | 1440  | 7 → **0**                   | 2 → 2                    | 1 → 1                              | 0 → 0     | 0 → 0                   | 0 → 0                            |
| entity-panel          | 360   | 1 → **0**                   | 0 → 0                    | 1 → 1                              | 0 → 0     | 0 → 0                   | 0 → 0                            |
| entity-full           | 1440  | 3 → **0**                   | 4 → 4                    | 6 → 6                              | 0 → 0     | 3 → **1**               | 0 → 0                            |
| entity-full           | 360   | 5 → **0**                   | 0 → 0                    | 5 → **4**                          | 0 → 0     | 2 → **0**               | 0 → 0                            |
| settings              | 1440  | 0 → **0**                   | 6 → **1**                | 10 → **0**                         | 0 → 0     | 0 → 0                   | 0 → 0                            |
| settings              | 360   | 1 → **0**                   | 0 → 0                    | 8 → **0**                          | 0 → 0     | 0 → 0                   | 0 → 0                            |
| **Total (per theme)** | —     | **141 → 0 (-100%)**         | **102 → 18 (-82.4%)**    | **124 → 19 (-84.7%)**              | **0 → 0** | **12 → 8 (-33.3%)**     | **0 → 0**                        |

**Key measured takeaways:**

- **Small targets:** Eliminated completely across all 60 surface/width/theme combinations (141 → **0** per theme).
- **Small text:** Reduced by **82.4%** (102 → **18** per theme). Remaining items are canvas-painted graph node labels at 360px (7), graph desktop overlays (4), entity full/panel badges (6), and one settings caption (1).
- **Capitals on controls:** Reduced by **84.7%** (124 → **19** per theme). Table, Timeline, Canvas, Play, and Settings are all at **0**.
- **Accessibility (axe):** Contrast violations remain **0** everywhere. Other axe violations dropped from 12 → **8** per theme (`entity-full@1440` 3 → 1, `entity-full@360` 2 → 0).
- **Zero regressions:** Cut text, covered controls, covered graph names, and sideways scrolling are **0** across all 60 combinations.

---

## 4. Workstreams WS1–WS6 completion summary

| Workstream | Scope                                                                                      | Status   | Key deliverables merged to `staging`                                                                                                      |
| ---------- | ------------------------------------------------------------------------------------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **WS1**    | Navigation & look-and-feel baseline, screenshot harness, reachability & walkthrough probes | Complete | #5444 (`navigation-baseline.md`), #5448 (`tests/screenshots/`), #5431 (`baseline-results-2026-12.md`)                                     |
| **WS2**    | Navigation architecture, one-tap Graph/Search/Create, AI-off messaging, mobile/VTT fixes   | Complete | 9 WS2 children + #5453 (`ws2-results-2026-12.md`), #5510 (`/decks`), #5469 (768px header), #5520 (VTT mobile), #5519 (live-player)        |
| **WS3**    | Visual & interaction hygiene (type rules, target sizes, theme tokens, footer removal)      | Complete | #5522 (`ws3-baseline.md`), #5523 (initial fixes), #5524 (type rules), #5525 (target sizes), #5526 (theme tokens & chrome), #5527 (footer) |
| **WS4**    | Campaign Front Page (home layout, visible world title, Resume Active Play, Open Threads)   | Complete | #5576 (home layout & hierarchy), #5577 (Resume Active Play strip), #5578 (compact Open Threads)                                           |
| **WS5**    | Public discovery & `/explore` re-architecture, `/tools` vs `/generators` separation        | Complete | #5582 (task-oriented `/explore` discovery paths), #5583 (`/tools` vs `/generators` + Discovery Intent Registry alignment)                 |
| **WS6**    | Shared UI primitives (`Button`, `StateBanner`), surface control hygiene, entity detail     | Complete | #5589 (entity detail density, tab clipping, targets & a11y), #5590 (`Button` & `StateBanner` feedback states), #5591 (surface hygiene)    |

---

## 5. Rubric re-score (judgement, 12 November scale)

Scale from `docs/usability-look-feel-assessment-2026-11-12.md`: **0** broken, **1** poor, **2** works with clear problems, **3** good, **4** excellent.

| Dimension                  | Nov | WS1 Baseline | Final (`40533f893`) | Change | Evidence (measured findings + code/UI changes)                                                                                                                                                                                                                                                                                                                          |
| -------------------------- | --- | ------------ | ------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Finding things             | 2   | 2            | **3**               | +1     | **Measured:** 18/18 view×width pairs pass one-tap Graph, Search, and Create (§1, up from 6 missing at 360px); 44/44 walkthrough tasks complete (§2, up from 36/44). **Trade-off:** Icon-only nav bars remain per Owner Decision #5 (`docs/STYLE_GUIDE.md` §4), with `aria-label` and tooltips; `/explore` and `/tools` vs `/generators` (WS5) clarify public discovery. |
| Effort for common tasks    | 2   | 2            | **3**               | +1     | **Measured:** Phone Create (2→1), Solo Play (2→1), and AI GM (3→2) all dropped by one tap (§2); T3b (random table) now completes on both forms (3 phone, 2 desktop); AI-off T6/T7 now explain why instead of failing silently. No task exceeds 3 taps.                                                                                                                  |
| Feedback and recovery      | 1   | 1 (carried)  | **2**               | +1     | **Changes:** WS6-A (#5590) introduced shared `StateBanner` and `Button` primitives and upgraded empty/error/recovery states; AI-off T6/T7 now surface explicit explanations (§2). **Limit:** Full network/storage failure states are still not in the automated screenshot matrix, so this is scored conservatively at 2 rather than 3.                                 |
| Knowing where you are      | 2   | 2            | **3**               | +1     | **Changes:** WS4 (#5576, #5577, #5578) established a clear campaign home with visible world title, Resume Active Play strip, and Open Threads; WS2/WS3 aligned header/nav active states and removed the competing in-app footer (#5527).                                                                                                                                |
| Wording                    | 2   | 2            | **3**               | +1     | **Measured & changes:** Capitals on controls dropped 84.7% (124→19 per theme, §3), with Table, Timeline, Canvas, Play, and Settings at 0; WS2/WS5/WS6 replaced internal jargon with plain task-oriented labels across chrome, `/explore`, and `/tools`.                                                                                                                 |
| Visual hierarchy           | 2   | 2            | **3**               | +1     | **Changes:** WS3 (#5526) enforced a single primary action in app chrome; WS4 (#5576) tightened campaign home hierarchy; WS6 (#5589, #5591) improved entity detail and surface control density.                                                                                                                                                                          |
| Typography                 | 2   | 2            | **3**               | +1     | **Measured:** Small text dropped 82.4% (102→18 per theme, §3) and capitals on controls dropped 84.7% (124→19, §3); WS3 (#5524) applied shared type rules across surfaces. Remaining small text is mostly zoomed-out canvas graph node labels at 360px.                                                                                                                  |
| Spacing and density        | 2   | 2            | **3**               | +1     | **Measured:** Small targets dropped 100% (141→0 per theme, §3); 0 cut text, 0 covered controls, 0 sideways scroll across all 60 combinations; 768px header overflow (#5469), VTT mobile overlap (#5520), and entity panel tab clipping (#5589) are fixed.                                                                                                               |
| Colour and theme character | 3   | 3            | **3**               | 0      | **Measured:** 0 contrast violations across all 60 combinations in Ancient Parchment, Workspace, and Sci-Fi Terminal (§3); all three themes produce identical quality metrics.                                                                                                                                                                                           |
| Polish                     | 2   | 2            | **3**               | +1     | **Measured:** Clipped filter chip, truncated search box, covered controls, and sub-minimum touch targets are all 0 across 60 combinations (§3). Axe violations in entity-full dropped from 3→1 (1440) and 2→0 (360).                                                                                                                                                    |
| Cohesion                   | 2   | 2            | **3**               | +1     | **Changes & measured:** WS3 (#5526) unified app chrome onto semantic theme tokens (fixing Sci-Fi amber-on-green mismatch from WS1); WS6 (#5590, #5591) standardized `Button` and `StateBanner` primitives and surface control hygiene across views; 0 theme-specific metric divergence across all 60 checks (§3).                                                       |

### Exit criteria check (#5424)

| Criterion                                     | Target  | Result | Status |
| --------------------------------------------- | ------- | ------ | ------ |
| `Finding things` ≥ 3/4 and ≥ WS1 baseline (2) | ≥ 3     | **3**  | Met    |
| `Cohesion` ≥ 3/4 and ≥ WS1 baseline (2)       | ≥ 3     | **3**  | Met    |
| No dimension lower than WS1 baseline          | 0 drops | **0**  | Met    |

All #5424 exit criteria are **met** in this re-score, subject to owner confirmation of the non-independent rubric judgements above.

---

## 6. Assumptions and unmeasured areas

- **Independence:** As disclosed above, an independent human pass over the screenshots is still recommended before closing #5424.
- **Unmeasured states:** Failure/offline recovery states, saved-adventure resume flows, live two-device VTT sessions, guest views (published-world visitor, live-session player, shared-vault member), and the 1,600-entity large vault are outside the `quality.spec.ts` / `walkthrough.spec.ts` small-vault suite (individual PRs carry their own unit/E2E tests, e.g. #5519).
- **Remaining minor quality counts:** 8 non-contrast axe findings per theme (1 per mobile 360 shell view + 1 on `entity-full@1440`), 18 small-text items per theme (primarily canvas-painted graph node labels at 360px), and 19 uppercase controls per theme (mostly `entity-full`). None regress against `quality-baseline.json`, and `quality-baseline.json` can be tightened in a follow-up PR via `QUALITY_UPDATE=1` if desired.
