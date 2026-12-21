<script lang="ts">
  import { tick } from "svelte";
  import type { ResolvedEscalationBeat } from "generator-engine/adventure/adventure-play-state";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import AdventureNextActPopover from "./AdventureNextActPopover.svelte";

  export interface AdventurePlayClock {
    readonly escalationBeats: readonly ResolvedEscalationBeat[];
    readonly escalationStep: number;
    readonly activeBeat: ResolvedEscalationBeat | null;
    readonly nextHorizonAct: 2 | 3 | 4 | null;
    readonly synthesizedBrief: string;
    setEscalationStep: (step: number) => Promise<boolean>;
  }

  export interface AdventurePlayExpansion {
    readonly isExpanding: boolean;
    readonly expansionError: string | null;
    expandNextAct: (partyChoices: string, useAI: boolean) => Promise<boolean>;
    abort: () => void;
    clearExpansionError: () => void;
  }

  /**
   * Adventure Canvas play HUD (#6028): Escalation Clock stepper with the
   * active beat and the Prep Next Act popover. GM-only: guests get nothing,
   * so beat text (spoilers) never reaches a player's screen.
   */
  let {
    clock,
    expansion,
    isGuest = false,
    returnFocusFallback = null,
  }: {
    clock: AdventurePlayClock;
    expansion: AdventurePlayExpansion;
    isGuest?: boolean;
    /** Stable connected Canvas element focused when closing removes the entire HUD. */
    returnFocusFallback?: HTMLElement | null;
  } = $props();

  let isPrepOpen = $state(false);
  let prepTriggerEl = $state<HTMLButtonElement | null>(null);
  let clockBackEl = $state<HTMLButtonElement | null>(null);
  let clockForwardEl = $state<HTMLButtonElement | null>(null);
  let hudEl = $state<HTMLDivElement | null>(null);

  const total = $derived(clock.escalationBeats.length);
  const step = $derived(clock.escalationStep);
  const nextAct = $derived(clock.nextHorizonAct);
  const showClock = $derived(total > 0);
  const isVisible = $derived(!isGuest && (showClock || nextAct !== null));
  const canStepBack = $derived(step > 0 && !expansion.isExpanding);
  const canStepForward = $derived(step < total && !expansion.isExpanding);

  const stepButtonClass =
    "inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-theme-text/75 bg-theme-surface text-theme-text hover:bg-theme-primary hover:text-theme-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed md:min-h-8 md:min-w-8";

  function openPrep() {
    expansion.clearExpansionError();
    isPrepOpen = true;
  }

  function restoreFocusAfterClose() {
    if (prepTriggerEl?.isConnected) {
      prepTriggerEl.focus();
      return;
    }
    const clockFallback = [clockForwardEl, clockBackEl].find(
      (el) => el?.isConnected && !el.disabled,
    );
    const target =
      clockFallback ??
      (hudEl?.isConnected ? hudEl : null) ??
      (returnFocusFallback?.isConnected ? returnFocusFallback : null);
    target?.focus();
  }

  async function expandNextAct(partyChoices: string, useAI: boolean) {
    const act = nextAct;
    const ok = await expansion.expandNextAct(partyChoices, useAI);
    if (ok && act) {
      notificationStore.notify(`Act ${act} expanded on the Canvas.`, "success");
      if (nextAct === null) {
        isPrepOpen = false;
        await tick();
        restoreFocusAfterClose();
      }
    }
    return ok;
  }

  async function closePrep() {
    if (expansion.isExpanding) expansion.abort();
    else expansion.clearExpansionError();
    isPrepOpen = false;
    await tick();
    restoreFocusAfterClose();
  }
</script>

{#if isVisible}
  <div
    bind:this={hudEl}
    tabindex="-1"
    class="max-w-xs space-y-2 rounded-xl border border-theme-text/75 bg-theme-surface/95 p-2 shadow-lg backdrop-blur-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
    data-testid="adventure-canvas-play-hud"
  >
    {#if showClock}
      <!-- One polite region so the step and its beat are announced together. -->
      <div
        aria-live="polite"
        aria-atomic="true"
        data-testid="escalation-clock-status"
      >
        <div class="flex items-center gap-1.5">
          <span
            class="icon-[lucide--clock] h-4 w-4 shrink-0 text-theme-primary"
            aria-hidden="true"
          ></span>
          <span
            class="flex-1 text-xs font-semibold text-theme-text"
            data-testid="escalation-clock-label"
          >
            Escalation {step}/{total}
          </span>
          <button
            bind:this={clockBackEl}
            type="button"
            class={stepButtonClass}
            onclick={() => clock.setEscalationStep(step - 1)}
            disabled={!canStepBack}
            aria-label="Step Escalation Clock back"
            title="Step Escalation Clock back"
          >
            <span class="icon-[lucide--minus] h-3.5 w-3.5" aria-hidden="true"
            ></span>
          </button>
          <button
            bind:this={clockForwardEl}
            type="button"
            class={stepButtonClass}
            onclick={() => clock.setEscalationStep(step + 1)}
            disabled={!canStepForward}
            aria-label="Advance Escalation Clock"
            title="Advance Escalation Clock"
          >
            <span class="icon-[lucide--plus] h-3.5 w-3.5" aria-hidden="true"
            ></span>
          </button>
        </div>
        {#if clock.activeBeat}
          <p
            class="px-1 text-xs leading-snug text-theme-text"
            data-testid="escalation-active-beat"
          >
            <strong>{clock.activeBeat.phase}:</strong>
            {clock.activeBeat.summary}
          </p>
        {/if}
      </div>
    {/if}

    {#if isPrepOpen && nextAct}
      <AdventureNextActPopover
        act={nextAct}
        brief={clock.synthesizedBrief}
        isExpanding={expansion.isExpanding}
        error={expansion.expansionError}
        returnFocusTarget={prepTriggerEl}
        onExpand={expandNextAct}
        onClose={closePrep}
      />
    {/if}
    {#if nextAct}
      <button
        bind:this={prepTriggerEl}
        type="button"
        onclick={() => (isPrepOpen ? closePrep() : openPrep())}
        disabled={expansion.isExpanding && !isPrepOpen}
        aria-haspopup="dialog"
        aria-expanded={isPrepOpen}
        class="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-md border border-theme-text/75 bg-theme-surface px-3 text-xs font-semibold text-theme-text hover:bg-theme-primary hover:text-theme-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed md:min-h-8"
      >
        <span class="icon-[lucide--layers] h-3.5 w-3.5" aria-hidden="true"
        ></span>
        Prep Next Act (Act {nextAct})
      </button>
    {/if}
  </div>
{/if}
