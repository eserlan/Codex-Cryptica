<script lang="ts">
  import type { OneShotChallenge } from "generator-engine/one-shot-types";

  let {
    challenge,
    sceneNumber,
    saving = false,
    inputClass,
    textareaClass,
    onPatch,
  }: {
    challenge: OneShotChallenge;
    sceneNumber: number;
    saving?: boolean;
    inputClass: string;
    textareaClass: string;
    onPatch: (patch: Partial<OneShotChallenge>) => void;
  } = $props();

  const CHALLENGE_TYPES: OneShotChallenge["type"][] = [
    "combat",
    "social",
    "exploration",
    "puzzle",
    "hazard",
  ];

  function parseLines(raw: string): string[] {
    return raw
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
  }
</script>

<fieldset
  class="flex flex-col gap-2 rounded border border-chrome-border/60 bg-chrome-bg/20 p-2"
>
  <legend class="px-1 text-helper font-semibold text-chrome-muted">
    Scene {sceneNumber} challenge
  </legend>
  <div class="grid gap-2 sm:grid-cols-[9rem_1fr]">
    <label class="flex flex-col gap-1 text-helper text-chrome-muted">
      <span>Scene {sceneNumber} challenge type</span>
      <select
        value={challenge.type}
        disabled={saving}
        onchange={(e) =>
          onPatch({
            type: e.currentTarget.value as OneShotChallenge["type"],
          })}
        class={inputClass}
      >
        {#each CHALLENGE_TYPES as typeOption (typeOption)}
          <option value={typeOption}>{typeOption}</option>
        {/each}
      </select>
    </label>
    <label class="flex flex-col gap-1 text-helper text-chrome-muted">
      <span>Scene {sceneNumber} challenge description</span>
      <input
        type="text"
        value={challenge.description}
        disabled={saving}
        oninput={(e) => onPatch({ description: e.currentTarget.value })}
        class={inputClass}
      />
    </label>
  </div>
  <div class="grid gap-2 sm:grid-cols-2">
    <label class="flex flex-col gap-1 text-helper text-chrome-muted">
      <span>Scene {sceneNumber} challenge success</span>
      <input
        type="text"
        value={challenge.success ?? ""}
        disabled={saving}
        oninput={(e) =>
          onPatch({
            success: e.currentTarget.value.trim()
              ? e.currentTarget.value
              : undefined,
          })}
        class={inputClass}
      />
    </label>
    <label class="flex flex-col gap-1 text-helper text-chrome-muted">
      <span>Scene {sceneNumber} challenge opposition</span>
      <input
        type="text"
        value={challenge.opposition ?? ""}
        disabled={saving}
        oninput={(e) =>
          onPatch({
            opposition: e.currentTarget.value.trim()
              ? e.currentTarget.value
              : undefined,
          })}
        class={inputClass}
      />
    </label>
  </div>
  <label class="flex flex-col gap-1 text-helper text-chrome-muted">
    <span>Scene {sceneNumber} fail forward</span>
    <textarea
      rows={2}
      value={challenge.failForward}
      disabled={saving}
      oninput={(e) => onPatch({ failForward: e.currentTarget.value })}
      class={textareaClass}></textarea>
  </label>
  <label class="flex flex-col gap-1 text-helper text-chrome-muted">
    <span>Scene {sceneNumber} other approaches (one per line)</span>
    <textarea
      rows={2}
      value={(challenge.otherApproaches ?? []).join("\n")}
      disabled={saving}
      oninput={(e) => {
        const lines = parseLines(e.currentTarget.value);
        onPatch({ otherApproaches: lines.length ? lines : undefined });
      }}
      class={textareaClass}></textarea>
  </label>
</fieldset>
