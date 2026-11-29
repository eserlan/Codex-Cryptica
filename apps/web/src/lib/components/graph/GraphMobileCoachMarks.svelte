<script lang="ts">
  import { onMount } from "svelte";
  import { fly, fade } from "svelte/transition";
  import { computeSpotlightClipPath } from "#lib/utils/spotlight.js";
  import { COACH_MARKS } from "#lib/config/help-content.js";

  let { visible, onDismiss }: { visible: boolean; onDismiss: () => void } =
    $props();

  // COACH_MARKS lives in help-content.ts (config, testable) — see its
  // docstring there for why these are scoped to isMobile, not tablets.
  let coachStep = $state(0);
  let coachMarkTargetRect = $state<DOMRect | null>(null);

  function updateCoachMarkTargetRect() {
    if (!visible) {
      coachMarkTargetRect = null;
      return;
    }
    const selector = COACH_MARKS[coachStep]?.targetSelector;
    const el = selector ? document.querySelector(selector) : null;
    coachMarkTargetRect = el ? el.getBoundingClientRect() : null;
  }

  $effect(() => {
    // Re-measure whenever the visible mark changes.
    void coachStep;
    void visible;
    updateCoachMarkTargetRect();
  });

  const coachMarkClipPath = $derived.by(() => {
    if (!coachMarkTargetRect || typeof window === "undefined") return "";
    return computeSpotlightClipPath(
      coachMarkTargetRect,
      window.innerWidth,
      window.innerHeight,
      6,
    );
  });

  function nextCoachMark() {
    if (coachStep < COACH_MARKS.length - 1) {
      coachStep++;
    } else {
      onDismiss();
    }
  }

  onMount(() => {
    window.addEventListener("resize", updateCoachMarkTargetRect);
    window.addEventListener("scroll", updateCoachMarkTargetRect, true);
    return () => {
      window.removeEventListener("resize", updateCoachMarkTargetRect);
      window.removeEventListener("scroll", updateCoachMarkTargetRect, true);
    };
  });
</script>

{#if visible}
  {@const mark = COACH_MARKS[coachStep]}
  {#if coachMarkClipPath}
    <!-- Dims everything except the element this mark describes, same
           visual language as the desktop/general onboarding tour
           (TourOverlay.svelte) — so highlighting reads consistently across
           both systems, and it's now unambiguous which element a mark
           refers to even if the card sits nearby (#1785 follow-up). -->
    <div
      class="fixed inset-0 z-[85] bg-black/40 backdrop-blur-[1px] transition-all duration-300"
      style={coachMarkClipPath}
      data-testid="mobile-coach-mark-spotlight"
      transition:fade
    ></div>
  {/if}
  <!-- Visibility is driven by `visible` (phones + touch tablets),
         so no responsive `hidden` class is needed here (#1785).
         bottom-36 (not bottom-20): the graph's own "Graph Controls" FAB
         (GraphToolbar.svelte) floats bottom-4 within the GraphView container,
         which itself ends right above the 56px ActivityBar — so the FAB
         occupies roughly the 72-112px band from the true screen bottom.
         bottom-20 (80px) landed inside that band, so this card (z-90) fully
         covered the very button its "graph-fab" step describes. -->
  <div
    class="fixed bottom-36 left-1/2 -translate-x-1/2 z-[90] w-[calc(100%-2rem)] max-w-sm"
    data-testid="mobile-coach-mark"
    transition:fly={{ y: 8, duration: 200 }}
  >
    <div
      class="rounded-2xl border border-theme-primary/40 bg-theme-surface/95 backdrop-blur-md p-4 shadow-2xl"
    >
      <div class="flex items-start gap-3">
        <div
          class={[
            /* ui-check-ignore: Existing GraphView colours retained for this behaviour-preserving extraction. */
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-theme-primary/10 text-theme-primary",
          ]}
        >
          <span class="{mark.icon} h-4 w-4" aria-hidden="true"></span>
        </div>
        <div class="flex-1 min-w-0">
          <p
            class={[
              /* ui-check-ignore: Existing GraphView colours retained for this behaviour-preserving extraction. */
              "text-micro font-bold uppercase tracking-[0.2em] text-theme-primary mb-1",
            ]}
          >
            {mark.title}
          </p>
          <p
            class={[
              /* ui-check-ignore: Existing GraphView colours retained for this behaviour-preserving extraction. */
              "text-xs leading-relaxed text-theme-text/80",
            ]}
          >
            {mark.body}
          </p>
        </div>
      </div>
      <div class="mt-3 flex items-center justify-between">
        <div class="flex gap-1">
          {#each COACH_MARKS as _, i (`coach-mark-${i}`)}
            <div
              class="h-1.5 w-1.5 rounded-full transition-colors {i === coachStep
                ? 'bg-theme-primary'
                : 'bg-theme-border'}"
            ></div>
          {/each}
        </div>
        <div class="flex gap-2">
          <button
            class={[
              /* ui-check-ignore: Existing GraphView colours retained for this behaviour-preserving extraction. */
              "touch-target text-micro text-theme-muted hover:text-theme-primary transition-colors",
            ]}
            onclick={() => onDismiss()}
            data-testid="coach-mark-skip"
          >
            Skip
          </button>
          <button
            class={[
              /* ui-check-ignore: Existing GraphView colours retained for this behaviour-preserving extraction. */
              "touch-target rounded-lg bg-theme-primary px-3 py-1.5 text-micro font-bold uppercase tracking-[0.15em] text-theme-bg transition-opacity hover:opacity-90",
            ]}
            onclick={nextCoachMark}
            data-testid="coach-mark-next"
          >
            {coachStep < COACH_MARKS.length - 1 ? "Next" : "Got it"}
          </button>
        </div>
      </div>
    </div>
  </div>
{/if}
