# Graph lab at full detail: mini-spec

Step 1 of [#6612](https://github.com/eserlan/Codex-Cryptica/issues/6612). Builds on [the graph lab](../graph-lab/mini-spec.md).

## 1. Specification

### Problem

The graph lab suggested that Three.js could replace Cytoscape in the main graph, but that comparison wasn't fair in two ways:

- **The lab draws less.** It has plain circles and straight lines of one colour, without arrows, line styles or most node markers.
- **The speed test was unkind to Cytoscape.** It kept the layout moving, so Cytoscape had to reposition every node on every frame. The main graph never does that while panning; it slides a snapshot of itself. With the layout paused, the lab's Cytoscape goes from 3 to 20 frames per second (fps).

Before any work on the main graph, we need to know whether Three.js is still clearly faster when it draws the same picture.

### Baseline

The real main graph and today's lab, with the same 1,600 entities, the same mouse gestures and no graphics card (one run):

| Gesture          | Main graph: fps | longest pause | Lab today: fps | longest pause |
| ---------------- | --------------- | ------------- | -------------- | ------------- |
| Drag, zoomed out | 52              | 117 ms        | 59             | 33 ms         |
| Zoom in          | 45              | 383 ms        | 59             | 33 ms         |
| Drag, zoomed in  | 26              | 150 ms        | 59             | 33 ms         |
| Zoom out         | 41              | 267 ms        | 60             | 17 ms         |

Selecting or deselecting takes the main graph about 235 ms. The two views weren't at the same zoom, and the lab counted duplicate connections (4,680 against 3,120). The final test fixes both.

### In scope

- **Nodes:** the theme's shape (circle, or shield in Fantasy), the real border widths and styles, glows, theme texture, picture framing, and the markers for important, revealed, draft, chat-enabled, past and quick-note entries.
- **Connections:** colour by type, solid, dashed or dotted lines, curves when several connections join the same pair, arrows, and labels on highlighted connections.
- **Names:** the main graph's size, wrapping, markers and overlap rules.
- **Selection:** the main graph's fading, with direct neighbours, their neighbours and everything else at different strengths.
- **Zoomed out:** the main graph's simpler drawing below 50% zoom.
- **A fair speed test:** short gestures with rests, the layout still, and time to select. Duplicate connections are merged, as in the main graph.

### Out of scope

- The main graph itself. Nothing outside `/graph-lab` changes.
- Group backgrounds, Timeline, Orbit, filters, focus view and the minimap (#6612 step 5).
- Short fades and the selection pulse. The main graph turns fades off for large graphs.
- More than 512 different pictures. Beyond that, nodes keep their plain look, as today.

### Acceptance criteria

- [x] In every theme, each kind of node and connection gets the same colours, sizes, line styles and opacity that the main graph's own stylesheet gives it. A test compares the two.
- [x] Side by side, the demo vault looks the same in the lab and the main graph, apart from the group backgrounds.
- [x] Several connections between one pair are drawn as separate curves, and clicking one opens the right one.
- [x] The speed test compares both drawings with the layout still, and reports frame rate, longest pause and selection time.
- [ ] Results at 500 and 1,600 entities for the real main graph and the lab, at the same zoom and with the same connections, are recorded here and on #6612.
- [x] The page still explains itself when WebGL 2 is missing.

### Results

One test machine without a graphics card, so every pixel is drawn by the processor. This is the hardest case for Three.js. Expect a few fps of difference between runs.

**The real main graph and the lab at 1,600 entities.** Same 3,120 connections, same zoom range, same mouse gestures:

| Gesture          | Main graph: fps | longest pause | Lab: fps | longest pause |
| ---------------- | --------------- | ------------- | -------- | ------------- |
| Drag, zoomed out | 27–41           | 200–417 ms    | 36–42    | 34–50 ms      |
| Zoom in          | 38              | 417–433 ms    | 39–59    | 33–50 ms      |
| Drag, zoomed in  | 50–51           | 150–167 ms    | 46–60    | 17–33 ms      |
| Zoom out         | 48–50           | 283–383 ms    | 39–56    | 33–100 ms     |

These are the last two runs. The main graph also drew its group backgrounds, which the lab doesn't have. In the first of the two, the lab hadn't loaded all its pictures. Selecting took the main graph 298–348 ms in the last run.

**The page's own speed test.** Identical views for both libraries, redrawn on every frame (last run):

| Entities | Drawing   | fps | Longest pause | Time to select |
| -------- | --------- | --- | ------------- | -------------- |
| 1,600    | Three.js  | 40  | 34 ms         | 50 ms          |
| 1,600    | Cytoscape | 43  | 417 ms        | 302 ms         |
| 500      | Three.js  | 21  | 100 ms        | 50 ms          |
| 500      | Cytoscape | 45  | 367 ms        | 87 ms          |

At 500 entities the real main graph and the lab had arranged the entries differently, so their mouse gestures aren't compared. That graph is denser and drawn larger, which is why it costs more per pixel.

**Against the rule below:** pauses and selection pass. Frame rate doesn't without a graphics card: Three.js is level with Cytoscape at 1,600 entities and slower at 500. Cytoscape keeps its frame rate by sliding a blurred picture and catching up afterwards, which is where its long pauses come from. A graphics card should remove the cost per pixel, but that hasn't been measured. **The decision waits for a run on real devices.**

### Go or stop

Go on to step 2 if, at 1,600 entities, the full-detail lab beats the main graph clearly on all three: at least 50 fps in every gesture, pauses at most half as long, and selection under 100 ms. The final say belongs to a run on a real graphics card and a phone, which has to happen on someone's own devices.

## 2. Technical plan

### Files

| File                                                                                  | Change                                                                                                    |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `packages/graph-lab-engine/src/lab-graph.ts`, `sample-graph.ts`                       | Carry the markers; merge duplicates; bend parallel connections; add markers to the samples and a 500 size |
| `packages/graph-lab-engine/src/focus.ts`                                              | Main graph's levels: selected, near, second, faded                                                        |
| `packages/graph-lab-engine/src/viewport.ts`                                           | Pick curved connections and choose names by overlap                                                       |
| `graph-lab/edge-curves.ts`, `look-buffers.ts`, `speed-test.ts` (new)                  | Where connections run, the data for the graphics card, and the speed test                                 |
| `graph-lab/look.ts` (new)                                                             | Works out how each node and connection looks, from theme, markers and state                               |
| `graph-lab/three-shaders.ts`, `three-renderer.ts`, `art-texture.ts`, `label-layer.ts` | Draw that look                                                                                            |
| `graph-lab/cytoscape-renderer.ts`                                                     | Same markers, selection classes and moving snapshot as the main graph                                     |
| `graph-lab/graph-lab-session.svelte.ts`, `LabResults.svelte`, `GraphLab.svelte`       | Fair speed test and the 500 sample                                                                        |

All state stays in memory. No storage, schema or dependency change.

### Decisions

- **One look function, checked against the real stylesheet.** `look.ts` repeats the main graph's rules for the graphics card. The contract test runs the real stylesheet in Cytoscape without a screen and compares every theme and marker, so the two can't drift apart unnoticed.
- **The graphics card draws the shapes.** Borders, dashes and glows are calculated per pixel in the same two draw calls as today, plus one for arrows. Where each connection meets its nodes is worked out once, whenever something moves. Doing that on the graphics card for every frame took twice as long in total.
- **Names stay on a 2D canvas** for sharp text. Wrapped text is remembered between frames, which keeps this under 1 ms.
- **The lab's Cytoscape copies the main graph's shortcut** of sliding a snapshot while moving. Otherwise the comparison on the page would stay unfair.

### When things go wrong

- **Expected path:** the vault opens at full detail; selecting fades the rest.
- **Failure:** a picture or texture that can't load leaves the plain colour; no WebGL 2 shows the existing message.
- **Edge cases:** no entities; two entries on the same spot; a connection too short for its arrow; a device with room for fewer pictures; leaving the page during a speed test.

## 3. Tasks

One PR: one page, about 18 files including tests.

- [x] 1. Engine: markers, merged duplicates, bends, focus levels and picking, tests first.
- [x] 2. `look.ts` with the contract test against the main graph's stylesheet.
- [x] 3. Draw nodes, connections, arrows and names.
- [x] 4. Fair speed test, and the lab's Cytoscape brought in line.
- [x] 5. Compare side by side in several themes, on desktop and phone sizes.
- [x] 6. Measure at 500 and 1,600 entities and record the results.
- [ ] 7. Local review and verification gate.

## 4. Verification gate

```bash
bun test packages/graph-lab-engine
bunx vitest run src/lib/components/graph-lab # in apps/web
bunx playwright test tests/graph-lab.spec.ts --trace off # in apps/web
bun run lint:changed
bun run test:changed
bunx svelte-check --tsconfig ./tsconfig.json --threshold error # in apps/web
bun run fallow:audit
# codex-review on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```
