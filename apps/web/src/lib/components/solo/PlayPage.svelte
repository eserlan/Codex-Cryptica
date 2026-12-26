<script lang="ts">
  /* eslint-disable svelte/no-useless-mustaches -- Class expressions retain inline ui-check-ignore notes for preserved colours (#5525). */
  import { basePath } from "#lib/utils/base-path.js";
  import SoloSetupDialog from "./SoloSetupDialog.svelte";
  import {
    soloPlayGuard,
    soloSessionStore,
  } from "#lib/stores/solo-session-instance.js";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import { sessionJournalStore } from "#lib/stores/session-journal.svelte.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { characterChoices } from "#lib/services/solo-characters.js";
  import SoloThreadsMenu from "./SoloThreadsMenu.svelte";
  import PlayDiceCard from "./PlayDiceCard.svelte";
  import PlayAiGmCard from "./PlayAiGmCard.svelte";
  import PlayJournalCard from "./PlayJournalCard.svelte";

  let setupOpen = $state(false);

  const isGuest = $derived(sessionModeStore.isGuestMode || vault.isGuest);
  const blockedReason = $derived(soloPlayGuard.soloStartBlockedReason());
  const maps = $derived(
    Object.values(vault.maps ?? {}).map((m) => ({ id: m.id, name: m.name })),
  );
  const journalState = $derived(sessionJournalStore.controlState);
  const characters = $derived(characterChoices(vault.entities));
</script>

<svelte:head>
  <title>Play | Codex Cryptica</title>
  <meta
    name="description"
    content="Open the Solo Tabletop Companion, or let the Oracle run an adventure."
  />
</svelte:head>

<div class="mx-auto flex w-full max-w-2xl flex-col gap-4 p-4 md:p-8">
  <header>
    <h1 class="font-header text-lg font-bold text-theme-text">Play</h1>
    <p class="mt-1 text-sm text-theme-muted">
      Play this campaign on your own, or hand the game to the Oracle.
    </p>
  </header>

  {#if isGuest}
    <p
      class="rounded-lg border border-theme-border p-4 text-sm text-theme-muted"
    >
      Solo sessions are not available in guest mode.
    </p>
  {:else}
    <section class="rounded-lg border border-theme-border bg-theme-surface p-4">
      {#if soloSessionStore.isActive}
        <h2 class="font-header text-base text-theme-text">
          Your Solo Tabletop Companion is running
        </h2>
        <button
          type="button"
          class="mt-3 rounded-md border border-theme-primary/60 px-4 py-2 text-sm font-bold text-theme-primary hover:bg-theme-primary/10"
          data-testid="play-resume-solo"
          data-help-target="play-start-solo-session"
          onclick={() => soloSessionStore.resume()}
        >
          Resume Solo Tabletop Companion
        </button>
      {:else}
        <h2 class="font-header text-base text-theme-text">Play on your own</h2>
        <p class="mt-1 text-sm text-theme-muted">
          Pick a map, and the Solo Tabletop Companion bar keeps your dice,
          Oracle, journal and notes close at hand. No AI is needed.
        </p>
        <button
          type="button"
          class={// ui-check-ignore: Existing colours preserved; target-size-only change (#5525).
          "mt-3 min-h-11 md:min-h-9 rounded-md border border-theme-primary/60 px-4 py-2 text-sm font-bold text-theme-primary hover:bg-theme-primary/10 disabled:opacity-50"}
          data-testid="play-start-solo"
          data-help-target="play-start-solo-session"
          disabled={!!blockedReason}
          onclick={() => (setupOpen = true)}
          >Start Solo Tabletop Companion</button
        >

        {#if blockedReason}
          <p class="mt-2 text-sm text-theme-muted">{blockedReason}</p>
        {/if}
      {/if}
    </section>
  {/if}

  <PlayDiceCard />

  <a
    href="{basePath()}/map"
    class="block rounded-lg border border-theme-muted p-4"
    data-testid="play-open-vtt"
  >
    <span class="font-header text-base text-theme-text">Open VTT</span>
    <span class="mt-1 block text-sm text-theme-text">
      Go to Map, where the virtual tabletop runs.
    </span>
  </a>

  {#if !isGuest}
    <section class="rounded-lg border border-theme-border p-4">
      <h2 class="font-header text-base text-theme-text">Threads</h2>
      <p class="mt-1 text-sm text-theme-muted">
        Open questions, leads and mysteries that carry across sessions. You can
        keep them here, with or without a session running.
      </p>
      <div class="mt-3">
        <SoloThreadsMenu />
      </div>
    </section>

    <PlayJournalCard />

    <PlayAiGmCard />
  {/if}
</div>

{#if setupOpen}
  <SoloSetupDialog
    {maps}
    {characters}
    defaultMapId={soloSessionStore.defaultMapId()}
    {journalState}
    onclose={() => (setupOpen = false)}
  />
{/if}
