<script lang="ts">
  import { onDestroy } from "svelte";
  import { selectAdventureForPlay } from "generator-engine/adventure-play-selection";
  import type { GeneratedDraft } from "generator-engine/campaign-generator-types";
  import type { SelectedAdventureForPlay } from "generator-engine/adventure-play-selection";
  import { exportCampaignAdventureDraftJson } from "./campaign-adventure-package.js";

  let {
    draft,
    disabled = false,
    aiDisabled = false,
    isGuest = false,
    getDraftSnapshot = undefined,
    onbusychange = undefined,
    onplay,
    onplayfullmodule = undefined,
    onexportjson = (d: GeneratedDraft) => exportCampaignAdventureDraftJson(d),
  }: {
    draft: GeneratedDraft;
    disabled?: boolean;
    aiDisabled?: boolean;
    isGuest?: boolean;
    getDraftSnapshot?: () => GeneratedDraft;
    onbusychange?: (busy: boolean) => void;
    onplay: (selected: SelectedAdventureForPlay) => Promise<void>;
    onplayfullmodule?: (draft: GeneratedDraft) => Promise<void>;
    onexportjson?: (draft: GeneratedDraft) => Promise<{ filename: string }>;
  } = $props();

  const selectedAdventure = $derived.by<SelectedAdventureForPlay | null>(() => {
    if (!draft.content || !draft.lore) return null;
    try {
      return selectAdventureForPlay({
        title: draft.title,
        summary: draft.summary,
        content: draft.content,
        lore: draft.lore,
      });
    } catch {
      return null;
    }
  });

  let busyAction = $state<"quick" | "full" | "export" | null>(null);
  let errorMessage = $state("");
  let statusMessage = $state("");
  let actionRun = 0;

  $effect(() => {
    void draft;
    actionRun += 1;
    busyAction = null;
    onbusychange?.(false);
    errorMessage = "";
    statusMessage = "";
  });

  onDestroy(() => {
    actionRun += 1;
    onbusychange?.(false);
  });

  function resolveSnapshot(originDraft: GeneratedDraft): GeneratedDraft {
    return getDraftSnapshot ? getDraftSnapshot() : originDraft;
  }

  function resolveActionError(
    cause: unknown,
    useCauseMessage: boolean,
    fallbackError: string,
  ): string {
    if (useCauseMessage && cause instanceof Error && cause.message) {
      return cause.message;
    }
    return fallbackError;
  }

  function isCurrentRun(run: number, originDraft: GeneratedDraft): boolean {
    return actionRun === run && draft === originDraft;
  }

  function setActionBusy(mode: "quick" | "full" | "export" | null): void {
    busyAction = mode;
    onbusychange?.(mode !== null);
  }

  async function runDraftAction(
    mode: "quick" | "full" | "export",
    fallbackError: string,
    useCauseMessage: boolean,
    task: (originDraft: GeneratedDraft) => Promise<string | void>,
  ): Promise<void> {
    const originDraft = draft;
    const run = ++actionRun;
    setActionBusy(mode);
    errorMessage = "";
    statusMessage = "";
    try {
      const nextStatus = await task(originDraft);
      if (isCurrentRun(run, originDraft) && nextStatus) {
        statusMessage = nextStatus;
      }
    } catch (cause) {
      if (isCurrentRun(run, originDraft)) {
        errorMessage = resolveActionError(
          cause,
          useCauseMessage,
          fallbackError,
        );
      }
    } finally {
      if (actionRun === run) setActionBusy(null);
    }
  }

  function startQuickPlay() {
    if (busyAction || aiDisabled || isGuest || !selectedAdventure) return;
    const fallbackSelected = selectedAdventure;
    return runDraftAction(
      "quick",
      "Could not open Adventure Mode. Your generated adventure is still here.",
      false,
      (originDraft) => {
        const snapshot = resolveSnapshot(originDraft);
        let selected = fallbackSelected;
        if (snapshot !== originDraft && snapshot.content && snapshot.lore) {
          try {
            selected = selectAdventureForPlay({
              title: snapshot.title,
              summary: snapshot.summary,
              content: snapshot.content,
              lore: snapshot.lore,
            });
          } catch {
            selected = fallbackSelected;
          }
        }
        return onplay(selected);
      },
    );
  }

  function startFullModule() {
    if (busyAction || aiDisabled || isGuest || !onplayfullmodule) return;
    const playFull = onplayfullmodule;
    return runDraftAction(
      "full",
      "Could not save and open the full Adventure JSON v1 module.",
      true,
      (originDraft) => playFull(resolveSnapshot(originDraft)),
    );
  }

  function exportJson() {
    if (busyAction) return;
    return runDraftAction(
      "export",
      "Could not export Adventure JSON v1 from this draft.",
      true,
      async (originDraft) => {
        const { filename } = await onexportjson(resolveSnapshot(originDraft));
        return `Exported ${filename}.`;
      },
    );
  }
</script>

