<script lang="ts">
  import { basePath } from "#lib/utils/base-path.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
  import { sessionJournalStore } from "#lib/stores/session-journal.svelte.js";
  import { soloSessionStore } from "#lib/stores/solo-session-instance.js";
  import { quickNoteStore } from "#lib/stores/quicknote.svelte.js";
  import { buildReturnToSoloUrl } from "#lib/components/solo/solo-full-gm-handoff.js";
  import {
    loadActiveWorkspaceAdventure,
    startSoloResumeEffect,
    type ActiveAdventureSummary,
    type ActiveSoloResumeSummary,
  } from "#lib/components/solo/solo-resume-lookup.js";

  let {
    isGuest = false,
    isEmpty = false,
  }: {
    isGuest?: boolean;
    isEmpty?: boolean;
  } = $props();

  const effectiveGuest = $derived(isGuest || vault.isGuest);

  let activeAdventure = $state<ActiveAdventureSummary | null>(null);
  let activeSoloAdventure = $state<ActiveSoloResumeSummary | null>(null);

  $effect(() => {
    const vaultId = vault.activeVaultId;
    let cancelled = false;
    activeAdventure = null;
    if (
      effectiveGuest ||
      isEmpty ||
      !vaultId ||
      discoveryPolicyStore.aiDisabled ||
      !vault.isInitialized
    ) {
      return;
    }

    void loadActiveWorkspaceAdventure(vaultId)
      .then((entry) => {
        if (!cancelled && vault.activeVaultId === vaultId) {
          activeAdventure = entry;
        }
      })
      .catch(() => {
        if (!cancelled) activeAdventure = null;
      });

    return () => {
      cancelled = true;
    };
  });

  $effect(() => {
    if (effectiveGuest || isEmpty) {
      activeSoloAdventure = null;
      return;
    }
    return startSoloResumeEffect(effectiveGuest, (entry) => {
      activeSoloAdventure = entry;
    });
  });

  const hasSolo = $derived(soloSessionStore.isActive);
  const journalState = $derived(sessionJournalStore.controlState);
  const hasJournal = $derived(journalState !== "start");
  const hasAdventure = $derived(
    !discoveryPolicyStore.aiDisabled && activeAdventure !== null,
  );
  const soloAdventure = $derived.by(() => {
    if (!activeSoloAdventure) return null;
    if (
      hasAdventure &&
      activeAdventure &&
      vault.activeVaultId === activeSoloAdventure.vaultId &&
      activeAdventure.id === activeSoloAdventure.sessionId
    ) {
      return null;
    }
    return activeSoloAdventure;
  });
  const hasSoloAdventure = $derived(soloAdventure !== null);
  const visible = $derived(
    !effectiveGuest &&
      !isEmpty &&
      (hasSolo || hasAdventure || hasSoloAdventure || hasJournal),
  );

  function handleOpenJournal(): void {
    if (sessionJournalStore.controlState === "resume") {
      sessionJournalStore.open();
    }
    quickNoteStore.openJournal();
  }
</script>

{#if visible}
  <section
    aria-label="Resume active play"
    data-testid="front-page-resume-play"
    class="flex flex-col gap-3 rounded-2xl border border-theme-primary/35 bg-theme-surface/85 shadow-sm max-md:panel-flat md:px-4 md:py-3 md:backdrop-blur-sm sm:flex-row sm:items-center sm:justify-between"
  >
    <div
      class="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-theme-text"
    >
      <span aria-hidden="true" class="icon-[lucide--play] h-4 w-4 shrink-0"
      ></span>
      <span>Resume Play</span>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      {#if hasSolo}
        <button
          type="button"
          data-testid="resume-play-solo"
          onclick={() => soloSessionStore.resume()}
          class="inline-flex min-h-11 items-center gap-2 rounded-full border border-theme-text/75 bg-theme-primary/10 px-4 py-1.5 text-xs font-bold text-theme-text transition-colors hover:bg-theme-primary/20 focus-visible:outline-2 focus-visible:outline-theme-primary md:min-h-9"
        >
          <span
            aria-hidden="true"
            class="icon-[lucide--compass] h-4 w-4 text-theme-primary"
          ></span>
          <span>Solo Tabletop Companion</span>
        </button>
      {/if}

      {#if hasAdventure && activeAdventure}
        <a
          href="{basePath()}/adventure"
          data-testid="resume-play-adventure"
          class="inline-flex min-h-11 items-center gap-2 rounded-full border border-theme-text/75 bg-theme-primary/10 px-4 py-1.5 text-xs font-bold text-theme-text transition-colors hover:bg-theme-primary/20 focus-visible:outline-2 focus-visible:outline-theme-primary md:min-h-9"
        >
          <span
            aria-hidden="true"
            class="icon-[lucide--sparkles] h-4 w-4 text-theme-primary"
          ></span>
          <span>{activeAdventure.title || "AI GM Adventure"}</span>
        </a>
      {/if}

      {#if soloAdventure}
        <a
          href={buildReturnToSoloUrl(basePath(), {
            vaultId: soloAdventure.vaultId,
            sessionId: soloAdventure.sessionId,
          })}
          data-testid="resume-play-solo-adventure"
          class="inline-flex min-h-11 items-center gap-2 rounded-full border border-theme-text/75 bg-theme-primary/10 px-4 py-1.5 text-xs font-bold text-theme-text transition-colors hover:bg-theme-primary/20 focus-visible:outline-2 focus-visible:outline-theme-primary md:min-h-9"
        >
          <span
            aria-hidden="true"
            class="icon-[lucide--book-open-text] h-4 w-4 text-theme-primary"
          ></span>
          <span>{soloAdventure.title || "Solo Adventure"}</span>
        </a>
      {/if}

      {#if hasJournal}
        <button
          type="button"
          data-testid="resume-play-journal"
          onclick={handleOpenJournal}
          class="inline-flex min-h-11 items-center gap-2 rounded-full border border-theme-text/75 bg-theme-primary/10 px-4 py-1.5 text-xs font-bold text-theme-text transition-colors hover:bg-theme-primary/20 focus-visible:outline-2 focus-visible:outline-theme-primary md:min-h-9"
        >
          <span
            aria-hidden="true"
            class="icon-[lucide--book-open] h-4 w-4 text-theme-primary"
          ></span>
          <span
            >{journalState === "resume"
              ? "Resume Journal"
              : "Open Journal"}</span
          >
        </button>
      {/if}
    </div>
  </section>
{/if}
