<script lang="ts">
  import PersonalityFormFields from "#lib/components/seo/PersonalityFormFields.svelte";
  import RumourFormFields from "#lib/components/seo/RumourFormFields.svelte";
  import EncounterFormFields from "#lib/components/seo/EncounterFormFields.svelte";
  import PuzzleFormFields from "#lib/components/seo/PuzzleFormFields.svelte";
  import CouncilVoteFormFields from "#lib/components/seo/CouncilVoteFormFields.svelte";
  import HeistFormFields from "#lib/components/seo/HeistFormFields.svelte";
  import SecretSocietyFormFields from "#lib/components/seo/SecretSocietyFormFields.svelte";
  import TavernFormFields from "#lib/components/seo/TavernFormFields.svelte";
  import SocialHubFormFields from "#lib/components/seo/SocialHubFormFields.svelte";
  import KingdomFormFields from "#lib/components/seo/KingdomFormFields.svelte";
  import NationFormFields from "#lib/components/seo/NationFormFields.svelte";
  import VampireFormFields from "#lib/components/seo/VampireFormFields.svelte";
  import NomadClanFormFields from "#lib/components/seo/NomadClanFormFields.svelte";
  import DarkFactionFormFields from "#lib/components/seo/DarkFactionFormFields.svelte";
  import UrbanFantasyFactionFormFields from "#lib/components/seo/UrbanFantasyFactionFormFields.svelte";
  import type { GeneratorPageFormProps } from "./generator-page-form-props";

  let {
    slug,
    activeTheme = $bindable(),
    trigger,
    isBusy,
    personality = $bindable(),
    rumour = $bindable(),
    encounter = $bindable(),
    puzzle = $bindable(),
    councilVote = $bindable(),
    heist = $bindable(),
    secretSociety = $bindable(),
    kingdom = $bindable(),
    nation = $bindable(),
    socialHub = $bindable(),
    tavern = $bindable(),
    vampireClan = $bindable(),
    nomadClan = $bindable(),
    darkFaction = $bindable(),
    urbanFantasyFaction = $bindable(),
    onPersonalityGenreChange,
    onRumourGenreChange,
    onPuzzleGenreChange,
  }: Pick<
    GeneratorPageFormProps,
    | "slug"
    | "activeTheme"
    | "trigger"
    | "isBusy"
    | "personality"
    | "rumour"
    | "encounter"
    | "puzzle"
    | "councilVote"
    | "heist"
    | "secretSociety"
    | "kingdom"
    | "nation"
    | "socialHub"
    | "tavern"
    | "vampireClan"
    | "nomadClan"
    | "darkFaction"
    | "urbanFantasyFaction"
    | "onPersonalityGenreChange"
    | "onRumourGenreChange"
    | "onPuzzleGenreChange"
  > = $props();
</script>

