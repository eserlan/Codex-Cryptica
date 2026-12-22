<script lang="ts">
  import { tick } from "svelte";
  import type { AdventureContinuationCandidate } from "@codex/adventure-engine";
  import { basePath } from "#lib/utils/base-path.js";
  import type { SoloAdventureSessionController } from "./solo-adventure-session.svelte.js";
  import type { SoloAdventureCompletionController } from "./solo-adventure-completion.svelte.js";
  import {
    runConfirmedFullGmSwitch,
    type SoloSwitchMode,
  } from "./solo-full-gm-handoff.js";
  import SoloFullGmSwitchDialog from "./SoloFullGmSwitchDialog.svelte";

  let {
    controller,
    completion,
    overlayHost,
    getScrollTop,
    onCloseRestore,
    onNavigateToFullGm,
  }: {
    controller: SoloAdventureSessionController;
    completion: SoloAdventureCompletionController;
    overlayHost?: HTMLElement;
    getScrollTop?: () => number;
    onCloseRestore?: (savedScrollTop: number) => void;
    onNavigateToFullGm?: (url: string) => void | Promise<void>;
  } = $props();

  let exploreOpen = $state(false);
  let switching = $state(false);
  let waitingForTurn = $state(false);
  let navigating = $state(false);
  let switchError = $state<string | null>(null);
  let savedScrollTop = 0;
  let confirmToken = 0;

  const pending = $derived(completion.pending);
  const recap = $derived(completion.recap);
  const candidates = $derived(completion.candidates);
  const badgeLabel = $derived(
    pending?.result === "achieved" ? "Adventure Complete" : "Arc Concluded",
  );
  const showRelated = $derived(
    !controller.manager.readOnly && candidates.length > 0,
  );

  const primaryBtn =
    "inline-flex min-h-11 items-center gap-1.5 rounded-md bg-theme-primary px-4 py-2 text-sm font-bold text-theme-on-primary transition hover:ring-2 hover:ring-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed";
  const outlinedBtn =
    "inline-flex min-h-11 items-center gap-1.5 rounded-md border border-theme-text/75 bg-theme-bg px-3 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed";

  function openExploreDialog(): void {
    savedScrollTop = getScrollTop ? getScrollTop() : 0;
    switchError = null;
    waitingForTurn = false;
    navigating = false;
    exploreOpen = true;
  }

  function stayInSolo(): void {
    if (navigating) return;
    confirmToken += 1;
    controller.cancelPendingSwitch();
    exploreOpen = false;
    switching = false;
    waitingForTurn = false;
    navigating = false;
    switchError = null;
    const restoreTop = savedScrollTop;
    void tick().then(() => onCloseRestore?.(restoreTop));
  }

  async function confirmExploreWorld(mode: SoloSwitchMode): Promise<void> {
    if (navigating || (switching && mode !== "cancel")) return;
    const token = ++confirmToken;
    switching = true;
    switchError = null;
    try {
      const result = await runConfirmedFullGmSwitch({
        switchFn: (navigate, opts) =>
          controller.switchToFullAiGm(navigate, opts),
        base: basePath(),
        mode,
        onNavigate: onNavigateToFullGm,
        onWaitingChange: (waiting) => {
          if (token === confirmToken) waitingForTurn = waiting;
        },
        onNavigateStart: () => {
          if (token === confirmToken) navigating = true;
        },
      });
      if (token === confirmToken && !result.ok && !result.cancelled) {
        switchError =
          result.error ??
          "Couldn't open full AI GM right now. Your adventure is still open and saved.";
      }
    } finally {
      if (token === confirmToken) {
        waitingForTurn = false;
        navigating = false;
        switching = false;
      }
    }
  }
</script>

