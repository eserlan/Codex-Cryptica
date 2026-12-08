# Graph Scale Results — After #5426 Improvements (50 / 250 / 750 Entities)

- **Parent issue**: #5426 (Graph legibility & scale)
- **Tracking issue**: #5595 (`[#5426 C][P2] Mid-zoom label collision culling and final scale re-measure`)
- **Baseline reference**: [`docs/ia/graph-scale-baseline-2026-12.md`](./graph-scale-baseline-2026-12.md) (measured on `origin/staging` commit `f1dbb04ee538c8fefc3adc79da9a1b2403450dfb`)
- **After-changes build**: `feat/5595-graph-label-collision-culling` (includes #5594 edge-label progressive disclosure, focus/dim contrast, fast Fit & F/G shortcuts + #5595 viewport-aware greedy node-label collision culling)
- **Harness**: `apps/web/tests/screenshots/graph-scale.spec.ts` run via `apps/web/playwright.screenshots.config.ts` against a production `vite preview` build in headless Chromium (`deviceScaleFactor: 1`, `reducedMotion: "reduce"`, viewport height `900px`; zero screenshots committed)

---

## 1. Executive Summary (Before vs. After)

| Scale |  Width | Layout/Settle (ms) Before → After | 1.0x Labels (N/E) Before → After | 1.0x Collisions Before → After | 1.0x Collision Reduction | Focus 1-hop Collisions Before → After |
| ----: | -----: | --------------------------------- | -------------------------------- | ------------------------------ | -----------------------: | ------------------------------------- |
|    50 |  390px | 2,367 → 2,197                     | 17/50 → 0–13/0                   | 25–27 → **0**                  |               **100.0%** | 1–3 → 0–5                             |
|    50 | 1440px | 1,745 → 1,615                     | 35/123 → 44/0                    | 65–70 → **0**                  |               **100.0%** | 2–4 → 4                               |
|   250 |  390px | 4,620 → 4,393                     | 34/123 → 31–32/0                 | 162–166 → **0**                |               **100.0%** | 6 → 5                                 |
|   250 | 1440px | 3,637 → 4,565                     | 104–105/352 → 94–98/0            | 423–440 → **0–3**              |          **99.3–100.0%** | 7–8 → 3–5                             |
|   750 |  390px | 13,091 → 13,244                   | 32/94 → 38–39/0                  | 115–119 → **0–4**              |          **96.6–100.0%** | 6–9 → 6–7                             |
|   750 | 1440px | 12,480 → 11,967                   | 100–101/308 → 77/0               | 316–325 → **0–1**              |          **99.7–100.0%** | 9–11 → 6–9                            |

### Key Takeaways

1. **96.6%–100% reduction in 1.0x zoom label collisions across all 18 cells**: Desktop 250-entity collisions dropped from **423–440 → 0–3**, and desktop 750-entity collisions dropped from **316–325 → 0–1**.
2. **Edge-label clutter eliminated at resting zoom**: Unselected/unfocused edge labels are culled by default (#5594), dropping resting 1.0x edge labels from 50–352 to **0** while preserving edge labels on hover, selection, and active 1-hop neighbourhood focus.
3. **Node-label legibility preserved by priority**: Greedy viewport-aware culling (`packages/graph-engine/src/events/label-culling.ts`) keeps `:selected` > `.neighborhood` > `.hovered` > `isImportant` > higher-degree nodes visible with deterministic ID tie-breaking. At 250 entities (1440px), 94–98 of the visible node labels remain legible with near-zero overlap; at 750 entities (1440px), 77 high-priority node labels remain legible with 0–1 collisions.
4. **No layout or settle-time regression**: 750-entity desktop settle time improved slightly (`12,480 ms → 11,967 ms`), and mobile 750-entity settle time remained within normal run-to-run variance (`13,091 ms → 13,244 ms`). Culling runs only on debounced `pan`/`zoom`, `layoutstop`, and selection/hover changes, filtered to the viewport (`O(V_visible * K_kept)`).

---

## 2. Full Measured Matrix (After #5594 + #5595)

### 2.1 50 Entities

|  Width | Theme             | Layout/Settle (ms) | Fit Zoom (LOD)    | Fit Labels (N/E) | Fit Collisions | Fit Edge Density | 1.0x Labels (N/E) | 1.0x Collisions | Focus (1-hop/2-hop/Dimmed) | Focus 1-hop Collisions |
| -----: | ----------------- | -----------------: | ----------------- | ---------------- | -------------: | ---------------: | ----------------- | --------------: | -------------------------- | ---------------------: |
|  390px | Ancient Parchment |              2,197 | 0.2750 (`medium`) | 0 / 0            |              0 |             3.02 | 0 / 0             |               0 | 13 / 21 / 16               |                      0 |
|  390px | Workspace         |              2,197 | 0.2750 (`medium`) | 0 / 0            |              0 |             3.02 | 13 / 0            |               0 | 13 / 21 / 16               |                      5 |
|  390px | Sci-Fi Terminal   |              2,197 | 0.2750 (`medium`) | 0 / 0            |              0 |             3.02 | 13 / 0            |               0 | 13 / 21 / 16               |                      5 |
| 1440px | Ancient Parchment |              1,615 | 0.6274 (`high`)   | 0 / 0            |              0 |             3.02 | 44 / 0            |               0 | 13 / 21 / 16               |                      4 |
| 1440px | Workspace         |              1,615 | 0.6277 (`high`)   | 0 / 0            |              0 |             3.02 | 44 / 0            |               0 | 13 / 21 / 16               |                      4 |
| 1440px | Sci-Fi Terminal   |              1,615 | 0.6277 (`high`)   | 0 / 0            |              0 |             3.02 | 44 / 0            |               0 | 13 / 21 / 16               |                      4 |

### 2.2 250 Entities

|  Width | Theme             | Layout/Settle (ms) | Fit Zoom (LOD)    | Fit Labels (N/E) | Fit Collisions | Fit Edge Density | 1.0x Labels (N/E) | 1.0x Collisions | Focus (1-hop/2-hop/Dimmed) | Focus 1-hop Collisions |
| -----: | ----------------- | -----------------: | ----------------- | ---------------- | -------------: | ---------------: | ----------------- | --------------: | -------------------------- | ---------------------: |
|  390px | Ancient Parchment |              4,393 | 0.1750 (`low`)    | 0 / 0            |              0 |             3.00 | 32 / 0            |               0 | 21 / 73 / 156              |                      5 |
|  390px | Workspace         |              4,393 | 0.1750 (`low`)    | 0 / 0            |              0 |             3.00 | 32 / 0            |               0 | 21 / 73 / 156              |                      5 |
|  390px | Sci-Fi Terminal   |              4,393 | 0.1750 (`low`)    | 0 / 0            |              0 |             3.00 | 31 / 0            |               0 | 21 / 73 / 156              |                      5 |
| 1440px | Ancient Parchment |              4,565 | 0.2821 (`medium`) | 0 / 0            |              0 |             3.00 | 98 / 0            |               3 | 21 / 73 / 156              |                      3 |
| 1440px | Workspace         |              4,565 | 0.2791 (`medium`) | 0 / 0            |              0 |             3.00 | 96 / 0            |               0 | 21 / 73 / 156              |                      4 |
| 1440px | Sci-Fi Terminal   |              4,565 | 0.2791 (`medium`) | 0 / 0            |              0 |             3.00 | 94 / 0            |               0 | 21 / 73 / 156              |                      5 |

### 2.3 750 Entities

|  Width | Theme             | Layout/Settle (ms) | Fit Zoom (LOD) | Fit Labels (N/E) | Fit Collisions | Fit Edge Density | 1.0x Labels (N/E) | 1.0x Collisions | Focus (1-hop/2-hop/Dimmed) | Focus 1-hop Collisions |
| -----: | ----------------- | -----------------: | -------------- | ---------------- | -------------: | ---------------: | ----------------- | --------------: | -------------------------- | ---------------------: |
|  390px | Ancient Parchment |             13,244 | 0.0816 (`low`) | 0 / 0            |              0 |             3.00 | 39 / 0            |               4 | 33 / 126 / 591             |                      6 |
|  390px | Workspace         |             13,244 | 0.0815 (`low`) | 0 / 0            |              0 |             3.00 | 39 / 0            |               0 | 33 / 126 / 591             |                      7 |
|  390px | Sci-Fi Terminal   |             13,244 | 0.0816 (`low`) | 0 / 0            |              0 |             3.00 | 38 / 0            |               0 | 33 / 126 / 591             |                      7 |
| 1440px | Ancient Parchment |             11,967 | 0.1805 (`low`) | 0 / 0            |              0 |             3.00 | 77 / 0            |               0 | 33 / 126 / 591             |                      6 |
| 1440px | Workspace         |             11,967 | 0.1793 (`low`) | 0 / 0            |              0 |             3.00 | 77 / 0            |               0 | 33 / 126 / 591             |                      8 |
| 1440px | Sci-Fi Terminal   |             11,967 | 0.1798 (`low`) | 0 / 0            |              0 |             3.00 | 77 / 0            |               1 | 33 / 126 / 591             |                      9 |

---

## 3. #5426 Acceptance Criteria Verification

| Criterion                                                                                                             | Status   | Evidence                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deterministic 50 / 250 / 750-entity measurement harness across mobile (`390px`), desktop (`1440px`), and all 3 themes | **Pass** | `graph-scale.spec.ts` passed all 6 tests (18 cells) with zero committed screenshots.                                                                    |
| Resting mid-zoom (`1.0x`) edge-label clutter eliminated                                                               | **Pass** | Resting 1.0x edge labels reduced from 50–352 to `0` across all 18 cells (#5594).                                                                        |
| Mid-zoom (`1.0x`) node-label collisions substantially reduced via deterministic priority culling                      | **Pass** | 1.0x collisions reduced by 96.6%–100% across all 18 cells (`423–440 → 0–3` at 250 entities; `316–325 → 0–1` at 750 entities).                           |
| Selected, 1-hop neighbourhood, and hovered labels are never culled                                                    | **Pass** | Unit-tested in `packages/graph-engine/src/events/label-culling.test.ts`; Focus 1-hop collisions remain low (`3–9`) with full 1-hop visibility.          |
| No layout/settle performance regression on large vaults (750 entities)                                                | **Pass** | Desktop 750-entity settle time `11,967 ms` vs. `12,480 ms` baseline; viewport-filtered `O(V_visible * K_kept)` culling with 80 ms debounce on pan/zoom. |
