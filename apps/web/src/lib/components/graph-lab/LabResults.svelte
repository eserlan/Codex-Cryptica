<script lang="ts">
  import type { FrameSummary } from "./frame-stats";
  import { RENDERERS, type Measurement } from "./graph-lab-session.svelte";

  let {
    summary,
    stats,
    measurements,
  }: {
    summary: string;
    stats: FrameSummary | null;
    measurements: Measurement[];
  } = $props();

  const milliseconds = (value: number) => `${value.toFixed(1)} ms`;
</script>

<div
  class="pointer-events-none absolute bottom-3 left-3 max-w-[calc(100%-1.5rem)] rounded-md border border-theme-border bg-theme-surface/90 p-3 text-xs text-theme-text"
>
  <p data-testid="graph-lab-summary">{summary}</p>
  {#if stats}
    <p class="mt-1 font-mono" data-testid="graph-lab-stats">
      {stats.fps.toFixed(0)} fps · layout {milliseconds(stats.layoutMs)} · drawing
      {milliseconds(stats.drawMs)}
    </p>
  {/if}
  {#if measurements.length > 0}
    <div
      class="pointer-events-auto mt-2 max-h-48 overflow-auto"
      data-testid="graph-lab-results"
    >
      <table class="text-left font-mono">
        <caption class="pb-1 text-left font-body">Speed test results</caption>
        <thead>
          <tr>
            {#each ["Drawing", "Entities", "fps", "Longest pause", "Time to select"] as heading (heading)}
              <th class="pr-3 align-bottom font-semibold">{heading}</th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each measurements as row (row.id)}
            <tr>
              <td class="pr-3">{RENDERERS[row.renderer]}</td>
              <td class="pr-3">{row.nodes.toLocaleString()}</td>
              <td class="pr-3">{row.fps.toFixed(0)}</td>
              <td class="pr-3">{row.longestMs.toFixed(0)} ms</td>
              <td class="pr-3">{row.selectMs.toFixed(0)} ms</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</div>
