<script lang="ts">
  import type { StatSheetField } from "schema";
  import {
    ESSER_RULES_REFERENCE,
    applyStrike,
    esserStrikeCapacity,
    esserStrikesTaken,
    isEsserOut,
    recoverStrike,
    resetStrikes,
    type EsserStrikeChange,
  } from "@codex/stat-sheet-engine";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";

  let {
    field,
    readOnly = false,
    onChange,
    testIdPrefix = "esser-strikes",
    confirmReset = (count: number) =>
      notificationStore.confirm({
        title: "Clear all Strikes?",
        message: `This clears ${count} Strike${count === 1 ? "" : "s"}. Use it at the end of an adventure.`,
        confirmLabel: "Clear Strikes",
      }),
  }: {
    field: StatSheetField;
    readOnly?: boolean;
    onChange: (value: number) => void;
    testIdPrefix?: string;
    /** Resolves true to go ahead with the reset. Injected for tests. */
    confirmReset?: (count: number) => Promise<boolean>;
  } = $props();

  const taken = $derived(esserStrikesTaken(field));
  const capacityInfo = $derived(esserStrikeCapacity(field));
  const capacity = $derived(capacityInfo.capacity);
  const out = $derived(isEsserOut(taken, capacity));
  let notice = $state("");
  let resetting = $state(false);

  function commit(change: EsserStrikeChange) {
    notice = change.reason ?? "";
    if (change.value !== taken) onChange(change.value);
  }

  async function reset() {
    if (readOnly || resetting) return;
    if (taken === 0) {
      notice = "No Strikes to clear.";
      return;
    }
    resetting = true;
    try {
      if (await confirmReset(taken)) commit(resetStrikes());
    } finally {
      resetting = false;
    }
  }

  const buttonClass =
    "flex h-8 min-w-8 items-center justify-center gap-1 rounded border border-theme-text/70 px-1.5 text-xs text-theme-text hover:border-theme-primary hover:text-theme-text disabled:cursor-not-allowed disabled:border-dashed";
</script>

<div
  class="flex flex-col gap-1 rounded border border-theme-border px-2 py-1.5"
  data-testid={testIdPrefix}
>
  <div class="flex flex-wrap items-center justify-between gap-2">
    <span class="text-xs text-theme-text">{field.label}</span>
    {#if out}
      <span
        class="flex items-center gap-1 rounded border border-theme-danger px-1.5 text-micro font-bold uppercase tracking-wider text-theme-text"
        data-testid="{testIdPrefix}-out"
      >
        <span
          class="icon-[lucide--circle-x] h-3 w-3 text-theme-text"
          aria-hidden="true"
        ></span>
        Out
      </span>
    {/if}
    <div class="ml-auto flex items-center gap-2">
      {#if !readOnly}
        <button
          type="button"
          class={buttonClass}
          onclick={() => commit(recoverStrike(taken, capacity))}
          disabled={taken === 0}
          aria-label="Recover 1 Strike (rest)"
          title="Recover 1 Strike (rest)"
          data-testid="{testIdPrefix}-recover"
        >
          <span class="icon-[lucide--minus] h-3.5 w-3.5" aria-hidden="true"
          ></span>
        </button>
      {/if}
      <span
        class="min-w-[3rem] text-center text-sm font-bold text-theme-text"
        data-testid="{testIdPrefix}-value"
        aria-live="polite"
      >
        {taken}<span class="font-normal text-theme-text"> / {capacity}</span>
      </span>
      {#if !readOnly}
        <button
          type="button"
          class={buttonClass}
          onclick={() => commit(applyStrike(taken, capacity))}
          disabled={out}
          aria-label="Take 1 Strike"
          title="Take 1 Strike"
          data-testid="{testIdPrefix}-take"
        >
          <span class="icon-[lucide--plus] h-3.5 w-3.5" aria-hidden="true"
          ></span>
        </button>
        <button
          type="button"
          class={buttonClass}
          onclick={reset}
          disabled={resetting}
          aria-label="End of adventure: clear all Strikes"
          title="End of adventure: clear all Strikes"
          data-testid="{testIdPrefix}-reset"
        >
          <span class="icon-[lucide--rotate-ccw] h-3.5 w-3.5" aria-hidden="true"
          ></span>
        </button>
      {/if}
    </div>
  </div>
  {#if capacityInfo.fallback}
    <p class="text-micro text-theme-text" data-testid="{testIdPrefix}-fallback">
      This sheet's Strike capacity isn't a whole number of 1 or more; using 3.
    </p>
  {/if}
  {#if notice}
    <p class="text-micro text-theme-text" role="status">{notice}</p>
  {/if}
  <details class="text-micro text-theme-text">
    <summary class="cursor-pointer py-1 hover:text-theme-text"
      >How Strikes work</summary
    >
    <p>{ESSER_RULES_REFERENCE.strikes}</p>
    <p>{ESSER_RULES_REFERENCE.note}</p>
    <p>Source: {ESSER_RULES_REFERENCE.source}</p>
  </details>
</div>
