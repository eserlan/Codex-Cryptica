<script lang="ts">
  import {
    isHumanOnlyNpcTheme,
    npcThemeConfig,
    npcConfig,
  } from "generator-engine/public-npc-constants";
  import { FACTION_THEMES } from "generator-engine/public-faction-themes";
  import SelectWithCustomOption from "#lib/components/forms/SelectWithCustomOption.svelte";

  let {
    theme = $bindable(FACTION_THEMES[0]),
    ancestry = $bindable(""),
    background = $bindable(""),
    role = $bindable(""),
    alignment = $bindable(""),
    campaignContext = $bindable(""),
    mode = $bindable("table-card"),
    onSurprise = undefined,
    onAncestryCustomChange = undefined,
    onRoleCustomChange = undefined,
  }: {
    theme: string;
    ancestry: string;
    background?: string;
    role: string;
    alignment: string;
    campaignContext: string;
    mode?: "dossier" | "table-card";
    onSurprise?: () => void;
    onAncestryCustomChange?: (isCustom: boolean) => void;
    onRoleCustomChange?: (isCustom: boolean) => void;
  } = $props();

  const selectClass =
    "w-full bg-theme-bg/60 border border-theme-border/60 rounded-lg px-3 py-2 text-xs text-theme-text focus:outline-none focus:border-theme-primary/60";
  const labelClass =
    "text-micro font-bold uppercase tracking-wider text-theme-text/80";
  type MoralityOption = { id: string; label: string };

  const isHumanOnly = $derived(isHumanOnlyNpcTheme(theme));
  const availableAncestries = $derived(
    npcThemeConfig.ancestries[theme] ?? npcConfig.races,
  );
  const availableBackgrounds = $derived(
    npcThemeConfig.backgrounds[theme] ?? npcConfig.backgrounds,
  );
  const availableRoles = $derived(
    npcThemeConfig.roles[theme] ?? npcConfig.roles,
  );
  const availableMoralities = $derived(
    npcThemeConfig.moralities[theme] ??
      npcConfig.alignments.map((id) => ({ id, label: id })),
  );
  const knownAncestries = $derived(
    Array.from(
      new Set([
        ...npcConfig.races,
        ...(Object.values(npcThemeConfig.ancestries) as string[][]).flat(),
      ]),
    ),
  );
  const knownBackgrounds = $derived(
    Array.from(
      new Set([
        ...npcConfig.backgrounds,
        ...(Object.values(npcThemeConfig.backgrounds) as string[][]).flat(),
      ]),
    ),
  );
  const knownRoles = $derived(
    Array.from(
      new Set([
        ...npcConfig.roles,
        ...(Object.values(npcThemeConfig.roles) as string[][]).flat(),
      ]),
    ),
  );
  const allMoralities = $derived(
    (Object.values(npcThemeConfig.moralities) as MoralityOption[][]).flat(),
  );
  const knownMoralityIds = $derived(
    Array.from(
      new Set([
        ...npcConfig.alignments,
        ...allMoralities.map((morality: MoralityOption) => morality.id),
      ]),
    ),
  );

  $effect(() => {
    if (isHumanOnly) {
      if (ancestry) ancestry = "";
      return;
    }
    if (
      ancestry &&
      knownAncestries.includes(ancestry) &&
      !availableAncestries.includes(ancestry)
    ) {
      ancestry = "";
    }
  });

  $effect(() => {
    if (
      background &&
      knownBackgrounds.includes(background) &&
      !availableBackgrounds.includes(background)
    ) {
      background = "";
    }
  });

  $effect(() => {
    if (role && knownRoles.includes(role) && !availableRoles.includes(role)) {
      role = availableRoles[0];
    }
  });

  $effect(() => {
    const ids = availableMoralities.map((m: MoralityOption) => m.id);
    if (
      alignment &&
      knownMoralityIds.includes(alignment) &&
      !ids.includes(alignment)
    ) {
      alignment = ids[0] ?? "";
    }
  });
  const vibeChoices = FACTION_THEMES.map((t: string) => ({
    value: t,
    label: t,
  }));
</script>

<SelectWithCustomOption
  id="rpgnpc-theme-select"
  name="npc_theme"
  label="Choose a vibe"
  bind:value={theme}
  choices={vibeChoices}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Enter a custom vibe"
