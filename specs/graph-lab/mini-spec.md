# Graph Lab Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

The graph is drawn by Cytoscape on a 2D canvas, which struggles when a large graph moves. This experiment draws the same vault with Three.js and lays it out live, with the layout written in both Blood (compiled to WebAssembly) and TypeScript. It should show whether either is worth taking further.

### Scope & Boundaries

- **In Scope**:
  - A separate page, `/graph-lab`, that shows the open vault or a made-up graph of 1,600 or 10,000 entities.
  - Portraits, silhouettes, names, hover card, right-click menu, selection, dragging, pan and zoom.
  - Switches for the drawing (Three.js or Cytoscape) and the layout (Blood or TypeScript), with a speed test.
- **Out of Scope**:
  - Changing or replacing the main graph.
  - Saving positions. The lab never writes the layout to the vault.
  - A navigation entry, Help article or changelog entry while this is an experiment.
  - Themed node shapes, dashed and curved lines, arrows, connection labels, communities, timeline and orbit modes, filters, connecting nodes, the detail panel, image focus, and screen reader access to single nodes.

### Acceptance Criteria

- [x] The lab shows the same visible entities and connections as the full main graph, and hides what that hides.
- [x] The right-click menu and hover card are the main graph's own components.
- [x] Actions that only the main graph can carry out are not offered.
- [x] Blood and TypeScript give identical positions.
- [x] Without WebGL 2 the page says so, and Cytoscape still works.
- [x] Three.js and the lab are not loaded with `/`.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- `packages/graph-lab-engine` (new): graph arrays, both layouts, camera, hit testing and label choice. No browser or Svelte dependency.
  - `blood/main.blood` is the source of `wasm/layout.wasm`. The command to rebuild it is at the top of that file and needs Blood 0.0.25. Nobody else needs Blood: the compiled file is committed.
- `apps/web/src/lib/components/graph-lab` (new): renderers, pictures, input, session loop and page.
- `ContextMenu.svelte`: a `mainGraph` property, on by default, that hides two actions here.
- Route registration: `_headers`, `crawler-access.ts` and the service worker's `routing.ts`.
- **Dependencies**: `three`, loaded only when the page draws with it.
- **Data Contracts & State Flow**: the vault is only read, except through the existing context menu. Nothing new is stored, so there is no migration.

### Key Technical Decisions & Tradeoffs

- **Positions are shared, not copied.** The layout writes into one array, which for Blood is its own memory. Three.js uploads that array as a texture and the shaders look nodes up in it, so moving the graph costs one upload.
- **The menu adapter imitates a small part of Cytoscape** instead of changing the menu's controller. Its test uses the real controller.
- **Cytoscape gets the main graph's styling and large-graph rules**, so the comparison is with what people see today.
- **The layout runs on the main thread**, so its memory can be read directly. It takes about 12 ms a step at 10,000 entities; a real version would move it to a worker.

### Failure, Edge & Cancellation Paths

- A renderer or layout that fails to start or stops shows a message, and changing a setting tries again.
- Changing a setting or leaving while something loads discards the late result and releases its WebGL context and thumbnails.
- At most 512 different pictures are held. Further nodes keep their category colour.

---

## 3. Results

Chromium 159 in a container **without a graphics card**, 1,600 entities and 8,960 connections, live layout, one run each:

| Drawing   | Layout     | Frames per second | Layout step |
| --------- | ---------- | ----------------: | ----------: |
| Three.js  | Blood      |                32 |      1.6 ms |
| Three.js  | TypeScript |                31 |      2.1 ms |
| Cytoscape | Blood      |                 3 |      1.6 ms |

In a separate layout-only run, Blood took 1.5 ms against 2.0 ms at 1,600 entities, and 12.2 ms against 14.3 ms at 10,000. Results on real computers and phones are still needed.

---

## 4. Verification Gate

```bash
bun run test:changed
(cd packages/graph-lab-engine && bun run test)
(cd apps/web && bunx vitest run src/lib/components/graph-lab src/lib/components/graph)
(cd apps/web && bunx playwright test tests/graph-lab.spec.ts --trace off)
bun run lint:changed
bunx svelte-check --tsconfig ./tsconfig.json --threshold error # in apps/web
bun run fallow:audit
bun run --cwd apps/web build
```
