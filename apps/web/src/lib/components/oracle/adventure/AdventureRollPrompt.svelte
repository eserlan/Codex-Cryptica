<script lang="ts">
  import { formatOutcomeBandRange } from "@codex/adventure-engine";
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
  let esserBonusPreview = $derived(
    esserRequired && manager.session?.pendingRoll?.esserCheck
      ? (manager.previewEsserCheck?.(manager.session.pendingRoll.esserCheck) ??
          null)
      : null,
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
    const text = outcome.trim();
    if (!text) return;
    // A bare total from physical dice picks its outcome band just as an app roll does.
    const isTotal =
      Boolean(manager.session?.pendingRoll?.dice) &&
      /^[+-]?\d{1,4}$/.test(text);
    await manager.recordRollOutcome(
      isTotal
        ? { kind: "numeric", value: Number(text), label: `Rolled ${text}` }
        : { kind: "narrative", value: outcome },
    );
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
        <div
          class="flex items-center gap-1.5 text-xs font-semibold text-theme-text"
        >
          <span aria-hidden="true" class="icon-[lucide--dices] h-3.5 w-3.5"
          ></span>
          <span>Roll {manager.session.pendingRoll.dice.expression}</span>
        </div>
        {#if outcomeBands.length > 0}
          <ul
            id="adventure-roll-outcome-bands"
            data-testid="adventure-roll-outcome-bands"
            class="mt-1.5 space-y-1 text-sm text-theme-text"
          >
            {#each outcomeBands as band, idx (`${band.id ?? idx}-${band.minimum ?? "?"}-${band.maximum ?? "?"}-${band.label}`)}
              <li class="leading-relaxed">
                <span class="font-semibold text-theme-text"
                  >{formatOutcomeBandRange(band)}</span
                >
                <span class="text-theme-text">{band.label}</span>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    {/if}
    {#if manager.esserActive}
      <AdventureEsserCheck
        pendingRoll={manager.session.pendingRoll}
        bonusPreview={esserBonusPreview}
      />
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
      <div class="flex flex-wrap gap-2">
        {#if esserRequired}<button
            class="min-h-12 rounded-md bg-theme-primary px-4 py-2 font-medium text-theme-on-primary transition hover:ring-2 hover:ring-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
            type="button"
            disabled={esserRollBlocked}
            onclick={() => void manager.rollEsserCheck()}>Roll check</button
          >{:else if manager.session.pendingRoll.dice}<button
            class="min-h-12 rounded-md bg-theme-primary px-4 py-2 font-medium text-theme-on-primary transition hover:ring-2 hover:ring-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
            type="button"
            disabled={actionsDisabled}
            onclick={() => void manager.rollCodexDice()}
            >Roll {manager.session.pendingRoll.dice.expression}</button
          >{/if}<button
          class="min-h-12 rounded-md border border-theme-text/70 px-4 py-2 text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
          type="button"
          disabled={actionsDisabled}
          onclick={() => void manager.dismissRoll()}>Change approach</button
        >
      </div>
      {#if !esserRequired}
        <details
          class="rounded-md border border-theme-border/60 bg-theme-surface/30 px-3 py-1"
          data-testid="adventure-physical-dice-disclosure"
          open={!manager.session.pendingRoll.dice}
        >
          <summary
            class="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
          >
            <span>Use physical dice</span>
            <span
              aria-hidden="true"
              class="icon-[lucide--chevron-down] h-4 w-4 text-theme-text"
            ></span>
          </summary>
          <div class="space-y-2 pb-2 pt-1">
            <label class="block text-sm text-theme-text" for="roll-outcome"
              >Your outcome</label
            >
            <input
              id="roll-outcome"
              class="w-full rounded-md border border-theme-text/70 bg-theme-surface px-3 py-2 text-theme-text"
              bind:value={outcome}
              disabled={actionsDisabled}
              aria-describedby={manager.session.pendingRoll.dice
                ? "roll-outcome-hint"
                : undefined}
            />
            {#if manager.session.pendingRoll.dice}
              <p id="roll-outcome-hint" class="text-xs text-theme-text">
                Enter your total with modifiers, or describe the result.
              </p>
            {/if}
            <button
              class="min-h-11 rounded-md border border-theme-text/70 px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
              type="button"
              disabled={actionsDisabled || outcome.trim().length === 0}
              onclick={() => void report()}>Report outcome</button
            >
          </div>
        </details>
      {/if}
    </div>
  </section>
{/if}
