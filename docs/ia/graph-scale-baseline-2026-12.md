# Graph Scale Measurement Baseline (50 / 250 / 750 Entities)

- **Parent issue**: #5426 (Workstreams 1 & 2)
- **Tracking issue**: #5593
- **Measured `origin/staging` commit SHA**: `f1dbb04ee538c8fefc3adc79da9a1b2403450dfb`
- **Harness**: `apps/web/tests/screenshots/graph-scale.spec.ts` (run via `apps/web/playwright.screenshots.config.ts` against a production `vite preview` build)
- **Fixture generator**: `apps/web/scripts/screenshots/graph-scale-fixture.ts` (deterministic clustered campaign topology: faction & location hubs, ~75% intra-cluster edges, ~25% bridge edges, realistic multi-word titles and relationship labels)

---

## 1. Measured Findings

All numbers below were collected by running `graph-scale.spec.ts` in headless Chromium (`deviceScaleFactor: 1`, `reducedMotion: "reduce"`, viewport height `900px`) against the production build of `f1dbb04ee538c8fefc3adc79da9a1b2403450dfb`.

### 1.1 Fixture Topology

|           Scale | Entities | Clusters | Total Edges | Intra-Cluster / Bridge Split     |
| --------------: | -------: | -------: | ----------: | -------------------------------- |
|  Small campaign |       50 |        5 |         151 | ~75% intra-cluster / ~25% bridge |
| Medium campaign |      250 |       10 |         751 | ~75% intra-cluster / ~25% bridge |
|  Large campaign |      750 |       15 |       2,251 | ~75% intra-cluster / ~25% bridge |

### 1.2 Baseline Measurements: 50 Entities

|  Width | Theme             | Layout/Settle (ms) | Fit Zoom (LOD)    | Fit Labels (N/E) | Fit Collisions | Fit Edge Density | 1.0x Labels (N/E) | 1.0x Collisions | Focus (1-hop/2-hop/Dimmed) | Focus 1-hop Collisions |
| -----: | ----------------- | -----------------: | ----------------- | ---------------- | -------------: | ---------------: | ----------------- | --------------: | -------------------------- | ---------------------: |
|  390px | Ancient Parchment |              2,367 | 0.2750 (`medium`) | 0 / 0            |              0 |             3.02 | 17 / 50           |              25 | 13 / 21 / 16               |                      1 |
|  390px | Workspace         |              2,367 | 0.2750 (`medium`) | 0 / 0            |              0 |             3.02 | 17 / 50           |              26 | 13 / 21 / 16               |                      3 |
|  390px | Sci-Fi Terminal   |              2,367 | 0.2750 (`medium`) | 0 / 0            |              0 |             3.02 | 17 / 50           |              27 | 13 / 21 / 16               |                      3 |
| 1440px | Ancient Parchment |              1,745 | 0.6101 (`high`)   | 0 / 0            |              0 |             3.02 | 35 / 123          |              65 | 13 / 21 / 16               |                      2 |
| 1440px | Workspace         |              1,745 | 0.6104 (`high`)   | 0 / 0            |              0 |             3.02 | 35 / 123          |              70 | 13 / 21 / 16               |                      4 |
| 1440px | Sci-Fi Terminal   |              1,745 | 0.6104 (`high`)   | 0 / 0            |              0 |             3.02 | 35 / 123          |              65 | 13 / 21 / 16               |                      2 |

### 1.3 Baseline Measurements: 250 Entities

|  Width | Theme             | Layout/Settle (ms) | Fit Zoom (LOD)    | Fit Labels (N/E) | Fit Collisions | Fit Edge Density | 1.0x Labels (N/E) | 1.0x Collisions | Focus (1-hop/2-hop/Dimmed) | Focus 1-hop Collisions |
| -----: | ----------------- | -----------------: | ----------------- | ---------------- | -------------: | ---------------: | ----------------- | --------------: | -------------------------- | ---------------------: |
|  390px | Ancient Parchment |              4,620 | 0.1750 (`low`)    | 0 / 0            |              0 |             3.07 | 34 / 123          |             164 | 21 / 73 / 156              |                      6 |
|  390px | Workspace         |              4,620 | 0.1750 (`low`)    | 0 / 0            |              0 |             3.09 | 34 / 123          |             162 | 21 / 73 / 156              |                      6 |
|  390px | Sci-Fi Terminal   |              4,620 | 0.1750 (`low`)    | 0 / 0            |              0 |             3.07 | 34 / 123          |             166 | 21 / 73 / 156              |                      6 |
| 1440px | Ancient Parchment |              3,637 | 0.2805 (`medium`) | 0 / 0            |              0 |             3.00 | 104 / 352         |             423 | 21 / 73 / 156              |                      8 |
| 1440px | Workspace         |              3,637 | 0.2764 (`medium`) | 0 / 0            |              0 |             3.00 | 104 / 352         |             424 | 21 / 73 / 156              |                      7 |
| 1440px | Sci-Fi Terminal   |              3,637 | 0.2775 (`medium`) | 0 / 0            |              0 |             3.00 | 105 / 352         |             440 | 21 / 73 / 156              |                      8 |

