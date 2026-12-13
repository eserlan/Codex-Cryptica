<script lang="ts">
  import {
    magicSystemConfig,
    pickFrom,
  } from "#lib/services/seo/generator-config.js";
  import {
    AUTO_OPTION,
    OPTIONAL_SOFT_LIMITS,
  } from "generator-engine/public-magic-system-constants";
  import SelectWithCustomOption from "#lib/components/forms/SelectWithCustomOption.svelte";

  let {
    genre = $bindable(magicSystemConfig.genres[0]),
    designApproach = $bindable(magicSystemConfig.designApproaches[0]),
    tone = $bindable(magicSystemConfig.tones[0]),
    source = $bindable(magicSystemConfig.sources[0]),
    capabilities = $bindable(magicSystemConfig.capabilityFocuses[0]),
    limitsAndCosts = $bindable(magicSystemConfig.limitStyles[0]),
    failureBehaviour = $bindable(magicSystemConfig.failureBehaviours[0]),
    learningProgression = $bindable(magicSystemConfig.learningPaths[0]),
    worldImpact = $bindable(magicSystemConfig.worldImpacts[0]),
    campaignContext = $bindable(""),
    onGenreChange = undefined,
    onSurprise = undefined,
  }: {
    genre: string;
    designApproach: string;
    tone: string;
    source: string;
    capabilities: string;
    limitsAndCosts: string;
    failureBehaviour: string;
    learningProgression: string;
    worldImpact: string;
    campaignContext: string;
    onGenreChange?: (genre: string) => void;
    onSurprise?: () => void;
  } = $props();

  const selectClass =
    "w-full bg-theme-bg border border-theme-text/75 rounded-lg px-3 py-2 text-xs text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text";
  const labelClass =
    "text-xs font-bold uppercase tracking-wider text-theme-text";

  const isSoftSelected = $derived(
    designApproach.toLowerCase().startsWith("soft"),
  );

  // Remember initial/previous design so toggling Soft <-> Hard/Hybrid can
  // automatically flip the default limit option without clobbering user picks.
  // svelte-ignore state_referenced_locally
  let previousDesign = designApproach;
  let autoSwitchedSoftLimits = $state(false);
  $effect(() => {
    if (designApproach !== previousDesign) {
      previousDesign = designApproach;
      if (isSoftSelected) {
        if (!limitsAndCosts.trim() || limitsAndCosts === AUTO_OPTION) {
          limitsAndCosts = OPTIONAL_SOFT_LIMITS;
          autoSwitchedSoftLimits = true;
        }
      } else if (
        autoSwitchedSoftLimits &&
        limitsAndCosts === OPTIONAL_SOFT_LIMITS
      ) {
        limitsAndCosts = AUTO_OPTION;
        autoSwitchedSoftLimits = false;
      } else {
        autoSwitchedSoftLimits = false;
      }
    }
  });

  function surprise() {
    const pickedDesign = pickFrom(magicSystemConfig.designApproaches);
    designApproach = pickedDesign;
    tone = pickFrom(magicSystemConfig.tones);
    source = pickFrom(magicSystemConfig.sources);
    capabilities = pickFrom(magicSystemConfig.capabilityFocuses);
    if (pickedDesign.toLowerCase().startsWith("soft")) {
      limitsAndCosts = OPTIONAL_SOFT_LIMITS;
      autoSwitchedSoftLimits = true;
    } else {
      limitsAndCosts = pickFrom(
        magicSystemConfig.limitStyles.filter(
          (l: string) => l !== OPTIONAL_SOFT_LIMITS,
        ),
      );
      autoSwitchedSoftLimits = false;
    }
    failureBehaviour = pickFrom(magicSystemConfig.failureBehaviours);
    learningProgression = pickFrom(magicSystemConfig.learningPaths);
    worldImpact = pickFrom(magicSystemConfig.worldImpacts);
    if (onSurprise) onSurprise();
  }
</script>

