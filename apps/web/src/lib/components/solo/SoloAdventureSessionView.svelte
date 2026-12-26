<script lang="ts">
  import { onDestroy, tick, type Snippet } from "svelte";
  import AdventureRollPrompt from "#lib/components/oracle/adventure/AdventureRollPrompt.svelte";
  import AdventureLatestTurnActions from "#lib/components/oracle/adventure/AdventureLatestTurnActions.svelte";
  import AdventureTranscriptList from "#lib/components/oracle/adventure/AdventureTranscriptList.svelte";
  import { computeTurnSceneTransitions } from "#lib/components/oracle/adventure/adventure-scene-transitions.js";
  import AdventurePlayShell from "#lib/components/oracle/adventure/AdventurePlayShell.svelte";
  import AdventureResourceCounters from "#lib/components/oracle/adventure/AdventureResourceCounters.svelte";
  import { AdventureFocusViewport } from "#lib/components/oracle/adventure/adventure-focus-viewport.svelte.js";
  import { AdventurePlayLayout } from "#lib/components/oracle/adventure/adventure-play-layout.svelte.js";
  import AdventureTurnArtwork from "#lib/components/oracle/adventure/artwork/AdventureTurnArtwork.svelte";
  import {
    SoloAdventureArtwork,
    toTurnArtworkReveal,
  } from "./solo-adventure-artwork.svelte.js";
  import SoloAdventureComposer from "./SoloAdventureComposer.svelte";
  import SoloAdventureCompletionPanel from "./SoloAdventureCompletionPanel.svelte";
  import SoloAdventureScenePanel from "./SoloAdventureScenePanel.svelte";
  import SoloAdventureSessionStatusBar from "./SoloAdventureSessionStatusBar.svelte";
  import { SoloAdventureCompletionController } from "./solo-adventure-completion.svelte.js";
  import {
    deriveSoloPlayerJournal,
    type SoloStructuredCharacterInput,
  } from "./solo-player-journal.js";
  import type { SoloAdventureSessionController } from "./solo-adventure-session.svelte.js";
  import type {
    SoloPlayerOocExchange,
    SoloPlayerTurn,
    SoloPlayerView,
  } from "./solo-player-view.js";

  let {
    controller,
    statusActions,
    structuredCharacter = null,
    onNavigateToFullGm,
    latestTurnActions,
  }: {
    controller: SoloAdventureSessionController;
    statusActions?: Snippet;
    structuredCharacter?: SoloStructuredCharacterInput | null;
    onNavigateToFullGm?: (url: string) => void | Promise<void>;
    latestTurnActions?: Snippet<[turn: SoloPlayerTurn]>;
  } = $props();

  let sceneDetailsOpen = $state(false);
  const artwork = new SoloAdventureArtwork();

  onDestroy(() => artwork.destroy());

  $effect(() => {
    void artwork.enabled;
    artwork.sync();
  });

  const manager = $derived(controller.manager);
  const rawReveals = $derived(artwork.computeRawReveals(manager.session));
  const view = $derived(controller.projectPlayerView(rawReveals));
  const completion = new SoloAdventureCompletionController(
    () => controller,
    () => view,
    () => {
      layout.story.restore(layout.story.scrollTop);
      layout.story.element?.focus({ preventScroll: true });
    },
  );
  const journal = $derived(
    view
      ? deriveSoloPlayerJournal({
          session: manager.session,
          view,
          structuredCharacter,
        })
      : null,
  );
  const turns = $derived(view?.transcript ?? []);
  const oocExchanges = $derived(view?.oocExchanges ?? []);
  const busy = $derived(
    controller.reloading ||
      controller.completionMutationPending ||
      manager.phase === "generating" ||
      Boolean(manager.oocGenerating) ||
      Boolean(manager.rollMutationPending) ||
      Boolean(manager.rewinding),
  );
  const locationText = $derived(view?.location ?? null);
  const elapsedLabel = $derived(view?.elapsedLabel ?? null);
  const latestSuggestions = $derived(turns.at(-1)?.suggestedActions ?? []);
  const allowedPlaceNames = $derived(
    new Set([
      ...(view?.location ? [view.location.toLowerCase()] : []),
      ...(view?.knownPlaces ?? []).flatMap((place) => [
        place.name.toLowerCase(),
        ...place.aliases.map((alias) => alias.toLowerCase()),
      ]),
    ]),
  );
  const sceneTransitions = $derived(
    computeTurnSceneTransitions(manager.session),
  );
  const visibleEventVersion = $derived(
    `${turns.length}:${manager.phase}:${manager.session?.pendingRoll?.id ?? ""}:${manager.streamedNarration?.length ?? 0}:${oocExchanges.map((item) => `${item.id}:${item.status}`).join(",")}:${completion.pending?.eventId ?? ""}`,
  );
  const layout = new AdventurePlayLayout(
    () => ({
      sessionId: manager.session?.id ?? null,
      contentVersion: visibleEventVersion,
      hasStory: Boolean(manager.session),
      headerForceVisible:
        Boolean(controller.hasUnsavedProgress) ||
        controller.switchingToFullGm ||
        manager.readOnly,
      headerPaused: sceneDetailsOpen,
      hasOpenOverlay: hasOpenModalDialog,
    }),
    () => new AdventureFocusViewport(undefined, undefined, "inline"),
  );
  const { viewport, header: headerScroll } = layout;
  const phone = $derived(viewport.phone);
  const rootEl = $derived(viewport.element);

  function hasOpenModalDialog(): boolean {
    if (layout.lightbox.show) return true;
    const selector = '[role="dialog"][aria-modal="true"]'; // ui-check-ignore: CSS selector querying open modal dialogs for Escape precedence, not dialog markup
    return Boolean(document.querySelector(selector));
  }

  function handleWindowKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    const pending = completion.pending;
    if (
      !pending ||
      completion.busy ||
      controller.completionMutationPending ||
      manager.oocGenerating ||
      hasOpenModalDialog()
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    void completion.continueExploring(pending.eventId);
  }

  function safeSceneTransition(sequence: number): string | null {
    const label = sceneTransitions.get(sequence)?.trim();
    if (!label) return null;
    return allowedPlaceNames.has(label.toLowerCase()) ? label : null;
  }

  const resolvedRollsBySequence = $derived.by(() => {
    const map = new Map<
      number,
      (typeof manager.rollHistory)[number]["resolvedRoll"]
    >();
    for (const entry of manager.rollHistory) {
      map.set(entry.turn.sequence, entry.resolvedRoll);
    }
    return map;
  });
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#snippet oocExchangeItem(exchange: SoloPlayerOocExchange)}
  <article
    class="space-y-2 rounded-xl border border-dashed border-theme-text/75 bg-theme-surface/70 p-3.5 text-theme-text sm:p-4"
    data-testid="solo-ooc-exchange"
  >
    <header class="flex flex-wrap items-center justify-between gap-2">
      <span
        class="inline-flex items-center gap-1.5 rounded-full border border-theme-text/75 bg-theme-bg px-2.5 py-0.5 text-xs font-semibold text-theme-text"
      >
        <span
          aria-hidden="true"
          class="icon-[lucide--message-circle-question] h-3.5 w-3.5"
        ></span>
        <span>Ask GM · Out of character</span>
      </span>
      <span class="text-xs text-theme-text">
        No game time elapsed · No story changes
      </span>
    </header>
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
          {exchange.errorMessage ?? "Couldn't answer that question right now."}
        </p>
        {#if !manager.readOnly}
          <button
            type="button"
            data-testid="solo-ooc-retry"
            class="inline-flex min-h-11 items-center rounded-md border border-theme-text/75 bg-theme-bg px-3 py-1.5 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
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

{#snippet defaultLatestTurnActions(turn: SoloPlayerTurn)}
  <AdventureLatestTurnActions
    visible={Boolean(manager.canRewindLatestTurn)}
    {busy}
    readOnly={Boolean(manager.readOnly)}
    playerAction={turn.playerAction}
    testIdPrefix="solo-rewind"
    onUndo={async () => {
      const ok = await controller.undoLatestTurn();
      if (ok && !phone) {
        await tick();
        document
          .querySelector<HTMLTextAreaElement>("#solo-composer-input")
          ?.focus();
      }
    }}
    onEditAndRerun={(edited) => controller.editAndRerunLatestTurn(edited)}
    onRegenerate={() => controller.regenerateLatestTurn()}
  />
{/snippet}

{#snippet characterTools()}
  <AdventureResourceCounters {manager} counters={journal?.counters ?? []} />
{/snippet}

{#snippet header()}
  <SoloAdventureSessionStatusBar
    {controller}
    {phone}
    {locationText}
    situation={view?.situation ?? null}
    turnCount={turns.length}
    {elapsedLabel}
    {journal}
    overlayHost={rootEl}
    {statusActions}
    getScrollTop={() => layout.story.scrollTop}
    onCloseRestore={layout.story.restore}
    characterTools={manager.readOnly ? undefined : characterTools}
    {onNavigateToFullGm}
    collapsed={headerScroll.hidden}
    animating={headerScroll.animating}
    heightPx={headerScroll.heightPx}
    bind:collapseWrapElement={headerScroll.collapseWrapElement}
    bind:headerElement={headerScroll.headerElement}
    onHeaderFocusIn={() => headerScroll.handleHeaderFocusIn()}
    onSceneDetailsToggle={(open) => (sceneDetailsOpen = open)}
  />
{/snippet}

{#snippet sidebar(playerView: SoloPlayerView)}
  <SoloAdventureScenePanel view={playerView} display={artwork.display} />
{/snippet}

{#snippet story()}
  <AdventureTranscriptList
    sessionId={manager.session?.id ?? null}
    {turns}
    {oocExchanges}
    isGenerating={manager.phase === "generating"}
    streamedNarration={manager.streamedNarration ?? ""}
    pendingPlayerAction={manager.session?.pendingRoll?.playerAction ??
      manager.draft ??
      ""}
    getRoll={(sequence) => resolvedRollsBySequence.get(sequence)}
    getSceneTransition={safeSceneTransition}
    getScrollContainer={() => layout.story.element}
    turnTestId="solo-turn"
    sceneTransitionTestId="solo-scene-transition"
    showEarlierTestId="solo-show-earlier-turns"
    streamPreviewTestId="solo-stream-preview"
    writingSrLabel="Game Master is writing…"
    latestTurnActions={latestTurnActions ?? defaultLatestTurnActions}
  >
    {#snippet turnArtwork(turn)}
      {@const reveal = view?.artworkByTurn[turn.sequence]}
      {#if reveal && artwork.display}
        <AdventureTurnArtwork
          reveal={toTurnArtworkReveal(reveal)}
          display={artwork.display}
          resolve={() => undefined}
          alwaysShowCards
        />
      {/if}
    {/snippet}
    {#snippet renderOoc(exchange)}
      {@render oocExchangeItem(exchange)}
    {/snippet}
  </AdventureTranscriptList>

  {#if manager.session?.pendingRoll}
    <AdventureRollPrompt
      {manager}
      manualResolve={manager.phase === "ready-to-resolve" &&
        !manager.rollMutationPending}
      resolveDisabled={busy}
      onResolveRoll={() => controller.resolvePendingRoll()}
    />
  {/if}

  {#if manager.phase === "package-unavailable"}
    <section
      role="alert"
      data-testid="solo-package-unavailable"
      class="space-y-3 rounded-xl border border-theme-danger bg-theme-surface p-4 text-sm text-theme-text"
    >
      <p class="font-semibold">
        This adventure's package is missing or changed on this device.
      </p>
      <p>
        Your story history is preserved read-only. Re-check storage or return to
        your solo library to start another adventure.
      </p>
      <div class="flex flex-wrap gap-2">
        <button
          type="button"
          class="inline-flex min-h-11 items-center rounded-md border border-theme-text/75 bg-theme-bg px-3 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
          data-testid="solo-package-recheck"
          onclick={() => void controller.retryPackageCheck()}
        >
          Check again
        </button>
        <button
          type="button"
          class="inline-flex min-h-11 items-center rounded-md border border-theme-text/75 bg-theme-bg px-3 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
          onclick={() => void controller.closeSession()}
        >
          Return to solo library
        </button>
      </div>
    </section>
  {/if}

  <SoloAdventureCompletionPanel
    {controller}
    {completion}
    overlayHost={rootEl}
    getScrollTop={() => layout.story.scrollTop}
    onCloseRestore={layout.story.restore}
    {onNavigateToFullGm}
  />
{/snippet}

{#snippet composer()}
  <SoloAdventureComposer
    {controller}
    {phone}
    keyboardOpen={viewport.keyboard.keyboardOpen}
    suggestions={latestSuggestions}
    overlayHost={rootEl}
    status={view?.status ?? "active"}
  />
{/snippet}

<AdventurePlayShell
  spoilerShield="strict"
  label={view?.accessibleName ?? "Solo adventure"}
  playerView={view}
  {layout}
  {header}
  {sidebar}
  {story}
  {composer}
/>
