# ADR 023: The main graph is drawn with Three.js

- **Status:** Accepted
- **Decision date:** 2026-12-28
- **Related:** [#6612](https://github.com/eserlan/Codex-Cryptica/issues/6612), [mini-spec](../../specs/6612-three-graph-features/mini-spec.md), [ADR 004](./004-direct-cytoscape-layout.md)

## Context

Cytoscape holds the graph, styles it, lays it out, handles input and draws it on a 2D canvas. Redrawing large vaults that way uses the processor for work a graphics card does better. Cytoscape's own experimental WebGL mode was tried and rejected (#3168).

## Decision

- Three.js draws the main graph, through a renderer registered with Cytoscape (`apps/web/src/lib/components/graph-three/`). Everything else stays with Cytoscape, so features, saved positions and tests are unchanged.
- Cytoscape's own drawing stays as the fallback where WebGL 2 is missing or the browser reports that it only imitates a graphics card.
- Names go on a 2D canvas on top. So do pictures from sites that let them be shown but not read, as WebGL can't use those.
- To go back, stop passing `loadRenderer` in `GraphView.svelte`.

## Consequences

- The renderer reads some of Cytoscape's internals. `cytoscape-contract.test.ts` checks them against the real library, so an upgrade that breaks them fails in CI.
- Three.js downloads with the graph, apart from the app's first load. The entry-graph check keeps it off that.
- Pictures from other sites are drawn above all nodes, so where nodes overlap they cover a neighbour.
- Selecting costs about what it did, as Cytoscape still restyles the elements.
- The entity Connections tab still uses Cytoscape's drawing.
