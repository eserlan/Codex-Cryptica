<script lang="ts">
  import {
    buildAdventureScenarioMapLayout,
    projectAdventureScenarioMap,
    type AdventureScenarioMapLayoutEdge,
    type AdventureScenarioMapLayoutNode,
    type AdventureScenarioMapProjection,
  } from "generator-engine/adventure-scenario-map";
  import type {
    AdventureScenarioDocument,
    AdventureScenarioGraph,
  } from "generator-engine/adventure";
  import { focusTrap } from "#lib/actions/focusTrap.js";
  import { svgToPngBlob } from "#lib/utils/svg-export.js";
  import {
    FULL_VIEW,
    MAX_ZOOM,
    ZOOM_STEP,
    panBy,
    viewBoxOf,
    zoomAt,
    type GraphView,
  } from "./mystery-graph-view";

  let {
    scenario,
    graph,
    projection: projectionProp,
    title,
    compact = false,
  }: {
    scenario?: AdventureScenarioDocument;
    graph?: AdventureScenarioGraph;
    projection?: AdventureScenarioMapProjection | null;
    title?: string;
    compact?: boolean;
  } = $props();

  const projection = $derived<AdventureScenarioMapProjection | null>(
    projectionProp !== undefined
      ? projectionProp
      : projectAdventureScenarioMap({
          adventureScenario: scenario,
          adventureGraph: graph,
        }),
  );
  const layout = $derived(
    projection ? buildAdventureScenarioMapLayout(projection) : null,
  );
  const isPlayMap = $derived(
    Boolean(
      projection?.nodes.some(
        (n) => n.playState !== undefined || n.isCurrent || n.isGmOnly,
      ),
    ),
  );
  const hasGmOnlyNodes = $derived(
    Boolean(projection?.nodes.some((n) => n.isGmOnly)),
  );

  let selectedNodeId = $state<string | null>(null);
  let selectedEdgeId = $state<string | null>(null);
  let camera = $state<GraphView>(FULL_VIEW);
  let expanded = $state(false);
  let inlineSvgEl = $state<SVGSVGElement | undefined>();

  let lastGraphKey = "";
  const graphKey = $derived(
    projection
      ? `${title ?? ""}::${projection.nodes.map((n) => n.id).join(",")}`
      : "",
  );
  $effect(() => {
    if (graphKey !== lastGraphKey) {
      lastGraphKey = graphKey;
      selectedNodeId = null;
      selectedEdgeId = null;
      camera = FULL_VIEW;
    }
  });

  const size = $derived({
    width: layout?.width ?? 1,
    height: layout?.height ?? 1,
  });
  const canPan = $derived(camera.zoom > 1);
  const zoomBy = (factor: number) => (camera = zoomAt(camera, factor, size));
  const resetView = () => (camera = FULL_VIEW);
  const toggleExpanded = () => {
    expanded = !expanded;
    camera = FULL_VIEW;
  };

  let drag: { x: number; y: number; moved: boolean } | null = null;
  let suppressClick = false;

  const panHandlers = {
    onpointerdown(event: PointerEvent) {
      if (!canPan) return;
      drag = { x: event.clientX, y: event.clientY, moved: false };
      (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
    },
    onpointermove(event: PointerEvent) {
      if (!drag) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag = { x: event.clientX, y: event.clientY, moved: true };
      const box = (event.currentTarget as Element).getBoundingClientRect();
      const drawn = Math.min(
        box.width,
        (box.height * size.width) / size.height,
      );
      camera = panBy(camera, dx, dy, drawn, size);
    },
    onpointerup() {
      suppressClick = drag?.moved ?? false;
      drag = null;
    },
    onpointercancel() {
      drag = null;
      suppressClick = false;
    },
  };

  function wheelZoom(node: HTMLElement) {
    const handler = (event: WheelEvent) => {
      if (!expanded) return;
      event.preventDefault();
      const box = node.getBoundingClientRect();
      camera = zoomAt(
        camera,
        event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP,
        size,
        (event.clientX - box.left) / box.width,
        (event.clientY - box.top) / box.height,
      );
    };
    node.addEventListener("wheel", handler, { passive: false });
    return { destroy: () => node.removeEventListener("wheel", handler) };
  }

  function consumeSuppressClick(): boolean {
    if (!suppressClick) return false;
    suppressClick = false;
    return true;
  }

  function toggleNode(id: string) {
    if (consumeSuppressClick()) return;
    selectedEdgeId = null;
    selectedNodeId = selectedNodeId === id ? null : id;
  }

  function toggleEdge(id: string) {
    if (consumeSuppressClick()) return;
    selectedNodeId = null;
    selectedEdgeId = selectedEdgeId === id ? null : id;
  }

  function onActivateKey(event: KeyboardEvent, action: () => void) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      action();
    }
  }

  function svgRef(
    node: SVGSVGElement,
    setRef: ((el: SVGSVGElement | undefined) => void) | undefined,
  ) {
    setRef?.(node);
    return {
      destroy() {
        setRef?.(undefined);
      },
    };
  }

  /** Rasterize the live scenario SVG to PNG, or null when unmounted. */
  export async function exportPng(scale = 2): Promise<Blob | null> {
    if (!inlineSvgEl || !layout) return null;
    return svgToPngBlob(inlineSvgEl, layout.width, layout.height, scale);
  }

  function splitTitleLines(label: string): string[] {
    const words = label.split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    for (const word of words) {
      const last = lines.at(-1);
      if (last && `${last} ${word}`.length <= 22) {
        lines[lines.length - 1] = `${last} ${word}`;
      } else if (lines.length < 2) {
        lines.push(word);
      }
    }
    return lines;
  }

  const titleById = $derived(
    new Map((layout?.nodes ?? []).map((n) => [n.id, n.title])),
  );
  const selectedNode = $derived(
    layout?.nodes.find((n) => n.id === selectedNodeId) ?? null,
  );
  const selectedEdge = $derived(
    layout?.edges.find((e) => e.id === selectedEdgeId) ?? null,
  );
  const connectedNodeIds = $derived.by(() => {
    if (!layout) return new Set<string>();
    if (selectedEdge) return new Set([selectedEdge.from, selectedEdge.to]);
    if (!selectedNodeId) return new Set<string>();
    const ids = new Set([selectedNodeId]);
    for (const e of layout.edges) {
      if (e.from === selectedNodeId) ids.add(e.to);
      if (e.to === selectedNodeId) ids.add(e.from);
    }
    return ids;
  });

  const nodeOpacity = (id: string) =>
    !selectedNodeId && !selectedEdgeId
      ? 1
      : connectedNodeIds.has(id)
        ? 1
        : 0.35;

  function edgeOpacity(edge: AdventureScenarioMapLayoutEdge): number {
    if (!selectedNodeId && !selectedEdgeId) return 0.9;
    if (selectedEdgeId) return edge.id === selectedEdgeId ? 1 : 0.18;
    return edge.from === selectedNodeId || edge.to === selectedNodeId
      ? 1
      : 0.18;
  }

  function edgeStrokeClass(edge: AdventureScenarioMapLayoutEdge): string {
    if (edge.id === selectedEdgeId) return "stroke-theme-primary";
    if (edge.status === "locked") return "stroke-theme-accent";
    if (edge.status === "alternate-open") return "stroke-theme-primary";
    return "stroke-theme-border";
  }

  function edgeDashArray(
    edge: AdventureScenarioMapLayoutEdge,
  ): string | undefined {
    if (edge.status === "locked") return "5 3";
    if (edge.status === "closed-shortcut") return "2 4";
    return undefined;
  }

  function edgePillMeta(edge: AdventureScenarioMapLayoutEdge) {
    const show =
      Boolean(edge.costBadge) ||
      edge.status === "locked" ||
      edge.status === "closed-shortcut";
    if (!show) return null;
    const text =
      edge.costBadge ?? (edge.status === "locked" ? "Locked" : "Closed");
    const locked = edge.status === "locked";
    const width = Math.max(52, text.length * 6.5 + (locked ? 18 : 12));
    return { text, locked, width };
  }

  function edgeStatusLabel(edge: AdventureScenarioMapLayoutEdge): string {
    if (edge.status === "locked") return "Locked";
    if (edge.status === "closed-shortcut") {
      return edge.opensAt ? `Closed until ${edge.opensAt}` : "Closed shortcut";
    }
    if (edge.status === "alternate-open") return "Alternate (open)";
    return "Open";
  }

  function edgeAriaLabel(edge: AdventureScenarioMapLayoutEdge): string {
    const fromTitle = titleById.get(edge.from) ?? edge.from;
    const toTitle = titleById.get(edge.to) ?? edge.to;
    const dir = edge.twoWay ? "to and from" : "to";
    const cost = edge.costLabel ? `, ${edge.costLabel}` : "";
    const gate =
      edge.status === "locked" && edge.gatedBy ? ` by ${edge.gatedBy}` : "";
    return `Route from ${fromTitle} ${dir} ${toTitle}${cost}, ${edgeStatusLabel(edge).toLowerCase()}${gate}`;
  }

  function truncateWordBoundary(value: string, maxLen: number): string {
    const trimmed = value.trim();
    if (trimmed.length <= maxLen) return trimmed;
    const room = trimmed.slice(0, maxLen);
    const wordEnd = room.search(/\s+\S*$/);
    const kept = wordEnd > 0 ? room.slice(0, wordEnd) : room.slice(0, -1);
    return `${kept.replace(/[\s,;:.]+$/, "")}…`;
  }

  function playNodeAriaLabel(node: AdventureScenarioMapLayoutNode): string {
    const status = node.isCurrent
      ? "current location"
      : node.playState === "visited"
        ? "visited"
        : "unexplored";
    const tags = [status];
    if (node.isGmOnly) tags.push("GM-only");
    if (node.gatedBy) tags.push(`gated by ${node.gatedBy}`);
    else if (node.isLocked) tags.push("locked");
    return `${node.title} (${tags.join(", ")})`;
  }

  function designNodeAriaLabel(node: AdventureScenarioMapLayoutNode): string {
    const tags: string[] = [`Act ${node.act}`];
    if (node.isEntry) tags.push("entry");
    if (node.isCrucible) tags.push("climax");
    if (node.detailState === "horizon") tags.push("horizon sketch");
    if (node.gatedBy) tags.push(`gated by ${node.gatedBy}`);
    return `${node.title} (${tags.join(", ")})`;
  }

  function nodeAriaLabel(node: AdventureScenarioMapLayoutNode): string {
    return isPlayMap ? playNodeAriaLabel(node) : designNodeAriaLabel(node);
  }

  function nodeStrokeClass(node: AdventureScenarioMapLayoutNode): string {
    if (isPlayMap) {
      if (selectedNodeId === node.id || node.isCurrent)
        return "stroke-theme-primary";
      return node.isGmOnly ? "stroke-theme-accent" : "stroke-theme-border";
    }
    if (selectedNodeId === node.id || node.isEntry)
      return "stroke-theme-primary";
    return node.isCrucible ? "stroke-theme-accent" : "stroke-theme-border";
  }

  function playNodeSubtitle(node: AdventureScenarioMapLayoutNode): string {
    if (node.isCurrent) {
      return node.isGmOnly ? "Current location · GM-only" : "Current location";
    }
    if (node.isGmOnly) {
      return node.isLocked || node.gatedBy ? "GM-only · Locked" : "GM-only";
    }
    if (node.playState === "visited") return "Visited";
    if (node.gatedBy) {
      return `Locked · ${truncateWordBoundary(node.gatedBy, 18)}`;
    }
    return node.isLocked ? "Unexplored · Locked" : "Unexplored";
  }

  function designNodeSubtitle(node: AdventureScenarioMapLayoutNode): string {
    if (node.detailState === "horizon")
      return `Horizon sketch — Act ${node.act}`;
    if (node.gatedBy)
      return `Locked · ${truncateWordBoundary(node.gatedBy, 22)}`;
    if (node.isEntry) return `Entry · Act ${node.act}`;
    if (node.isCrucible) return `Climax · Act ${node.act}`;
    return `Act ${node.act}`;
  }

  function nodeSubtitle(node: AdventureScenarioMapLayoutNode): string {
    return isPlayMap ? playNodeSubtitle(node) : designNodeSubtitle(node);
  }

  function nodeStrokeWidth(
    node: AdventureScenarioMapLayoutNode,
    selected: boolean,
    hasMarker: boolean,
  ): number {
    if (isPlayMap) {
      if (node.isCurrent) return 2.6;
      return selected ? 2 : 1.2;
    }
    return selected || hasMarker ? 2 : 1.2;
  }

  function isNodeDashed(node: AdventureScenarioMapLayoutNode): boolean {
    if (isPlayMap) {
      return node.playState === "frontier" || Boolean(node.isGmOnly);
    }
    return node.detailState === "horizon";
  }

  function nodeRenderMeta(node: AdventureScenarioMapLayoutNode) {
    const showPin = isPlayMap ? Boolean(node.isCurrent) : node.isEntry;
    const showFlame = !isPlayMap && node.isCrucible;
    const hasMarker = showPin || showFlame;
    const showLock =
      Boolean(node.gatedBy) || (isPlayMap && Boolean(node.isLocked));
    return {
      showPin,
      showFlame,
      hasMarker,
      showLock,
      strokeWidth: nodeStrokeWidth(node, selectedNodeId === node.id, hasMarker),
      dashArray: isNodeDashed(node) ? "5 4" : undefined,
    };
  }

  const BADGE_CLASSES = {
    primary: "border-theme-primary/50 bg-theme-primary/10",
    accent: "border-theme-accent/50 bg-theme-accent/10",
    neutral: "border-theme-border/60",
  } as const;

  function designNodeInspectorBadges(
    node: AdventureScenarioMapLayoutNode,
  ): Array<{ label: string; className: string }> {
    const badges: Array<{ label: string; className: string }> = [
      { label: `Act ${node.act}`, className: BADGE_CLASSES.neutral },
    ];
    if (node.isEntry) {
      badges.push({ label: "Entry", className: BADGE_CLASSES.primary });
    }
    if (node.isCrucible) {
      badges.push({ label: "Climax", className: BADGE_CLASSES.accent });
    }
    if (node.detailState === "horizon") {
      badges.push({
        label: `Horizon sketch — Act ${node.act}`,
        className: BADGE_CLASSES.neutral,
      });
    }
    return badges;
  }

  function playNodeInspectorBadges(
    node: AdventureScenarioMapLayoutNode,
  ): Array<{ label: string; className: string }> {
    const statusBadge = node.isCurrent
      ? { label: "Current", className: BADGE_CLASSES.primary }
      : node.playState === "visited"
        ? { label: "Visited", className: BADGE_CLASSES.neutral }
        : { label: "Unexplored", className: BADGE_CLASSES.neutral };
    const badges: Array<{ label: string; className: string }> = [statusBadge];
    if (node.isGmOnly) {
      badges.push({ label: "GM-only", className: BADGE_CLASSES.accent });
    }
    if (node.isLocked && !node.gatedBy) {
      badges.push({ label: "Locked", className: BADGE_CLASSES.accent });
    }
    return badges;
  }

  function nodeInspectorBadges(
    node: AdventureScenarioMapLayoutNode,
  ): Array<{ label: string; className: string }> {
    return isPlayMap
      ? playNodeInspectorBadges(node)
      : designNodeInspectorBadges(node);
  }

  const toolbarButtons = $derived([
    {
      label: "Zoom out",
      icon: "icon-[lucide--zoom-out]",
      disabled: camera.zoom <= 1,
      onclick: () => zoomBy(1 / ZOOM_STEP),
    },
    {
      label: "Zoom in",
      icon: "icon-[lucide--zoom-in]",
      disabled: camera.zoom >= MAX_ZOOM,
      onclick: () => zoomBy(ZOOM_STEP),
    },
    {
      label: "Show the whole map",
      icon: "icon-[lucide--scan]",
      disabled: !canPan,
      onclick: resetView,
    },
    {
      label: expanded ? "Close the enlarged map" : "Enlarge the map",
      icon: expanded
        ? "icon-[lucide--minimize-2]"
        : "icon-[lucide--maximize-2]",
      disabled: false,
      onclick: toggleExpanded,
    },
  ]);

  const TOOL_BUTTON =
    "flex h-7 w-7 items-center justify-center rounded-md border border-theme-border/50 bg-theme-bg/60 text-theme-text transition-all hover:border-theme-primary hover:text-theme-text disabled:opacity-40";
