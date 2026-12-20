<script lang="ts">
  import AdventureEsserCheck from "./AdventureEsserCheck.svelte";
  import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
  let {
    manager,
    manualResolve = false,
    resolveDisabled = false,
    onResolveRoll,
  }: {
    manager: AdventureManager;
    manualResolve?: boolean;
    resolveDisabled?: boolean;
    onResolveRoll?: () => void | Promise<void>;
  } = $props();
  let outcome = $state("");
  let recorded = $derived(
    Boolean(manager.session?.pendingRoll?.suppliedOutcome),
  );
  let outcomeBands = $derived(manager.session?.pendingRoll?.dice?.bands ?? []);
  let actionsDisabled = $derived(
    recorded || manager.oocGenerating || manager.rollMutationPending,
  );
  let esserRequired = $derived(
    manager.esserActive && Boolean(manager.session?.pendingRoll?.esserCheck),
  );
  let esserRollBlocked = $derived(actionsDisabled || manager.readOnly);
  let resolveBlocked = $derived(
    resolveDisabled || manager.oocGenerating || manager.rollMutationPending,
  );
  let retryDisabled = $derived(
    resolveBlocked || manager.readOnly || manager.phase === "generating",
  );
  let showManualResume = $derived(
    manualResolve && manager.phase !== "generating",
  );
  let manualResumeMessage = $derived(
    manager.readOnly
      ? "Result recorded. Take control to resolve it."
      : "Result recorded and saved. Resume when you are ready for the Game Master to resolve it.",
  );
  let recordedStatusMessage = $derived(
    showManualResume
      ? manualResumeMessage
      : "Result recorded. Oracle is resolving it.",
  );
  let recordedStatusClass = $derived(
    manager.errorMessage
      ? "hidden"
      : showManualResume
        ? "text-sm text-theme-text"
        : "text-sm text-theme-secondary",
  );
  let recordedAction = $derived(
    manager.errorMessage
      ? {
          label: "Retry resolution",
          testId: "adventure-roll-retry-resolution",
          disabled: retryDisabled,
        }
      : showManualResume && !manager.readOnly
        ? {
            label: "Resume resolution",
            testId: "adventure-roll-resume-resolution",
            disabled: resolveBlocked,
          }
        : null,
  );
  let recordedWrapperTestId = $derived(
    !manager.errorMessage && showManualResume
      ? "adventure-roll-pending-resume"
      : undefined,
  );
  function handleResolveRoll(): void {
    void (onResolveRoll ? onResolveRoll() : manager.resolveRoll());
  }
  async function report() {
    if (outcome.trim())
      await manager.recordRollOutcome({ kind: "narrative", value: outcome });
  }
</script>

