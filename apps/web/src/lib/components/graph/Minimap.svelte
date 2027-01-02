<script lang="ts">
  import type { Core } from "cytoscape";
  import { untrack } from "svelte";

  import { isTransparent } from "#lib/utils/color.js";

  interface Props {
    cy: Core;
    width?: number;
    height?: number;
    absolute?: boolean;
    isExpanded?: boolean;
    isSuspended?: boolean;
  }

  let {
    cy,
    width = 200,
    height = 150,
    absolute = true,
    isExpanded = false,
    isSuspended = false,
  }: Props = $props();

  interface MinimapNode {
    id: string;
    x: number;
    y: number;
    color: string;
  }

  class ViewportState {
    x = $state(0);
    y = $state(0);
    width = $state(0);
    height = $state(0);
    zoom = $state(1);
  }

  let viewport = new ViewportState();
  let nodes = $state<MinimapNode[]>([]);

  let canvas: HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D | null = null;
  let animationFrameId: number | null = null;
  let lastDrawTime = 0;
  const FPS_LIMIT = 30; // Throttle to 30fps for minimap to save battery
  const INTERVAL = 1000 / FPS_LIMIT;
  const SCALE_PADDING = 50; // Graph units padding around content

  // Projection helpers
  let graphBounds = $state({ x1: 0, y1: 0, x2: 0, y2: 0, w: 1, h: 1 });
  let scale = $state(1); // minimap pixels / graph units

  const updateProjection = () => {
    if (!cy) return;
    // ⚡ Bolt Optimization: Use cy.nodes() directly instead of cy.elements().filter()
    // to avoid allocating a full collection of nodes + edges and the overhead of filtering.
    const eles = cy.nodes();

    // If there are no nodes, avoid calling boundingBox and reset to safe defaults
    if (!eles || eles.length === 0) {
      graphBounds = { x1: 0, y1: 0, x2: 0, y2: 0, w: 1, h: 1 };
      scale = 1;
      return;
    }

    const bb = eles.boundingBox({ includeOverlays: false });

    // Validate bounding box values to guard against Infinity/NaN
    if (
      !Number.isFinite(bb.x1) ||
      !Number.isFinite(bb.y1) ||
      !Number.isFinite(bb.w) ||
      !Number.isFinite(bb.h)
    ) {
      return;
    }

    // Add padding
    const x1 = bb.x1 - SCALE_PADDING;
    const y1 = bb.y1 - SCALE_PADDING;
    const w = bb.w + SCALE_PADDING * 2;
    const h = bb.h + SCALE_PADDING * 2;

    // Final guard for scale calculation
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
      return;
    }

    // Calculate 'contain' fit scale
    const scaleX = width / w;
    const scaleY = height / h;
    scale = Math.min(scaleX, scaleY);

    graphBounds = { x1, y1, x2: x1 + w, y2: y1 + h, w, h };
  };

  const syncGraphToMinimap = () => {
    if (!cy) return;

    // 1. Extract nodes
    const cyNodes = cy.nodes();
    const newNodes: MinimapNode[] = [];

    for (let i = 0; i < cyNodes.length; i++) {
      const node = cyNodes[i];
      const pos = node.position();

      // Use border-color as the primary minimap color (this is where category colors are applied)
      let color = node.style("border-color");

      // Fallback to background-color if border is not useful
      if (isTransparent(color)) {
        color = node.style("background-color");
      }

      // Ultimate fallback to theme primary
      if (isTransparent(color)) {
        color = "#4ade80";
      }

      newNodes.push({
        id: node.id(),
        x: pos.x,
        y: pos.y,
        color,
      });
    }
    nodes = newNodes;
  };

  const draw = (timestamp: number) => {
    if (isSuspended || !ctx || !canvas || !cy) {
      animationFrameId = null;
      return;
    }

    const elapsed = timestamp - lastDrawTime;
    if (elapsed > INTERVAL) {
      lastDrawTime = timestamp - (elapsed % INTERVAL);

      // 1. Sync Viewport State
      const pan = cy.pan();
      const zoom = cy.zoom();
      const cyWidth = cy.width();
      const cyHeight = cy.height();

      viewport.zoom = zoom;
      viewport.x = -pan.x / zoom;
      viewport.y = -pan.y / zoom;
      viewport.width = cyWidth / zoom;
      viewport.height = cyHeight / zoom;

      // 2. Clear
      ctx.clearRect(0, 0, width, height);

      // 3. Draw Nodes (Category-colored dots)
      const contentW = graphBounds.w * scale;
      const contentH = graphBounds.h * scale;
      const offsetX = (width - contentW) / 2;
      const offsetY = (height - contentH) / 2;

      // Draw in a single pass to minimize iterations and context switches
      ctx.strokeStyle = "rgba(0,0,0,0.5)";
      ctx.lineWidth = 1;
      for (const node of nodes) {
        const mx = (node.x - graphBounds.x1) * scale + offsetX;
        const my = (node.y - graphBounds.y1) * scale + offsetY;
        if (mx < -5 || mx > width + 5 || my < -5 || my > height + 5) continue;

        // Glow
        ctx.globalAlpha = 0.3;
        ctx.fillStyle = node.color;
        ctx.beginPath();
        ctx.arc(mx, my, 5, 0, Math.PI * 2);
        ctx.fill();

        // Dot
        ctx.globalAlpha = 1.0;
        ctx.beginPath();
        ctx.arc(mx, my, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // 4. Update Viewport Rect Style
      viewportX = (viewport.x - graphBounds.x1) * scale + offsetX;
      viewportY = (viewport.y - graphBounds.y1) * scale + offsetY;
      viewportW = viewport.width * scale;
      viewportH = viewport.height * scale;
    }

    animationFrameId = null;
  };

  const requestRedraw = () => {
    if (isSuspended) return;
    if (animationFrameId === null) {
      animationFrameId = requestAnimationFrame(draw);
    }
  };

  // Reactive redraw on state changes
  $effect(() => {
    if (isExpanded && nodes && graphBounds && scale !== undefined) {
      requestRedraw();
    }
  });

  let viewportX = $state(0);
  let viewportY = $state(0);
  let viewportW = $state(0);
  let viewportH = $state(0);

  // Navigation Logic (US2)
  let isDragging = false;
  let hasMoved = false; // Track if actual drag occurred
  let dragStart = { x: 0, y: 0 }; // Minimap coordinates

  const handleDragStart = (e: MouseEvent) => {
    e.stopPropagation(); // Don't trigger click on background
    isDragging = true;
    hasMoved = false;
    dragStart = { x: e.clientX, y: e.clientY };
    e.preventDefault(); // Prevent text selection
  };

  const handleDragMove = (e: MouseEvent) => {
    if (!isDragging || !cy) return;

    const dx = e.clientX - dragStart.x;
    const dy = e.clientY - dragStart.y;

    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
      hasMoved = true;
    }

    // Convert minimap delta to graph delta
    if (scale > 0) {
      const dxGraph = dx / scale;
      const dyGraph = dy / scale;

      // We need to move the camera, which means shifting the pan in the opposite direction
      cy.panBy({ x: -dxGraph, y: -dyGraph });
    }

    dragStart = { x: e.clientX, y: e.clientY };
  };

  const handleDragEnd = () => {
    isDragging = false;
    // Don't reset hasMoved here, we need it for click handler
  };

  const handleMinimapClick = (e: MouseEvent) => {
    // Ignore if clicking the viewport rect itself (handled by drag or propagation stopped)
    // Also ignore if we just finished a drag operation
    if (isDragging || hasMoved || !isExpanded) return;
    if (!cy || scale <= 0) return;

    // e.offsetX/Y is relative to the target.
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;

    // Convert minimap px -> graph units
    const contentW = graphBounds.w * scale;
    const contentH = graphBounds.h * scale;
    const offsetX = (width - contentW) / 2;
    const offsetY = (height - contentH) / 2;

    const gx = (clickX - offsetX) / scale + graphBounds.x1;
    const gy = (clickY - offsetY) / scale + graphBounds.y1;

    // Center the graph on this point
    // Calculate pan to center on (gx, gy)
    const cw = cy.width();
    const ch = cy.height();
    const zoom = cy.zoom();
    const newPan = {
      x: cw / 2 - gx * zoom,
      y: ch / 2 - gy * zoom,
    };

    cy.animate({
      pan: newPan,
      duration: 300,
      easing: "ease-out-cubic",
    });
  };

  // Cytoscape emits one event per changed element: a graph sync patching 500
  // nodes fires 500 `data` events, and a layout animation fires `position` for
  // every node on every frame. Rebuilding the node list (which resolves each
  // node's style) per event was quadratic — ~2 s of a 500-node re-sync — so
  // updates are coalesced to one per frame, and skipped while collapsed.
  let graphUpdateFrame: number | null = null;
  let graphDirty = true;

  const flushGraphUpdate = () => {
    graphUpdateFrame = null;
    if (isSuspended || !isExpanded) return;
    graphDirty = false;
    syncGraphToMinimap();
    updateProjection();
    requestRedraw();
  };

  const handleGraphUpdate = () => {
    graphDirty = true;
    if (isSuspended || !isExpanded || graphUpdateFrame !== null) return;
    graphUpdateFrame = requestAnimationFrame(flushGraphUpdate);
  };

  // Catch up on changes that arrived while collapsed.
  $effect(() => {
    if (isExpanded && !isSuspended && cy && graphDirty) handleGraphUpdate();
  });

  const handleViewportUpdate = () => {
    if (isSuspended) return;
    requestRedraw();
  };

  $effect(() => {
    ctx = canvas.getContext("2d");

    if (isSuspended) {
      if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
      }
      return;
    }

    // Listeners
    if (cy) {
      cy.on("add remove position data", handleGraphUpdate);
      cy.on("pan zoom resize", handleViewportUpdate);
      cy.on("layoutstop", handleGraphUpdate);
    }

    // Initial sync. Untracked so this listener effect does not re-run (and
    // re-register every Cytoscape listener) when the minimap is expanded or
    // collapsed; the catch-up effect above handles that.
    untrack(handleGraphUpdate);

    return () => {
      if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId);
      }
      if (graphUpdateFrame !== null) {
        cancelAnimationFrame(graphUpdateFrame);
        graphUpdateFrame = null;
      }
      if (cy) {
        cy.off("add remove position data layoutstop", handleGraphUpdate);
        cy.off("pan zoom resize", handleViewportUpdate);
      }
    };
  });