{#snippet fullModuleButton(buttonClass: string, showIcon: boolean)}
  {#if !isGuest && onplayfullmodule}
    <button
      type="button"
      class={buttonClass}
      data-testid="save-play-full-module"
      disabled={disabled || busyAction !== null || aiDisabled}
      aria-busy={busyAction === "full"}
      onclick={() => void startFullModule()}
    >
      {#if showIcon}
        <span aria-hidden="true" class="icon-[lucide--play] h-3.5 w-3.5"></span>
      {/if}
      {busyAction === "full" ? "Saving…" : "Save & Play Full Module"}
    </button>
  {/if}
{/snippet}

{#snippet selectedAdventureCard(selected: SelectedAdventureForPlay)}
  <div
    class="flex flex-col gap-3 rounded-lg border border-chrome-muted bg-chrome-surface p-3 sm:flex-row sm:items-center sm:justify-between"
  >
    <div class="min-w-0 space-y-1">
      <p class="text-sm font-semibold text-chrome-text">
        {selected.playerVisible.title}
      </p>
      <p class="text-xs text-chrome-text line-clamp-2">
        <span class="font-semibold text-chrome-text">Situation:</span>
        {selected.playerVisible.openingSituation}
      </p>
      <p class="text-xs text-chrome-text line-clamp-2">
        <span class="font-semibold text-chrome-text">Objective:</span>
        {selected.playerVisible.primaryObjective}
      </p>
      {#if selected.playerVisible.startingLocations.length > 0}
        <p class="text-xs text-chrome-text">
          {selected.playerVisible.startingLocations.length} starting {selected
            .playerVisible.startingLocations.length === 1
            ? "location"
            : "locations"}
        </p>
      {/if}
    </div>

    {#if !isGuest}
      <div class="flex shrink-0 flex-wrap items-center gap-2">
        {@render fullModuleButton(
          "inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-chrome-accent bg-chrome-accent/15 px-3.5 py-2 text-xs font-semibold text-chrome-text hover:bg-chrome-accent/25 disabled:cursor-not-allowed disabled:bg-transparent disabled:text-chrome-muted disabled:border-chrome-muted",
          true,
        )}
        <button
          type="button"
          class="inline-flex min-h-10 shrink-0 items-center rounded-lg border border-chrome-muted px-3.5 py-2 text-xs font-semibold text-chrome-text hover:border-chrome-accent disabled:cursor-not-allowed disabled:text-chrome-muted"
          data-testid="play-generated-adventure"
          disabled={disabled || busyAction !== null || aiDisabled}
          aria-busy={busyAction === "quick"}
          onclick={() => void startQuickPlay()}
        >
          {busyAction === "quick"
            ? "Opening…"
            : "Play with Oracle (Quick Start)"}
        </button>
      </div>
    {/if}
  </div>
{/snippet}

<section
  aria-label="Play generated adventure"
  data-testid="adventure-play-action"
  class="mt-5 space-y-3 border-t border-chrome-muted pt-4"
>
  <div
    class="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between"
  >
    <div class="flex flex-col gap-1">
      <h3 class="text-sm font-bold text-chrome-text">Play with Oracle</h3>
      <p class="text-xs text-chrome-text">
        Save as a validated Adventure JSON v1 module, download offline, or
        quick-start while Oracle keeps GM secrets hidden.
      </p>
    </div>
    <button
      type="button"
      class="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border border-chrome-muted px-3 py-1.5 text-xs font-semibold text-chrome-text hover:border-chrome-accent disabled:cursor-not-allowed disabled:text-chrome-muted"
      data-testid="export-adventure-v1-json"
      disabled={disabled || busyAction !== null}
      aria-busy={busyAction === "export"}
      onclick={() => void exportJson()}
    >
      <span
        aria-hidden="true"
        class={busyAction === "export"
          ? "icon-[lucide--loader-2] h-3.5 w-3.5 animate-spin"
          : "icon-[lucide--download] h-3.5 w-3.5"}
      ></span>
      {busyAction === "export" ? "Exporting…" : "Export .v1.json"}
    </button>
  </div>

  {#if isGuest}
    <p class="text-xs text-chrome-text" data-testid="adventure-play-guest-note">
      Guest mode is read-only — export <code>.v1.json</code> to keep or import into
      an owner Vault.
    </p>
  {:else if aiDisabled}
    <p
      class="text-xs text-chrome-text"
      data-testid="adventure-play-ai-disabled"
    >
      AI Disabled is on in Settings, so Oracle cannot play this adventure. Turn
      it off to play. Your adventure draft stays here.
    </p>
  {/if}

  {#if selectedAdventure}
    {@render selectedAdventureCard(selectedAdventure)}
  {:else}
    <p role="alert" class="text-sm text-chrome-text">
      This adventure could not be formatted for play with Oracle. Review or
      regenerate the draft.
    </p>
    {@render fullModuleButton(
      "inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-chrome-accent px-3.5 py-2 text-xs font-semibold text-chrome-text hover:bg-chrome-accent/10 disabled:cursor-not-allowed disabled:text-chrome-muted disabled:border-chrome-muted",
      false,
    )}
  {/if}

  {#if statusMessage}
    <p role="status" class="text-xs text-chrome-text">{statusMessage}</p>
  {/if}
  {#if errorMessage}
    <p role="alert" class="text-xs text-chrome-danger">
      {errorMessage}
    </p>
  {/if}
</section>