### 1.4 Baseline Measurements: 750 Entities

|  Width | Theme             | Layout/Settle (ms) | Fit Zoom (LOD) | Fit Labels (N/E) | Fit Collisions | Fit Edge Density | 1.0x Labels (N/E) | 1.0x Collisions | Focus (1-hop/2-hop/Dimmed) | Focus 1-hop Collisions |
| -----: | ----------------- | -----------------: | -------------- | ---------------- | -------------: | ---------------: | ----------------- | --------------: | -------------------------- | ---------------------: |
|  390px | Ancient Parchment |             13,091 | 0.0898 (`low`) | 0 / 0            |              0 |             3.00 | 32 / 94           |             115 | 33 / 126 / 591             |                      9 |
|  390px | Workspace         |             13,091 | 0.0896 (`low`) | 0 / 0            |              0 |             3.00 | 32 / 94           |             119 | 33 / 126 / 591             |                      7 |
|  390px | Sci-Fi Terminal   |             13,091 | 0.0898 (`low`) | 0 / 0            |              0 |             3.00 | 32 / 94           |             118 | 33 / 126 / 591             |                      6 |
| 1440px | Ancient Parchment |             12,480 | 0.1949 (`low`) | 0 / 0            |              0 |             3.00 | 100 / 308         |             316 | 33 / 126 / 591             |                      9 |
| 1440px | Workspace         |             12,480 | 0.1934 (`low`) | 0 / 0            |              0 |             3.00 | 101 / 308         |             319 | 33 / 126 / 591             |                     11 |
| 1440px | Sci-Fi Terminal   |             12,480 | 0.1940 (`low`) | 0 / 0            |              0 |             3.00 | 101 / 308         |             325 | 33 / 126 / 591             |                     11 |

### 1.5 Cross-Cutting Observations from Measured Data

1. **Zero labels are painted at fit zoom across all 18 cells**, including 50 entities on 1440px (`zoom = 0.610`, `high` LOD). Because `min-zoomed-font-size` is `8px` while base font sizes are `10px` on nodes and `9px` on edges, Cytoscape suppresses node labels below `0.8x` zoom and edge labels below `~0.89x` zoom.
2. **At 1.0x zoom, edge labels outnumber node labels by ~3:1** and drive heavy pairwise overlap: 65–70 collisions at 50 entities (1440px), 423–440 at 250 entities (1440px), and 316–325 at 750 entities (1440px).
3. **Within the focused 1-hop neighbourhood (hub + `.neighborhood` elements), label collisions are low**: 7–8 at 250 entities (1440px) and 9–11 at 750 entities (1440px), compared with 423–440 and 316–325 across the full 1.0x viewport before focus. Note that `.secondary-neighborhood` (2-hop) labels remain painted at `0.5` opacity and are excluded from this 1-hop count, so this metric measures immediate-neighbourhood legibility rather than total in-view collisions after focus.
4. **Layout & settle time rises substantially with scale**: ~1.7–2.4s at 50 entities, ~3.6–4.6s at 250 entities, and ~12.5–13.1s at 750 entities. Across the full 50→750 range (15x entities), settle time increases ~5.5x at 390px and ~7.2x at 1440px; in the upper 250→750 interval (3x entities), settle time grows ~2.8x at 390px and ~3.4x at 1440px (faster than entity count on desktop).
5. **Theme variance is small (~1–4% collision spread)** across Ancient Parchment, Workspace, and Sci-Fi Terminal, showing that legibility bottlenecks are structural rather than theme-specific.

---

## 2. Affordance Assessment (Judgements)

### 2.1 Level of Detail (LOD)