/>

{#if !isHumanOnly}
  <SelectWithCustomOption
    id="rpgnpc-ancestry-select"
    name="npc_ancestry"
    label="Choose their ancestry"
    bind:value={ancestry}
    choices={[
      { value: "", label: "Random / Any" },
      ...availableAncestries.map((a: string) => ({ value: a, label: a })),
    ]}
    className="flex flex-col gap-1.5"
    {labelClass}
    inputClass={selectClass}
    customPlaceholder="Enter a custom ancestry"
    oncustomchange={onAncestryCustomChange}
  />
{/if}

<SelectWithCustomOption
  id="rpgnpc-background-select"
  name="npc_background"
  label="Choose their background"
  bind:value={background}
  choices={[
    { value: "", label: "Random / Any" },
    ...availableBackgrounds.map((b: string) => ({ value: b, label: b })),
  ]}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Enter a custom background"
/>

<SelectWithCustomOption
  id="rpgnpc-role-select"
  name="npc_role"
  label="Choose their role"
  bind:value={role}
  choices={availableRoles.map((r: string) => ({ value: r, label: r }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Enter a custom role"
  oncustomchange={onRoleCustomChange}
/>

<SelectWithCustomOption
  id="rpgnpc-alignment-select"
  name="npc_alignment"
  label="Choose their moral stance"
  bind:value={alignment}
  choices={availableMoralities.map((m: MoralityOption) => ({
    value: m.id,
    label: m.label,
  }))}
  className="flex flex-col gap-1.5"
  {labelClass}
  inputClass={selectClass}
  customPlaceholder="Enter a custom moral stance"
/>

<div class="flex flex-col gap-1.5">
  <label for="rpgnpc-mode-select" class={labelClass}>Prep style</label>
  <select
    id="rpgnpc-mode-select"
    name="npc_mode"
    bind:value={mode}
    class={selectClass}
  >
    <option value="table-card">Table Card (6-Element 60-Second Prep)</option>
    <option value="dossier">Full Dossier (Detailed Background)</option>
  </select>
  <p class="text-micro text-theme-text/60 leading-relaxed">
    Table cards provide immediate want, mannerism, contradiction, relationship
    hook, sensory tag, and knowledge & secrets.
  </p>
</div>

<div class="flex flex-col gap-1.5">
  <label for="rpgnpc-campaign-context" class={labelClass}>
    Add campaign context
  </label>
  <textarea
    id="rpgnpc-campaign-context"
    name="campaign_context"
    bind:value={campaignContext}
    maxlength="4000"
    rows="4"
    aria-describedby="rpgnpc-campaign-context-help"
    class="w-full min-h-24 bg-theme-bg/60 border border-theme-border/60 rounded-lg px-3 py-2 text-base md:text-xs text-theme-text focus:outline-none focus:border-theme-primary/60 resize-y"
  ></textarea>
  <p
    id="rpgnpc-campaign-context-help"
    class="text-helper text-theme-text leading-relaxed"
  >
    Add a location, faction, villain or active problem for AI to use. Non-AI
    Full Dossiers display this text in their background; Table Cards do not use
    it.
  </p>
</div>

<div class="pt-2 flex justify-end">
  <button
    type="button"
    onclick={() => {
      ancestry = isHumanOnly
        ? ""
        : availableAncestries[
            Math.floor(Math.random() * availableAncestries.length)
          ];
      background =
        availableBackgrounds[
          Math.floor(Math.random() * availableBackgrounds.length)
        ];
      role = availableRoles[Math.floor(Math.random() * availableRoles.length)];
      if (availableMoralities.length) {
        alignment =
          availableMoralities[
            Math.floor(Math.random() * availableMoralities.length)
          ].id;
      }
      if (onSurprise) onSurprise();
    }}
    class="flex items-center gap-1.5 px-3 py-1.5 bg-theme-surface/60 border border-theme-border/60 rounded-lg text-micro font-bold uppercase tracking-wider text-theme-text hover:bg-theme-primary hover:text-theme-bg hover:border-theme-primary transition-all cursor-pointer"
    title="Randomize all options and generate a draft from the result"
  >
    <span class="icon-[lucide--dices] w-3.5 h-3.5" aria-hidden="true"></span>
    Surprise Me
  </button>
</div>