{#if manager.session?.pendingRoll}
  <section
    class="space-y-3 rounded-lg border border-theme-border p-4"
    aria-live="polite"
    aria-labelledby="roll-heading"
  >
    <h3 id="roll-heading" class="font-semibold text-theme-text">
      A roll matters
    </h3>
    {#if manager.session.pendingRoll.setupNarration}
      <p class="whitespace-pre-wrap text-sm leading-relaxed text-theme-text">
        {manager.session.pendingRoll.setupNarration}
      </p>
    {/if}
    <p class="text-sm leading-relaxed text-theme-text">
      {manager.session.pendingRoll.uncertainty}
    </p>
    {#if manager.oocGenerating}
      <p class="text-sm text-theme-text" role="status">
        Finish or cancel the GM clarification before recording this roll.
      </p>
    {:else if manager.rollMutationPending}
      <p class="text-sm text-theme-text" role="status">
        Recording the roll outcome…
      </p>
    {/if}
    <p class="text-sm text-theme-secondary">
      <strong>At stake:</strong>
      {manager.session.pendingRoll.stakes}
    </p>
    {#if manager.errorMessage}
      <p class="text-sm text-theme-danger" role="alert">
        {manager.errorMessage}
      </p>
    {/if}
    {#if manager.session.pendingRoll.dice}
      <div
        class="rounded-md border border-theme-border/60 bg-theme-surface/50 px-3 py-2"
        data-testid="adventure-roll-mechanics"
      >
        <div class="flex items-center gap-1.5 text-xs text-theme-text">
          <span aria-hidden="true" class="icon-[lucide--dices] h-3.5 w-3.5"
          ></span>
          <span>Roll {manager.session.pendingRoll.dice.expression}</span>
          <span class="group relative inline-flex">
            <button
              type="button"
              class="inline-flex h-6 w-6 items-center justify-center text-theme-secondary transition-colors hover:text-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
              aria-describedby="adventure-roll-outcome-bands"
              aria-label="Roll outcome bands"
            >
              <span aria-hidden="true" class="icon-[lucide--info] h-4 w-4"
              ></span>
            </button>
            <span
              id="adventure-roll-outcome-bands"
              class="invisible pointer-events-none absolute left-0 top-full z-20 mt-2 w-72 max-w-[calc(100vw-2rem)] translate-y-1 rounded-md border border-theme-primary/30 bg-theme-surface px-3 py-2.5 text-sm text-theme-secondary opacity-0 shadow-lg transition duration-150 group-hover:visible group-hover:pointer-events-auto group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:visible group-focus-within:pointer-events-auto group-focus-within:translate-y-0 group-focus-within:opacity-100"
              role="tooltip"
              data-testid="adventure-roll-outcome-bands"
            >
              <span
                class="block text-xs font-semibold uppercase tracking-wide text-theme-primary"
              >
                Outcome bands
              </span>
              <ul
                class="mt-1.5 list-disc space-y-1.5 pl-4 marker:text-theme-primary"
              >
                {#each outcomeBands as band (`${band.minimum ?? "?"}-${band.maximum ?? "?"}-${band.label}`)}
                  <li class="pl-0.5 leading-relaxed">
                    <span class="font-semibold text-theme-primary"
                      >{band.minimum ?? "?"}–{band.maximum ?? "?"}</span
                    >
                    <span class="text-theme-secondary">{band.label}</span>
                  </li>
                {/each}
              </ul>
            </span>
          </span>
        </div>
      </div>
    {/if}
    {#if manager.esserActive}
      <AdventureEsserCheck pendingRoll={manager.session.pendingRoll} />
    {/if}
    <!-- Both branches below stay mounted and are hidden with a class rather
         than an {#if}/{:else} swap. The buttons here are the ones the user
         just clicked when `recorded` flips true (report/roll outcome), and
         removing a focused element from the DOM mid-click silently exits
         native fullscreen in Chrome — see AdventureFocusPlay.svelte's
         Fullscreen toggle. -->
    <div
      class={recorded ? "space-y-2" : "hidden"}
      data-testid={recordedWrapperTestId}
    >
      <p class={recordedStatusClass}>{recordedStatusMessage}</p>
      {#if recordedAction}
        <button
          class="min-h-12 rounded-md bg-theme-primary px-4 py-2 font-medium text-theme-on-primary transition hover:ring-2 hover:ring-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
          type="button"
          data-testid={recordedAction.testId}
          disabled={recordedAction.disabled}
          onclick={handleResolveRoll}>{recordedAction.label}</button
        >
      {/if}
    </div>
    <div class={recorded ? "hidden" : "space-y-2"}>
      {#if !esserRequired}
        <label class="block text-sm text-theme-text" for="roll-outcome"
          >Your outcome</label
        >
        <input
          id="roll-outcome"
          class="w-full rounded-md border border-theme-text/70 bg-theme-surface px-3 py-2 text-theme-text"
          bind:value={outcome}
          disabled={actionsDisabled}
        />
      {/if}
      <div class="flex flex-wrap gap-2">
        {#if !esserRequired}<button
            class="min-h-12 rounded-md bg-theme-primary px-4 py-2 text-theme-on-primary"
            type="button"
            disabled={actionsDisabled}
            onclick={() => void report()}>Report outcome</button
          >{/if}{#if esserRequired}<button
            class="min-h-12 rounded-md border border-theme-text/70 px-4 py-2 text-theme-text"
            type="button"
            disabled={esserRollBlocked}
            onclick={() => void manager.rollEsserCheck()}>Roll check</button
          >{/if}{#if manager.session.pendingRoll.dice}<button
            class="min-h-12 rounded-md border border-theme-text/70 px-4 py-2 text-theme-text"
            type="button"
            disabled={actionsDisabled}
            onclick={() => void manager.rollCodexDice()}
            >Roll {manager.session.pendingRoll.dice.expression}</button
          >{/if}<button
          class="min-h-12 rounded-md border border-theme-text/70 px-4 py-2 text-theme-text"
          type="button"
          disabled={actionsDisabled}
          onclick={() => void manager.dismissRoll()}>Change approach</button
        >
      </div>
    </div>
  </section>
{/if}
