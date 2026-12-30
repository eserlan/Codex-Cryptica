<script lang="ts">
  import {
    questConfig,
    questGenreForTheme,
    themedQuestPool,
  } from "generator-engine/public-quest";
  import { FACTION_THEMES } from "generator-engine/public-faction-themes";
  import { pickFrom } from "#lib/services/seo/generator-helpers.js";
  import SelectWithCustomOption from "#lib/components/forms/SelectWithCustomOption.svelte";

  let {
    theme = $bindable(FACTION_THEMES[0]),
    tone = $bindable(questConfig.tones[0]),
    scope = $bindable(questConfig.scopes[0]),
    locationType = $bindable(questConfig.locationTypes[0]),
    threat = $bindable(questConfig.threats[0]),
    twist = $bindable(questConfig.twists[0]),
    reward = $bindable(questConfig.rewards[0]),
    campaignContext = $bindable(""),
    onSurprise = undefined,
  }: {
    theme: string;
    tone: string;
    scope: string;
    locationType: string;
    threat: string;
    twist: string;
    reward: string;
    campaignContext: string;
    onSurprise?: () => void;
  } = $props();

  const selectClass =
    "w-full bg-theme-bg/60 border border-theme-border/60 rounded-lg px-3 py-2 text-xs text-theme-text focus:outline-none focus:border-theme-primary/60";
  const labelClass =
    "text-meta font-bold uppercase tracking-wider text-theme-text/80";

  const questGenre = $derived(questGenreForTheme(theme));
  const activeTones = $derived(
    themedQuestPool(questConfig.tonesByTheme, questGenre) ?? questConfig.tones,
  );
  const activeScopes = $derived(
    themedQuestPool(questConfig.scopesByTheme, questGenre) ??
      questConfig.scopes,
  );
  const activeLocationTypes = $derived(
    themedQuestPool(questConfig.locationTypesByTheme, questGenre) ??
      questConfig.locationTypes,
  );
  const activeThreats = $derived(
    themedQuestPool(questConfig.threatsByTheme, questGenre) ??
      questConfig.threats,
  );
  const activeTwists = $derived(
    themedQuestPool(questConfig.twistsByTheme, questGenre) ??
      questConfig.twists,
  );
  const activeRewards = $derived(
    themedQuestPool(questConfig.rewardsByTheme, questGenre) ??
      questConfig.rewards,
  );
  const builtInTones = questConfig.tones;
  const builtInScopes = questConfig.scopes;
  const builtInLocationTypes = questConfig.locationTypes;
  const builtInThreats = questConfig.threats;
  const builtInTwists = questConfig.twists;
  const builtInRewards = questConfig.rewards;

  $effect(() => {
    if (builtInTones.includes(tone) && !activeTones.includes(tone))
      tone = activeTones[0];
    if (builtInScopes.includes(scope) && !activeScopes.includes(scope))
      scope = activeScopes[0];
    if (
      builtInLocationTypes.includes(locationType) &&
      !activeLocationTypes.includes(locationType)
    )
      locationType = activeLocationTypes[0];
    if (builtInThreats.includes(threat) && !activeThreats.includes(threat))
      threat = activeThreats[0];
    if (builtInTwists.includes(twist) && !activeTwists.includes(twist))
      twist = activeTwists[0];
    if (builtInRewards.includes(reward) && !activeRewards.includes(reward))
      reward = activeRewards[0];
  });
</script>

<SelectWithCustomOption
  id="quest-theme-select"
  label="Choose a vibe"
  bind:value={theme}
  choices={FACTION_THEMES.map((t: string) => ({ value: t, label: t }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Enter a custom vibe"
/>

<SelectWithCustomOption
  id="tone-select"
  label="Tone"
  bind:value={tone}
  choices={activeTones.map((t: string) => ({ value: t, label: t }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Enter a custom tone"
/>

<SelectWithCustomOption
  id="scope-select"
  label="Scope"
  bind:value={scope}
  choices={activeScopes.map((s: string) => ({ value: s, label: s }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Enter a custom scope"
/>

<SelectWithCustomOption
  id="location-type-select"
  label="Location Type"
  bind:value={locationType}
  choices={activeLocationTypes.map((l: string) => ({ value: l, label: l }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Enter a custom location type"
/>

<SelectWithCustomOption
  id="threat-select"
  label="Main Threat"
  bind:value={threat}
  choices={activeThreats.map((t: string) => ({ value: t, label: t }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Enter a custom main threat"
/>

<SelectWithCustomOption
  id="twist-select"
  label="Twist"
  bind:value={twist}
  choices={activeTwists.map((t: string) => ({ value: t, label: t }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Enter a custom twist"
/>

<SelectWithCustomOption
  id="reward-select"
  label="Reward"
  bind:value={reward}
  choices={activeRewards.map((r: string) => ({ value: r, label: r }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Enter a custom reward"
/>

<div class="pt-2 flex justify-end">
  <button
    type="button"
    onclick={() => {
      tone = pickFrom(activeTones);
      scope = pickFrom(activeScopes);
      locationType = pickFrom(activeLocationTypes);
      threat = pickFrom(activeThreats);
      twist = pickFrom(activeTwists);
      reward = pickFrom(activeRewards);
      if (onSurprise) onSurprise();
    }}
    class="flex items-center gap-1.5 px-3 py-1.5 bg-theme-surface/60 border border-theme-border/60 rounded-lg text-micro font-bold uppercase tracking-wider text-theme-text hover:bg-theme-primary hover:text-theme-bg hover:border-theme-primary transition-all cursor-pointer"
    title="Randomize all options and generate a draft from the result"
  >
    <span class="icon-[lucide--dices] w-3.5 h-3.5" aria-hidden="true"></span>
    Surprise Me
  </button>
</div>

<div class="flex flex-col gap-1.5">
  <label for="quest-campaign-context" class={labelClass}>
    Optional Campaign Context
  </label>
  <textarea
    id="quest-campaign-context"
    name="campaign_context"
    bind:value={campaignContext}
    maxlength="4000"
    rows="3"
    aria-describedby="quest-campaign-context-help"
    class="w-full min-h-20 bg-theme-bg/60 border border-theme-border/60 rounded-lg px-3 py-2 text-base md:text-xs text-theme-text focus:outline-none focus:border-theme-primary/60 resize-y"
  ></textarea>
  <p
    id="quest-campaign-context-help"
    class="text-micro text-theme-muted leading-relaxed"
  >
    Add a location, faction, villain, or ongoing campaign tension to tie the
    quest into your table.
  </p>
</div>
