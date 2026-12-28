# The whole graph, drawn with Three.js: mini-spec

Steps 2 to 5 of [#6612](https://github.com/eserlan/Codex-Cryptica/issues/6612). Builds on [the graph lab at full detail](../6612-graph-full-detail/mini-spec.md).

## 1. Specification

### Problem

The Three.js graph at `/graph-lab` looks like the main graph, but you can't work in it: there is no toolbar, connect mode, minimap, Timeline, Orbit, focus view or saved layout. It should do everything the main graph does.

### Approach

Cytoscape does two jobs in the main graph: it holds the graph (elements, selection, styles, layouts, input) and it draws it on a 2D canvas. Only the drawing is slow, and Cytoscape lets a program supply its own renderer. So a Three.js renderer takes over the drawing, and **the real main graph component** runs on top of it. Nothing is copied, so features added to the main graph later also work here.

This replaces #6612's step 2, which would have rewritten about 30 files to talk to a new interface before anything could be shown.

### In scope

`/graph-lab` opens the main graph component with the Three.js drawing. All of these are the main graph's own code:

| Area   | Features                                                                                                                   |
| ------ | -------------------------------------------------------------------------------------------------------------------------- |
| Look   | Every theme; node and connection styles; pictures and silhouettes; names; group backgrounds; fades and the highlight pulse |
| Select | Click, multi-select, box select, neighbour focus, entity panel, hover card                                                 |
| Edit   | Drag, connect mode, connecting a selection, connection editor, node, connection and background menus, keyboard, touch      |
| Views  | Focus view, category and label filters, Timeline, Orbit, minimap, Saved Views, layouts, stable layout, fit to screen       |
| Data   | Saved positions, live updates as the vault changes, guest rules                                                            |
| Access | The spoken summary and selection announcements                                                                             |

The speed comparison stays, behind the page's Experiment button.

### Out of scope

- Changing what `/` shows. The main graph keeps Cytoscape's own drawing (#6612 steps 3 and 6).
- Replacing Cytoscape's layouts, style engine or input handling. The cost of restyling elements when selecting stays.
- Cytoscape styling the app doesn't use: gradients, pie charts, compound nodes, arrow shapes other than triangles, node shapes other than circles and the Fantasy shield.

### Acceptance criteria

- [x] The main graph's own browser tests pass with the Three.js drawing.
- [x] Side by side, the same vault looks the same in both drawings, selected and unselected, in Fantasy and one round-node theme.
- [x] Pictures stay sharp when zoomed in, and vaults with more than 512 different pictures show those in view (the second part is covered by unit tests only).
- [x] Without WebGL 2 the page still works, using Cytoscape's drawing.
- [x] Three.js isn't loaded on `/`.
- [x] Speed of both drawings at 1,600 entities is recorded here.

## 2. Technical plan

- `packages/graph-engine/src/index.ts`: `initGraph` accepts a `renderer` option.
- `components/graph/graph-view-types.ts`, `graph-view-controller.svelte.ts`: optional `loadRenderer` dependency, awaited in `init`.
- `components/GraphView.svelte`: `loadRenderer` and `coveredByWorldPage` props; the defaults keep `/` as it is.
- `components/graph-three/` (new, only loaded by `/graph-lab`):
  - `three-graph-renderer.ts`: the Cytoscape renderer. It collects changed elements and draws a frame when Cytoscape asks.
  - `element-look.ts`: turns an element's computed style into the numbers the shaders need.
  - `load-three-renderer.ts` and `ThreeGraphView.svelte`: check for WebGL 2, register the renderer and hand it to the main graph component.
  - `graph-drawing.ts`: keeps the numbers up to date and decides which pictures are needed.
  - `graph-scene.ts` and `graph-shaders.ts`: the Three.js meshes. The node shader is shared with the lab.
  - `picture-store.ts`: pictures in texture layers; those out of view give up their place.
  - `overlay-layer.ts`: names, press feedback and the selection box on a 2D canvas.
- `routes/(app)/`: `AppWorkspace` can leave out the world page; `PageComponents` accepts another graph component.
- **State and storage:** none added, no migration.

### Failure paths

- No WebGL 2: `loadRenderer` returns nothing and Cytoscape draws as usual.
- Lost WebGL context: everything is uploaded again when it returns.
- A picture that can't be loaded: the node keeps its plain colour.

### Risk

The renderer reads some of Cytoscape's internals (`pstyle`, `_private.rscratch`). They are gathered in `element-look.ts` and `three-graph-renderer.ts`, and a contract test (`cytoscape-contract.test.ts`) runs them against the real library, so an incompatible upgrade fails in CI.

## 3. Tasks

- [x] Unit tests for the element look, picture store and renderer, including failure paths.
- [x] Renderer and scene.
- [x] Wire the main graph component into `/graph-lab`.
- [x] Browser tests on `/graph-lab`; run the main graph's browser tests with the new drawing.
- [x] Compare look and speed; record the results.
- [x] `codex-review` and the verification gate.

## 4. Results

**Main graph's browser tests.** 93 tests in the specs that touch the graph were run with both drawings.

- `graph-persistence` (deleting after a reload) and `search` (offline) fail with both, in the development container.
- `mobile-first-time-ux` (demo zoom) failed with Cytoscape's drawing only.
- `graph-image-gen`, `graph-initial-load`, `graph-zen-mode` and `mobile-graph-zen` first failed with Three.js only: they look for the graph as soon as the page shows, and Three.js was still loading as a separate file. It now loads with the graph component, and all four pass.

**Look.** By eye, matches in Fantasy and Cyberpunk at three zoom levels and with a selection.

**Speed at 1,600 entities and 3,120 connections**, in the main graph component, on a machine _without a graphics card_:

| Action        | Cytoscape's drawing  | Three.js             |
| ------------- | -------------------- | -------------------- |
| Drag, far out | 39 fps, pause 233 ms | 46 fps, pause 133 ms |
| Zoom in       | 41 fps, pause 383 ms | 33 fps, pause 467 ms |
| Drag, close   | 50 fps, pause 150 ms | 36 fps, pause 300 ms |
| Zoom out      | 46 fps, pause 283 ms | 38 fps, pause 350 ms |
| Select        | 293 to 318 ms        | 251 to 317 ms        |

One run each, taken when curves had 10 pieces; they now have 24, to look smooth close up. Without a graphics card there is no gain. Profiles show that most of the time goes to the browser imitating one, and little to this code, so a real device has to decide. Selecting costs about the same because Cytoscape restyles the elements in both.

## 5. The switch

After testing `/graph-lab` on real devices, the main graph uses the same drawing (step 6 of #6612). See [ADR 023](../../docs/adr/023-three-graph-renderer.md). This replaces "Out of scope: changing what `/` shows".

- `GraphView.svelte` loads the Three.js renderer by default, so `/` and shared worlds use it.
- Devices without a graphics card keep Cytoscape's drawing, where the browser says so. `/graph-lab` uses Three.js regardless.
- **Found before switching:** pictures from sites that send no CORS headers (Google Photos, Scabard) can't be used by WebGL and would have disappeared. `plain-pictures.ts` loads them and `overlay-layer.ts` draws them on the 2D canvas. `tests/graph-three.spec.ts` checks this with a real server.
- **Browser tests on `/` with the new default:** 105 of 107 pass. `search` (offline) also fails with Cytoscape's drawing. `bulk-labels` (AND/OR logic) is unsteady: the label box clears itself after a label is saved, wiping text typed meanwhile. That also happens with Cytoscape's drawing, but less often in this test.
