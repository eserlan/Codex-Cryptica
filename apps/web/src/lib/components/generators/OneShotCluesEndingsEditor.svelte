<script lang="ts">
  import type {
    OneShotAdventure,
    OneShotClue,
    OneShotEnding,
  } from "generator-engine/one-shot-types";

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

  function patchClue(index: number, patch: Partial<OneShotClue>): void {
    onUpdateAdventure({
      ...adventure,
      clues: adventure.clues.map((clue, i) =>
        i === index ? { ...clue, ...patch } : clue,
      ),
    });
  }

  function patchEnding(index: number, patch: Partial<OneShotEnding>): void {
    onUpdateAdventure({
      ...adventure,
      endings: adventure.endings.map((ending, i) =>
        i === index ? { ...ending, ...patch } : ending,
      ),
    });
  }

  function patchClock(
    patch: Partial<NonNullable<OneShotAdventure["clock"]>>,
  ): void {
    if (!adventure.clock) return;
    onUpdateAdventure({
      ...adventure,
      clock: { ...adventure.clock, ...patch },
    });
  }
</script>

<details class="rounded-lg border border-chrome-border p-3">
  <summary class="cursor-pointer {labelClass}">
    Clues, clock & endings ({adventure.clues.length} clues · {adventure.endings
      .length} endings)
  </summary>
  <div class="mt-3 flex flex-col gap-3">
    {#each adventure.clues as clue, idx (clue.id)}
      <label class="flex flex-col gap-1 text-micro text-chrome-muted">
        <span>Clue {idx + 1}</span>
        <input
          type="text"
          value={clue.text}
          disabled={saving}
          oninput={(e) => patchClue(idx, { text: e.currentTarget.value })}
          class={inputClass}
        />
      </label>
    {/each}
    {#if adventure.clock}
      <div class="flex flex-col gap-2 border-t border-chrome-border pt-2">
        <label class="flex flex-col gap-1 text-micro text-chrome-muted">
          <span>Clock name</span>
          <input
            type="text"
            value={adventure.clock.name}
            disabled={saving}
            oninput={(e) => patchClock({ name: e.currentTarget.value })}
            class={inputClass}
          />
        </label>
        <label class="flex flex-col gap-1 text-micro text-chrome-muted">
          <span>Clock deadline</span>
          <input
            type="text"
            value={adventure.clock.deadline ?? ""}
            disabled={saving}
            oninput={(e) => patchClock({ deadline: e.currentTarget.value })}
            class={inputClass}
          />
        </label>
      </div>
    {/if}
    <div class="flex flex-col gap-2 border-t border-chrome-border pt-2">
      {#each adventure.endings as ending, idx (ending.id)}
        <div
          class="flex flex-col gap-1 rounded border border-chrome-border/60 p-2"
        >
          <label class="flex flex-col gap-1 text-micro text-chrome-muted">
            <span>Ending {idx + 1} title</span>
            <input
              type="text"
              value={ending.title}
              disabled={saving}
              oninput={(e) =>
                patchEnding(idx, { title: e.currentTarget.value })}
              class={inputClass}
            />
          </label>
          <label class="flex flex-col gap-1 text-micro text-chrome-muted">
            <span>Ending {idx + 1} condition</span>
            <input
              type="text"
              value={ending.condition}
              disabled={saving}
              oninput={(e) =>
                patchEnding(idx, { condition: e.currentTarget.value })}
              class={inputClass}
            />
          </label>
          <label class="flex flex-col gap-1 text-micro text-chrome-muted">
            <span>Ending {idx + 1} consequence</span>
            <textarea
              rows={2}
              value={ending.consequence}
              disabled={saving}
              oninput={(e) =>
                patchEnding(idx, { consequence: e.currentTarget.value })}
              class={textareaClass}></textarea>
          </label>
        </div>
      {/each}
      <label class="flex flex-col gap-1 text-micro text-chrome-muted">
        <span>Epilogue hook</span>
        <input
          type="text"
          value={adventure.epilogueHook ?? ""}
          disabled={saving}
          oninput={(e) =>
            onUpdateAdventure({
              ...adventure,
              epilogueHook: e.currentTarget.value,
            })}
          class={inputClass}
        />
      </label>
    </div>
  </div>
</details>
