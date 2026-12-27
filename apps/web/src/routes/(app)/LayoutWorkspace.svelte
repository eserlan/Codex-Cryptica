<script lang="ts">
  import WorldSwitcher from "#lib/components/layout/WorldSwitcher.svelte";
  import EntityExplorerWorkspace from "#lib/components/layout/EntityExplorerWorkspace.svelte";
  import PhoneTopBar from "#lib/components/layout/PhoneTopBar.svelte";
  import { usePhoneChrome } from "#lib/stores/ui/phone-chrome.svelte.js";
  import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
  import type { Snippet } from "svelte";
  let {
    phone,
    isEntityExplorerWorkspace,
    routeContentEl = $bindable<HTMLElement>(),
    children,
  }: {
    phone: boolean;
    isEntityExplorerWorkspace: boolean;
    routeContentEl?: HTMLElement;
    children: Snippet;
  } = $props();

  const phoneChrome = usePhoneChrome();
</script>

<main
  class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
  {@attach phoneChrome?.watch}
>
  {#if phone}
    <PhoneTopBar>
      <WorldSwitcher />
    </PhoneTopBar>
  {/if}
  <div
    bind:this={routeContentEl}
    class="min-h-0 min-w-0 flex-1 flex flex-col h-full overflow-auto outline-none"
    tabindex="-1"
    inert={(isEntityExplorerWorkspace && !!layoutUIStore.focusedEntityId) ||
      undefined}
    aria-hidden={(isEntityExplorerWorkspace &&
      !!layoutUIStore.focusedEntityId) ||
      undefined}
    data-testid="layout-route-content"
  >
    {@render children()}
  </div>

  {#if isEntityExplorerWorkspace && layoutUIStore.focusedEntityId}
    <div
      class="absolute inset-0 z-[60] min-h-0 min-w-0 overflow-hidden bg-theme-bg"
      data-testid="entity-explorer-workspace-overlay"
    >
      <EntityExplorerWorkspace entityId={layoutUIStore.focusedEntityId} />
    </div>
  {/if}
</main>
