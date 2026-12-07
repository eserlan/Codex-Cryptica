<script lang="ts">
  import { quickNoteStore } from "#lib/stores/quicknote.svelte.js";
  import SessionJournalIndicator from "./SessionJournalIndicator.svelte";
  import { page } from "$app/state";
  import {
    isToolActive,
    isViewActive,
    navItems,
    type NavItem,
  } from "./nav-items";
  import { guidedCoreItems, railGroups, type RailGroup } from "./rail-groups";
  import { isHelpAssistantEnabled } from "#lib/config/help-assistant.js";
  import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
  import { guidedModeStore } from "#lib/stores/ui/guided-mode.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { helpUIState } from "#lib/stores/help-assistant/help-ui-state.svelte.js";
  import { toggleCifLazy } from "#lib/stores/help-assistant/help-lazy-actions.js";
  import HelpAskButton from "#lib/components/help-assistant/HelpAskButton.svelte";

  const cifEnabled = $derived(isHelpAssistantEnabled());
  const cifOff = $derived(discoveryPolicyStore.aiDisabled);
  const isGuided = $derived(guidedModeStore.isGuidedMode);

  const allItems = $derived(navItems());
  const coreItems = $derived(guidedCoreItems(allItems));

  // Utilities sits at the foot of the rail and also holds Cif, so it is drawn
  // apart from the others. A group with nothing in it is left out.
  const groups = $derived(railGroups(allItems));
  const mainGroups = $derived(
    groups.filter((g) => g.activity !== "utility" && g.items.length > 0),
  );
  const utilities = $derived(
    groups.filter(
      (g) => g.activity === "utility" && (g.items.length > 0 || cifEnabled),
    ),
  );

  // Buttons shrink on short windows so the whole rail stays on screen (#5460).
  const shellClass =
    "flex shrink-0 w-10 h-10 [@media(max-height:799px)]:w-9 [@media(max-height:799px)]:h-9 items-center justify-center rounded-md transition-all duration-200 group relative border";

  const guidedShellClass =
    "flex shrink-0 w-full flex-col items-center justify-center gap-1 py-2 px-1 rounded-md transition-all duration-200 group relative border";

  const stateClass = (active: boolean) =>
    active
      ? "bg-chrome-accent/10 text-chrome-accent border-chrome-accent/30 shadow-sm"
      : "border-transparent text-chrome-muted hover:text-chrome-text hover:bg-chrome-muted/10";

  const groupClass =
    "flex shrink-0 flex-col items-center gap-0.5 [@media(max-height:799px)]:gap-0 [@media(min-height:900px)]:gap-2";
</script>

{#snippet divider()}
  <div class="w-8 h-px bg-chrome-muted my-1 shrink-0" aria-hidden="true"></div>
{/snippet}

{#snippet icon(item: NavItem)}
  <span
    class="{item.icon} w-5 h-5 transition-transform duration-200 group-hover:scale-110"
    aria-hidden="true"
  ></span>
{/snippet}

{#snippet marker()}
  <div
    class="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-6 bg-chrome-accent rounded-r-full"
  ></div>
{/snippet}

{#snippet entryContent(item: NavItem, showLabel: boolean)}
  {@render icon(item)}
  {#if showLabel}
    <span class="text-xs font-medium leading-tight truncate max-w-full">
      {item.label}
    </span>
  {/if}
{/snippet}

{#snippet entry(item: NavItem, showLabel = false)}
  {@const itemShellClass = showLabel ? guidedShellClass : shellClass}
  {#if item.group === "view"}
    {@const active = isViewActive(item, page.url)}
    <a
      href={item.href}
      class="{itemShellClass} {stateClass(active)}"
      aria-label={item.label}
      aria-current={active ? "page" : undefined}
      title={item.title ?? item.label}
      data-testid={`activity-bar-${item.id}`}
    >
      {@render entryContent(item, showLabel)}
      {#if active}{@render marker()}{/if}
    </a>
  {:else}
    {@const active = isToolActive(item)}
    <button
      type="button"
      onclick={item.action}
      class="{itemShellClass} {stateClass(active)}"
      aria-label={item.label}
      aria-pressed={active}
      title={item.title ?? item.label}
      data-testid={`activity-bar-${item.id}`}
    >
      {@render entryContent(item, showLabel)}

      {#if item.id === "quicknote" && quickNoteStore.count > 0}
        <span
          class="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-nano font-bold text-chrome-bg bg-chrome-accent shadow-md"
        >
          {quickNoteStore.count}
        </span>
      {/if}

      <SessionJournalIndicator
        toolId={item.id}
        class="absolute -top-0.5 -right-0.5 bg-chrome-accent shadow-md"
      />

      {#if active}{@render marker()}{/if}
    </button>
  {/if}
{/snippet}

{#snippet railGroup(group: RailGroup)}
  <div
    class={groupClass}
    role="group"
    aria-label={group.label}
    data-testid={`rail-group-${group.activity}`}
  >
    {#each group.items as item (item.id)}
      {@render entry(item)}
    {/each}

    {#if group.activity === "utility" && cifEnabled}
      {#if cifOff}
        <HelpAskButton
          unavailable
          open={modalUIStore.showUtilities}
          onToggle={() => modalUIStore.openUtilities()}
        />
      {:else}
        <HelpAskButton
          open={helpUIState.isOpen || helpUIState.popoutConnected}
          onToggle={() => void toggleCifLazy()}
        />
      {/if}
    {/if}
  </div>
{/snippet}

<!-- The desktop rail. Phones have `PhoneActivityBar` instead (#5458). -->
<nav
  class="bg-chrome-surface border-chrome-border hidden md:flex min-h-0 shrink-0 z-[80]
    flex-col items-center justify-start py-2 [@media(max-height:799px)]:py-1 h-full overflow-y-auto border-r
    {isGuided ? 'w-20 px-1.5' : 'w-14'}"
  aria-label="Activity Bar"
  data-testid="activity-bar"
  data-guided={isGuided ? "true" : "false"}
>
  {#if isGuided}
    <div
      class="flex shrink-0 w-full flex-col items-stretch gap-1"
      role="group"
      aria-label="Core Tools"
      data-testid="rail-group-guided-core"
    >
      {#each coreItems as item (item.id)}
        {@render entry(item, true)}
      {/each}
    </div>

    <div class="mt-auto flex shrink-0 w-full flex-col items-center">
      {@render divider()}
      <button
        type="button"
        onclick={() => guidedModeStore.setGuidedMode(false)}
        class="{guidedShellClass} {stateClass(false)}"
        aria-label="Full Toolbox — show all tools"
        title="Full Toolbox — show all workspace tools"
        data-testid="activity-bar-more"
      >
        <span
          class="icon-[lucide--layout-grid] w-5 h-5 transition-transform duration-200 group-hover:scale-110"
          aria-hidden="true"
        ></span>
        <span class="text-xs font-medium leading-tight">More</span>
      </button>
    </div>
  {:else}
    {#each mainGroups as group, index (group.activity)}
      {#if index > 0}{@render divider()}{/if}
      {@render railGroup(group)}
    {/each}

    {#each utilities as group (group.activity)}
      <div class="mt-auto flex shrink-0 flex-col items-center">
        {@render divider()}
        {@render railGroup(group)}
      </div>
    {/each}
  {/if}
</nav>