</script>

<svelte:window onmousemove={handleDragMove} onmouseup={handleDragEnd} />

<!-- The container is a group, not a button: it wraps the focusable viewport
     rectangle below, and a button inside a button is a nested-interactive
     violation that axe fails the workspace scan on. Its click-to-reposition
     is a pointer convenience only. Nothing is lost for keyboard users, who
     pan with the arrow keys on the viewport rectangle: the Enter handler that
     used to sit here synthesised a click whose clientX/clientY were 0, so it
     jumped the graph to the minimap's top-left corner rather than anywhere
     the user asked for. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<!-- svelte-ignore a11y_click_events_have_key_events -->
<div
  class="minimap-container {!isExpanded ? 'collapsed' : ''} {absolute
    ? 'absolute-pos'
    : 'relative-pos'}"
  style:width="{!isExpanded ? 0 : width}px"
  style:height="{!isExpanded ? 0 : height}px"
  style:opacity={!isExpanded ? 0 : 1}
  role="group"
  aria-label="Graph minimap"
  onclick={handleMinimapClick}
>
  <canvas bind:this={canvas} {width} {height} class="w-full h-full block"
  ></canvas>

  <!-- Viewport Overlay -->

  <div
    class="viewport-rect"
    style:left="{viewportX}px"
    style:top="{viewportY}px"
    style:width="{Math.max(viewportW, 2)}px"
    style:height="{Math.max(viewportH, 2)}px"
    role="button"
    aria-label="Graph viewport. Drag to pan, or use the arrow keys when focused."
    tabindex="0"
    onmousedown={handleDragStart}
    onkeydown={(event) => {
      const key = event.key;
      if (
        key === "ArrowUp" ||
        key === "ArrowDown" ||
        key === "ArrowLeft" ||
        key === "ArrowRight"
      ) {
        event.preventDefault();
        const pan = cy.pan();
        const step = 20;
        if (key === "ArrowUp") {
          cy.pan({ x: pan.x, y: pan.y - step });
        } else if (key === "ArrowDown") {
          cy.pan({ x: pan.x, y: pan.y + step });
        } else if (key === "ArrowLeft") {
          cy.pan({ x: pan.x - step, y: pan.y });
        } else if (key === "ArrowRight") {
          cy.pan({ x: pan.x + step, y: pan.y });
        }
      }
    }}
  ></div>
</div>

<style>
  .minimap-container {
    background-color: var(--color-theme-surface);
    border: 1px solid var(--color-border-primary);
    border-radius: 0.5rem;
    overflow: hidden;
    z-index: 40;
    pointer-events: auto; /* Ensure it captures clicks */
    transition:
      width 0.3s ease,
      height 0.3s ease,
      opacity 0.3s ease;
  }

  .minimap-container.absolute-pos {
    position: absolute;
    bottom: 1rem;
    right: 1rem;
  }

  .minimap-container.relative-pos {
    position: relative;
    /* No forced location */
  }

  .viewport-rect {
    position: absolute;
    border: 2px solid var(--color-theme-primary);
    background-color: color-mix(
      in srgb,
      var(--color-theme-primary) 10%,
      transparent
    );
    box-shadow: 0 0 10px
      color-mix(in srgb, var(--color-theme-primary) 20%, transparent);
    cursor: grab;
    z-index: 50;
  }

  .viewport-rect:active {
    cursor: grabbing;
    background-color: color-mix(
      in srgb,
      var(--color-accent-primary) 20%,
      transparent
    );
  }
</style>
