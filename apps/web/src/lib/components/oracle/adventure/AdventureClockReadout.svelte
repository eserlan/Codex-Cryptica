<script lang="ts">
  import type { PlayerClockProjection } from "@codex/adventure-engine";
  import {
    deriveEventClockDisplay,
    deriveTimeClockDisplay,
    type EventClockDisplay,
    type TimeClockDisplay,
  } from "./adventure-package-meta.js";

  let {
    clock,
    compact = false,
  }: {
    clock: PlayerClockProjection | null;
    compact?: boolean;
  } = $props();

  const eventDisplay = $derived(
    clock?.mode === "events" ? deriveEventClockDisplay(clock) : null,
  );
  const timeDisplay = $derived(
    clock?.mode === "time" ? deriveTimeClockDisplay(clock) : null,
  );
</script>

{#snippet eventSegments(display: EventClockDisplay)}
  {#if display.segmented}
    <span
      class="inline-flex items-center gap-0.5"
      aria-hidden="true"
      data-testid="adventure-clock-segments"
    >
      {#each Array.from({ length: display.total }, (_, index) => index) as index (index)}
        <span
          class={[
            "h-2 w-2.5 rounded-xs border transition-colors motion-reduce:transition-none",
            index < display.current
              ? "border-theme-primary bg-theme-primary"
              : "border-theme-border bg-theme-bg",
          ]}
        ></span>
      {/each}
    </span>
  {:else}
    <span
      class="inline-flex h-2 w-14 overflow-hidden rounded-full border border-theme-border bg-theme-bg"
      aria-hidden="true"
    >
      <span
        class="h-full bg-theme-primary transition-all motion-reduce:transition-none"
        style:width={`${display.percent}%`}
      ></span>
    </span>
  {/if}
{/snippet}

{#snippet eventReadout(display: EventClockDisplay)}
  <div
    class="inline-flex min-w-0 items-center gap-1.5"
    role="meter"
    aria-label="Event clock"
    aria-valuemin={0}
    aria-valuemax={display.total}
    aria-valuenow={display.current}
    aria-valuetext={display.valueText}
    title={display.title}
  >
    <span
      aria-hidden="true"
      class="icon-[lucide--gauge] h-3.5 w-3.5 shrink-0 text-theme-primary"
    ></span>
    {@render eventSegments(display)}
    <span class="font-medium tabular-nums" data-testid="adventure-clock-value">
      {display.current}/{display.total}{compact ? "" : " steps"}
    </span>
  </div>
  {#if !compact && display.movedBy}
    <span class="text-theme-text" data-testid="adventure-clock-trigger">
      Advances when {display.movedBy}
    </span>
  {/if}
{/snippet}

{#snippet timeReadout(display: TimeClockDisplay)}
  <div
    class="inline-flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5"
    title={display.title}
  >
    <span
      aria-hidden="true"
      class="icon-[lucide--clock] h-3.5 w-3.5 shrink-0 text-theme-primary"
    ></span>
    <span class="font-medium" data-testid="adventure-clock-value">
      {display.valueText}
    </span>
    {#if !compact && display.showUnitLasts}
      <span class="text-theme-text">({display.unitLasts} each)</span>
    {/if}
    {#if display.local}
      <span
        class="rounded-full border border-theme-border bg-theme-bg px-1.5 py-0.5 text-xs font-medium text-theme-text"
        data-testid="adventure-clock-local"
      >
        {compact ? "Local" : "Local clock"}
      </span>
    {/if}
    {#if !compact && display.delayText}
      <span class="text-theme-text" data-testid="adventure-clock-delay">
        {display.delayText}
      </span>
    {/if}
    {#if !compact && display.marksText}
      <span class="text-theme-text" data-testid="adventure-clock-marks">
        {display.marksText}
      </span>
    {/if}
  </div>
{/snippet}

{#if clock}
  <div
    data-testid="adventure-clock-readout"
    data-clock-mode={clock.mode}
    class={[
      "inline-flex min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-1 text-xs text-theme-text",
      compact
        ? ""
        : "rounded-lg border border-theme-border bg-theme-surface/70 px-2.5 py-1.5",
    ]}
  >
    {#if eventDisplay}
      {@render eventReadout(eventDisplay)}
    {:else if timeDisplay}
      {@render timeReadout(timeDisplay)}
    {/if}
  </div>
{/if}
