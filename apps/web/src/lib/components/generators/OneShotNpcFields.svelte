<script lang="ts">
  import type { OneShotNpc } from "generator-engine/one-shot-types";

  let {
    npc,
    index,
    showAntagonistFields = false,
    saving = false,
    inputClass,
    textareaClass,
    onPatch,
  }: {
    npc: OneShotNpc;
    index: number;
    showAntagonistFields?: boolean;
    saving?: boolean;
    inputClass: string;
    textareaClass: string;
    onPatch: (patch: Partial<OneShotNpc>) => void;
  } = $props();
</script>

<div class="mt-2.5 flex flex-col gap-2">
  <div class="grid gap-2 sm:grid-cols-2">
    <label class="flex flex-col gap-1 text-helper text-chrome-muted">
      <span>Name</span>
      <input
        type="text"
        value={npc.name}
        disabled={saving}
        oninput={(e) => onPatch({ name: e.currentTarget.value })}
        class={inputClass}
      />
    </label>
    <label class="flex flex-col gap-1 text-helper text-chrome-muted">
      <span>Role</span>
      <input
        type="text"
        value={npc.role}
        disabled={saving}
        oninput={(e) => onPatch({ role: e.currentTarget.value })}
        class={inputClass}
      />
    </label>
  </div>

  <div class="grid gap-2 sm:grid-cols-2">
    <label class="flex flex-col gap-1 text-helper text-chrome-muted">
      <span>NPC {index + 1} cues</span>
      <input
        type="text"
        value={npc.cues}
        disabled={saving}
        oninput={(e) => onPatch({ cues: e.currentTarget.value })}
        class={inputClass}
      />
    </label>
    <label class="flex flex-col gap-1 text-helper text-chrome-muted">
      <span>NPC {index + 1} reaction (GM-only)</span>
      <input
        type="text"
        value={npc.reaction}
        disabled={saving}
        oninput={(e) => onPatch({ reaction: e.currentTarget.value })}
        class={inputClass}
      />
    </label>
  </div>

  <label class="flex flex-col gap-1 text-helper text-chrome-muted">
    <span>Motivation (GM-only)</span>
    <input
      type="text"
      value={npc.motivation}
      disabled={saving}
      oninput={(e) => onPatch({ motivation: e.currentTarget.value })}
      class={inputClass}
    />
  </label>

  <label class="flex flex-col gap-1 text-helper text-chrome-muted">
    <span>Knows (GM-only)</span>
    <input
      type="text"
      value={npc.knows}
      disabled={saving}
      oninput={(e) => onPatch({ knows: e.currentTarget.value })}
      class={inputClass}
    />
  </label>

  <div class="grid gap-2 sm:grid-cols-2">
    <label class="flex flex-col gap-1 text-helper text-chrome-muted">
      <span>NPC {index + 1} tactics (GM-only)</span>
      <input
        type="text"
        value={npc.tactics ?? ""}
        disabled={saving}
        oninput={(e) =>
          onPatch({
            tactics: e.currentTarget.value.trim()
              ? e.currentTarget.value
              : undefined,
          })}
        class={inputClass}
      />
    </label>
    <label class="flex flex-col gap-1 text-helper text-chrome-muted">
      <span>NPC {index + 1} limits (GM-only)</span>
      <input
        type="text"
        value={npc.limits ?? ""}
        disabled={saving}
        oninput={(e) =>
          onPatch({
            limits: e.currentTarget.value.trim()
              ? e.currentTarget.value
              : undefined,
          })}
        class={inputClass}
      />
    </label>
  </div>

  {#if showAntagonistFields}
    <label class="flex flex-col gap-1 text-helper text-chrome-muted">
      <span>Backstory (GM-only)</span>
      <textarea
        rows={2}
        value={npc.backstory ?? ""}
        disabled={saving}
        oninput={(e) => onPatch({ backstory: e.currentTarget.value })}
        class={textareaClass}></textarea>
    </label>
    <label class="flex flex-col gap-1 text-helper text-chrome-muted">
      <span>Stop if (GM-only)</span>
      <input
        type="text"
        value={npc.stopIf ?? ""}
        disabled={saving}
        oninput={(e) => onPatch({ stopIf: e.currentTarget.value })}
        class={inputClass}
      />
    </label>
  {/if}
</div>
