<script module lang="ts">
  export const TRANSCRIPT_PAGE_SIZE = 40;

  export interface TranscriptTurnItem {
    sequence: number;
    playerAction: string;
    narration: string;
  }

  export interface TranscriptOocItem {
    id: string;
    afterTurnCount: number;
  }
</script>

<script
  lang="ts"
  generics="TTurn extends TranscriptTurnItem, TOoc extends TranscriptOocItem"
>
  import { tick, type Snippet } from "svelte";
  import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
  import AdventureNarrativeTurn from "./AdventureNarrativeTurn.svelte";

  let {
    sessionId = null,
    turns,
    oocExchanges,
    isGenerating = false,
    streamedNarration = "",
    pendingPlayerAction = "",
    getRoll,
    getSceneTransition,
    getScrollContainer,
    turnTestId,
    sceneTransitionTestId = "adventure-scene-transition",
    showEarlierTestId = "adventure-show-earlier-turns",
    streamPreviewTestId = "adventure-stream-preview",
    writingSrLabel = "Oracle is writing…",
    renderOoc,
    turnArtwork,
    latestTurnActions,
    statusBanner,
  }: {
    sessionId?: string | null;
    turns: readonly TTurn[];
    oocExchanges: readonly TOoc[];
    isGenerating?: boolean;
    streamedNarration?: string;
    pendingPlayerAction?: string;
    getRoll?: (
      sequence: number,
    ) => AdventureManager["rollHistory"][number]["resolvedRoll"] | undefined;
    getSceneTransition?: (sequence: number) => string | null;
    getScrollContainer?: () => HTMLElement | undefined;
    turnTestId?: string;
    sceneTransitionTestId?: string;
    showEarlierTestId?: string;
    streamPreviewTestId?: string;
    writingSrLabel?: string;
    renderOoc: Snippet<[exchange: TOoc]>;
    turnArtwork?: Snippet<[turn: TTurn]>;
    latestTurnActions?: Snippet<[turn: TTurn]>;
    statusBanner?: Snippet;
  } = $props();

  let visibleTurnLimit = $state(TRANSCRIPT_PAGE_SIZE);

  $effect(() => {
    const _sessionId = sessionId ?? "";
    visibleTurnLimit = TRANSCRIPT_PAGE_SIZE;
  });

  const startTurnIndex = $derived(Math.max(0, turns.length - visibleTurnLimit));
  const visibleTurns = $derived(turns.slice(startTurnIndex));
  const hiddenTurnCount = $derived(startTurnIndex);

  const oocByTurnSlot = $derived.by(() => {
    const map = new Map<number, TOoc[]>();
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

  function oocForSlot(slot: number): readonly TOoc[] {
    return oocByTurnSlot.get(slot) ?? [];
  }

  async function showEarlierTurns(): Promise<void> {
    const container = getScrollContainer?.();
    const prevHeight = container?.scrollHeight ?? 0;
    const prevTop = container?.scrollTop ?? 0;
    visibleTurnLimit += TRANSCRIPT_PAGE_SIZE;
    if (!container) return;
    await tick();
    container.scrollTop = prevTop + (container.scrollHeight - prevHeight);
  }
</script>

{#snippet sceneTransitionDivider(label: string)}
  <div
    class="flex items-center gap-3 py-1 motion-safe:transition-opacity motion-safe:duration-200 motion-reduce:transition-none"
    role="separator"
    aria-label={`Scene transition: ${label}`}
    data-testid={sceneTransitionTestId}
  >
    <div class="h-px flex-1 bg-theme-border/60" aria-hidden="true"></div>
    <span
      class="inline-flex max-w-[80%] items-center gap-1.5 rounded-full border border-theme-border/60 bg-theme-surface px-2.5 py-0.5 text-xs font-medium text-theme-text"
    >
      <span
        aria-hidden="true"
        class="icon-[lucide--map-pin] h-3.5 w-3.5 shrink-0 text-theme-primary"
      ></span>
      <span class="truncate">{label}</span>
    </span>
    <div class="h-px flex-1 bg-theme-border/60" aria-hidden="true"></div>
  </div>
{/snippet}

{#snippet turnBlock(turn: TTurn, localIndex: number)}
  {@const globalIndex = startTurnIndex + localIndex}
  {@const isLastTurn = globalIndex === turns.length - 1}
  {@const sceneTransition = getSceneTransition?.(turn.sequence) ?? null}
  <div class="space-y-3" data-testid={turnTestId}>
    {#if sceneTransition}
      {@render sceneTransitionDivider(sceneTransition)}
    {/if}
    <AdventureNarrativeTurn {turn} roll={getRoll?.(turn.sequence)} />
    {#if turnArtwork}
      {@render turnArtwork(turn)}
    {/if}
    {#if isLastTurn && latestTurnActions}
      {@render latestTurnActions(turn)}
    {/if}
    {#each oocForSlot(globalIndex + 1) as exchange (exchange.id)}
      {@render renderOoc(exchange)}
    {/each}
  </div>
{/snippet}

{#if hiddenTurnCount > 0}
  <button
    type="button"
    class="inline-flex min-h-11 items-center rounded-md border border-theme-text/75 bg-theme-bg px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
    data-testid={showEarlierTestId}
    onclick={() => void showEarlierTurns()}
  >
    Show earlier turns ({hiddenTurnCount} hidden)
  </button>
{/if}

{#if startTurnIndex === 0}
  {#each oocForSlot(0) as exchange (exchange.id)}
    {@render renderOoc(exchange)}
  {/each}
{/if}

{#each visibleTurns as turn, localIndex (turn.sequence)}
  {@render turnBlock(turn, localIndex)}
{/each}

{#if statusBanner}
  {@render statusBanner()}
{/if}

{#if isGenerating && streamedNarration}
  <div data-testid={streamPreviewTestId}>
    <!-- Same component as a committed turn, so committing swaps content in
         place instead of re-flowing the page (type size, "You" bubble). -->
    <span class="sr-only">{writingSrLabel}</span>
    <AdventureNarrativeTurn
      streaming={true}
      turn={{
        playerAction: pendingPlayerAction,
        narration: streamedNarration,
      }}
    />
  </div>
{/if}
