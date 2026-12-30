<script lang="ts">
  import { factionConfig } from "generator-engine/public-faction-constants";
  import SelectWithCustomOption from "#lib/components/forms/SelectWithCustomOption.svelte";

  let {
    theme = $bindable(factionConfig.themes[0]),
    type = $bindable(factionConfig.typesByTheme["Classic Fantasy"][0]),
    scope = $bindable(factionConfig.scopesByTheme["Classic Fantasy"][1]),
    alignment = $bindable(factionConfig.alignments[0]),
    campaignContext = $bindable(""),
    onSurprise = undefined,
  }: {
    theme: string;
    type: string;
    scope: string;
    alignment: string;
    campaignContext: string;
    onSurprise?: () => void;
  } = $props();

  const selectClass =
    "w-full bg-theme-bg/60 border border-theme-border/60 rounded-lg px-3 py-2 text-xs text-theme-text focus:outline-none focus:border-theme-primary/60";
  const labelClass =
    "text-micro font-bold uppercase tracking-wider text-theme-text/80";

  const availableTypes = $derived(
    factionConfig.typesByTheme[theme] ??
      factionConfig.typesByTheme["Classic Fantasy"],
  );
  const knownTypes = $derived(
    Array.from(new Set(Object.values(factionConfig.typesByTheme).flat())),
  );
  const availableScopes = $derived(
    factionConfig.scopesByTheme[theme] ??
      factionConfig.scopesByTheme["Classic Fantasy"],
  );
  const knownScopes = $derived(
    Array.from(new Set(Object.values(factionConfig.scopesByTheme).flat())),
  );

  $effect(() => {
    if (
      theme &&
      type &&
      knownTypes.includes(type) &&
      !availableTypes.includes(type)
    ) {
      type = availableTypes[0];
    }
  });

  $effect(() => {
    if (
      theme &&
      scope &&
      knownScopes.includes(scope) &&
      !availableScopes.includes(scope)
    ) {
      scope = availableScopes[1] ?? availableScopes[0];
    }
  });
</script>

<SelectWithCustomOption
  id="faction-theme-select"
  name="faction_theme"
  label="Choose a vibe"
  bind:value={theme}
  choices={factionConfig.themes.map((t: string) => ({ value: t, label: t }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Enter a custom vibe"
/>

<SelectWithCustomOption
  id="faction-type-select"
  name="faction_type"
  label="Choose what they are"
  bind:value={type}
  choices={availableTypes.map((t: string) => ({ value: t, label: t }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Enter a custom faction type"
/>

<SelectWithCustomOption
  id="faction-scope-select"
  name="faction_scope"
  label="Choose their scale"
  bind:value={scope}
  choices={availableScopes.map((s: string) => ({ value: s, label: s }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Enter a custom scale"
/>

<SelectWithCustomOption
  id="faction-alignment-select"
  name="faction_alignment"
  label="Choose their morality"
  bind:value={alignment}
  choices={factionConfig.alignments.map((a: string) => ({
    value: a,
    label: a,
  }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Enter a custom morality"
/>

<div class="flex flex-col gap-1.5">
  <label for="faction-campaign-context" class={labelClass}>
    Add campaign context
  </label>
  <textarea
    id="faction-campaign-context"
    name="campaign_context"
    bind:value={campaignContext}
    maxlength="4000"
    rows="4"
    aria-describedby="faction-campaign-context-help"
    class="w-full min-h-24 bg-theme-bg/60 border border-theme-border/60 rounded-lg px-3 py-2 text-base md:text-xs text-theme-text focus:outline-none focus:border-theme-primary/60 resize-y"
  ></textarea>
  <p
    id="faction-campaign-context-help"
    class="text-micro text-theme-text/60 leading-relaxed"
  >
    Add a city, frontier, villain, war, or campaign tension. AI drafts use it to
    aim the faction at your table; offline drafts keep it in GM notes with a
    broad setting line for you to adapt.
  </p>
</div>

<div class="pt-2 flex justify-end">
  <button
    type="button"
    onclick={() => {
      const types =
        factionConfig.typesByTheme[theme] ??
        factionConfig.typesByTheme["Classic Fantasy"];
      type = types[Math.floor(Math.random() * types.length)];
      scope =
        availableScopes[Math.floor(Math.random() * availableScopes.length)];
      alignment =
        factionConfig.alignments[
          Math.floor(Math.random() * factionConfig.alignments.length)
        ];
      if (onSurprise) {
        onSurprise();
      }
    }}
    class="flex items-center gap-1.5 px-3 py-1.5 bg-theme-surface/60 border border-theme-border/60 rounded-lg text-micro font-bold uppercase tracking-wider text-theme-text hover:bg-theme-primary hover:text-theme-bg hover:border-theme-primary transition-all cursor-pointer"
    title="Randomize all options and generate a draft from the result"
  >
    <span class="icon-[lucide--dices] w-3.5 h-3.5" aria-hidden="true"></span>
    Surprise Me
  </button>
</div>
