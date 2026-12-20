<script lang="ts">
  import AdventureRollPrompt from "#lib/components/oracle/adventure/AdventureRollPrompt.svelte";
  import type { SoloAdventureSessionController } from "./solo-adventure-session.svelte.js";
  import SoloAdventureRecovery from "./SoloAdventureRecovery.svelte";

  const TRANSCRIPT_PAGE_SIZE = 40;

  let { controller }: { controller: SoloAdventureSessionController } = $props();

  let retryingControl = $state(false);
  let controlMessage = $state<string | null>(null);
  let visibleTurnLimit = $state(TRANSCRIPT_PAGE_SIZE);

  const manager = $derived(controller.manager);
  const session = $derived(manager.session);
  const turns = $derived(manager.transcript?.turns ?? []);
  const oocExchanges = $derived(manager.oocExchanges ?? []);
  const isOocMode = $derived(manager.composerMode === "ooc");
  const activeDraft = $derived(isOocMode ? manager.oocDraft : manager.draft);
  const busy = $derived(
    controller.reloading ||
      manager.phase === "generating" ||
      Boolean(manager.oocGenerating) ||
      Boolean(manager.rollMutationPending),
  );
  const awaitingOpening = $derived(
    Boolean(session && session.turns.length === 0 && !session.pendingRoll),
  );
  const pendingRoll = $derived(Boolean(session?.pendingRoll));
  const inputDisabled = $derived(
    manager.readOnly || busy || awaitingOpening || (!isOocMode && pendingRoll),
  );
  const startTurnIndex = $derived(Math.max(0, turns.length - visibleTurnLimit));
  const visibleTurns = $derived(turns.slice(startTurnIndex));
  const hiddenTurnCount = $derived(startTurnIndex);
  const oocByTurnSlot = $derived.by(() => {
    const map = new Map<number, Array<(typeof oocExchanges)[number]>>();
    const maxSlot = turns.length;
    for (const exchange of oocExchanges) {
      const slot = Math.min(Math.max(0, exchange.afterTurnCount), maxSlot);
      const bucket = map.get(slot);
      if (bucket) {
        bucket.push(exchange);
      } else {
        map.set(slot, [exchange]);
      }
    }
    return map;
  });

  $effect(() => {
    const _sessionId = session?.id ?? "";
    visibleTurnLimit = TRANSCRIPT_PAGE_SIZE;
  });
  const locationText = $derived(
    session?.visibleState?.location?.text?.trim() || null,
  );
  const elapsedMinutes = $derived(session?.worldTime?.elapsedMinutes ?? null);
  const recovery = $derived(controller.effectiveRecovery);

  function formatElapsedMinutes(minutes: number): string {
    if (minutes < 60) return `${minutes}m elapsed`;
    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;
    return remainder > 0
      ? `${hours}h ${remainder}m elapsed`
      : `${hours}h elapsed`;
  }

  function oocForSlot(slot: number) {
    return oocByTurnSlot.get(slot) ?? [];
  }

  function handleSubmit(event: SubmitEvent): void {
    event.preventDefault();
    submitActiveDraft();
  }

  function submitActiveDraft(): void {
    if (inputDisabled || !activeDraft.trim()) return;
    if (isOocMode) {
      void controller.submitAskGm(activeDraft);
    } else {
      void controller.submitPlayAction(activeDraft);
    }
  }

  function updateDraft(value: string): void {
    if (isOocMode) {
      manager.oocDraft = value;
    } else {
      manager.draft = value;
    }
  }

  async function handleTakeControl(): Promise<void> {
    if (retryingControl) return;
    retryingControl = true;
    controlMessage = null;
    try {
      const took = await controller.tryTakeControl();
      if (!took) {
        controlMessage =
          "This adventure is still open in another tab. Leave it there and try again.";
      }
    } catch {
      controlMessage =
        "Unable to take control right now. Your progress is saved.";
    } finally {
      retryingControl = false;
    }
  }

  function modeButtonClass(selected: boolean): string {
    return selected
      ? "inline-flex min-h-11 items-center gap-1.5 rounded-md bg-theme-primary px-3 py-2 text-sm font-bold text-theme-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
      : "inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary";
  }
