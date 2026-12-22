<script lang="ts">
  import { onDestroy, tick, type Snippet } from "svelte";
  import "#lib/components/oracle/adventure/adventure-focus-scrollbar.css";
  import AdventureNarrativeTurn from "#lib/components/oracle/adventure/AdventureNarrativeTurn.svelte";
  import AdventureRollPrompt from "#lib/components/oracle/adventure/AdventureRollPrompt.svelte";
  import { computeTurnSceneTransitions } from "#lib/components/oracle/adventure/adventure-scene-transitions.js";
  import { AdventureHeaderScroll } from "#lib/components/oracle/adventure/adventure-header-scroll.svelte.js";
  import { bodyPortal } from "#lib/components/oracle/adventure/adventure-phone-surface.js";
  import AdventureArtworkLightbox from "#lib/components/oracle/adventure/artwork/AdventureArtworkLightbox.svelte";
  import {
    AdventureLightboxController,
    setAdventureLightbox,
  } from "#lib/components/oracle/adventure/artwork/adventure-artwork-lightbox.svelte.js";
  import AdventureTurnArtwork from "#lib/components/oracle/adventure/artwork/AdventureTurnArtwork.svelte";
  import { KeyboardInset } from "#lib/services/help-assistant/keyboard-inset.svelte.js";
  import {
    SoloAdventureArtwork,
    toTurnArtworkReveal,
  } from "./solo-adventure-artwork.svelte.js";
  import SoloAdventureComposer from "./SoloAdventureComposer.svelte";
  import SoloAdventureCompletionPanel from "./SoloAdventureCompletionPanel.svelte";
  import SoloAdventureJournal from "./SoloAdventureJournal.svelte";
  import SoloAdventureSecondaryMenu from "./SoloAdventureSecondaryMenu.svelte";
  import { SoloAdventureCompletionController } from "./solo-adventure-completion.svelte.js";
  import {
    deriveSoloPlayerJournal,
    type SoloStructuredCharacterInput,
  } from "./solo-player-journal.js";
  import type { SoloAdventureSessionController } from "./solo-adventure-session.svelte.js";
  import type {
    SoloPlayerOocExchange,
    SoloPlayerTurn,
  } from "./solo-player-view.js";

  let {
    controller,
    statusActions,
    structuredCharacter = null,
    onNavigateToFullGm,
  }: {
    controller: SoloAdventureSessionController;
    statusActions?: Snippet;
    structuredCharacter?: SoloStructuredCharacterInput | null;
    onNavigateToFullGm?: (url: string) => void | Promise<void>;
  } = $props();

  const TRANSCRIPT_PAGE_SIZE = 40;

  let rootEl = $state<HTMLElement>();
  let playViewport = $state<HTMLElement>();
  let phone = $state(false);
  let visibleTurnLimit = $state(TRANSCRIPT_PAGE_SIZE);
  let sceneDetailsOpen = $state(false);
  let sceneDetailsEl = $state<HTMLDetailsElement>();
  let sceneSummaryEl = $state<HTMLElement>();
  let pinnedToBottom = true;
  let followingProgrammaticScroll = false;

  const keyboard = new KeyboardInset();
  const artwork = new SoloAdventureArtwork();
  const artworkLightbox = setAdventureLightbox(
    new AdventureLightboxController(),
  );

  onDestroy(() => artwork.destroy());

  $effect(() => {
    const query = window.matchMedia?.("(max-width: 639px)");
    if (!query) return;
    phone = query.matches;
    const onChange = (event: MediaQueryListEvent) => (phone = event.matches);
    query.addEventListener?.("change", onChange);
    return () => query.removeEventListener?.("change", onChange);
  });

  $effect(() => {
    if (phone) return keyboard.start();
  });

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
      restoreStoryAfterPanel(playViewport?.scrollTop ?? 0);
      playViewport?.focus({ preventScroll: true });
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
      Boolean(manager.rollMutationPending),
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
    const _sessionId = manager.session?.id ?? "";
    visibleTurnLimit = TRANSCRIPT_PAGE_SIZE;
  });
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
  const keyboardOverlays = $derived(
    phone && keyboard.visibleHeight > 0 && keyboard.inset > 0,
  );
  const keyboardStyle = $derived(
    keyboardOverlays
      ? `position: fixed; left: 0; right: 0; top: ${keyboard.offsetTop}px; height: ${keyboard.visibleHeight}px; max-height: ${keyboard.visibleHeight}px; z-index: 20;`
      : undefined,
  );
  const visibleEventVersion = $derived(
    `${turns.length}:${manager.phase}:${manager.session?.pendingRoll?.id ?? ""}:${manager.streamedNarration?.length ?? 0}:${oocExchanges.map((item) => `${item.id}:${item.status}`).join(",")}:${completion.pending?.eventId ?? ""}`,
  );
  const keyboardVersion = $derived(
    `${keyboard.keyboardOpen ? "1" : "0"}:${keyboard.visibleHeight}:${keyboard.offsetTop}:${keyboard.inset}`,
  );
  const hasPhoneSceneDetails = $derived(
    phone && Boolean(locationText || view?.situation || elapsedLabel),
  );

  $effect(() => {
    if (!hasPhoneSceneDetails && sceneDetailsOpen) {
      sceneDetailsOpen = false;
    }
  });

  const headerScroll = new AdventureHeaderScroll(() => ({
    enabled: phone && Boolean(manager.session),
    sessionId: manager.session?.id ?? null,
    forceVisible:
      Boolean(controller.hasUnsavedProgress) ||
      controller.switchingToFullGm ||
      manager.readOnly,
    paused:
      (sceneDetailsOpen && Boolean(sceneDetailsEl?.open)) ||
      artworkLightbox.show,
    hasOpenOverlay: () => hasOpenModalDialog(),
    contentVersion: visibleEventVersion,
    keyboardVersion,
  }));

  function handleSceneDetailsKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape" && sceneDetailsEl?.open) {
      event.preventDefault();
      sceneDetailsEl.open = false;
      sceneSummaryEl?.focus();
    }
  }

  function hasOpenModalDialog(): boolean {
    if (artworkLightbox.show) return true;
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

  function oocForSlot(slot: number) {
    return oocByTurnSlot.get(slot) ?? [];
  }

  function isNearViewportBottom(el: HTMLElement): boolean {
    return el.scrollHeight - el.scrollTop - el.clientHeight <= 64;
  }

  $effect(() => {
    headerScroll.viewportElement = playViewport;
  });

  function handleViewportScroll(): void {
    if (!playViewport) return;
    const atBottom = isNearViewportBottom(playViewport);
    if (followingProgrammaticScroll) {
      if (atBottom) followingProgrammaticScroll = false;
      return;
    }
    pinnedToBottom = atBottom;
  }

  function releaseAutoFollow(event: Event): void {
    const inside =
      playViewport &&
      event.target instanceof Node &&
      playViewport.contains(event.target);
    if (!inside) return;
    followingProgrammaticScroll = false;
    handleViewportScroll();
  }

  async function followLatestContent(): Promise<void> {
    await tick();
    if (!playViewport || !pinnedToBottom) return;
    const reduceMotion = Boolean(
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    );
    followingProgrammaticScroll = !reduceMotion;
    playViewport.scrollTo?.({
      top: playViewport.scrollHeight,
      behavior: reduceMotion ? "auto" : "smooth",
    });
  }

  function restoreStoryAfterPanel(savedScrollTop: number): void {
    if (playViewport) {
      playViewport.scrollTop = savedScrollTop;
      pinnedToBottom = isNearViewportBottom(playViewport);
    }
  }

  $effect.pre(() => {
    const _event = visibleEventVersion;
    if (playViewport && pinnedToBottom) void followLatestContent();
  });
</script>

<svelte:window
  onwheel={releaseAutoFollow}
  ontouchstart={releaseAutoFollow}
  onkeydown={handleWindowKeydown}
/>

{#snippet desktopStatusMeta()}
  <div class="hidden min-w-0 flex-wrap items-center gap-x-4 gap-y-1 sm:flex">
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
    {#if elapsedLabel}
      <span data-testid="solo-elapsed-time">
        {elapsedLabel} elapsed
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

{#snippet phoneStatusMeta()}
  <div class="flex min-w-0 flex-1 items-center gap-2 sm:hidden">
    <span class="truncate text-xs font-medium text-theme-text">
      {turns.length}
      {turns.length === 1 ? "turn" : "turns"}{elapsedLabel
        ? ` · ${elapsedLabel}`
        : ""}
    </span>
    {#if controller.hasUnsavedProgress}
      <span
        role="status"
        class="shrink-0 rounded-full border border-theme-danger px-2 py-0.5 text-xs font-semibold text-theme-text"
      >
        Unsaved
      </span>
    {/if}
  </div>
{/snippet}

{#snippet statusActionsRow()}
  {#if journal || controller.switchingToFullGm || statusActions}
    <div class="flex shrink-0 items-center gap-2">
      {#if journal}
        <SoloAdventureJournal
          {journal}
          overlayHost={rootEl}
          getScrollTop={() => playViewport?.scrollTop ?? 0}
          onCloseRestore={restoreStoryAfterPanel}
        />
      {/if}
      {#if journal || controller.switchingToFullGm}
        <SoloAdventureSecondaryMenu
          {controller}
          overlayHost={rootEl}
          getScrollTop={() => playViewport?.scrollTop ?? 0}
          onCloseRestore={restoreStoryAfterPanel}
          {onNavigateToFullGm}
        />
      {/if}
      {#if statusActions}
        {@render statusActions()}
      {/if}
    </div>
  {/if}
{/snippet}

{#snippet phoneSceneDetails()}
  {#if phone && (locationText || view?.situation || elapsedLabel)}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <details
      bind:this={sceneDetailsEl}
      class="group border-b border-theme-border bg-theme-surface/60 sm:hidden"
      data-testid="solo-scene-details"
      ontoggle={() => (sceneDetailsOpen = Boolean(sceneDetailsEl?.open))}
      onkeydown={handleSceneDetailsKeydown}
    >
      <summary
        bind:this={sceneSummaryEl}
        aria-label={`Scene details: ${locationText ?? "Current situation"}`}
        title={locationText ?? "Current situation"}
        class="flex min-h-10 cursor-pointer list-none items-center gap-1.5 px-3 py-1.5 text-xs text-theme-text transition-colors hover:bg-theme-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-theme-primary [&::-webkit-details-marker]:hidden"
      >
        <span
          class="icon-[lucide--map-pin] h-3.5 w-3.5 shrink-0 text-theme-primary"
          aria-hidden="true"
        ></span>
        <span class="min-w-0 flex-1 truncate font-medium">
          {locationText ?? "Current situation"}
        </span>
        <span
          class="icon-[lucide--chevron-down] h-3.5 w-3.5 shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
          aria-hidden="true"
        ></span>
      </summary>
      <div
        class="max-h-[min(32dvh,16rem)] space-y-1.5 overflow-y-auto overscroll-contain border-t border-theme-border bg-theme-surface px-3 py-2.5 text-sm text-theme-text"
      >
        {#if locationText}
          <p class="break-words">
            <span class="font-semibold">Location:</span>
            {locationText}
          </p>
        {/if}
        {#if view?.situation}
          <p class="break-words">{view.situation}</p>
        {/if}
        {#if elapsedLabel}
          <p class="text-xs">{elapsedLabel} elapsed</p>
        {/if}
      </div>
    </details>
  {/if}
{/snippet}

{#snippet statusBar()}
  {@const isCollapsed = phone && headerScroll.hidden}
  <div class="shrink-0 bg-theme-surface" data-testid="solo-session-chrome">
    <div
      bind:this={headerScroll.collapseWrapElement}
      data-testid="solo-status-row"
      data-collapsed={isCollapsed ? "true" : "false"}
      inert={isCollapsed}
      class={[
        "flex flex-col justify-end",
        phone && (headerScroll.hidden || headerScroll.animating)
          ? "overflow-hidden"
          : "",
        isCollapsed ? "pointer-events-none" : "",
      ]}
      style:height={phone && headerScroll.heightPx !== null
        ? `${headerScroll.heightPx}px`
        : undefined}
      onfocusin={() => {
        if (phone) headerScroll.handleHeaderFocusIn();
      }}
    >
      <div
        bind:this={headerScroll.headerElement}
        class="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-theme-border bg-theme-surface px-3 py-1.5 text-xs text-theme-text sm:px-4 sm:py-2 sm:text-sm"
        data-testid="solo-session-status"
      >
        {@render desktopStatusMeta()}
        {@render phoneStatusMeta()}
        {@render statusActionsRow()}
      </div>
    </div>
    {@render phoneSceneDetails()}
  </div>
{/snippet}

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

{#snippet turnBlock(turn: SoloPlayerTurn, slot: number)}
  {@const transition = safeSceneTransition(turn.sequence)}
  {@const turnArtwork = view?.artworkByTurn[turn.sequence]}
  <div class="space-y-3" data-testid="solo-turn">
    {#if transition}
      <div
        class="flex items-center gap-3 py-1"
        role="separator"
        aria-label={`Scene transition: ${transition}`}
        data-testid="solo-scene-transition"
      >
        <div class="h-px flex-1 bg-theme-border/60" aria-hidden="true"></div>
        <span
          class="inline-flex max-w-[80%] items-center gap-1.5 rounded-full border border-theme-border/60 bg-theme-surface px-2.5 py-0.5 text-xs font-medium text-theme-text"
        >
          <span
            aria-hidden="true"
            class="icon-[lucide--map-pin] h-3.5 w-3.5 shrink-0 text-theme-primary"
          ></span>
          <span class="truncate">{transition}</span>
        </span>
        <div class="h-px flex-1 bg-theme-border/60" aria-hidden="true"></div>
      </div>
    {/if}
    <AdventureNarrativeTurn
      {turn}
      roll={resolvedRollsBySequence.get(turn.sequence)}
    />
    {#if turnArtwork && artwork.display}
      <AdventureTurnArtwork
        reveal={toTurnArtworkReveal(turnArtwork)}
        display={artwork.display}
        resolve={() => undefined}
        alwaysShowCards
      />
    {/if}
    {#each oocForSlot(slot) as exchange (exchange.id)}
      {@render oocExchangeItem(exchange)}
    {/each}
  </div>
{/snippet}

{#snippet transcriptRegion()}
  <div
    bind:this={playViewport}
    onscroll={handleViewportScroll}
    tabindex="0"
    role="region"
    class="adventure-scrollbar min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-3 py-4 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-theme-primary sm:px-4 sm:py-6"
    aria-live="polite"
    aria-label="Adventure transcript"
    data-testid="solo-session-transcript"
  >
    <div class="mx-auto max-w-3xl space-y-5">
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
        {@render turnBlock(turn, startTurnIndex + localIndex + 1)}
      {/each}

      {#if manager.phase === "generating" && manager.streamedNarration}
        <div data-testid="solo-stream-preview">
          <p class="sr-only">Game Master is writing…</p>
          <AdventureNarrativeTurn
            turn={{ playerAction: "", narration: manager.streamedNarration }}
            streaming
          />
        </div>
      {/if}

      {#if manager.session?.pendingRoll}
        <AdventureRollPrompt
          {manager}
          manualResolve={true}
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
            Your story history is preserved read-only. Re-check storage or
            return to your solo library to start another adventure.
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
        getScrollTop={() => playViewport?.scrollTop ?? 0}
        onCloseRestore={restoreStoryAfterPanel}
        {onNavigateToFullGm}
      />
    </div>
  </div>
{/snippet}

<div
  bind:this={rootEl}
  class="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden bg-theme-bg"
  style={keyboardStyle}
  role="region"
  aria-label={view?.accessibleName ?? "Solo adventure"}
  data-testid="solo-session-view"
>
  {@render statusBar()}
  {@render transcriptRegion()}
  <SoloAdventureComposer
    {controller}
    {phone}
    keyboardOpen={keyboard.keyboardOpen}
    suggestions={latestSuggestions}
    overlayHost={rootEl}
    status={view?.status ?? "active"}
  />
  <div class="contents" use:bodyPortal={true}>
    <AdventureArtworkLightbox controller={artworkLightbox} />
  </div>
</div>
