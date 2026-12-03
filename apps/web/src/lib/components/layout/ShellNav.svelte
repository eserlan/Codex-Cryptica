<script lang="ts">
  import ActivityBar from "./ActivityBar.svelte";
  import PhoneActivityBar from "./PhoneActivityBar.svelte";
  import SidebarPanelHost from "./SidebarPanelHost.svelte";
  import type { shellNav } from "./shell-nav";

  let { nav }: { nav: ReturnType<typeof shellNav> } = $props();
</script>

<!-- First in a reversed column, so it sits at the bottom of a phone. -->
{#if nav.phone}
  <PhoneActivityBar />
{/if}
{#if nav.rail}
  <ActivityBar />
{/if}
{#if nav.panels}
  <SidebarPanelHost />
{/if}
