<script lang="ts">
  import RPGNPCFormFields from "#lib/components/seo/RPGNPCFormFields.svelte";
  import FactionFormFields from "#lib/components/seo/FactionFormFields.svelte";
  import FactionRosterFormFields from "#lib/components/seo/FactionRosterFormFields.svelte";
  import QuestFormFields from "#lib/components/seo/QuestFormFields.svelte";
  import HolidayFormFields from "#lib/components/seo/HolidayFormFields.svelte";
  import SettlementFormFields from "#lib/components/seo/SettlementFormFields.svelte";
  import MagicItemFormFields from "#lib/components/seo/MagicItemFormFields.svelte";
  import MinorMagicItemFormFields from "#lib/components/seo/MinorMagicItemFormFields.svelte";
  import ArtifactFormFields from "#lib/components/seo/ArtifactFormFields.svelte";
  import TomeFormFields from "#lib/components/seo/TomeFormFields.svelte";
  import MagicSystemFormFields from "./MagicSystemFormFields.svelte";
  import type { GeneratorPageFormProps } from "./generator-page-form-props";

  let {
    slug,
    activeTheme = $bindable(),
    trigger,
    npc = $bindable(),
    settlement = $bindable(),
    magicItem = $bindable(),
    minorMagicItem = $bindable(),
    artifact = $bindable(),
    faction = $bindable(),
    factionRoster = $bindable(),
    quest = $bindable(),
    holiday = $bindable(),
    tome = $bindable(),
    magicSystem = $bindable(),
    onMagicSystemGenreChange,
    onCustomSelectionChange,
  }: Pick<
    GeneratorPageFormProps,
    | "slug"
    | "activeTheme"
    | "trigger"
    | "npc"
    | "settlement"
    | "magicItem"
    | "minorMagicItem"
    | "artifact"
    | "faction"
    | "factionRoster"
    | "quest"
    | "holiday"
    | "tome"
    | "magicSystem"
    | "onMagicSystemGenreChange"
    | "onCustomSelectionChange"
  > = $props();
</script>

{#if slug === "npc"}
  <RPGNPCFormFields
    bind:theme={activeTheme}
    bind:ancestry={npc.ancestry}
    bind:background={npc.background}
    bind:role={npc.role}
    bind:alignment={npc.alignment}
    bind:campaignContext={npc.campaignContext}
    bind:mode={npc.mode}
    onSurprise={trigger}
    onAncestryCustomChange={(isCustom) =>
      onCustomSelectionChange?.("npc", "ancestry", isCustom)}
    onRoleCustomChange={(isCustom) =>
      onCustomSelectionChange?.("npc", "role", isCustom)}
  />
{:else if slug === "settlement"}
  <SettlementFormFields
    genre={settlement.genre}
    bind:size={settlement.size}
    bind:environment={settlement.environment}
    bind:primaryFunction={settlement.primaryFunction}
    bind:tone={settlement.tone}
    bind:mainTension={settlement.mainTension}
    bind:campaignContext={settlement.campaignContext}
    onSurprise={trigger}
  />
{:else if slug === "magic-item" || slug === "item"}
  <MagicItemFormFields
    bind:type={magicItem.type}
    bind:rarity={magicItem.rarity}
    bind:campaignContext={magicItem.campaignContext}
  />
{:else if slug === "minor-magic-item"}
  <MinorMagicItemFormFields
    bind:theme={activeTheme}
    bind:form={minorMagicItem.form}
    bind:usageLimit={minorMagicItem.usageLimit}
    bind:utility={minorMagicItem.utility}
    bind:activation={minorMagicItem.activation}
    bind:quirkSeverity={minorMagicItem.quirkSeverity}
    bind:campaignContext={minorMagicItem.campaignContext}
    onSurprise={trigger}
  />
{:else if slug === "artifact-generator"}
  <ArtifactFormFields
    bind:theme={activeTheme}
    bind:form={artifact.form}
    bind:originEra={artifact.originEra}
    bind:powerTier={artifact.powerTier}
    bind:currentStatus={artifact.currentStatus}
    bind:curseCost={artifact.curseCost}
    bind:campaignContext={artifact.campaignContext}
    onSurprise={trigger}
  />
{:else if slug === "magic-system" && magicSystem}
  <MagicSystemFormFields
    bind:genre={magicSystem.genre}
    bind:designApproach={magicSystem.designApproach}
    bind:tone={magicSystem.tone}
    bind:source={magicSystem.source}
    bind:capabilities={magicSystem.capabilities}
    bind:limitsAndCosts={magicSystem.limitsAndCosts}
    bind:failureBehaviour={magicSystem.failureBehaviour}
    bind:learningProgression={magicSystem.learningProgression}
    bind:worldImpact={magicSystem.worldImpact}
    bind:campaignContext={magicSystem.campaignContext}
    onGenreChange={onMagicSystemGenreChange}
    onSurprise={trigger}
  />
{:else if slug === "tome" && tome}
  <TomeFormFields
    bind:theme={activeTheme}
    bind:tomeType={tome.tomeType}
    bind:format={tome.format}
    bind:rarity={tome.rarity}
    bind:custodian={tome.custodian}
    bind:hazard={tome.hazard}
    bind:language={tome.language}
    bind:campaignContext={tome.campaignContext}
    onSurprise={trigger}
  />
{:else if slug === "faction"}
  <FactionFormFields
    bind:theme={activeTheme}
    bind:type={faction.type}
    bind:scope={faction.scope}
    bind:alignment={faction.alignment}
    bind:campaignContext={faction.campaignContext}
    onSurprise={trigger}
  />
{:else if slug === "holiday"}
  <HolidayFormFields
    bind:theme={activeTheme}
    bind:scope={holiday.scope}
    bind:setSize={holiday.setSize}
    bind:tone={holiday.tone}
    bind:culture={holiday.culture}
    bind:climate={holiday.climate}
    bind:religion={holiday.religion}
    bind:history={holiday.history}
    bind:importantPeople={holiday.importantPeople}
    bind:importantEvents={holiday.importantEvents}
    bind:includeControversial={holiday.includeControversial}
    onSurprise={trigger}
  />
{:else if slug === "faction-roster"}
  <FactionRosterFormFields
    bind:theme={activeTheme}
    bind:size={factionRoster.size}
    bind:structure={factionRoster.structure}
    bind:emphasis={factionRoster.emphasis}
    bind:factionContext={factionRoster.factionContext}
    bind:campaignContext={factionRoster.campaignContext}
    onSurprise={trigger}
  />
{:else if slug === "quest"}
  <QuestFormFields
    bind:theme={activeTheme}
    bind:tone={quest.tone}
    bind:scope={quest.scope}
    bind:locationType={quest.locationType}
    bind:threat={quest.threat}
    bind:twist={quest.twist}
    bind:reward={quest.reward}
    bind:campaignContext={quest.campaignContext}
    onSurprise={trigger}
  />
{/if}
