<script lang="ts">
  import type {
    OneShotRoute,
    OneShotScene,
  } from "generator-engine/one-shot-types";
  import OneShotSceneChallengeFields from "./OneShotSceneChallengeFields.svelte";

  let {
    scene,
    index,
    allScenes,
    saving = false,
    inputClass,
    textareaClass,
    onPatch,
  }: {
    scene: OneShotScene;
    index: number;
    allScenes: readonly OneShotScene[];
    saving?: boolean;
    inputClass: string;
    textareaClass: string;
    onPatch: (patch: Partial<OneShotScene>) => void;
  } = $props();

  const otherScenes = $derived(
    allScenes.filter((candidate) => candidate.id !== scene.id),
  );
  const sceneTitleById = $derived(
    new Map(allScenes.map((candidate) => [candidate.id, candidate.title])),
  );

  function parseLines(raw: string): string[] {
    return raw
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
  }

  function toggleNext(targetId: string, checked: boolean): void {
    const next = checked
      ? scene.next.includes(targetId)
        ? scene.next
        : [...scene.next, targetId]
      : scene.next.filter((id) => id !== targetId);
    onPatch({ next });
  }

  function patchRoute(routeIdx: number, patch: Partial<OneShotRoute>): void {
    if (!scene.routes) return;
    onPatch({
      routes: scene.routes.map((route, i) =>
        i === routeIdx ? { ...route, ...patch } : route,
      ),
    });
  }
</script>

<div class="mt-2.5 flex flex-col gap-2">
  <div class="grid gap-2 sm:grid-cols-[1fr_6rem]">
    <label class="flex flex-col gap-1 text-helper text-chrome-muted">
      <span>Scene {index + 1} title</span>
      <input
        type="text"
        value={scene.title}
        disabled={saving}
        oninput={(e) => onPatch({ title: e.currentTarget.value })}
        class={inputClass}
      />
    </label>
    <label class="flex flex-col gap-1 text-helper text-chrome-muted">
      <span>Minutes</span>
      <input
        type="number"
        min="5"
        step="5"
        value={scene.minutes}
        disabled={saving}
        oninput={(e) => {
          const next = Number(e.currentTarget.value);
          if (Number.isFinite(next) && next >= 0) {
            onPatch({ minutes: next });
          }
        }}
        class={inputClass}
      />
    </label>
  </div>

  <label class="flex flex-col gap-1 text-helper text-chrome-muted">
    <span>Location</span>
    <input
      type="text"
      value={scene.location}
      disabled={saving}
      oninput={(e) => onPatch({ location: e.currentTarget.value })}
      class={inputClass}
    />
  </label>

  <label class="flex flex-col gap-1 text-helper text-chrome-muted">
    <span>Situation</span>
    <textarea
      rows={2}
      value={scene.situation}
      disabled={saving}
      oninput={(e) => onPatch({ situation: e.currentTarget.value })}
      class={textareaClass}></textarea>
  </label>

  <div class="grid gap-2 sm:grid-cols-2">
    <label class="flex flex-col gap-1 text-helper text-chrome-muted">
      <span>Scene {index + 1} approaches (one per line)</span>
      <textarea
        rows={2}
        value={scene.approaches.join("\n")}
        disabled={saving}
        oninput={(e) =>
          onPatch({ approaches: parseLines(e.currentTarget.value) })}
        class={textareaClass}></textarea>
    </label>
    <label class="flex flex-col gap-1 text-helper text-chrome-muted">
      <span>Scene {index + 1} outcomes (one per line)</span>
      <textarea
        rows={2}
        value={scene.outcomes.join("\n")}
        disabled={saving}
        oninput={(e) =>
          onPatch({ outcomes: parseLines(e.currentTarget.value) })}
        class={textareaClass}></textarea>
    </label>
  </div>

  <OneShotSceneChallengeFields
    challenge={scene.challenge}
    sceneNumber={index + 1}
    {saving}
    {inputClass}
    {textareaClass}
    onPatch={(patch) =>
      onPatch({ challenge: { ...scene.challenge, ...patch } })}
  />

  <fieldset class="flex flex-col gap-1.5">
    <legend class="text-helper font-semibold text-chrome-muted">
      Scene {index + 1} next scenes
    </legend>
    <div class="flex flex-wrap gap-3">
      {#each otherScenes as target (target.id)}
        <label
          class="flex cursor-pointer items-center gap-1.5 text-helper text-chrome-text"
        >
          <input
            type="checkbox"
            checked={scene.next.includes(target.id)}
            disabled={saving}
            onchange={(e) => toggleNext(target.id, e.currentTarget.checked)}
            class="accent-chrome-accent"
          />
          <span>{target.title} ({target.id})</span>
        </label>
      {/each}
    </div>
  </fieldset>

  {#if scene.routes?.length}
    <fieldset
      class="flex flex-col gap-2 rounded border border-chrome-border/60 bg-chrome-bg/20 p-2"
    >
      <legend class="px-1 text-helper font-semibold text-chrome-muted">
        Scene {index + 1} routes
      </legend>
      {#each scene.routes as route, routeIdx (`${scene.id}-route-${routeIdx}`)}
        <div class="grid gap-2 sm:grid-cols-3">
          <label class="flex flex-col gap-1 text-helper text-chrome-muted">
            <span>Scene {index + 1} route {routeIdx + 1} target</span>
            <select
              value={route.to}
              disabled={saving}
              onchange={(e) =>
                patchRoute(routeIdx, { to: e.currentTarget.value })}
              class={inputClass}
            >
              {#if !sceneTitleById.has(route.to)}
                <option value={route.to}>{route.to}</option>
              {/if}
              {#each otherScenes as target (target.id)}
                <option value={target.id}>{target.title} ({target.id})</option>
              {/each}
            </select>
          </label>
          <label class="flex flex-col gap-1 text-helper text-chrome-muted">
            <span>Scene {index + 1} route {routeIdx + 1} risk</span>
            <input
              type="text"
              value={route.risk}
              disabled={saving}
              oninput={(e) =>
                patchRoute(routeIdx, { risk: e.currentTarget.value })}
              class={inputClass}
            />
          </label>
          <label class="flex flex-col gap-1 text-helper text-chrome-muted">
            <span>Scene {index + 1} route {routeIdx + 1} find</span>
            <input
              type="text"
              value={route.find}
              disabled={saving}
              oninput={(e) =>
                patchRoute(routeIdx, { find: e.currentTarget.value })}
              class={inputClass}
            />
          </label>
        </div>
      {/each}
    </fieldset>
  {/if}

  <label class="flex flex-col gap-1 text-helper text-chrome-muted">
    <span>Shorten if late</span>
    <input
      type="text"
      value={scene.shorten}
      disabled={saving}
      oninput={(e) => onPatch({ shorten: e.currentTarget.value })}
      class={inputClass}
    />
  </label>
</div>