{#snippet headerRow(eventId: string, heading: string, isAchieved: boolean)}
  <div class="flex items-start justify-between gap-3">
    <div class="min-w-0 space-y-1">
      <p
        class="inline-flex items-center gap-1.5 rounded-full border border-theme-border bg-theme-bg px-2.5 py-0.5 text-xs font-semibold text-theme-text"
      >
        <span
          aria-hidden="true"
          class={[
            isAchieved ? "icon-[lucide--sparkles]" : "icon-[lucide--flag]",
            "h-3.5 w-3.5 shrink-0",
          ]}
        ></span>
        <span>{badgeLabel}</span>
      </p>
      <h3
        id={`solo-completion-heading-${eventId}`}
        class="font-header text-lg font-bold leading-snug text-theme-text"
      >
        {heading}
      </h3>
    </div>
    <button
      type="button"
      data-testid="solo-completion-dismiss"
      class="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-theme-text/75 bg-theme-bg text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
      aria-label="Dismiss adventure completion"
      disabled={completion.busy}
      onclick={() => void completion.continueExploring(eventId)}
    >
      <span aria-hidden="true" class="icon-[lucide--x] h-4 w-4"></span>
    </button>
  </div>
{/snippet}

{#snippet recapBlock(worldImpacts: string[], unresolved: string[])}
  {#if recap.stats.length > 0}
    <dl
      class="flex flex-wrap gap-2"
      aria-label="Revealed adventure progress"
      data-testid="solo-completion-stats"
    >
      {#each recap.stats as stat (stat.id)}
        <div
          class="inline-flex items-baseline gap-1 rounded-full border border-theme-border bg-theme-bg px-2.5 py-1 text-xs text-theme-text"
        >
          <dt>{stat.label}</dt>
          <dd class="font-bold tabular-nums">{stat.value}</dd>
        </div>
      {/each}
    </dl>
  {/if}
  {#if recap.highlights.length > 0}
    <div class="space-y-1" data-testid="solo-completion-discoveries">
      <p class="text-xs font-semibold tracking-wide text-theme-text uppercase">
        Key discoveries
      </p>
      <ul class="flex flex-wrap gap-1.5 text-xs text-theme-text">
        {#each recap.highlights as item (item)}
          <li
            class="rounded-md border border-theme-border bg-theme-bg px-2 py-1"
          >
            {item}
          </li>
        {/each}
      </ul>
    </div>
  {/if}
  {#if worldImpacts.length > 0}
    <div class="space-y-1.5">
      <p class="text-xs font-semibold tracking-wide text-theme-text uppercase">
        What changed
      </p>
      <ul
        class="space-y-1 text-sm text-theme-text"
        data-testid="solo-completion-impacts"
      >
        {#each worldImpacts as impact (impact)}
          <li class="flex items-start gap-2">
            <span
              aria-hidden="true"
              class="icon-[lucide--check-circle-2] mt-0.5 h-4 w-4 shrink-0"
            ></span>
            <span>{impact}</span>
          </li>
        {/each}
      </ul>
    </div>
  {/if}
  {#if unresolved.length > 0}
    <p
      class="rounded-lg border border-theme-border bg-theme-bg px-3 py-2 text-xs text-theme-text"
      data-testid="solo-completion-unresolved"
    >
      <span class="font-semibold">Unresolved threads:</span>
      {unresolved.join(" · ")}
    </p>
  {/if}
{/snippet}

{#snippet relatedSection(
  eventId: string,
  items: AdventureContinuationCandidate[],
)}
  <section
    class="space-y-2.5 border-t border-theme-border pt-3"
    data-testid="solo-completion-related-list"
  >
    <p class="text-xs font-semibold tracking-wide text-theme-text uppercase">
      Continue in this world
    </p>
    {#each items as candidate (candidate.id)}
      <article
        class="flex flex-col gap-2 rounded-lg border border-theme-border bg-theme-bg p-3 sm:flex-row sm:items-center sm:justify-between"
        data-testid="solo-continuation-card"
      >
        <div class="min-w-0 space-y-1">
          <div class="flex flex-wrap items-center gap-2">
            <span
              class="rounded border border-theme-border bg-theme-surface px-1.5 py-0.5 text-xs font-semibold capitalize text-theme-text"
            >
              {candidate.anchorType}
            </span>
            <h4 class="text-sm font-semibold text-theme-text">
              {candidate.playerSafeTitle}
            </h4>
          </div>
          <p class="text-xs text-theme-text">{candidate.playerSafePremise}</p>
          <p class="text-xs text-theme-text">{candidate.uncertainty}</p>
        </div>
        <button
          type="button"
          class={`${primaryBtn} shrink-0`}
          data-testid={`solo-completion-launch-${candidate.id}`}
          disabled={completion.busy ||
            controller.completionMutationPending ||
            controller.manager.readOnly}
          onclick={() => void completion.launchRelated(eventId, candidate)}
        >
          <span aria-hidden="true" class="icon-[lucide--play] h-4 w-4"></span>
          <span>Start related adventure</span>
        </button>
      </article>
    {/each}
  </section>
{/snippet}

{#snippet actionsBar(eventId: string)}
  <div
    class="flex flex-wrap items-center gap-2 border-t border-theme-border pt-3"
  >
    <button
      type="button"
      class={primaryBtn}
      data-testid="solo-completion-continue"
      disabled={completion.busy}
      onclick={() => void completion.continueExploring(eventId)}
    >
      <span aria-hidden="true" class="icon-[lucide--compass] h-4 w-4"></span>
      <span>Continue exploring</span>
    </button>
    <button
      type="button"
      class={outlinedBtn}
      data-testid="solo-completion-fresh"
      disabled={completion.busy}
      onclick={() => void completion.startFreshAdventure(eventId)}
    >
      <span aria-hidden="true" class="icon-[lucide--plus] h-4 w-4"></span>
      <span>Start a fresh adventure</span>
    </button>
    <button
      type="button"
      class={outlinedBtn}
      data-testid="solo-completion-library"
      disabled={completion.busy}
      onclick={() => void completion.returnToLibrary(eventId)}
    >
      <span aria-hidden="true" class="icon-[lucide--library] h-4 w-4"></span>
      <span>Return to solo library</span>
    </button>
    <button
      type="button"
      class={outlinedBtn}
      data-testid="solo-completion-explore-world"
      disabled={completion.busy}
      onclick={openExploreDialog}
    >
      <span aria-hidden="true" class="icon-[lucide--sliders-horizontal] h-4 w-4"
      ></span>
      <span>Explore my world</span>
    </button>
  </div>
{/snippet}

{#if pending}
  <section
    aria-labelledby={`solo-completion-heading-${pending.eventId}`}
    aria-describedby={`solo-completion-epilogue-${pending.eventId}`}
    data-testid="solo-completion-panel"
    tabindex="-1"
    class="space-y-4 rounded-xl border border-theme-border bg-theme-surface p-4 text-theme-text shadow-md sm:p-5"
  >
    <div class="sr-only" aria-live="polite" aria-atomic="true">
      {badgeLabel}: {pending.heading}. {pending.epilogue}
    </div>
    {@render headerRow(
      pending.eventId,
      pending.heading,
      pending.result === "achieved",
    )}
    <p
      id={`solo-completion-epilogue-${pending.eventId}`}
      data-testid="solo-completion-epilogue"
      class="text-sm leading-relaxed text-theme-text"
    >
      {pending.epilogue}
    </p>
    {#if controller.manager.readOnly}
      <p
        role="status"
        data-testid="solo-completion-readonly-notice"
        class="rounded-lg border border-theme-border bg-theme-bg px-3 py-2 text-xs text-theme-text"
      >
        This adventure is open read-only. Starting a related adventure is
        unavailable, and continuing only hides this summary for the current
        view.
      </p>
    {/if}
    {@render recapBlock(pending.worldImpacts, pending.unresolvedConsequences)}
    {#if completion.errorMessage}
      <p
        role="alert"
        data-testid="solo-completion-error"
        class="rounded-lg border border-theme-danger bg-theme-bg px-3 py-2 text-sm text-theme-text"
      >
        {completion.errorMessage}
      </p>
    {/if}
    {#if showRelated}
      {@render relatedSection(pending.eventId, candidates)}
    {/if}
    {@render actionsBar(pending.eventId)}
  </section>
{/if}

<SoloFullGmSwitchDialog
  open={exploreOpen}
  busy={controller.isTurnInFlight}
  {switching}
  {waitingForTurn}
  {navigating}
  errorMessage={switchError}
  {overlayHost}
  heading="Explore your world in full AI GM?"
  onStay={stayInSolo}
  onConfirm={(mode) => void confirmExploreWorld(mode)}
/>
