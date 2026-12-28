<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { isEntityVisible } from "schema";
  import { sampleGraph } from "graph-lab-engine";
  import ContextMenu from "#lib/components/graph/ContextMenu.svelte";
  import GraphTooltip from "#lib/components/graph/GraphTooltip.svelte";
  import { createHoverContentLoader } from "#lib/components/graph/hover-content-loader.js";
  import PhoneTopBar from "#lib/components/layout/PhoneTopBar.svelte";
  import Button from "#lib/components/ui/Button.svelte";
  import EmptyState from "#lib/components/ui/EmptyState.svelte";
  import { categories } from "#lib/stores/categories.svelte.js";
  import { themeStore } from "#lib/stores/theme.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import {
    ENGINES,
    GraphLabSession,
    RENDERERS,
  } from "./graph-lab-session.svelte";
  import { createLabDependencies } from "./lab-dependencies";
  import { LabMenuHost } from "./lab-menu-host";
  import { LabPointer } from "./lab-pointer";
  import LabResults from "./LabResults.svelte";
  import { vaultToLabGraph } from "./vault-graph";

  const PAN_STEP = 60;

  let source = $state<"vault" | "500" | "1600" | "10000">("vault");
  /** Shows the settings and measurements that only matter for comparing. */
  let showExperiment = $state(false);
  let stage: HTMLDivElement;
  let host: HTMLDivElement;
  let hoverPosition = $state<{ x: number; y: number } | null>(null);

  const session = new GraphLabSession(
    createLabDependencies({
      host: () => host,
      theme: () => themeStore.activeTheme,
      categories: () => categories.list,
      artworkMode: () =>
        vaultRegistry.activeVaultRecord?.artworkMode ?? "silhouettes-only",
      vault,
    }),
  );
  const menu = new LabMenuHost(() => [...session.selected]);
  const hoverContent = createHoverContentLoader((id) =>
    vault.loadEntityContent(id),
  );

  const pointer = new LabPointer(session, {
    locate(event) {
      const box = stage.getBoundingClientRect();
      return { x: event.clientX - box.left, y: event.clientY - box.top };
    },
    openEntity(id) {
      if (vault.entities[id]) modalUIStore.openZenMode(id);
    },
    openMenu(at) {
      // The made-up samples are not in the vault, so there is nothing to edit.
      if (source !== "vault") return;
      const node = session.nodeAt(at);
      if (node) return menu.openNode(node, at);
      const edge = session.edgeAt(at);
      if (edge) return menu.openEdge(edge, at);
      menu.openBackground(at);
    },
    pressed: () => menu.press(),
    hovered(id, event) {
      hoverPosition =
        id && event ? { x: event.clientX, y: event.clientY } : null;
      hoverContent.schedule(id && vault.entities[id] ? id : null);
    },
  });

  const vaultReady = $derived(
    vault.isInitialized && vault.status !== "loading",
  );
  const hoveredEntity = $derived(
    session.hoveredId ? (vault.entities[session.hoveredId] ?? null) : null,
  );
  const isEmpty = $derived(
    source === "vault" && vaultReady && session.graph.nodes.length === 0,
  );
  const summary = $derived(
    `${session.graph.nodes.length.toLocaleString()} entities, ${session.graph.links.length.toLocaleString()} connections`,
  );

  // Redraw when the data, theme or categories change.
  $effect(() => {
    if (source === "vault" && !vaultReady) return;
    void vault.graphStructureVersion;
    const types = categories.list.map(({ id }) => id);
    void themeStore.activeTheme;
    void vaultRegistry.activeVaultRecord?.artworkMode;
    const graph =
      source === "vault"
        ? vaultToLabGraph(
            vault.graphEntities ?? vault.allEntities,
            (entity) =>
              sessionModeStore.isGuestMode ||
              isEntityVisible(entity, {
                sharedMode: sessionModeStore.sharedMode,
                defaultVisibility: vault.defaultVisibility,
              }),
          )
        : sampleGraph(Number(source), types);
    untrack(() => void session.show(graph));
  });

  onMount(() => {
    const canvas = host;
    const observer = new ResizeObserver(([{ contentRect }]) =>
      session.resize(contentRect),
    );
    observer.observe(stage);
    // Svelte's own wheel listeners are passive and could not stop scrolling.
    canvas.addEventListener("wheel", pointer.wheel, { passive: false });
    return () => {
      observer.disconnect();
      canvas.removeEventListener("wheel", pointer.wheel);
      hoverContent.cancel();
      pointer.destroy();
      session.destroy();
    };
  });

  function onKeydown(event: KeyboardEvent) {
    // Keys pressed inside the menu belong to the menu.
    if (event.target !== stage) return;
    const middle = { x: stage.clientWidth / 2, y: stage.clientHeight / 2 };
    const actions: Record<string, () => void> = {
      ArrowLeft: () => session.pan(PAN_STEP, 0),
      ArrowRight: () => session.pan(-PAN_STEP, 0),
      ArrowUp: () => session.pan(0, PAN_STEP),
      ArrowDown: () => session.pan(0, -PAN_STEP),
      "+": () => session.zoom(middle, 1.25),
      "=": () => session.zoom(middle, 1.25),
      "-": () => session.zoom(middle, 0.8),
      "0": () => session.fit(),
      Escape: () => session.select(null),
    };
    const action = actions[event.key];
    if (!action || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    action();
  }

  const selectClass =
    "min-h-11 md:min-h-8 rounded-md border border-theme-primary bg-theme-surface px-2 text-xs text-theme-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-primary disabled:opacity-50";
</script>

<div class="flex h-full flex-col overflow-hidden bg-theme-bg">
  <PhoneTopBar>
    <div
      class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-theme-border bg-theme-surface px-4 py-2"
    >
      <h2 class="font-header text-lg font-bold text-theme-text">Graph lab</h2>
      <div class="ml-auto flex items-center gap-2">
        <Button
          size="sm"
          disabled={session.measuring}
          onclick={() => session.fit()}
        >
          Fit to screen
        </Button>
        <Button
          size="sm"
          aria-expanded={showExperiment}
          aria-controls="graph-lab-experiment"
          onclick={() => (showExperiment = !showExperiment)}
        >
          <span class="icon-[lucide--flask-conical] h-4 w-4" aria-hidden="true"
          ></span>
          Experiment
        </Button>
      </div>
      <div
        id="graph-lab-experiment"
        class="w-full flex-wrap items-center gap-x-4 gap-y-2 {showExperiment
          ? 'flex'
          : 'hidden'}"
      >
        <label class="flex items-center gap-2 text-xs text-theme-text">
          Show
          <select
            class={selectClass}
            bind:value={source}
            disabled={session.measuring}
          >
            <option value="vault">My vault</option>
            <option value="500">Sample: 500</option>
            <option value="1600">Sample: 1,600 entities</option>
            <option value="10000">Sample: 10,000 entities</option>
          </select>
        </label>
        <label class="flex items-center gap-2 text-xs text-theme-text">
          Drawing
          <select
            class={selectClass}
            disabled={session.measuring}
            bind:value={
              () => session.renderer,
              (renderer) => void session.use({ renderer })
            }
          >
            {#each Object.entries(RENDERERS) as [value, label] (value)}
              <option {value}>{label}</option>
            {/each}
          </select>
        </label>
        <label class="flex items-center gap-2 text-xs text-theme-text">
          Layout
          <select
            class={selectClass}
            disabled={session.measuring}
            bind:value={
              () => session.engine, (engine) => void session.use({ engine })
            }
          >
            {#each Object.entries(ENGINES) as [value, label] (value)}
              <option {value}>{label}</option>
            {/each}
          </select>
        </label>
        <div class="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            disabled={session.measuring}
            onclick={() => session.toggleRunning()}
          >
            {session.running ? "Pause layout" : "Resume layout"}
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={session.loading || session.graph.nodes.length === 0}
            loading={session.measuring}
            onclick={() => session.measure()}
          >
            {session.measuring ? "Measuring…" : "Measure speed"}
          </Button>
        </div>
      </div>
    </div>
  </PhoneTopBar>

  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div
    bind:this={stage}
    class="relative flex-1 touch-none select-none overflow-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-theme-primary"
    role="application"
    tabindex="0"
    aria-label="Graph lab: {summary}. Use the arrow keys to move, plus and minus to zoom, and 0 to fit."
    data-testid="graph-lab-stage"
    onkeydown={onKeydown}
  >
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      bind:this={host}
      class="absolute inset-0 {session.hoveredId
        ? 'cursor-pointer'
        : 'cursor-grab'}"
      data-testid="graph-lab-canvas"
      onpointerdown={pointer.down}
      onpointermove={pointer.move}
      onpointerup={pointer.up}
      onpointercancel={pointer.cancel}
      onpointerleave={pointer.leave}
      oncontextmenu={pointer.contextMenu}
    ></div>

    {#if session.error}
      <div class="absolute inset-0 flex items-center justify-center">
        <p
          role="alert"
          class="max-w-sm rounded-md border border-theme-border bg-theme-surface p-4 text-sm text-theme-text"
        >
          {session.error}
        </p>
      </div>
    {:else if session.loading}
      <div
        class="pointer-events-none absolute inset-0 flex items-center justify-center"
      >
        <p role="status" class="text-sm text-theme-text">Loading the graph…</p>
      </div>
    {:else if isEmpty}
      <div class="absolute inset-0 flex items-center justify-center">
        <EmptyState
          icon="icon-[lucide--waypoints]"
          headline="No entities yet"
          body="Create an entity in this vault, or look at a made-up sample."
          cta="Show a sample"
          onCta={() => (source = "1600")}
        />
      </div>
    {/if}

    {#if showExperiment}
      <LabResults
        {summary}
        stats={session.stats}
        measurements={session.measurements}
      />
    {/if}

    <GraphTooltip {hoveredEntity} {hoverPosition} />
    <ContextMenu cy={menu.core} mainGraph={false} />
  </div>
</div>
