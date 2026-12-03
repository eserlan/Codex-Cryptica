<script lang="ts">
  import { quickNoteStore } from "#lib/stores/quicknote.svelte.js";
  import SessionJournalIndicator from "./SessionJournalIndicator.svelte";
  import { page } from "$app/state";
  import { isToolActive, isViewActive, navItems } from "./nav-items";
  import { isHelpAssistantAvailable } from "#lib/services/help-assistant/help-availability.js";
  import {
    cifPopout,
    helpAssistant,
    toggleCif,
  } from "#lib/stores/help-assistant/help-runtime.js";
  import HelpAskButton from "#lib/components/help-assistant/HelpAskButton.svelte";

  // fallow-ignore-next-line code-duplication
  const items = $derived(navItems());
  const views = $derived(items.filter((i) => i.group === "view"));
  const tools = $derived(items.filter((i) => i.group === "tool"));
  const helpAvailable = $derived(isHelpAssistantAvailable());

  /** The desktop rail. Phones have `PhoneActivityBar` instead (#5458). */
  const shellClass =
    "flex shrink-0 w-10 h-10 items-center justify-center rounded-md transition-all duration-200 group relative border";

  const stateClass = (active: boolean) =>
    active
      ? "bg-chrome-accent/10 text-chrome-accent border-chrome-accent/30 shadow-sm"
      : "border-transparent text-chrome-muted hover:text-chrome-text hover:bg-chrome-muted/10";
</script>

<nav
  class="bg-chrome-surface border-chrome-border hidden md:flex shrink-0 z-[80]
    flex-col items-center justify-start py-4 gap-4 w-14 h-full border-r"
  aria-label="Activity Bar"
  data-testid="activity-bar"
>
  <!-- Main Views -->
  {#each views as view}
    {@const active = isViewActive(view, page.url)}
    <a
      href={view.href}
      class="{shellClass} {stateClass(active)}"
      aria-label={view.label}
      title={view.title ?? view.label}
      data-testid={`activity-bar-${view.id}`}
    >
      <span
        class="{view.icon} w-5 h-5 transition-transform duration-200 group-hover:scale-110"
        aria-hidden="true"
      ></span>

      {#if active}
        <div
          class="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-6 bg-chrome-accent rounded-r-full"
        ></div>
      {/if}
    </a>
  {/each}

  <!-- Separator -->
  <div class="w-8 h-px bg-chrome-border my-2 opacity-50 shrink-0"></div>

  <!-- Sidecar Tools -->
  {#each tools as tool}
    {@const active = isToolActive(tool)}
    <button
      type="button"
      onclick={tool.action}
      class="{shellClass} {stateClass(active)}"
      aria-label={tool.label}
      title={tool.title ?? tool.label}
      data-testid={`activity-bar-${tool.id}`}
    >
      <span
        class="{tool.icon} w-5 h-5 transition-transform duration-200 group-hover:scale-110"
        aria-hidden="true"
      ></span>

      {#if tool.id === "quicknote" && quickNoteStore.count > 0}
        <span
          class="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-nano font-bold text-chrome-bg bg-chrome-accent shadow-md"
        >
          {quickNoteStore.count}
        </span>
      {/if}

      <SessionJournalIndicator
        toolId={tool.id}
        class="absolute -top-0.5 -right-0.5 bg-chrome-accent shadow-md"
      />

      {#if active}
        <div
          class="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-6 bg-chrome-accent rounded-r-full"
        ></div>
      {/if}
    </button>
  {/each}

  <!-- Bottom Actions: Help & Guidance. -->
  {#if helpAvailable}
    <div
      class="mt-auto flex flex-col items-center shrink-0"
      data-testid="activity-bar-bottom"
    >
      <div class="w-8 h-px bg-chrome-border my-2 opacity-50 shrink-0"></div>
      <HelpAskButton
        open={helpAssistant.isOpen || cifPopout.connected}
        onToggle={toggleCif}
      />
    </div>
  {/if}
</nav>
