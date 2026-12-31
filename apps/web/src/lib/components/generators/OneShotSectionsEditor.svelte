<script lang="ts">
  import type {
    OneShotAdventure,
    OneShotNpc,
    OneShotScene,
  } from "generator-engine/one-shot-types";
  import OneShotCluesEndingsEditor from "./OneShotCluesEndingsEditor.svelte";
  import OneShotNpcFields from "./OneShotNpcFields.svelte";
  import OneShotSceneFields from "./OneShotSceneFields.svelte";

  let {
    adventure,
    saving = false,
    onUpdateAdventure,
  }: {
    adventure: OneShotAdventure;
    saving?: boolean;
    onUpdateAdventure: (next: OneShotAdventure) => void;
  } = $props();

  const labelClass =
    "text-helper font-bold uppercase tracking-wider text-chrome-muted";
  const inputClass =
    "w-full rounded border border-chrome-muted bg-chrome-bg px-3 py-1.5 text-xs text-chrome-text outline-none transition focus:border-chrome-accent focus:ring-1 focus:ring-chrome-accent disabled:opacity-50";
  const textareaClass = `${inputClass} resize-y leading-relaxed`;

  function patchScene(index: number, patch: Partial<OneShotScene>): void {
    onUpdateAdventure({
      ...adventure,
      scenes: adventure.scenes.map((scene, i) =>
        i === index ? { ...scene, ...patch } : scene,
      ),
    });
  }

  function patchNpc(index: number, patch: Partial<OneShotNpc>): void {
    onUpdateAdventure({
      ...adventure,
      npcs: adventure.npcs.map((npc, i) =>
        i === index ? { ...npc, ...patch } : npc,
      ),
    });
  }

  function showAntagonistFields(npc: OneShotNpc): boolean {
    return (
      adventure.antagonistId === npc.id ||
      Boolean(npc.backstory) ||
      Boolean(npc.stopIf)
    );
  }
</script>

<details open class="rounded-lg border border-chrome-border p-3">
  <summary class="cursor-pointer {labelClass}">
    Scenes ({adventure.scenes.length})
  </summary>
  <div class="mt-3 flex flex-col gap-2">
    {#each adventure.scenes as scene, idx (scene.id)}
      <details
        class="rounded border border-chrome-border/70 bg-chrome-bg/25 p-2.5"
      >
        <summary class="cursor-pointer text-xs font-semibold text-chrome-text">
          {idx + 1}. {scene.title} ({scene.minutes} min · {scene.essential
            ? "essential"
            : "optional"})
        </summary>
        <OneShotSceneFields
          {scene}
          index={idx}
          allScenes={adventure.scenes}
          {saving}
          {inputClass}
          {textareaClass}
          onPatch={(patch) => patchScene(idx, patch)}
        />
      </details>
    {/each}
  </div>
</details>

<details class="rounded-lg border border-chrome-border p-3">
  <summary class="cursor-pointer {labelClass}">
    Cast & NPCs ({adventure.npcs.length})
  </summary>
  <div class="mt-3 flex flex-col gap-2">
    {#each adventure.npcs as npc, idx (npc.id)}
      <details
        class="rounded border border-chrome-border/70 bg-chrome-bg/25 p-2.5"
      >
        <summary class="cursor-pointer text-xs font-semibold text-chrome-text">
          {npc.name} — {npc.role}
        </summary>
        <OneShotNpcFields
          {npc}
          index={idx}
          showAntagonistFields={showAntagonistFields(npc)}
          {saving}
          {inputClass}
          {textareaClass}
          onPatch={(patch) => patchNpc(idx, patch)}
        />
      </details>
    {/each}
  </div>
</details>

<OneShotCluesEndingsEditor {adventure} {saving} {onUpdateAdventure} />
