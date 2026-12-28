<script lang="ts">
  import GraphLab from "#lib/components/graph-lab/GraphLab.svelte";
  import PhoneTopBar from "#lib/components/layout/PhoneTopBar.svelte";
  import Button from "#lib/components/ui/Button.svelte";
  import AppWorkspace from "../AppWorkspace.svelte";
  import {
    PageComponents,
    defaultDependencies,
  } from "../page-components.svelte.js";

  /** The main graph as on the home page, drawn with Three.js. */
  const components = new PageComponents({
    ...defaultDependencies,
    GraphView: () =>
      import("#lib/components/graph-three/ThreeGraphView.svelte"),
  });
  let experimenting = $state(false);

  $effect(() => {
    if (components.needsLoading) components.loadHeavyComponents();
  });
</script>

<svelte:head>
  <title>Graph Lab | Codex Cryptica</title>
</svelte:head>

<div class="flex h-full flex-col overflow-hidden bg-theme-bg">
  <PhoneTopBar>
    <div
      class="flex items-center justify-between gap-4 border-b border-theme-border bg-theme-surface px-4 py-2"
    >
      <h2 class="font-header text-lg font-bold text-theme-text">Graph lab</h2>
      <Button
        size="sm"
        aria-pressed={experimenting}
        onclick={() => (experimenting = !experimenting)}
      >
        <span class="icon-[lucide--flask-conical] h-4 w-4" aria-hidden="true"
        ></span>
        Experiment
      </Button>
    </div>
  </PhoneTopBar>
  <div class="relative flex min-h-0 flex-1 overflow-hidden">
    {#if experimenting}
      <div class="min-w-0 flex-1"><GraphLab /></div>
    {:else}
      <AppWorkspace
        {components}
        isGuestMode={false}
        isShowingAppSurface
        isPickerOpen={false}
        showWorldPage={false}
      />
    {/if}
  </div>
</div>
