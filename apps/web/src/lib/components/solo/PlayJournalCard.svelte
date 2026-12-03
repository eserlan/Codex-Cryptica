<script lang="ts">
  import { navItems } from "#lib/components/layout/nav-items.js";
  import SessionJournalIndicator from "#lib/components/layout/SessionJournalIndicator.svelte";

  // The shared navigation item carries the label for the journal's state and
  // what selecting it does, which never starts a journal by itself.
  const journal = $derived(navItems().find((i) => i.id === "session-journal"));
</script>

{#if journal}
  <section class="rounded-lg border border-theme-border bg-theme-surface p-4">
    <h2 class="font-header text-base text-theme-text">Session Journal</h2>
    <p class="mt-1 text-sm text-theme-text">
      A running record of your session.
    </p>
    <button
      type="button"
      class="mt-3 flex min-h-11 items-center gap-2 rounded-md border border-theme-muted px-4 text-sm font-bold text-theme-text focus-visible:outline-2 focus-visible:outline-theme-primary"
      data-testid="play-session-journal"
      onclick={() => journal.action?.()}
    >
      <span class="{journal.icon} h-4 w-4" aria-hidden="true"></span>
      {journal.label}
      <SessionJournalIndicator toolId={journal.id} class="bg-theme-primary" />
    </button>
  </section>
{/if}
