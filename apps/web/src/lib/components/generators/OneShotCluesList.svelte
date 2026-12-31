<script lang="ts">
  import type {
    OneShotClue,
    OneShotClueRoute,
    OneShotScene,
  } from "generator-engine/one-shot-types";
  import OneShotClueRoutes from "./OneShotClueRoutes.svelte";

  let {
    clues,
    scenes,
    saving = false,
    inputClass,
    onPatchClue,
  }: {
    clues: readonly OneShotClue[];
    scenes: readonly OneShotScene[];
    saving?: boolean;
    inputClass: string;
    onPatchClue: (index: number, patch: Partial<OneShotClue>) => void;
  } = $props();

  function patchClueRoute(
    clueIndex: number,
    routeIndex: number,
    patch: Partial<OneShotClueRoute>,
  ): void {
    const clue = clues[clueIndex];
    if (!clue) return;
    onPatchClue(clueIndex, {
      routes: clue.routes.map((route, i) =>
        i === routeIndex ? { ...route, ...patch } : route,
      ),
    });
  }
</script>

{#each clues as clue, idx (clue.id)}
  <div
    class="flex flex-col gap-2 rounded border border-chrome-border/60 bg-chrome-bg/20 p-2"
  >
    <div class="grid gap-2 sm:grid-cols-[12rem_1fr]">
      <label class="flex flex-col gap-1 text-helper text-chrome-muted">
        <span>Clue {idx + 1} label</span>
        <input
          type="text"
          value={clue.label ?? ""}
          disabled={saving}
          oninput={(e) =>
            onPatchClue(idx, {
              label: e.currentTarget.value.trim()
                ? e.currentTarget.value
                : undefined,
            })}
          class={inputClass}
        />
      </label>
      <label class="flex flex-col gap-1 text-helper text-chrome-muted">
        <span>Clue {idx + 1}</span>
        <input
          type="text"
          value={clue.text}
          disabled={saving}
          oninput={(e) => onPatchClue(idx, { text: e.currentTarget.value })}
          class={inputClass}
        />
      </label>
    </div>
    <OneShotClueRoutes
      clueId={clue.id}
      clueNumber={idx + 1}
      routes={clue.routes}
      {scenes}
      {saving}
      {inputClass}
      onPatchRoute={(routeIdx, patch) => patchClueRoute(idx, routeIdx, patch)}
    />
  </div>
{/each}
