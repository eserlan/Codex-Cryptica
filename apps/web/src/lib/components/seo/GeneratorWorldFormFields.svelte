<script lang="ts">
  import WorldFormFields from "#lib/components/seo/WorldFormFields.svelte";
  import StarSystemFormFields from "#lib/components/seo/StarSystemFormFields.svelte";
  import ConstellationFormFields from "#lib/components/seo/ConstellationFormFields.svelte";
  import AlienRaceFormFields from "#lib/components/seo/AlienRaceFormFields.svelte";
  import CreatureFormFields from "#lib/components/seo/CreatureFormFields.svelte";
  import type { GeneratorPageFormProps } from "./generator-page-form-props";

  let {
    slug,
    activeTheme = $bindable(),
    trigger,
    world = $bindable(),
    starSystem = $bindable(),
    constellation = $bindable(),
    alienRace = $bindable(),
    creature = $bindable(),
    onWorldGenreChange,
    onStarSystemGenreChange,
    onAlienRaceGenreChange,
    onCreatureGenreChange,
  }: Pick<
    GeneratorPageFormProps,
    | "slug"
    | "activeTheme"
    | "trigger"
    | "world"
    | "starSystem"
    | "constellation"
    | "alienRace"
    | "creature"
    | "onWorldGenreChange"
    | "onStarSystemGenreChange"
    | "onAlienRaceGenreChange"
    | "onCreatureGenreChange"
  > = $props();
</script>

{#if slug === "world"}
  <WorldFormFields
    bind:worldType={world.worldType}
    bind:habitability={world.habitability}
    bind:civilisation={world.civilisation}
    bind:societalModel={world.societalModel}
    bind:worldTagOne={world.worldTagOne}
    bind:worldTagTwo={world.worldTagTwo}
    bind:genre={world.genre}
    bind:lancerWorldFrame={world.lancerWorldFrame}
    bind:campaignPressure={world.campaignPressure}
    bind:dominantFeature={world.dominantFeature}
    bind:campaignContext={world.campaignContext}
    onGenreChange={onWorldGenreChange}
    onSurprise={trigger}
  />
{:else if slug === "star-system"}
  <StarSystemFormFields
    bind:systemType={starSystem.systemType}
    bind:genre={starSystem.genre}
    bind:civilisationLevel={starSystem.civilisationLevel}
    bind:systemCharacter={starSystem.systemCharacter}
    bind:scientificRealism={starSystem.scientificRealism}
    bind:campaignContext={starSystem.campaignContext}
    onGenreChange={onStarSystemGenreChange}
    onSurprise={trigger}
  />
{:else if slug === "constellation"}
  <ConstellationFormFields
    bind:mode={constellation.mode}
    bind:theme={activeTheme}
    bind:visualImpression={constellation.visualImpression}
    bind:practicalUse={constellation.practicalUse}
    bind:culturalMeaning={constellation.culturalMeaning}
    bind:campaignContext={constellation.campaignContext}
    onSurprise={trigger}
  />
{:else if slug === "alien-race"}
  <AlienRaceFormFields
    bind:genre={alienRace.genre}
    bind:generationMode={alienRace.generationMode}
    bind:homeEnvironment={alienRace.homeEnvironment}
    bind:bodyPlan={alienRace.bodyPlan}
    bind:psychology={alienRace.psychology}
    bind:socialOrganisation={alienRace.socialOrganisation}
    bind:technologyLevel={alienRace.technologyLevel}
    bind:relationToOutsiders={alienRace.relationToOutsiders}
    bind:campaignContext={alienRace.campaignContext}
    onGenreChange={onAlienRaceGenreChange}
    onSurprise={trigger}
  />
{:else if slug === "creature"}
  <CreatureFormFields
    bind:genre={creature.genre}
    bind:category={creature.category}
    bind:threatLevel={creature.threatLevel}
    bind:size={creature.size}
    bind:temperament={creature.temperament}
    bind:habitat={creature.habitat}
    bind:ecologicalRole={creature.ecologicalRole}
    bind:campaignContext={creature.campaignContext}
    onGenreChange={onCreatureGenreChange}
    onSurprise={trigger}
  />
{/if}
