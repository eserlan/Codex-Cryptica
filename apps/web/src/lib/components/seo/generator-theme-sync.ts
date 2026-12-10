type ThemeState = {
  theme?: string;
  genre?: string;
};

export interface GeneratorThemeSyncContext {
  slug: string;
  activeTheme: string;
  setActiveTheme: (theme: string) => void;
  npc: ThemeState;
  faction: ThemeState;
  factionRoster: ThemeState;
  quest: ThemeState;
  personality: ThemeState;
  rumour: ThemeState;
  puzzle: ThemeState;
  encounter: ThemeState;
  councilVote: ThemeState;
  heist: ThemeState;
  holiday: ThemeState;
  secretSociety: ThemeState;
  socialHub: ThemeState;
  nation: ThemeState;
  pantheon: ThemeState;
  language: ThemeState;
  newsSheet: ThemeState;
  world: ThemeState;
  starSystem: ThemeState;
  constellation: ThemeState;
  alienRace: ThemeState;
  dungeon: ThemeState;
  adventure: ThemeState;
  plotTwist: ThemeState;
  villain: ThemeState;
  minorMagicItem: ThemeState;
  artifact: ThemeState;
  creature: ThemeState;
  tome?: ThemeState;
  business?: ThemeState;
  pointCrawl?: ThemeState;
  oneShot?: ThemeState;
  mysteryInvestigation?: ThemeState;
  magicSystem?: ThemeState;
  mapOneShotGenre?: (genre: string) => string | null;
  themeToQuestGenre: Record<string, string | undefined>;
  mapSocialHubGenre: (genre: string) => string;
  mapWorldGenre: (genre: string) => string;
  mapStarSystemGenre: (genre: string) => string;
  mapAlienRaceGenre: (genre: string) => string;
}

/** Keep the visible theme and the active generator form in sync. */
export function syncGeneratorTheme(ctx: GeneratorThemeSyncContext): void {
  const { slug, activeTheme, setActiveTheme } = ctx;
  if (slug === "quest") {
    ctx.quest.genre = ctx.themeToQuestGenre[activeTheme] ?? "Classic Fantasy";
    return;
  }
  const themeTargets: Record<string, ThemeState | undefined> = {
    npc: ctx.npc,
    faction: ctx.faction,
    "faction-roster": ctx.factionRoster,
    "secret-society": ctx.secretSociety,
    tome: ctx.tome,
  };
  const themeTarget = themeTargets[slug];
  if (themeTarget) {
    themeTarget.theme = activeTheme;
    return;
  }
  const genreTargets: Record<string, ThemeState | undefined> = {
    rumour: ctx.rumour,
    puzzle: ctx.puzzle,
    encounter: ctx.encounter,
    "council-vote": ctx.councilVote,
    heist: ctx.heist,
    holiday: ctx.holiday,
    constellation: ctx.constellation,
    "dungeon-generator": ctx.dungeon,
    "adventure-generator": ctx.adventure,
    "adventure-idea-generator": ctx.adventure,
    "plot-twist-generator": ctx.plotTwist,
    "bbeg-generator": ctx.villain,
    "minor-magic-item": ctx.minorMagicItem,
    "artifact-generator": ctx.artifact,
    creature: ctx.creature,
    personality: ctx.personality,
    business: ctx.business,
    "point-crawl": ctx.pointCrawl,
    "mystery-investigation": ctx.mysteryInvestigation,
    "magic-system": ctx.magicSystem,
  };
  const genreTarget = genreTargets[slug];
  if (genreTarget) {
    genreTarget.genre = activeTheme;
    return;
  }
  const formThemeResolvers: Record<string, () => string | null | undefined> = {
    "social-hub": () => ctx.mapSocialHubGenre(ctx.socialHub.genre ?? ""),
    nation: () => ctx.mapSocialHubGenre(ctx.nation.genre ?? ""),
    "pantheon-generator": () => ctx.pantheon.genre ?? activeTheme,
    "god-generator": () => ctx.pantheon.genre ?? activeTheme,
    "language-generator": () => ctx.language.genre ?? activeTheme,
    "news-sheet-generator": () =>
      ctx.mapSocialHubGenre(ctx.newsSheet.genre ?? ""),
    world: () => ctx.mapWorldGenre(ctx.world.genre ?? ""),
    "star-system": () => ctx.mapStarSystemGenre(ctx.starSystem.genre ?? ""),
    "alien-race": () => ctx.mapAlienRaceGenre(ctx.alienRace.genre ?? ""),
    // Genre drives the skin: the one-shot genre list has no 1:1 theme labels.
    "one-shot-adventure-generator": () =>
      ctx.oneShot ? ctx.mapOneShotGenre?.(ctx.oneShot.genre ?? "") : null,
  };
  const resolved = formThemeResolvers[slug]?.();
  if (resolved) setActiveTheme(resolved);
}
