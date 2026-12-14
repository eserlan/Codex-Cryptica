<script lang="ts">
  import { FANTASY_NAME_THEME } from "./quick-names";
  import NameFormFields from "#lib/components/seo/NameFormFields.svelte";
  import NPCFormFields from "#lib/components/seo/NPCFormFields.svelte";
  import PantheonFormFields from "#lib/components/seo/PantheonFormFields.svelte";
  import ShipFormFields from "#lib/components/seo/ShipFormFields.svelte";
  import LanguageFormFields from "#lib/components/seo/LanguageFormFields.svelte";
  import NewsSheetFormFields from "#lib/components/seo/NewsSheetFormFields.svelte";
  import DungeonFormFields from "#lib/components/seo/DungeonFormFields.svelte";
  import type { GeneratorPageFormProps } from "./generator-page-form-props";

  let {
    slug,
    activeTheme = $bindable(),
    urlHubTheme,
    trigger,
    names = $bindable(),
    dndNpc = $bindable(),
    pantheon = $bindable(),
    ship = $bindable(),
    language = $bindable(),
    newsSheet = $bindable(),
    dungeon = $bindable(),
    onShipGenreChange,
    onCustomSelectionChange,
  }: Pick<
    GeneratorPageFormProps,
    | "slug"
    | "activeTheme"
    | "urlHubTheme"
    | "trigger"
    | "names"
    | "dndNpc"
    | "pantheon"
    | "ship"
    | "language"
    | "newsSheet"
    | "dungeon"
    | "onShipGenreChange"
    | "onCustomSelectionChange"
  > = $props();
</script>

{#if slug === "names" || slug === "fantasy-names"}
  {#key slug}
    <NameFormFields
      bind:theme={activeTheme}
      showTheme={slug === "names"}
      collapseAdvanced={slug === "fantasy-names"}
      fixedTheme={slug === "fantasy-names" ? FANTASY_NAME_THEME : undefined}
      bind:culture={names.culture}
      bind:gender={names.gender}
      bind:nameType={names.nameType}
      bind:context={names.context}
    />
  {/key}
{:else if slug === "dnd-npc"}
  <NPCFormFields
    bind:race={dndNpc.race}
    bind:background={dndNpc.background}
    bind:role={dndNpc.role}
    bind:alignment={dndNpc.alignment}
    bind:campaignContext={dndNpc.campaignContext}
    bind:mode={dndNpc.mode}
    onSurprise={trigger}
    onRaceCustomChange={(isCustom) =>
      onCustomSelectionChange?.("dndNpc", "race", isCustom)}
    onRoleCustomChange={(isCustom) =>
      onCustomSelectionChange?.("dndNpc", "role", isCustom)}
  />
{:else if slug === "pantheon-generator" || slug === "god-generator"}
  <PantheonFormFields
    bind:mode={pantheon.mode}
    bind:genre={pantheon.genre}
    bind:divineType={pantheon.divineType}
    bind:domain={pantheon.domain}
    bind:tone={pantheon.tone}
    bind:worshippers={pantheon.worshippers}
    bind:conflictTheme={pantheon.conflictTheme}
    bind:size={pantheon.size}
    bind:width={pantheon.width}
    bind:campaignContext={pantheon.campaignContext}
    onSurprise={trigger}
  />
{:else if slug === "ship-generator"}
  <ShipFormFields
    bind:genre={ship.genre}
    bind:role={ship.role}
    bind:scale={ship.scale}
    bind:condition={ship.condition}
    bind:tone={ship.tone}
    bind:campaignContext={ship.campaignContext}
    onGenreChange={onShipGenreChange}
    onSurprise={trigger}
  />
{:else if slug === "language-generator"}
  <LanguageFormFields
    bind:genre={language.genre}
    bind:tone={language.tone}
    bind:role={language.role}
    bind:structure={language.structure}
    bind:campaignContext={language.campaignContext}
    preserveGenreOnSurprise={Boolean(urlHubTheme)}
    onSurprise={trigger}
  />
{:else if slug === "news-sheet-generator"}
  <NewsSheetFormFields
    bind:genre={newsSheet.genre}
    bind:publicationType={newsSheet.publicationType}
    bind:tone={newsSheet.tone}
    bind:bias={newsSheet.bias}
    bind:censorLevel={newsSheet.censorLevel}
    bind:hookDensity={newsSheet.hookDensity}
    bind:placeName={newsSheet.placeName}
    bind:headlineEvent={newsSheet.headlineEvent}
    bind:campaignContext={newsSheet.campaignContext}
    onSurprise={trigger}
  />
{:else if slug === "dungeon-generator"}
  <DungeonFormFields
    bind:theme={activeTheme}
    bind:purpose={dungeon.purpose}
    bind:currentState={dungeon.currentState}
    bind:scale={dungeon.scale}
    bind:campaignContext={dungeon.campaignContext}
    onSurprise={trigger}
  />
{/if}