- **Current mechanism**: Three zoom tiers (`low < 0.2`, `medium < 0.5`, `high >= 0.5` with `1.1x` exit hysteresis in `packages/graph-engine/src/events/zoom-detail.ts`) plus `min-zoomed-font-size: 8` on nodes (`10px` font → `0.8x` threshold) and edges (`9px` font → `~0.89x` threshold).
- **Judgement**: Effective at preventing unreadable sub-8px text noise at overview zoom, but creates a dead zone between `0.5x` and `0.8x` where the graph is in `high` LOD yet paints zero labels. At `0.8x` all node labels appear at once, followed at `~0.89x` by all edge labels, with no priority ranking (e.g. hubs/factions first), causing an abrupt jump from 0 labels to 300–450 colliding labels by `1.0x`.

### 2.2 Neighbourhood Focus

- **Current mechanism**: Selecting a node applies `.neighborhood` (1-hop, opacity `0.75`), `.secondary-neighborhood` (2-hop, opacity `0.5`, labels still painted), and `.dimmed` (opacity `0.08`, `events: "no"`, and `label: ""` on `edge.dimmed`).
- **Judgement**: Strongest existing scale affordance for inspecting a hub's immediate connections. Suppressing dimmed edge labels keeps 1-hop collisions low (6–11 on a 21–33-neighbour hub, driven by dense radial edge labels around the hub itself), though `.secondary-neighborhood` labels remain painted at `0.5` opacity and still contribute background clutter in the wider viewport.

### 2.3 Communities (Label Propagation & Hulls)

- **Current mechanism**: Deterministic label propagation (`detectCommunities` in `packages/graph-engine/src/communities.ts`) tunes `fcose` edge lengths (`COMMUNITY_EDGE_LENGTH = 160`, `BRIDGE_EDGE_LENGTH = 520`) and optionally renders community hull overlays (`communityMode`).
- **Judgement**: Community-aware edge lengths visibly separate clusters and keep intra-cluster density coherent, but because overview fit zoom drops to `0.09–0.28x` with zero painted labels, users cannot tell _which_ cluster is which at overview zoom without community-level landmark labels.

### 2.4 Relationship Labels

- **Current mechanism**: Edge labels render whenever zoom reaches the `min-zoomed-font-size` threshold (`~0.89x` for `9px` edge font vs `0.8x` for `10px` node font) in `high` LOD, unless the edge is `.dimmed`.
- **Judgement**: Primary driver of visual clutter at 1.0x zoom. With ~3 edges per node, painting every visible edge label unconditionally triples the label count in the viewport and accounts for the majority of the 316–440 pairwise collisions at 250–750 entities. Progressive disclosure (showing edge labels on hover, selection, or within active focus) would have the highest immediate legibility payoff.

### 2.5 Fit / Centre (and Mobile Entry)

- **Current mechanism**: `fitNow` / `fitCamera` frames all graph elements with padding; on mobile (`390px`), `applyMobileEntry` zooms to a hub node on first load when not overridden.
- **Judgement**: Full-graph fit works well as a macro orientation reset, but at 250–750 entities (`0.09–0.28x` zoom) it lands in an unlabelled overview. The mobile entry zoom pattern (`MOBILE_ENTRY_MIN_ZOOM`) is a sensible mitigation for narrow viewports, whereas desktop fit currently leaves users to manually zoom in twice before any text becomes legible.

### 2.6 Minimap & Keyboard Navigation

- **Current mechanism**: `Minimap.svelte` provides a viewport-indicator overview; `graph-keyboard.ts` supports keyboard navigation and focus shortcuts.
- **Judgement**: Both affordances become more valuable above 250 entities where 1.0x zoom shows only ~13–40% of the graph at once (100–105 of 750 nodes on 1440px, 32–34 on 390px). They do not reduce label collisions on their own, so their usefulness scales directly with how legible the main canvas is at working zoom (`1.0x`).

---

## 3. Assumptions & Scope Limits

- **Synthetic topology**: Measurements use a deterministic clustered campaign fixture (~75% intra-cluster, ~25% bridge edges, ~3.0 edges/entity). Real campaigns with higher average degree (>5 edges/entity) or star-shaped hubs will experience more collisions and longer `fcose` settle times.
- **Layout timing environment**: `layoutSettleMs` was measured in headless Chromium on a single developer workstation; absolute millisecond values are machine-dependent and should be compared relatively on the same hardware rather than treated as cross-machine budgets.
- **No committed screenshots**: Per #5593, `graph-scale.spec.ts` writes JSON/Markdown summaries only to gitignored `apps/web/screenshots-out/` and commits zero image assets.
- **Focus measurement scope**: Focus legibility was measured by centering on the highest-degree hub in cluster 0 at `1.0x` zoom, representing a realistic worst-case dense hub rather than an average leaf node.