</script>

{#snippet statusBar()}
  <div
    class="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-theme-border bg-theme-surface px-4 py-2 text-xs text-theme-text sm:text-sm"
    data-testid="solo-session-status"
  >
    {#if locationText}
      <span class="inline-flex min-w-0 items-center gap-1.5">
        <span
          aria-hidden="true"
          class="icon-[lucide--map-pin] h-4 w-4 shrink-0 text-theme-primary"
        ></span>
        <span class="truncate font-medium" data-testid="solo-session-location">
          {locationText}
        </span>
      </span>
    {/if}
    <span data-testid="solo-turn-count">
      {turns.length}
      {turns.length === 1 ? "turn" : "turns"}
    </span>
    {#if elapsedMinutes !== null}
      <span data-testid="solo-elapsed-time">
        {formatElapsedMinutes(elapsedMinutes)}
      </span>
    {/if}
    {#if controller.hasUnsavedProgress}
      <span
        role="status"
        data-testid="solo-unsaved-indicator"
        class="rounded-full border border-theme-danger px-2 py-0.5 text-xs font-semibold text-theme-text"
      >
        Unsaved progress — retry below
      </span>
    {/if}
  </div>
{/snippet}

{#snippet oocExchangeItem(exchange: (typeof oocExchanges)[number])}
  <article
    class="space-y-2 rounded-xl border border-theme-primary bg-theme-surface p-4 text-theme-text"
    data-testid="solo-ooc-exchange"
  >
    <p class="text-xs font-bold uppercase tracking-wide text-theme-text">
      Ask GM · Out of character
    </p>
    <p class="text-sm font-medium text-theme-text">{exchange.question}</p>
    {#if exchange.status === "answered" && exchange.answer}
      <p class="whitespace-pre-wrap text-sm leading-relaxed text-theme-text">
        {exchange.answer}
      </p>
    {:else if exchange.status === "pending"}
      <p class="text-sm text-theme-text" role="status">GM is answering…</p>
    {:else}
      <div class="flex flex-wrap items-center gap-3">
        <p class="text-sm text-theme-text">
          Couldn't answer that question right now.
        </p>
        {#if !manager.readOnly}
          <button
            type="button"
            data-testid="solo-ooc-retry"
            class="inline-flex min-h-11 items-center rounded-md border border-theme-text/75 bg-theme-bg px-3 py-1.5 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed disabled:border-theme-border"
            disabled={busy}
            onclick={() => void controller.retryOocQuestion(exchange.id)}
          >
            Retry
          </button>
        {/if}
      </div>
    {/if}
  </article>
{/snippet}

{#snippet transcriptRegion()}
  <div
    class="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:py-6"
    aria-live="polite"
    aria-label="Adventure transcript"
    data-testid="solo-session-transcript"
  >
    <div class="mx-auto max-w-2xl space-y-4">
      {#if hiddenTurnCount > 0}
        <button
          type="button"
          class="inline-flex min-h-11 items-center rounded-md border border-theme-text/75 bg-theme-bg px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
          data-testid="solo-show-earlier-turns"
          onclick={() => (visibleTurnLimit += TRANSCRIPT_PAGE_SIZE)}
        >
          Show earlier turns ({hiddenTurnCount} hidden)
        </button>
      {/if}

      {#if startTurnIndex === 0}
        {#each oocForSlot(0) as exchange (exchange.id)}
          {@render oocExchangeItem(exchange)}
        {/each}
      {/if}

      {#each visibleTurns as turn, localIndex (turn.sequence)}
        <article
          class="space-y-2 rounded-xl border border-theme-border bg-theme-surface p-4 text-theme-text"
          data-testid="solo-turn"
        >
          {#if turn.playerAction?.trim()}
            <p class="text-sm font-semibold text-theme-text">
              {turn.playerAction}
            </p>
          {/if}
          <p
            class="whitespace-pre-wrap text-base leading-relaxed text-theme-text"
          >
            {turn.narration}
          </p>
        </article>
        {#each oocForSlot(startTurnIndex + localIndex + 1) as exchange (exchange.id)}
          {@render oocExchangeItem(exchange)}
        {/each}
      {/each}

      {#if session?.pendingRoll}
        <AdventureRollPrompt
          {manager}
          manualResolve={true}
          resolveDisabled={busy}
          onResolveRoll={() => controller.resolvePendingRoll()}
        />
      {/if}

      {#if manager.phase === "generating" && manager.streamedNarration}
        <article
          class="space-y-2 rounded-xl border border-dashed border-theme-border bg-theme-surface p-4 text-theme-text"
          data-testid="solo-stream-preview"
        >
          <p class="sr-only">Game Master is writing…</p>
          <p
            class="whitespace-pre-wrap text-base leading-relaxed text-theme-text"
          >
            {manager.streamedNarration}
          </p>
        </article>
      {/if}
    </div>
  </div>
{/snippet}

{#snippet concurrentControlBanner()}
  <section
    class="space-y-2 rounded-xl border border-theme-border bg-theme-bg p-3 text-sm text-theme-text"
    role="status"
    data-testid="solo-concurrent-control"
  >
    <p>
      Another tab is controlling this adventure. Leave it there or close that
      tab, then try again here. Your progress is saved.
    </p>
    <button
      type="button"
      class="inline-flex min-h-11 items-center rounded-md border border-theme-text/75 bg-theme-surface px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed disabled:border-theme-border"
      data-testid="solo-take-control"
      disabled={retryingControl}
      onclick={() => void handleTakeControl()}
    >
      {retryingControl ? "Checking…" : "Try to take control"}
    </button>
    {#if controlMessage}
      <p class="text-sm text-theme-text">{controlMessage}</p>
    {/if}
  </section>
{/snippet}

{#snippet composerForm()}
  <form
    class="space-y-2"
    data-testid="solo-session-composer"
    onsubmit={handleSubmit}
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div
        class="inline-flex items-center gap-1 rounded-lg border border-theme-text/75 bg-theme-bg p-0.5"
        role="group"
        aria-label="Composer mode"
      >
        <button
          type="button"
          class={modeButtonClass(!isOocMode)}
          aria-pressed={!isOocMode}
          data-testid="solo-mode-play"
          disabled={busy}
          onclick={() => manager.setComposerMode("play")}
        >
          <span aria-hidden="true" class="icon-[lucide--swords] h-4 w-4"></span>
          <span>Play</span>
        </button>
        <button
          type="button"
          class={modeButtonClass(isOocMode)}
          aria-pressed={isOocMode}
          data-testid="solo-mode-ooc"
          disabled={busy}
          onclick={() => manager.setComposerMode("ooc")}
        >
          <span
            aria-hidden="true"
            class="icon-[lucide--message-circle-question] h-4 w-4"
          ></span>
          <span>Ask GM</span>
        </button>
      </div>

      {#if busy && !manager.rollMutationPending}
        <div
          class="flex items-center gap-2 text-sm text-theme-text"
          data-testid="solo-generating-status"
        >
          <span role="status">
            {manager.oocGenerating ? "GM is answering…" : "Writing…"}
          </span>
          <button
            type="button"
            class="inline-flex min-h-11 items-center rounded-md border border-theme-text/75 bg-theme-bg px-3 py-1.5 text-sm font-medium text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
            data-testid="solo-composer-cancel"
            onclick={() => controller.cancel()}
          >
            Cancel
          </button>
        </div>
      {/if}
    </div>

    {#if isOocMode}
      <p class="text-xs text-theme-text" data-testid="solo-ooc-hint">
        Out of character · No game time elapsed · No story changes
      </p>
    {/if}

    <div class="flex items-end gap-2">
      <label class="sr-only" for="solo-composer-input">
        {isOocMode
          ? "Ask the GM a question (out of character)"
          : "What do you do?"}
      </label>
      <textarea
        id="solo-composer-input"
        rows="2"
        data-testid="solo-composer-input"
        class="min-h-11 min-w-0 flex-1 resize-y rounded-lg border border-theme-text/75 bg-theme-bg px-3 py-2 text-base leading-relaxed text-theme-text placeholder:text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed disabled:border-theme-border disabled:bg-theme-surface"
        placeholder={isOocMode ? "Ask the GM a question…" : "What do you do?"}
        value={activeDraft}
        disabled={inputDisabled}
        oninput={(event) => updateDraft(event.currentTarget.value)}
        onkeydown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            submitActiveDraft();
          }
        }}></textarea>
      <button
        type="submit"
        data-testid="solo-composer-submit"
        class="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-theme-primary px-4 py-2 text-sm font-bold text-theme-on-primary transition hover:ring-2 hover:ring-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
        disabled={inputDisabled || !activeDraft.trim()}
      >
        <span
          aria-hidden="true"
          class={isOocMode
            ? "icon-[lucide--message-circle-question] h-4 w-4"
            : "icon-[lucide--send] h-4 w-4"}
        ></span>
        <span>{isOocMode ? "Ask" : "Send"}</span>
      </button>
    </div>
  </form>
{/snippet}

{#snippet dockRegion()}
  <div
    class="shrink-0 border-t border-theme-border bg-theme-surface px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
  >
    <div class="mx-auto max-w-2xl space-y-3">
      {#if manager.readOnly && session?.status === "active"}
        {@render concurrentControlBanner()}
      {/if}

      {#if controller.confirmExitWithUnsaved && controller.hasUnsavedProgress}
        <section
          role="alert"
          data-testid="solo-unsaved-exit-confirm"
          class="space-y-2 rounded-xl border border-theme-danger bg-theme-bg p-3 text-sm text-theme-text"
        >
          <p class="font-medium text-theme-text">
            Your last turn wasn't saved yet. Leaving now discards this unsaved
            draft.
          </p>
          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="solo-unsaved-exit-cancel"
              class="inline-flex min-h-11 items-center rounded-md bg-theme-primary px-4 py-2 text-sm font-bold text-theme-on-primary transition hover:ring-2 hover:ring-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
              onclick={() => controller.cancelUnsavedExit()}
            >
              Stay and retry
            </button>
            <button
              type="button"
              data-testid="solo-unsaved-exit-discard"
              class="inline-flex min-h-11 items-center rounded-md border border-theme-text/75 bg-theme-surface px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
              onclick={() =>
                void controller.closeSession({ discardUnsaved: true })}
            >
              Discard draft and leave
            </button>
          </div>
        </section>
      {/if}

      {#if recovery}
        <SoloAdventureRecovery
          {recovery}
          hasPersonalKey={controller.hasPersonalKey}
          {busy}
          onEnableAi={() => controller.enableAi()}
          onSaveApiKey={(key) => controller.saveApiKey(key)}
          onUseSharedAi={() => controller.useSharedAi()}
          onRetry={() => controller.retryRecovery()}
          onReload={async () => {
            await controller.reloadPreservingDraft();
          }}
          onDismiss={() => controller.dismissRecovery()}
        />
      {/if}

      {#if !manager.readOnly && awaitingOpening}
        <button
          type="button"
          class="inline-flex min-h-11 items-center rounded-md border border-theme-text/75 bg-theme-bg px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed disabled:border-theme-border"
          data-testid="solo-retry-opening"
          disabled={busy}
          onclick={() => void controller.retryOpening()}
        >
          Retry opening
        </button>
      {/if}

      {@render composerForm()}
    </div>
  </div>
{/snippet}

<div class="flex min-h-0 flex-1 flex-col" data-testid="solo-session-view">
  {@render statusBar()}
  {@render transcriptRegion()}
  {@render dockRegion()}
</div>
