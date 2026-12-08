<script lang="ts">
  import { page } from "$app/state";
  import { phoneSlots } from "./activity-slots";
  import SessionJournalIndicator from "./SessionJournalIndicator.svelte";
  import { sessionJournalStore } from "#lib/stores/session-journal.svelte.js";

  const slots = $derived(phoneSlots(page.url));

  // The slot's own name replaces its contents for a screen reader, so a
  // running journal has to be part of the name, not only the dot.
  const nameOf = (slot: (typeof slots)[number]) =>
    slot.id === "play" && sessionJournalStore.controlState !== "start"
      ? `${slot.label} (a session journal is active)`
      : slot.label;

  // Icons only, by the owner's decision (#5458): no visible labels on any bar.
  // The current slot is drawn in full-strength ink with an indicator: the
  // chrome accent alone is under 3:1 on the light chrome.
  const slotClass = (current: boolean) =>
    `relative flex h-11 w-16 shrink-0 items-center justify-center rounded-md border transition-colors focus-visible:outline-2 focus-visible:outline-chrome-text ${
      current
        ? "bg-chrome-accent/15 text-chrome-text border-chrome-muted"
        : "border-transparent text-chrome-muted hover:text-chrome-text hover:bg-chrome-muted/10"
    }`;
</script>

<nav
  class="md:hidden flex w-full shrink-0 min-h-13 items-center justify-around border-t border-chrome-border bg-chrome-surface pt-1 pb-[env(safe-area-inset-bottom,0px)] z-[80]"
  aria-label="Activities"
  data-testid="phone-activity-bar"
>
  {#each slots as slot (slot.id)}
    {#if slot.kind === "link"}
      <a
        href={slot.href}
        class={slotClass(slot.current)}
        aria-label={nameOf(slot)}
        aria-current={slot.current ? "true" : undefined}
        title={nameOf(slot)}
        data-testid={slot.testId}
      >
        {@render content(slot)}
      </a>
    {:else}
      <button
        type="button"
        onclick={slot.open}
        class={slotClass(slot.current)}
        aria-label={nameOf(slot)}
        aria-current={slot.current ? "true" : undefined}
        aria-haspopup="dialog"
        aria-expanded={slot.expanded}
        title={nameOf(slot)}
        data-testid={slot.testId}
      >
        {@render content(slot)}
      </button>
    {/if}
  {/each}
</nav>

{#snippet content(slot: (typeof slots)[number])}
  <span class="{slot.icon} h-5 w-5" aria-hidden="true"></span>
  {#if slot.id === "play"}
    <SessionJournalIndicator
      toolId="session-journal"
      class="absolute right-3 top-1.5 bg-chrome-accent shadow-md"
    />
  {/if}
  {#if slot.current}
    <span
      class="absolute bottom-0 left-1/2 h-1 w-6 -translate-x-1/2 rounded-t-full bg-chrome-text"
      aria-hidden="true"
    ></span>
  {/if}
{/snippet}