<SelectWithCustomOption
  id="magic-system-genre-select"
  label="Choose a vibe"
  bind:value={genre}
  onvaluechange={onGenreChange}
  choices={magicSystemConfig.genres.map((g: string) => ({
    value: g,
    label: g,
  }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Enter a custom vibe"
/>

<SelectWithCustomOption
  id="magic-system-design-select"
  label="System Design"
  bind:value={designApproach}
  choices={magicSystemConfig.designApproaches.map((d: string) => ({
    value: d,
    label: d,
  }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Describe custom rule rigidity"
/>

<SelectWithCustomOption
  id="magic-system-tone-select"
  label="Tone"
  bind:value={tone}
  choices={magicSystemConfig.tones.map((t: string) => ({
    value: t,
    label: t,
  }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Enter a custom tone"
/>

<SelectWithCustomOption
  id="magic-system-source-select"
  label="Source & Access"
  bind:value={source}
  choices={magicSystemConfig.sources.map((s: string) => ({
    value: s,
    label: s,
  }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Enter a custom magical source"
/>

<SelectWithCustomOption
  id="magic-system-capabilities-select"
  label="Primary Capabilities"
  bind:value={capabilities}
  choices={magicSystemConfig.capabilityFocuses.map((c: string) => ({
    value: c,
    label: c,
  }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Describe custom capabilities"
/>

<div class="flex flex-col gap-1.5">
  <SelectWithCustomOption
    id="magic-system-limits-select"
    label="Limits & Costs (Optional)"
    bind:value={limitsAndCosts}
    choices={magicSystemConfig.limitStyles.map((l: string) => ({
      value: l,
      label: l,
    }))}
    className="flex flex-col gap-1.5"
    {labelClass}
    inputClass={selectClass}
    customPlaceholder="Enter optional limits or leave blank"
  />
  <p class="text-xs text-theme-text leading-relaxed">
    {isSoftSelected
      ? "Soft designs leave explicit costs and hard caps optional so wonder and mystery remain intact unless you pick one above."
      : "Hard and hybrid traditions align capabilities cleanly with tangible friction or domain prohibitions."}
  </p>
</div>

<SelectWithCustomOption
  id="magic-system-failure-select"
  label="Failure Behaviour"
  bind:value={failureBehaviour}
  choices={magicSystemConfig.failureBehaviours.map((f: string) => ({
    value: f,
    label: f,
  }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Describe how casting fails"
/>

<SelectWithCustomOption
  id="magic-system-learning-select"
  label="Learning & Progression"
  bind:value={learningProgression}
  choices={magicSystemConfig.learningPaths.map((p: string) => ({
    value: p,
    label: p,
  }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Describe how magic is learned"
/>

<SelectWithCustomOption
  id="magic-system-impact-select"
  label="World Impact Focus"
  bind:value={worldImpact}
  choices={magicSystemConfig.worldImpacts.map((w: string) => ({
    value: w,
    label: w,
  }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Describe societal impact"
/>

<div class="pt-2 flex justify-end">
  <button
    type="button"
    onclick={surprise}
    class="flex items-center gap-1.5 px-3 py-1.5 bg-theme-surface border border-theme-text/75 rounded-lg text-xs font-bold uppercase tracking-wider text-theme-text hover:bg-theme-primary hover:text-theme-on-primary hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text transition-all cursor-pointer"
    title="Randomise system parameters while keeping your genre and generate a draft"
  >
    <span class="icon-[lucide--dices] w-3.5 h-3.5" aria-hidden="true"></span>
    Surprise Me
  </button>
</div>

<div class="flex flex-col gap-1.5">
  <label for="magic-system-campaign-context" class={labelClass}>
    Optional Campaign Context
  </label>
  <textarea
    id="magic-system-campaign-context"
    name="campaign_context"
    bind:value={campaignContext}
    maxlength="4000"
    rows="3"
    aria-describedby="magic-system-campaign-context-help"
    class="w-full min-h-20 bg-theme-bg border border-theme-text/75 rounded-lg px-3 py-2 text-base md:text-xs text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text resize-y"
  ></textarea>
  <p
    id="magic-system-campaign-context-help"
    class="text-xs text-theme-text leading-relaxed"
  >
    Name a city, ruling guild, scarce mineral or religious taboo to tie this
    tradition directly to your campaign world.
  </p>
</div>
