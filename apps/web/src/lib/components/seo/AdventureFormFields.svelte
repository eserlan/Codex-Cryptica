<script lang="ts">
  import {
    adventureConfig,
    forAdventureGenre,
  } from "generator-engine/public-adventure-constants";
  import { FACTION_THEMES } from "generator-engine/public-faction-themes";
  import { pickFrom } from "#lib/services/seo/generator-helpers.js";
  import { resolveAdventureScaleProfile } from "generator-engine/adventure/adventure-scale";
  import SelectWithCustomOption from "#lib/components/forms/SelectWithCustomOption.svelte";

  let {
    theme = $bindable(FACTION_THEMES[0]),
    archetype = $bindable(adventureConfig.archetypes[0]),
    scale = $bindable(adventureConfig.scales[0]),
    tone = $bindable(adventureConfig.tones[0]),
    prepMode = $bindable<"full" | "horizon">("full"),
    seed = $bindable(""),
    campaignContext = $bindable(""),
    onSurprise = undefined,
  }: {
    theme: string;
    archetype: string;
    scale: string;
    tone: string;
    prepMode?: "full" | "horizon";
    seed: string;
    campaignContext: string;
    onSurprise?: () => void;
  } = $props();

  const selectClass =
    "w-full min-h-12 bg-theme-bg/60 border border-theme-border/60 rounded-lg px-3 py-2.5 text-base md:text-sm text-theme-text focus:outline-none focus:border-theme-primary/60";
  const labelClass =
    "text-micro font-bold uppercase tracking-wider text-theme-text/80";

  const availableArchetypes = $derived(
    forAdventureGenre(adventureConfig.archetypesByGenre, theme),
  );
  const availableTones = $derived(
    forAdventureGenre(adventureConfig.tonesByGenre, theme),
  );
  const scaleProfile = $derived(resolveAdventureScaleProfile(scale));
  const supportsHorizonMode = $derived(scaleProfile.id !== "one-shot");
  const horizonActsLabel = $derived(
    scaleProfile.acts.includes(4) ? "Acts II–IV" : "Acts II–III",
  );

  const knownArchetypes = adventureConfig.archetypes;
  const knownTones = adventureConfig.tones;

  $effect(() => {
    if (
      archetype &&
      knownArchetypes.includes(archetype) &&
      !availableArchetypes.includes(archetype)
    ) {
      archetype = availableArchetypes[0];
    }
  });

  $effect(() => {
    if (tone && knownTones.includes(tone) && !availableTones.includes(tone)) {
      tone = availableTones[0];
    }
  });

  $effect(() => {
    if (!supportsHorizonMode && prepMode === "horizon") {
      prepMode = "full";
    }
  });
</script>

<SelectWithCustomOption
  id="adventure-theme-select"
  name="adventure_theme"
  label="Choose a vibe"
  bind:value={theme}
  choices={FACTION_THEMES.map((t: string) => ({ value: t, label: t }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Enter a custom vibe"
/>

<SelectWithCustomOption
  id="adventure-archetype-select"
  label="Adventure Type"
  bind:value={archetype}
  choices={availableArchetypes.map((a: string) => ({ value: a, label: a }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Enter custom adventure type (e.g. Heist)"
/>

<SelectWithCustomOption
  id="adventure-scale-select"
  label="Adventure Scale"
  bind:value={scale}
  choices={adventureConfig.scales.map((s: string) => ({ value: s, label: s }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Enter custom scale"
/>
<p class="text-xs text-theme-text leading-relaxed -mt-1">
  Running a single session? Use the
  <a
    href="/generators/one-shot-adventure-generator"
    class="font-semibold text-theme-text underline underline-offset-2 hover:decoration-2"
    >One-Shot Adventure Builder</a
  >.
</p>

{#if supportsHorizonMode}
  <label
    for="adventure-horizon-toggle"
    class="flex items-start gap-2.5 rounded-lg border border-theme-text/75 bg-theme-surface/40 px-3 py-2.5 cursor-pointer hover:border-theme-primary transition-colors"
  >
    <input
      id="adventure-horizon-toggle"
      type="checkbox"
      checked={prepMode === "horizon"}
      onchange={(e) => {
        prepMode = (e.currentTarget as HTMLInputElement).checked
          ? "horizon"
          : "full";
      }}
      class="mt-0.5 h-4 w-4 shrink-0 rounded border-theme-text/75 bg-theme-bg text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
    />
    <span class="flex flex-col gap-0.5">
      <span class="text-xs font-semibold text-theme-text">
        Prep Act I Only (Expand Later)
      </span>
      <span class="text-micro text-theme-text leading-relaxed">
        Detailed Act I plus Horizon sketches for {horizonActsLabel} you can expand
        as the party acts.
      </span>
    </span>
  </label>
{/if}

<SelectWithCustomOption
  id="adventure-tone-select"
  label="Tone"
  bind:value={tone}
  choices={availableTones.map((t: string) => ({ value: t, label: t }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Enter custom tone"
/>

<div class="flex flex-col gap-1.5">
  <label for="adventure-seed" class={labelClass}
    >Starting Seed / Situation (optional)</label
  >
  <textarea
    id="adventure-seed"
    bind:value={seed}
    maxlength="4000"
    rows="3"
    aria-describedby="adventure-seed-help"
    placeholder="e.g. A dying courier surrenders a stolen ledger at the city gates..."
    class="w-full min-h-20 bg-theme-bg/60 border border-theme-border/60 rounded-lg px-3 py-2.5 text-base md:text-sm leading-6 text-theme-text focus:outline-none focus:border-theme-primary/60 resize-y"
  ></textarea>
  <p
    id="adventure-seed-help"
    class="text-sm text-theme-text/70 leading-6 md:text-[13px] md:leading-relaxed text-wrap-pretty"
  >
    Paste an adventure hook here and the adventure is built around it. Names you
    write are kept as-is, and a deadline you state becomes the adventure's
    clock.
  </p>
</div>

<div class="flex flex-col gap-1.5">
  <label for="adventure-context" class={labelClass}
    >World context (optional)</label
  >
  <textarea
    id="adventure-context"
    bind:value={campaignContext}
    maxlength="4000"
    rows="3"
    aria-describedby="adventure-context-help"
    class="w-full min-h-20 bg-theme-bg/60 border border-theme-border/60 rounded-lg px-3 py-2.5 text-base md:text-sm leading-6 text-theme-text focus:outline-none focus:border-theme-primary/60 resize-y"
  ></textarea>
  <p
    id="adventure-context-help"
    class="text-sm text-theme-text/70 leading-6 md:text-[13px] md:leading-relaxed text-wrap-pretty"
  >
    Describe the surrounding region, active factions, or campaign environment.
  </p>
</div>

<div class="pt-2 flex justify-end">
  <button
    type="button"
    class="flex items-center gap-1.5 px-3 py-1.5 bg-theme-surface/60 border border-theme-border/60 rounded-lg text-micro font-bold uppercase tracking-wider text-theme-text hover:bg-theme-primary hover:text-theme-bg hover:border-theme-primary transition-all cursor-pointer"
    title="Randomize all options and generate a draft from the result"
    onclick={() => {
      archetype = pickFrom(availableArchetypes);
      scale = pickFrom(adventureConfig.scales);
      tone = pickFrom(availableTones);
      onSurprise?.();
    }}
  >
    <span class="icon-[lucide--dices] w-3.5 h-3.5" aria-hidden="true"></span>
    Surprise Me
  </button>
</div>
