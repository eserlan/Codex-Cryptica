<script lang="ts">
  import type {
    OneShotClueRoute,
    OneShotScene,
  } from "generator-engine/one-shot-types";

  let {
    clueId,
    clueNumber,
    routes,
    scenes,
    saving = false,
    inputClass,
    onPatchRoute,
  }: {
    clueId: string;
    clueNumber: number;
    routes: readonly OneShotClueRoute[];
    scenes: readonly OneShotScene[];
    saving?: boolean;
    inputClass: string;
    onPatchRoute: (
      routeIndex: number,
      patch: Partial<OneShotClueRoute>,
    ) => void;
  } = $props();

  const sceneIds = $derived(new Set(scenes.map((scene) => scene.id)));
</script>

{#if routes.length > 0}
  <fieldset class="flex flex-col gap-1.5 border-t border-chrome-border/50 pt-2">
    <legend class="text-helper font-semibold text-chrome-muted">
      Clue {clueNumber} routes
    </legend>
    {#each routes as route, routeIdx (`${clueId}-route-${routeIdx}`)}
      <div class="grid gap-2 sm:grid-cols-[14rem_1fr]">
        <label class="flex flex-col gap-1 text-helper text-chrome-muted">
          <span>Clue {clueNumber} route {routeIdx + 1} scene</span>
          <select
            value={route.sceneId}
            disabled={saving}
            onchange={(e) =>
              onPatchRoute(routeIdx, { sceneId: e.currentTarget.value })}
            class={inputClass}
          >
            {#if !sceneIds.has(route.sceneId)}
              <option value={route.sceneId}>{route.sceneId}</option>
            {/if}
            {#each scenes as scene (scene.id)}
              <option value={scene.id}>{scene.title} ({scene.id})</option>
            {/each}
          </select>
        </label>
        <label class="flex flex-col gap-1 text-helper text-chrome-muted">
          <span>Clue {clueNumber} route {routeIdx + 1} method</span>
          <input
            type="text"
            value={route.method}
            disabled={saving}
            oninput={(e) =>
              onPatchRoute(routeIdx, { method: e.currentTarget.value })}
            class={inputClass}
          />
        </label>
      </div>
    {/each}
  </fieldset>
{/if}
