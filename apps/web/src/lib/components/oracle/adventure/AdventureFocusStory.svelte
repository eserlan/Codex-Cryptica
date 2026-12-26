<script lang="ts">
  import { tick, type Snippet } from "svelte";
  import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
  import type { AdventureFocusCompletion } from "./adventure-focus-completion.svelte.js";
  import AdventureScenarioControls from "./AdventureScenarioControls.svelte";
  import AdventurePlay from "./AdventurePlay.svelte";
  import AdventureRollPrompt from "./AdventureRollPrompt.svelte";
  import AdventureEsserStrikes from "./AdventureEsserStrikes.svelte";
  import AdventureCompletionPanel from "./AdventureCompletionPanel.svelte";
  import AdventureComposer from "./AdventureComposer.svelte";
  let {
    manager,
    completion,
    phone,
    keyboardOpen,
    focusElement,
    onPromoteToVault,
    onViewportElement,
    onProgrammaticScroll,
    latestTurnActions,
  }: {
    manager: AdventureManager;
    completion: AdventureFocusCompletion;
    phone: boolean;
    keyboardOpen: boolean;
    focusElement?: HTMLElement;
    onPromoteToVault?: () => void;
    onViewportElement?: (element: HTMLElement | undefined) => void;
    onProgrammaticScroll?: (
      targetTop: number,
      behavior: "auto" | "smooth",
    ) => void;
    latestTurnActions?: Snippet<
      [turn: NonNullable<AdventureManager["transcript"]>["turns"][number]]
    >;
  } = $props();
  let playViewport = $state<HTMLElement>();
  let pinnedToBottom = true;
  let followingProgrammaticScroll = false;
  const pendingCompletion = $derived(completion.pending);
  const transcriptLength = $derived(manager.transcript?.turns.length ?? 0);
  const pendingRollId = $derived(manager.session?.pendingRoll?.id ?? null);
  const oocEventVersion = $derived(
    (manager.oocExchanges ?? manager.session?.oocExchanges ?? [])
      .map((item) => `${item.id}:${item.status}`)
      .join(","),
  );
  const visibleEventVersion = $derived(
    `${transcriptLength}:${manager.phase}:${pendingRollId ?? ""}:${manager.streamedNarration?.length ?? 0}:${oocEventVersion}:${manager.oocGenerating ? "1" : "0"}`,
  );

  function handleViewportScroll(): void {
    if (!playViewport) return;
    const gap =
      playViewport.scrollHeight -
      playViewport.scrollTop -
      playViewport.clientHeight;
    if (followingProgrammaticScroll) {
      if (gap <= 64) followingProgrammaticScroll = false;
      return;
    }
    pinnedToBottom = gap <= 64;
  }

  function handleUserScrollIntent(event: Event): void {
    if (
      !playViewport ||
      !(event.target instanceof Node) ||
      !playViewport.contains(event.target)
    ) {
      return;
    }
    followingProgrammaticScroll = false;
    handleViewportScroll();
  }

  function handleViewportKeydown(event: KeyboardEvent): void {
    if (
      [
        "ArrowUp",
        "ArrowDown",
        "PageUp",
        "PageDown",
        "Home",
        "End",
        " ",
      ].includes(event.key)
    ) {
      handleUserScrollIntent(event);
    }
  }

  function handleViewportPointerDown(event: PointerEvent): void {
    if (!playViewport || event.target !== playViewport) return;
    const scrollbarWidth = playViewport.offsetWidth - playViewport.clientWidth;
    if (scrollbarWidth <= 0) return;
    const { left, right } = playViewport.getBoundingClientRect();
    if (
      event.clientX <= left + scrollbarWidth ||
      event.clientX >= right - scrollbarWidth
    ) {
      handleUserScrollIntent(event);
    }
  }

  $effect(() => {
    const element = playViewport;
    onViewportElement?.(element);
    return () => {
      onViewportElement?.(undefined);
    };
  });

  $effect.pre(() => {
    // These are the player-visible events that can add content below the
    // current viewport: a new turn, generation state, or a pending roll.
    const _event = visibleEventVersion;
    if (!playViewport || !pinnedToBottom) return;
    void tick().then(() => {
      if (!playViewport || !pinnedToBottom) return;
      const behavior = window.matchMedia?.("(prefers-reduced-motion: reduce)")
        .matches
        ? "auto"
        : "smooth";
      followingProgrammaticScroll = behavior === "smooth";
      onProgrammaticScroll?.(playViewport.scrollHeight, behavior);
      playViewport.scrollTo?.({ top: playViewport.scrollHeight, behavior });
    });
  });
</script>

<svelte:window
  onpointerdown={handleViewportPointerDown}
  onwheel={handleUserScrollIntent}
  ontouchstart={handleUserScrollIntent}
  onkeydown={handleViewportKeydown}
/>

<div
  class="flex min-h-0 min-w-0 flex-1 flex-col"
  data-testid="adventure-play-column"
>
  <main
    class="adventure-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary sm:p-4 @4xl:p-6"
    tabindex="-1"
    bind:this={playViewport}
    onscroll={handleViewportScroll}
    data-testid="adventure-play-viewport"
  >
    <div class="mx-auto max-w-3xl space-y-4">
      <AdventureScenarioControls {manager} />
      <AdventurePlay
        {manager}
        showComposer={false}
        getScrollContainer={() => playViewport}
        {latestTurnActions}
      />
      <AdventureRollPrompt {manager} />
      <AdventureEsserStrikes {manager} />
      {#if pendingCompletion}
        <AdventureCompletionPanel
          completion={pendingCompletion}
          continuationSet={completion.continuations}
          readOnly={manager.readOnly}
          busy={completion.busy}
          onContinue={() =>
            completion.continueExploring(pendingCompletion.eventId)}
          onFindAnother={() =>
            completion.findAnother(pendingCompletion.eventId)}
          onFinish={() => completion.finish(pendingCompletion.eventId)}
          onLaunchContinuation={(candidate) =>
            completion.launch(pendingCompletion.eventId, candidate)}
          {onPromoteToVault}
          onReturnToWorkspace={() => void manager.close()}
        />
      {/if}
    </div>
  </main>
  <!-- The composer stays outside the story scroll, visible above the keyboard
     and mobile safe area. Never remount it across generation/roll phases. -->
  <AdventureComposer
    {manager}
    {phone}
    {keyboardOpen}
    suggestionChips={!phone}
    overlayHost={focusElement}
  />
</div>
