<script lang="ts">
  import GeneratorCoreFormFields from "./GeneratorCoreFormFields.svelte";
  import GeneratorSocialFormFields from "./GeneratorSocialFormFields.svelte";
  import GeneratorIdentityFormFields from "./GeneratorIdentityFormFields.svelte";
  import GeneratorStoryFormFields from "./GeneratorStoryFormFields.svelte";
  import GeneratorWorldFormFields from "./GeneratorWorldFormFields.svelte";
  import type { GeneratorPageFormProps } from "./generator-page-form-props";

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

  const coreSlugs = new Set([
    "npc",
    "settlement",
    "magic-item",
    "item",
    "minor-magic-item",
    "artifact-generator",
    "magic-system",
    "faction",
    "faction-roster",
    "quest",
    "holiday",
    "tome",
  ]);
  const socialSlugs = new Set([
    "personality",
    "rumour",
    "encounter",
    "puzzle",
    "council-vote",
    "heist",
    "secret-society",
    "kingdom",
    "nation",
    "social-hub",
    "tavern",
    "vampire-clan",
    "nomad-clan",
    "dark-fantasy-faction",
    "urban-fantasy-faction",
  ]);
  const identitySlugs = new Set([
    "names",
    "fantasy-names",
    "dnd-npc",
    "pantheon-generator",
    "god-generator",
    "ship-generator",
    "language-generator",
    "news-sheet-generator",
    "dungeon-generator",
  ]);
  const storySlugs = new Set([
    "adventure-generator",
    "adventure-idea-generator",
    "one-shot-adventure-generator",
    "point-crawl",
    "business",
    "plot-twist-generator",
    "bbeg-generator",
    "comic-book-event-generator",
    "origin-generator",
    "villain-scheme-generator",
    "mystery-investigation",
  ]);
  const worldSlugs = new Set([
    "world",
    "star-system",
    "constellation",
    "alien-race",
    "creature",
  ]);
</script>

{#if coreSlugs.has(slug)}
  <GeneratorCoreFormFields
    {slug}
    bind:activeTheme
    {trigger}
    bind:npc
    bind:settlement
    bind:magicItem
    bind:minorMagicItem
    bind:artifact
    bind:faction
    bind:factionRoster
    bind:quest
    bind:holiday
    bind:tome
    bind:magicSystem
    {onMagicSystemGenreChange}
    {onCustomSelectionChange}
  />
{:else if socialSlugs.has(slug)}
  <GeneratorSocialFormFields
    {slug}
    bind:activeTheme
    {trigger}
    {isBusy}
    bind:personality
    bind:rumour
    bind:encounter
    bind:puzzle
    bind:councilVote
    bind:heist
    bind:secretSociety
    bind:kingdom
    bind:nation
    bind:socialHub
    bind:tavern
    bind:vampireClan
    bind:nomadClan
    bind:darkFaction
    bind:urbanFantasyFaction
    {onPersonalityGenreChange}
    {onRumourGenreChange}
    {onPuzzleGenreChange}
  />
{:else if identitySlugs.has(slug)}
  <GeneratorIdentityFormFields
    {slug}
    bind:activeTheme
    {urlHubTheme}
    {trigger}
    bind:names
    bind:dndNpc
    bind:pantheon
    bind:ship
    bind:language
    bind:newsSheet
    bind:dungeon
    {onShipGenreChange}
    {onCustomSelectionChange}
  />
{:else if storySlugs.has(slug)}
  <GeneratorStoryFormFields
    {slug}
    bind:activeTheme
    {trigger}
    bind:adventure
    bind:plotTwist
    bind:villain
    bind:comicBookEvent
    bind:origin
    bind:villainScheme
    bind:oneShot
    bind:pointCrawl
    bind:business
    bind:mysteryInvestigation
    {onBusinessGenreChange}
    {onCustomSelectionChange}
  />
{:else if worldSlugs.has(slug)}
  <GeneratorWorldFormFields
    {slug}
    bind:activeTheme
    {trigger}
    bind:world
    bind:starSystem
    bind:constellation
    bind:alienRace
    bind:creature
    {onWorldGenreChange}
    {onStarSystemGenreChange}
    {onAlienRaceGenreChange}
    {onCreatureGenreChange}
  />
{/if}