{#if slug === "personality"}
  <PersonalityFormFields
    bind:genre={personality.genre}
    bind:roleHint={personality.roleHint}
    bind:temperament={personality.temperament}
    bind:socialStyle={personality.socialStyle}
    bind:moralOutlook={personality.moralOutlook}
    bind:emotionalOpenness={personality.emotionalOpenness}
    bind:confidence={personality.confidence}
    bind:optimism={personality.optimism}
    bind:expressiveness={personality.expressiveness}
    bind:cooperationStyle={personality.cooperationStyle}
    bind:ageOrLifeStage={personality.ageOrLifeStage}
    bind:relationshipContext={personality.relationshipContext}
    bind:concept={personality.concept}
    bind:campaignContext={personality.campaignContext}
    onGenreChange={onPersonalityGenreChange}
    onSurprise={trigger}
  />
{:else if slug === "rumour"}
  <RumourFormFields
    bind:genre={rumour.genre}
    bind:tone={rumour.tone}
    bind:dangerLevel={rumour.dangerLevel}
    bind:subjectFocus={rumour.subjectFocus}
    bind:locationContext={rumour.locationContext}
    bind:campaignContext={rumour.campaignContext}
    onGenreChange={onRumourGenreChange}
    onSurprise={trigger}
  />
{:else if slug === "encounter"}
  <EncounterFormFields
    bind:theme={activeTheme}
    bind:encounterType={encounter.encounterType}
    bind:environment={encounter.environment}
    bind:threat={encounter.threat}
    bind:tone={encounter.tone}
    bind:context={encounter.context}
    onSurprise={trigger}
  />
{:else if slug === "puzzle"}
  <PuzzleFormFields
    bind:genre={puzzle.genre}
    bind:purpose={puzzle.purpose}
    bind:complexity={puzzle.complexity}
    bind:style={puzzle.style}
    bind:partyLevel={puzzle.partyLevel}
    bind:playerCount={puzzle.playerCount}
    bind:capabilities={puzzle.capabilities}
    bind:participationStyle={puzzle.participationStyle}
    bind:failurePressure={puzzle.failurePressure}
    bind:system={puzzle.system}
    bind:downstreamConsequence={puzzle.downstreamConsequence}
    bind:campaignContext={puzzle.campaignContext}
    onGenreChange={onPuzzleGenreChange}
    onSurprise={trigger}
  />
{:else if slug === "council-vote"}
  <CouncilVoteFormFields
    bind:theme={activeTheme}
    bind:proposal={councilVote.proposal}
    bind:governingBodyType={councilVote.governingBodyType}
    bind:councilSize={councilVote.councilSize}
    bind:votingRule={councilVote.votingRule}
    bind:deadline={councilVote.deadline}
    bind:scope={councilVote.scope}
    bind:tone={councilVote.tone}
    bind:antagonistInfluence={councilVote.antagonistInfluence}
    bind:campaignContext={councilVote.campaignContext}
    onSurprise={trigger}
  />
{:else if slug === "heist"}
  <HeistFormFields
    bind:theme={activeTheme}
    bind:heistType={heist.heistType}
    bind:targetScale={heist.targetScale}
    bind:targetType={heist.targetType}
    bind:prize={heist.prize}
    bind:campaignContext={heist.campaignContext}
    onSurprise={trigger}
  />
{:else if slug === "secret-society"}
  <SecretSocietyFormFields
    bind:theme={activeTheme}
    bind:tone={secretSociety.tone}
    bind:scale={secretSociety.scale}
    bind:publicFace={secretSociety.publicFace}
    bind:dangerLevel={secretSociety.dangerLevel}
    bind:truthRelationship={secretSociety.truthRelationship}
    bind:campaignContext={secretSociety.campaignContext}
    onSurprise={trigger}
  />
{:else if slug === "kingdom"}
  <KingdomFormFields
    bind:polityType={kingdom.polityType}
    bind:governmentStyle={kingdom.governmentStyle}
    bind:geography={kingdom.geography}
    bind:scale={kingdom.scale}
    bind:conflictLevel={kingdom.conflictLevel}
    bind:magicLevel={kingdom.magicLevel}
    bind:campaignContext={kingdom.campaignContext}
    onSurprise={trigger}
  />
{:else if slug === "nation"}
  <NationFormFields
    bind:genre={nation.genre}
    bind:polityType={nation.polityType}
    bind:governmentStyle={nation.governmentStyle}
    bind:scale={nation.scale}
    bind:conflictLevel={nation.conflictLevel}
    bind:campaignContext={nation.campaignContext}
    onSurprise={trigger}
  />
{:else if slug === "social-hub"}
  <SocialHubFormFields
    bind:genre={socialHub.genre}
    bind:venueType={socialHub.venueType}
    bind:atmosphere={socialHub.atmosphere}
    bind:wealthLevel={socialHub.wealthLevel}
    bind:clientele={socialHub.clientele}
    bind:campaignContext={socialHub.campaignContext}
    onSurprise={trigger}
  />
{:else if slug === "tavern"}
  <TavernFormFields
    bind:type={tavern.type}
    bind:atmosphere={tavern.atmosphere}
    bind:settlementType={tavern.settlementType}
    bind:wealthLevel={tavern.wealthLevel}
    bind:clientele={tavern.clientele}
    bind:campaignContext={tavern.campaignContext}
    onSurprise={trigger}
  />
{:else if slug === "vampire-clan"}
  <VampireFormFields
    bind:archetype={vampireClan.archetype}
    bind:bloodline={vampireClan.bloodline}
    bind:feedingHabit={vampireClan.feedingHabit}
    bind:weakness={vampireClan.weakness}
    bind:campaignContext={vampireClan.campaignContext}
    onSurprise={trigger}
  />
{:else if slug === "nomad-clan"}
  <NomadClanFormFields
    bind:role={nomadClan.role}
    bind:tone={nomadClan.tone}
    bind:territory={nomadClan.territory}
    bind:conflict={nomadClan.conflict}
    bind:campaignContext={nomadClan.campaignContext}
    onSurprise={trigger}
  />
{:else if slug === "dark-fantasy-faction"}
  <DarkFactionFormFields
    bind:mode={darkFaction.mode}
    bind:factionType={darkFaction.factionType}
    bind:scope={darkFaction.scope}
    bind:moralPosture={darkFaction.moralPosture}
    bind:campaignContext={darkFaction.campaignContext}
    onSurprise={trigger}
  />
{:else if slug === "urban-fantasy-faction"}
  <UrbanFantasyFactionFormFields
    bind:mode={urbanFantasyFaction.mode}
    bind:factionType={urbanFantasyFaction.factionType}
    bind:scope={urbanFantasyFaction.scope}
    bind:moralPosture={urbanFantasyFaction.moralPosture}
    bind:campaignContext={urbanFantasyFaction.campaignContext}
    {isBusy}
    onSurprise={trigger}
  />
{/if}
