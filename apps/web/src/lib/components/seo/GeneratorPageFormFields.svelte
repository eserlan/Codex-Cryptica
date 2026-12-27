<script lang="ts">
  import type { Component } from "svelte";
  import type { GeneratorPageFormProps } from "./generator-page-form-props";
  import { FANTASY_NAME_THEME } from "./quick-names";
  import {
    getCachedFormComponent,
    hasFormLoader,
    loadFormComponent,
    type FormComponent,
  } from "./generator-page-form-loader";

  let {
    slug,
    activeTheme = $bindable(),
    urlHubTheme,
    trigger,
    isBusy,
    npc = $bindable(),
    settlement = $bindable(),
    magicItem = $bindable(),
    minorMagicItem = $bindable(),
    artifact = $bindable(),
    faction = $bindable(),
    factionRoster = $bindable(),
    quest = $bindable(),
    personality = $bindable(),
    rumour = $bindable(),
    encounter = $bindable(),
    puzzle = $bindable(),
    councilVote = $bindable(),
    heist = $bindable(),
    holiday = $bindable(),
    secretSociety = $bindable(),
    kingdom = $bindable(),
    nation = $bindable(),
    socialHub = $bindable(),
    tavern = $bindable(),
    vampireClan = $bindable(),
    nomadClan = $bindable(),
    darkFaction = $bindable(),
    urbanFantasyFaction = $bindable(),
    names = $bindable(),
    dndNpc = $bindable(),
    pantheon = $bindable(),
    ship = $bindable(),
    language = $bindable(),
    newsSheet = $bindable(),
    dungeon = $bindable(),
    adventure = $bindable(),
    plotTwist = $bindable(),
    villain = $bindable(),
    comicBookEvent = $bindable(),
    origin = $bindable(),
    villainScheme = $bindable(),
    oneShot = $bindable(),
    pointCrawl = $bindable(),
    business = $bindable(),
    mysteryInvestigation = $bindable(),
    world = $bindable(),
    starSystem = $bindable(),
    constellation = $bindable(),
    alienRace = $bindable(),
    creature = $bindable(),
    tome = $bindable(),
    magicSystem = $bindable(),
    onPersonalityGenreChange,
    onBusinessGenreChange,
    onMagicSystemGenreChange,
    onRumourGenreChange,
    onPuzzleGenreChange,
    onShipGenreChange,
    onWorldGenreChange,
    onStarSystemGenreChange,
    onAlienRaceGenreChange,
    onCreatureGenreChange,
    onCustomSelectionChange,
  }: GeneratorPageFormProps = $props();

  const isSupportedSlug = $derived(hasFormLoader(slug));
  const isOptionalStateMissing = $derived(
    (slug === "tome" && !tome) ||
      (slug === "magic-system" && !magicSystem) ||
      (slug === "point-crawl" && !pointCrawl) ||
      (slug === "business" && !business),
  );

  let loadRequest = 0;
  let loadedSlug = $state<string | null>(null);
  let loadedForm = $state.raw<FormComponent | null>(null);
  let loadError = $state(false);
  let retryAttempt = $state(0);

  const cachedForm = $derived(
    hasFormLoader(slug) ? getCachedFormComponent(slug) : null,
  );
  const ActiveForm = $derived(
    (cachedForm ??
      (loadedSlug === slug && !loadError
        ? loadedForm
        : null)) as unknown as Component<Record<string, unknown>> | null,
  );

  $effect(() => {
    const currentSlug = slug;
    void retryAttempt;
    if (!hasFormLoader(currentSlug)) {
      loadRequest += 1;
      loadedSlug = null;
      loadedForm = null;
      loadError = false;
      return;
    }
    const cached = getCachedFormComponent(currentSlug);
    if (cached) {
      loadRequest += 1;
      loadedSlug = currentSlug;
      loadedForm = cached;
      loadError = false;
      return;
    }
    const request = ++loadRequest;
    loadedSlug = null;
    loadedForm = null;
    loadError = false;
    void loadFormComponent(currentSlug)
      .then((component) => {
        if (request !== loadRequest) return;
        loadedSlug = currentSlug;
        loadedForm = component;
      })
      .catch(() => {
        if (request !== loadRequest) return;
        loadError = true;
      });
  });
</script>