</script>

{#snippet toolbar()}
  <div class="flex gap-1.5" role="toolbar" aria-label="Map view controls">
    {#each toolbarButtons as btn (btn.label)}
      <button
        type="button"
        class={TOOL_BUTTON}
        onclick={btn.onclick}
        disabled={btn.disabled}
        title={btn.label}
        aria-label={btn.label}
      >
        <span class="{btn.icon} h-3.5 w-3.5" aria-hidden="true"></span>
      </button>
    {/each}
  </div>
{/snippet}

{#snippet legend()}
  <ul
    class="flex flex-wrap items-center gap-x-4 gap-y-1 text-micro text-theme-text"
    aria-label="Map legend"
  >
    {#if isPlayMap}
      <li class="flex items-center gap-1">
        <span
          class="icon-[lucide--map-pin] h-3.5 w-3.5 text-theme-text"
          aria-hidden="true"
        ></span>Current
      </li>
      <li class="flex items-center gap-1">
        <span
          class="icon-[lucide--check] h-3.5 w-3.5 text-theme-text"
          aria-hidden="true"
        ></span>Visited
      </li>
      <li class="flex items-center gap-1">
        <span
          class="icon-[lucide--circle-dashed] h-3.5 w-3.5 text-theme-text"
          aria-hidden="true"
        ></span>Unexplored
      </li>
      <li class="flex items-center gap-1">
        <span
          class="icon-[lucide--lock] h-3.5 w-3.5 text-theme-text"
          aria-hidden="true"
        ></span>Locked
      </li>
      {#if hasGmOnlyNodes}
        <li class="flex items-center gap-1">
          <span
            class="icon-[lucide--eye-off] h-3.5 w-3.5 text-theme-text"
            aria-hidden="true"
          ></span>GM-only
        </li>
      {/if}
    {:else}
      <li class="flex items-center gap-1">
        <span
          class="icon-[lucide--map-pin] h-3.5 w-3.5 text-theme-text"
          aria-hidden="true"
        ></span>Entry
      </li>
      <li class="flex items-center gap-1">
        <span
          class="icon-[lucide--flame] h-3.5 w-3.5 text-theme-text"
          aria-hidden="true"
        ></span>Climax
      </li>
      <li class="flex items-center gap-1">
        <span
          class="icon-[lucide--lock] h-3.5 w-3.5 text-theme-text"
          aria-hidden="true"
        ></span>Locked
      </li>
      <li class="flex items-center gap-1.5">
        <span
          class="inline-block h-0 w-4 border-t border-dashed border-theme-border"
        ></span>Horizon / Shortcut
      </li>
    {/if}
  </ul>
{/snippet}

{#snippet mapEdge(edge: AdventureScenarioMapLayoutEdge)}
  {@const pill = edgePillMeta(edge)}
  <g
    data-edge-id={edge.id}
    data-status={edge.status}
    data-two-way={edge.twoWay ? "true" : "false"}
    role="button"
    tabindex="0"
    aria-pressed={selectedEdgeId === edge.id}
    aria-label={edgeAriaLabel(edge)}
    opacity={edgeOpacity(edge)}
    class="cursor-pointer outline-none"
    onclick={() => toggleEdge(edge.id)}
    onkeydown={(e) => onActivateKey(e, () => toggleEdge(edge.id))}
  >
    <path d={edge.path} fill="none" stroke="transparent" stroke-width="14" />
    <path
      d={edge.path}
      fill="none"
      class={edgeStrokeClass(edge)}
      stroke-width={edge.id === selectedEdgeId ? 2.6 : 1.75}
      stroke-dasharray={edgeDashArray(edge)}
      marker-start={edge.twoWay ? "url(#adv-map-arrow)" : undefined}
      marker-end="url(#adv-map-arrow)"
    />
    {#if pill}
      <g transform="translate({edge.labelX}, {edge.labelY})">
        <rect
          x={-pill.width / 2}
          y="-10"
          width={pill.width}
          height="20"
          rx="6"
          class="fill-theme-bg {pill.locked
            ? 'stroke-theme-accent'
            : 'stroke-theme-border'}"
          stroke-width="1"
        />
        {#if pill.locked}
          <path
            d="M -20 -1 v -2 a 2.5 2.5 0 0 1 5 0 v 2 m -6 0 h 7 v 5 h -7 z"
            fill="none"
            class="stroke-theme-accent"
            stroke-width="1.2"
          />
        {/if}
        <text
          x={pill.locked ? 5 : 0}
          y="3.5"
          text-anchor="middle"
          class="fill-theme-text font-mono"
          font-size="9"
        >
          {pill.text}
        </text>
      </g>
    {/if}
  </g>
{/snippet}

{#snippet mapNode(node: AdventureScenarioMapLayoutNode)}
  {@const lines = splitTitleLines(node.title)}
  {@const meta = nodeRenderMeta(node)}
  <g
    data-node-id={node.id}
    data-act={isPlayMap ? undefined : node.act}
    data-detail-state={isPlayMap ? undefined : node.detailState}
    role="button"
    tabindex="0"
    aria-pressed={selectedNodeId === node.id}
    aria-label={nodeAriaLabel(node)}
    opacity={nodeOpacity(node.id)}
    class="cursor-pointer outline-none"
    onclick={() => toggleNode(node.id)}
    onkeydown={(e) => onActivateKey(e, () => toggleNode(node.id))}
  >
    <rect
      x={node.x}
      y={node.y}
      width={node.width}
      height={node.height}
      rx="10"
      class="fill-theme-surface {nodeStrokeClass(node)}"
      stroke-width={meta.strokeWidth}
      stroke-dasharray={meta.dashArray}
    />
    {#if meta.showPin}
      <path
        d="M {node.x + 14} {node.y +
          18} a 3.5 3.5 0 1 1 7 0 c 0 2.8 -3.5 6.2 -3.5 6.2 s -3.5 -3.4 -3.5 -6.2 z"
        fill="none"
        class="stroke-theme-primary"
        stroke-width="1.4"
      />
    {:else if meta.showFlame}
      <path
        d="M {node.x + 17.5} {node.y +
          12} c 2.2 2.5 3.5 4.4 3.5 6.5 a 3.5 3.5 0 1 1 -7 0 c 0 -1.8 1.2 -3.6 3.5 -6.5 z"
        fill="none"
        class="stroke-theme-accent"
        stroke-width="1.4"
      />
    {/if}
    {#if meta.showLock}
      <path
        d="M {node.x + node.width - 19} {node.y +
          17} v -2.5 a 2.5 2.5 0 0 1 5 0 v 2.5 m -6.5 0 h 8 v 6 h -8 z"
        fill="none"
        class="stroke-theme-accent"
        stroke-width="1.3"
      />
    {/if}
    {#each lines as line, row (row)}
      <text
        x={node.x + (meta.hasMarker ? 28 : 12)}
        y={node.y + (lines.length === 1 ? 26 : 21 + row * 14)}
        class="fill-theme-text font-header font-semibold"
        font-size="11"
      >
        {line}
      </text>
    {/each}
    <text
      x={node.x + 12}
      y={node.y + node.height - 12}
      class="fill-theme-text font-body"
      font-size="9.5"
    >
      {nodeSubtitle(node)}
    </text>
  </g>
{/snippet}

{#snippet mapCanvas(
  fill: boolean,
  onRef: ((el: SVGSVGElement | undefined) => void) | undefined,
)}
  {#if layout}
    <div
      class="rounded-xl border border-theme-border/40 bg-theme-bg p-2 {fill
        ? 'min-h-0 flex-1'
        : ''} {canPan ? 'cursor-grab touch-none active:cursor-grabbing' : ''}"
      role="presentation"
      data-testid="adventure-scenario-map-canvas"
      {...panHandlers}
      use:wheelZoom
    >
      <svg
        use:svgRef={onRef}
        viewBox={viewBoxOf(camera, size)}
        preserveAspectRatio="xMidYMid meet"
        class="block w-full select-none {fill ? 'h-full' : 'h-auto'}"
        role="img"
        aria-label="Scenario location and route map{title
          ? ` for ${title}`
          : ''}"
      >
        <defs>
          <marker
            id="adv-map-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" class="fill-theme-primary" />
          </marker>
        </defs>

        {#each layout.columns as col (col.key)}
          <g data-column-label={col.label}>
            <rect
              x={col.x}
              y="12"
              width={col.width}
              height="24"
              rx="6"
              class="fill-theme-surface stroke-theme-border/50"
              stroke-width="1"
            />
            <text
              x={col.x + col.width / 2}
              y="28"
              text-anchor="middle"
              class="fill-theme-text font-header font-bold"
              font-size="10.5"
            >
              {col.label}
            </text>
          </g>
        {/each}

        {#each layout.edges as edge (edge.id)}
          {@render mapEdge(edge)}
        {/each}

        {#each layout.nodes as node (node.id)}
          {@render mapNode(node)}
        {/each}
      </svg>
    </div>
  {/if}
{/snippet}

{#snippet nodeInspector(node: AdventureScenarioMapLayoutNode)}
  <div
    class="mt-3 rounded-xl border border-theme-border/50 bg-theme-bg/70 p-3 text-xs text-theme-text"
    aria-label="Selected location details"
    data-testid="adventure-map-inspector"
  >
    <div class="flex flex-wrap items-center gap-2 font-header font-bold">
      <span>{node.title}</span>
      {#each nodeInspectorBadges(node) as badge (badge.label)}
        <span
          class="rounded-full border px-2 py-0.5 text-nano text-theme-text {badge.className}"
        >
          {badge.label}
        </span>
      {/each}
    </div>
    {#if node.gatedBy}
      <p class="mt-1 text-theme-text">Gated by: {node.gatedBy}</p>
    {/if}
    {#if node.connectsTo.length > 0}
      <p class="mt-1 text-theme-text">
        Connects to: {node.connectsTo.join(", ")}
      </p>
    {/if}
  </div>
{/snippet}

{#snippet edgeInspector(edge: AdventureScenarioMapLayoutEdge)}
  <div
    class="mt-3 rounded-xl border border-theme-border/50 bg-theme-bg/70 p-3 text-xs text-theme-text"
    aria-label="Selected route details"
    data-testid="adventure-map-inspector"
  >
    <p class="font-header font-bold">
      {titleById.get(edge.from) ?? edge.from}
      {edge.twoWay ? "↔" : "→"}
      {titleById.get(edge.to) ?? edge.to}
    </p>
    <p class="mt-1 text-theme-text">
      Status: {edgeStatusLabel(edge)}
      {#if edge.costLabel}
        · Travel cost: {edge.costLabel}
      {/if}
    </p>
    {#if edge.gatedBy}
      <p class="mt-1 text-theme-text">Gated by: {edge.gatedBy}</p>
    {/if}
    {#if edge.pastLockCostLabel}
      <p class="mt-1 text-theme-text">
        Alternate route cost: {edge.pastLockCostLabel}
      </p>
    {/if}
  </div>
{/snippet}

{#if projection && layout}
  <section
    class="{compact
      ? 'mb-0 rounded-xl p-2.5'
      : 'mb-6 rounded-2xl p-4'} w-full border border-theme-border/50 bg-theme-surface/40"
    aria-label="Adventure scenario map"
    data-testid="adventure-scenario-map"
  >
    <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
      <div class="flex flex-wrap items-center gap-2">
        <h3
          class="font-header text-xs font-bold uppercase tracking-wider text-theme-text"
        >
          Scenario Map
        </h3>
        {#if projection.shapeLabel}
          <span
            class="rounded-full border border-theme-border/60 bg-theme-bg/60 px-2 py-0.5 text-nano font-mono text-theme-text"
          >
            {projection.shapeLabel}
          </span>
        {/if}
      </div>
      {@render legend()}
      {@render toolbar()}
    </div>
    {#if expanded}
      <p class="py-8 text-center text-micro text-theme-text">
        The map is open in the enlarged view.
      </p>
    {:else}
      {@render mapCanvas(false, (el) => (inlineSvgEl = el))}
    {/if}
    {#if selectedNode}
      {@render nodeInspector(selectedNode)}
    {:else if selectedEdge}
      {@render edgeInspector(selectedEdge)}
    {/if}
  </section>
{/if}

{#if projection && layout && expanded}
  <div
    class="fixed inset-0 z-50 flex bg-black/80 p-4"
    role="dialog"
    aria-modal="true"
    aria-label="Scenario map, enlarged"
    tabindex="-1"
    use:focusTrap
    onkeydown={(e) => {
      if (e.key === "Escape") toggleExpanded();
    }}
  >
    <div
      class="mx-auto flex h-full w-full max-w-7xl flex-col gap-2 rounded-2xl border border-theme-border/50 bg-theme-surface p-4"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3
          class="font-header text-xs font-bold uppercase tracking-wider text-theme-text"
        >
          Scenario Map
        </h3>
        {@render legend()}
        {@render toolbar()}
      </div>
      <p class="text-micro text-theme-text">
        Scroll or use the buttons to zoom; drag to pan when zoomed in. Press
        Escape to close.
      </p>
      {@render mapCanvas(true, undefined)}
    </div>
  </div>
{/if}
