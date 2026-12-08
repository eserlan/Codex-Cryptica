<script lang="ts">
  import { page } from "$app/state";
  import {
    isToolActive,
    isViewActive,
    navItems,
    splitByGroup,
    type NavItem,
  } from "./nav-items";
  import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
  import { vault } from "#lib/stores/vault.svelte.js";

  // The shared navigation list decides what belongs to World and in what order
  // (#5455, #5457): the views first, then the panels that open over them.
  const { views, tools } = $derived(
    splitByGroup(navItems().filter((i) => i.activity === "world")),
  );

  // Only on World's own views. Elsewhere there is nothing to switch between.
  const onWorldView = $derived(views.some((v) => isViewActive(v, page.url)));

  // The Oracle entry stays when AI is off, so its name has to say why chat is
  // unavailable. Guests are not affected by this device's AI setting.
  const toolLabel = (item: NavItem) =>
    item.id === "oracle" && discoveryPolicyStore.aiDisabled && !vault.isGuest
      ? `${item.label} (AI off, chat unavailable)`
      : item.label;

  // Icons only, by the owner's decision (#5457): visible text labels pushed
  // half the row off a 360px screen, so the current view could be out of sight.
  // Each segment keeps its accessible name and title. Do not add labels back.

  // The current segment is drawn in full-strength ink with a muted border: the
  // chrome accent alone is under 3:1 on the light chrome.
  const segmentClass = (active: boolean) =>
    `flex h-11 w-11 shrink-0 items-center justify-center rounded-md border transition-colors ${
      active
        ? "bg-chrome-accent/15 text-chrome-text border-chrome-muted"
        : "border-transparent text-chrome-muted hover:text-chrome-text hover:bg-chrome-muted/10"
    }`;
</script>

{#if onWorldView}
  <nav
    class="md:hidden flex shrink-0 items-center justify-center border-b border-chrome-border bg-chrome-surface px-4"
    aria-label="World views"
    data-testid="world-switcher"
  >
    {#each views as view (view.id)}
      {@const active = isViewActive(view, page.url)}
      <a
        href={view.href}
        class={segmentClass(active)}
        aria-label={view.label}
        aria-current={active ? "page" : undefined}
        title={view.title ?? view.label}
        data-testid={`world-switcher-${view.id}`}
      >
        <span class="{view.icon} h-5 w-5" aria-hidden="true"></span>
      </a>
    {/each}

    <div
      class="mx-1 h-6 w-px shrink-0 bg-chrome-border"
      aria-hidden="true"
    ></div>

    {#each tools as tool (tool.id)}
      {@const active = isToolActive(tool)}
      <button
        type="button"
        onclick={tool.action}
        class={segmentClass(active)}
        aria-label={toolLabel(tool)}
        aria-pressed={active}
        title={toolLabel(tool)}
        data-testid={`world-switcher-${tool.id}`}
      >
        <span class="{tool.icon} h-5 w-5" aria-hidden="true"></span>
      </button>
    {/each}
  </nav>
{/if}