<!-- 52-slug dynamic component dispatch requires per-slug prop bindings; complexity is purely declarative. -->
<!-- fallow-ignore-next-line complexity -->
{#if isSupportedSlug && !isOptionalStateMissing}
  {#if loadError}
    <div
      class="rounded-xl border border-theme-border bg-theme-surface p-4 text-sm text-theme-text"
      role="alert"
    >
      <p class="flex items-center gap-2">
        <span
          class="icon-[lucide--alert-triangle] h-4 w-4 shrink-0"
          aria-hidden="true"
        ></span>
        <span>Generator options could not load.</span>
      </p>
      <button
        type="button"
        class="mt-2 underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
        onclick={() => (retryAttempt += 1)}
      >
        Retry
      </button>
    </div>
  {:else if !ActiveForm}
    <div
      class="flex items-center gap-2 rounded-xl border border-theme-border bg-theme-surface p-4 text-sm text-theme-text"
      role="status"
      aria-live="polite"
    >
      <span
        class="icon-[lucide--loader-2] h-4 w-4 shrink-0 animate-spin"
        aria-hidden="true"
      ></span>
      <span>Loading generator options…</span>
    </div>
  {:else if slug === "npc"}
    <ActiveForm
      bind:theme={activeTheme}
      bind:ancestry={npc.ancestry}
      bind:background={npc.background}
      bind:role={npc.role}
      bind:alignment={npc.alignment}
      bind:campaignContext={npc.campaignContext}
      bind:mode={npc.mode}
      onSurprise={trigger}
      onAncestryCustomChange={(isCustom: boolean) =>
        onCustomSelectionChange?.("npc", "ancestry", isCustom)}
      onRoleCustomChange={(isCustom: boolean) =>
        onCustomSelectionChange?.("npc", "role", isCustom)}
    />
  {:else if slug === "settlement"}
    <ActiveForm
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
    <ActiveForm
      bind:type={magicItem.type}
      bind:rarity={magicItem.rarity}
      bind:campaignContext={magicItem.campaignContext}
    />
  {:else if slug === "minor-magic-item"}
    <ActiveForm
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
    <ActiveForm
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
    <ActiveForm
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
    <ActiveForm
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
    <ActiveForm
      bind:theme={activeTheme}
      bind:type={faction.type}
      bind:scope={faction.scope}
      bind:alignment={faction.alignment}
      bind:campaignContext={faction.campaignContext}
      onSurprise={trigger}
    />
  {:else if slug === "holiday"}
    <ActiveForm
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
    <ActiveForm
      bind:theme={activeTheme}
      bind:size={factionRoster.size}
      bind:structure={factionRoster.structure}
      bind:emphasis={factionRoster.emphasis}
      bind:factionContext={factionRoster.factionContext}
      bind:campaignContext={factionRoster.campaignContext}
      onSurprise={trigger}
    />
  {:else if slug === "quest"}
    <ActiveForm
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
  {:else if slug === "personality"}
    <ActiveForm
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
    <ActiveForm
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
    <ActiveForm
      bind:theme={activeTheme}
      bind:encounterType={encounter.encounterType}
      bind:environment={encounter.environment}
      bind:threat={encounter.threat}
      bind:tone={encounter.tone}
      bind:context={encounter.context}
      onSurprise={trigger}
    />
  {:else if slug === "puzzle"}
    <ActiveForm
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
    <ActiveForm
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
    <ActiveForm
      bind:theme={activeTheme}
      bind:heistType={heist.heistType}
      bind:targetScale={heist.targetScale}
      bind:targetType={heist.targetType}
      bind:prize={heist.prize}
      bind:campaignContext={heist.campaignContext}
      onSurprise={trigger}
    />
  {:else if slug === "secret-society"}
    <ActiveForm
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
    <ActiveForm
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
    <ActiveForm
      bind:genre={nation.genre}
      bind:polityType={nation.polityType}
      bind:governmentStyle={nation.governmentStyle}
      bind:scale={nation.scale}
      bind:conflictLevel={nation.conflictLevel}
      bind:campaignContext={nation.campaignContext}
      onSurprise={trigger}
    />
  {:else if slug === "social-hub"}
    <ActiveForm
      bind:genre={socialHub.genre}
      bind:venueType={socialHub.venueType}
      bind:atmosphere={socialHub.atmosphere}
      bind:wealthLevel={socialHub.wealthLevel}
      bind:clientele={socialHub.clientele}
      bind:campaignContext={socialHub.campaignContext}
      onSurprise={trigger}
    />
  {:else if slug === "tavern"}
    <ActiveForm
      bind:type={tavern.type}
      bind:atmosphere={tavern.atmosphere}
      bind:settlementType={tavern.settlementType}
      bind:wealthLevel={tavern.wealthLevel}
      bind:clientele={tavern.clientele}
      bind:campaignContext={tavern.campaignContext}
      onSurprise={trigger}
    />
  {:else if slug === "vampire-clan"}
    <ActiveForm
      bind:archetype={vampireClan.archetype}
      bind:bloodline={vampireClan.bloodline}
      bind:feedingHabit={vampireClan.feedingHabit}
      bind:weakness={vampireClan.weakness}
      bind:campaignContext={vampireClan.campaignContext}
      onSurprise={trigger}
    />
  {:else if slug === "nomad-clan"}
    <ActiveForm
      bind:role={nomadClan.role}
      bind:tone={nomadClan.tone}
      bind:territory={nomadClan.territory}
      bind:conflict={nomadClan.conflict}
      bind:campaignContext={nomadClan.campaignContext}
      onSurprise={trigger}
    />
  {:else if slug === "dark-fantasy-faction"}
    <ActiveForm
      bind:mode={darkFaction.mode}
      bind:factionType={darkFaction.factionType}
      bind:scope={darkFaction.scope}
      bind:moralPosture={darkFaction.moralPosture}
      bind:campaignContext={darkFaction.campaignContext}
      onSurprise={trigger}
    />
  {:else if slug === "urban-fantasy-faction"}
    <ActiveForm
      bind:mode={urbanFantasyFaction.mode}
      bind:factionType={urbanFantasyFaction.factionType}
      bind:scope={urbanFantasyFaction.scope}
      bind:moralPosture={urbanFantasyFaction.moralPosture}
      bind:campaignContext={urbanFantasyFaction.campaignContext}
      {isBusy}
      onSurprise={trigger}
    />
  {:else if slug === "names" || slug === "fantasy-names"}
    {#key slug}
      <ActiveForm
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
    <ActiveForm
      bind:race={dndNpc.race}
      bind:background={dndNpc.background}
      bind:role={dndNpc.role}
      bind:alignment={dndNpc.alignment}
      bind:campaignContext={dndNpc.campaignContext}
      bind:mode={dndNpc.mode}
      onSurprise={trigger}
      onRaceCustomChange={(isCustom: boolean) =>
        onCustomSelectionChange?.("dndNpc", "race", isCustom)}
      onRoleCustomChange={(isCustom: boolean) =>
        onCustomSelectionChange?.("dndNpc", "role", isCustom)}
    />
  {:else if slug === "pantheon-generator" || slug === "god-generator"}
    <ActiveForm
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
    <ActiveForm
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
    <ActiveForm
      bind:genre={language.genre}
      bind:tone={language.tone}
      bind:role={language.role}
      bind:structure={language.structure}
      bind:campaignContext={language.campaignContext}
      preserveGenreOnSurprise={Boolean(urlHubTheme)}
      onSurprise={trigger}
    />
  {:else if slug === "news-sheet-generator"}
    <ActiveForm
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
    <ActiveForm
      bind:theme={activeTheme}
      bind:purpose={dungeon.purpose}
      bind:currentState={dungeon.currentState}
      bind:scale={dungeon.scale}
      bind:campaignContext={dungeon.campaignContext}
      onSurprise={trigger}
    />
  {:else if slug === "adventure-generator" || slug === "adventure-idea-generator"}
    <ActiveForm
      bind:theme={activeTheme}
      bind:archetype={adventure.archetype}
      bind:scale={adventure.scale}
      bind:tone={adventure.tone}
      bind:prepMode={adventure.prepMode}
      bind:seed={adventure.seed}
      bind:campaignContext={adventure.campaignContext}
      onSurprise={trigger}
    />
  {:else if slug === "plot-twist-generator"}
    <ActiveForm
      bind:theme={activeTheme}
      bind:twistType={plotTwist.twistType}
      bind:impact={plotTwist.impact}
      bind:timing={plotTwist.timing}
      bind:foreshadowing={plotTwist.foreshadowing}
      bind:premise={plotTwist.premise}
      bind:constraints={plotTwist.constraints}
      bind:campaignContext={plotTwist.campaignContext}
      onSurprise={trigger}
    />
  {:else if slug === "bbeg-generator"}
    <ActiveForm
      bind:theme={activeTheme}
      bind:tone={villain.tone}
      bind:threatScale={villain.threatScale}
      bind:archetype={villain.archetype}
      bind:sympathy={villain.sympathy}
      bind:worldRelation={villain.worldRelation}
      bind:campaignContext={villain.campaignContext}
      onSurprise={trigger}
      onArchetypeCustomChange={(isCustom: boolean) =>
        onCustomSelectionChange?.("villain", "archetype", isCustom)}
    />
  {:else if slug === "comic-book-event-generator"}
    <ActiveForm
      bind:eventType={comicBookEvent.eventType}
      bind:scale={comicBookEvent.scale}
      bind:tone={comicBookEvent.tone}
      bind:campaignContext={comicBookEvent.campaignContext}
      onSurprise={trigger}
    />
  {:else if slug === "origin-generator"}
    <ActiveForm
      bind:originType={origin.originType}
      bind:tone={origin.tone}
      bind:campaignContext={origin.campaignContext}
      onSurprise={trigger}
    />
  {:else if slug === "one-shot-adventure-generator"}
    <ActiveForm
      bind:genre={oneShot.genre}
      bind:system={oneShot.system}
      bind:durationHours={oneShot.durationHours}
      bind:partySize={oneShot.partySize}
      bind:partyLevel={oneShot.partyLevel}
      bind:emphasis={oneShot.emphasis}
      bind:structure={oneShot.structure}
      bind:tone={oneShot.tone}
      bind:premise={oneShot.premise}
      bind:boundaries={oneShot.boundaries}
      bind:campaignContext={oneShot.campaignContext}
      onSurprise={trigger}
    />
  {:else if slug === "point-crawl" && pointCrawl}
    <ActiveForm
      bind:genre={activeTheme}
      bind:scale={pointCrawl.scale}
      bind:pointCount={pointCrawl.pointCount}
      bind:density={pointCrawl.density}
      bind:dangerLevel={pointCrawl.dangerLevel}
      bind:secretFrequency={pointCrawl.secretFrequency}
      bind:premise={pointCrawl.premise}
      bind:campaignContext={pointCrawl.campaignContext}
      onSurprise={trigger}
    />
  {:else if slug === "business" && business}
    <ActiveForm
      bind:genre={business.genre}
      bind:businessType={business.businessType}
      bind:scale={business.scale}
      bind:legitimacy={business.legitimacy}
      bind:wealth={business.wealth}
      bind:tone={business.tone}
      bind:location={business.location}
      bind:clientele={business.clientele}
      bind:campaignContext={business.campaignContext}
      bind:playersOwn={business.playersOwn}
      onGenreChange={onBusinessGenreChange}
      onSurprise={trigger}
    />
  {:else if slug === "villain-scheme-generator"}
    <ActiveForm
      bind:powerScale={villainScheme.powerScale}
      bind:tone={villainScheme.tone}
      bind:schemeType={villainScheme.schemeType}
      bind:villainProfile={villainScheme.villainProfile}
      bind:campaignContext={villainScheme.campaignContext}
      onSurprise={trigger}
    />
  {:else if slug === "mystery-investigation"}
    <ActiveForm
      bind:genre={activeTheme}
      bind:tone={mysteryInvestigation.tone}
      bind:mysteryType={mysteryInvestigation.mysteryType}
      bind:scope={mysteryInvestigation.scope}
      bind:complexity={mysteryInvestigation.complexity}
      bind:clueDensity={mysteryInvestigation.clueDensity}
      bind:pressure={mysteryInvestigation.pressure}
      bind:campaignContext={mysteryInvestigation.campaignContext}
      onSurprise={trigger}
    />
  {:else if slug === "world"}
    <ActiveForm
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
    <ActiveForm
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
    <ActiveForm
      bind:mode={constellation.mode}
      bind:theme={activeTheme}
      bind:visualImpression={constellation.visualImpression}
      bind:practicalUse={constellation.practicalUse}
      bind:culturalMeaning={constellation.culturalMeaning}
      bind:campaignContext={constellation.campaignContext}
      onSurprise={trigger}
    />
  {:else if slug === "alien-race"}
    <ActiveForm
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
    <ActiveForm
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
{/if}
