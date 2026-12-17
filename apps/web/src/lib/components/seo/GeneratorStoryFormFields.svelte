<script lang="ts">
  import OneShotFormFields from "#lib/components/seo/OneShotFormFields.svelte";
  import AdventureFormFields from "#lib/components/seo/AdventureFormFields.svelte";
  import PlotTwistFormFields from "#lib/components/seo/PlotTwistFormFields.svelte";
  import VillainFormFields from "#lib/components/seo/VillainFormFields.svelte";
  import ComicBookEventFormFields from "#lib/components/seo/ComicBookEventFormFields.svelte";
  import OriginFormFields from "#lib/components/seo/OriginFormFields.svelte";
  import VillainSchemeFormFields from "#lib/components/seo/VillainSchemeFormFields.svelte";
  import PointCrawlFormFields from "#lib/components/seo/PointCrawlFormFields.svelte";
  import BusinessFormFields from "./fields/BusinessFormFields.svelte";
  import MysteryInvestigationFormFields from "./MysteryInvestigationFormFields.svelte";
  import type { GeneratorPageFormProps } from "./generator-page-form-props";

  let {
    slug,
    activeTheme = $bindable(),
    trigger,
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
    onBusinessGenreChange,
    onCustomSelectionChange,
  }: Pick<
    GeneratorPageFormProps,
    | "slug"
    | "activeTheme"
    | "trigger"
    | "adventure"
    | "plotTwist"
    | "villain"
    | "comicBookEvent"
    | "origin"
    | "villainScheme"
    | "oneShot"
    | "pointCrawl"
    | "business"
    | "mysteryInvestigation"
    | "onBusinessGenreChange"
    | "onCustomSelectionChange"
  > = $props();
</script>

{#if slug === "adventure-generator" || slug === "adventure-idea-generator"}
  <AdventureFormFields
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
  <PlotTwistFormFields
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
  <VillainFormFields
    bind:theme={activeTheme}
    bind:tone={villain.tone}
    bind:threatScale={villain.threatScale}
    bind:archetype={villain.archetype}
    bind:sympathy={villain.sympathy}
    bind:worldRelation={villain.worldRelation}
    bind:campaignContext={villain.campaignContext}
    onSurprise={trigger}
    onArchetypeCustomChange={(isCustom) =>
      onCustomSelectionChange?.("villain", "archetype", isCustom)}
  />
{:else if slug === "comic-book-event-generator"}
  <ComicBookEventFormFields
    bind:eventType={comicBookEvent.eventType}
    bind:scale={comicBookEvent.scale}
    bind:tone={comicBookEvent.tone}
    bind:campaignContext={comicBookEvent.campaignContext}
    onSurprise={trigger}
  />
{:else if slug === "origin-generator"}
  <OriginFormFields
    bind:originType={origin.originType}
    bind:tone={origin.tone}
    bind:campaignContext={origin.campaignContext}
    onSurprise={trigger}
  />
{:else if slug === "one-shot-adventure-generator"}
  <OneShotFormFields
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
  <PointCrawlFormFields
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
  <BusinessFormFields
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
  <VillainSchemeFormFields
    bind:powerScale={villainScheme.powerScale}
    bind:tone={villainScheme.tone}
    bind:schemeType={villainScheme.schemeType}
    bind:villainProfile={villainScheme.villainProfile}
    bind:campaignContext={villainScheme.campaignContext}
    onSurprise={trigger}
  />
{:else if slug === "mystery-investigation"}
  <MysteryInvestigationFormFields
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
{/if}
