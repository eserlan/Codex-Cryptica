<script lang="ts">
  import type {
    OneShotAdventure,
    OneShotNpc,
    OneShotScene,
  } from "generator-engine/one-shot-types";
  import OneShotCluesEndingsEditor from "./OneShotCluesEndingsEditor.svelte";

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
    "text-micro font-bold uppercase tracking-wider text-chrome-muted";
  const inputClass =
    "w-full rounded border border-chrome-border bg-chrome-bg/50 px-3 py-1.5 text-xs text-chrome-text outline-none transition focus:border-chrome-accent focus:ring-1 focus:ring-chrome-accent disabled:opacity-50";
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
        <div class="mt-2.5 flex flex-col gap-2">
          <div class="grid gap-2 sm:grid-cols-[1fr_6rem]">
            <label class="flex flex-col gap-1 text-micro text-chrome-muted">
              <span>Scene {idx + 1} title</span>
              <input
                type="text"
                value={scene.title}
                disabled={saving}
                oninput={(e) =>
                  patchScene(idx, { title: e.currentTarget.value })}
                class={inputClass}
              />
            </label>
            <label class="flex flex-col gap-1 text-micro text-chrome-muted">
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
                    patchScene(idx, { minutes: next });
                  }
                }}
                class={inputClass}
              />
            </label>
          </div>
          <label class="flex flex-col gap-1 text-micro text-chrome-muted">
            <span>Location</span>
            <input
              type="text"
              value={scene.location}
              disabled={saving}
              oninput={(e) =>
                patchScene(idx, { location: e.currentTarget.value })}
              class={inputClass}
            />
          </label>
          <label class="flex flex-col gap-1 text-micro text-chrome-muted">
            <span>Situation</span>
            <textarea
              rows={2}
              value={scene.situation}
              disabled={saving}
              oninput={(e) =>
                patchScene(idx, { situation: e.currentTarget.value })}
              class={textareaClass}></textarea>
          </label>
          <label class="flex flex-col gap-1 text-micro text-chrome-muted">
            <span>Shorten if late</span>
            <input
              type="text"
              value={scene.shorten}
              disabled={saving}
              oninput={(e) =>
                patchScene(idx, { shorten: e.currentTarget.value })}
              class={inputClass}
            />
          </label>
        </div>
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
        <div class="mt-2.5 flex flex-col gap-2">
          <div class="grid gap-2 sm:grid-cols-2">
            <label class="flex flex-col gap-1 text-micro text-chrome-muted">
              <span>Name</span>
              <input
                type="text"
                value={npc.name}
                disabled={saving}
                oninput={(e) => patchNpc(idx, { name: e.currentTarget.value })}
                class={inputClass}
              />
            </label>
            <label class="flex flex-col gap-1 text-micro text-chrome-muted">
              <span>Role</span>
              <input
                type="text"
                value={npc.role}
                disabled={saving}
                oninput={(e) => patchNpc(idx, { role: e.currentTarget.value })}
                class={inputClass}
              />
            </label>
          </div>
          <label class="flex flex-col gap-1 text-micro text-chrome-muted">
            <span>Motivation (GM-only)</span>
            <input
              type="text"
              value={npc.motivation}
              disabled={saving}
              oninput={(e) =>
                patchNpc(idx, { motivation: e.currentTarget.value })}
              class={inputClass}
            />
          </label>
          <label class="flex flex-col gap-1 text-micro text-chrome-muted">
            <span>Knows (GM-only)</span>
            <input
              type="text"
              value={npc.knows}
              disabled={saving}
              oninput={(e) => patchNpc(idx, { knows: e.currentTarget.value })}
              class={inputClass}
            />
          </label>
          {#if showAntagonistFields(npc)}
            <label class="flex flex-col gap-1 text-micro text-chrome-muted">
              <span>Backstory (GM-only)</span>
              <textarea
                rows={2}
                value={npc.backstory ?? ""}
                disabled={saving}
                oninput={(e) =>
                  patchNpc(idx, { backstory: e.currentTarget.value })}
                class={textareaClass}></textarea>
            </label>
            <label class="flex flex-col gap-1 text-micro text-chrome-muted">
              <span>Stop if (GM-only)</span>
              <input
                type="text"
                value={npc.stopIf ?? ""}
                disabled={saving}
                oninput={(e) =>
                  patchNpc(idx, { stopIf: e.currentTarget.value })}
                class={inputClass}
              />
            </label>
          {/if}
        </div>
      </details>
    {/each}
  </div>
</details>

<OneShotCluesEndingsEditor {adventure} {saving} {onUpdateAdventure} />
