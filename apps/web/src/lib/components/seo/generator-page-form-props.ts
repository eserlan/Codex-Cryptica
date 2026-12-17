type StringState = Record<string, string>;
type MagicSystemFormState = {
  genre: string;
  designApproach: string;
  tone: string;
  source: string;
  capabilities: string;
  limitsAndCosts: string;
  failureBehaviour: string;
  learningProgression: string;
  worldImpact: string;
  campaignContext: string;
};
type BusinessFormState = {
  genre: string;
  businessType: string;
  scale: string;
  legitimacy: string;
  wealth: string;
  tone: string;
  location: string;
  clientele: string;
  campaignContext: string;
  playersOwn: boolean;
};
type PantheonState = StringState & {
  mode: "single" | "pantheon";
  size: "small" | "medium" | "large";
  width: "balanced" | "focused" | "wide";
};
type ModeState = StringState & { mode: "dossier" | "table-card" };
type ConstellationState = StringState & { mode: "single" | "night-sky" };
type HolidayState = {
  genre: string;
  scope: string;
  setSize: string;
  tone: string;
  culture: string;
  climate: string;
  religion: string;
  history: string;
  importantPeople: string;
  importantEvents: string;
  includeControversial: boolean;
};
type MysteryInvestigationState = {
  genre: string;
  tone: string;
  mysteryType: string;
  scope: string;
  complexity: string;
  clueDensity: string;
  pressure: string;
  campaignContext: string;
};

type AdventureFormState = StringState & {
  prepMode?: "full" | "horizon";
};

export interface CuratedSelectionProvenance {
  npc?: Partial<Record<"role" | "ancestry", boolean>>;
  dndNpc?: Partial<Record<"role" | "race", boolean>>;
  villain?: Partial<Record<"archetype", boolean>>;
}

export type CustomSelectionGroup = keyof CuratedSelectionProvenance;

export interface GeneratorPageFormProps {
  slug: string;
  activeTheme: string;
  urlHubTheme?: string;
  trigger: () => void;
  isBusy: boolean;
  npc: ModeState & StringState;
  settlement: StringState;
  magicItem: StringState;
  minorMagicItem: StringState;
  artifact: StringState;
  faction: StringState;
  factionRoster: StringState;
  quest: StringState;
  personality: StringState;
  rumour: StringState;
  encounter: StringState;
  puzzle: StringState;
  councilVote: StringState;
  heist: StringState;
  holiday: HolidayState;
  secretSociety: StringState;
  kingdom: StringState;
  nation: StringState;
  socialHub: StringState;
  tavern: StringState;
  vampireClan: StringState;
  nomadClan: StringState;
  darkFaction: StringState;
  urbanFantasyFaction: StringState;
  names: StringState;
  dndNpc: ModeState & StringState;
  pantheon: PantheonState;
  ship: StringState;
  language: StringState;
  newsSheet: StringState;
  dungeon: StringState;
  adventure: AdventureFormState;
  plotTwist: StringState;
  villain: StringState;
  comicBookEvent: StringState;
  origin: StringState;
  villainScheme: StringState;
  oneShot: StringState;
  pointCrawl?: StringState;
  business?: BusinessFormState;
  mysteryInvestigation: MysteryInvestigationState;
  world: StringState;
  starSystem: StringState;
  constellation: ConstellationState;
  alienRace: StringState;
  creature: StringState;
  tome?: StringState;
  magicSystem?: MagicSystemFormState;
  onPersonalityGenreChange: (genre: string) => void;
  onBusinessGenreChange: (genre: string) => void;
  onMagicSystemGenreChange: (genre: string) => void;
  onRumourGenreChange: (genre: string) => void;
  onPuzzleGenreChange: (genre: string) => void;
  onShipGenreChange: (genre: string) => void;
  onWorldGenreChange: (genre: string) => void;
  onStarSystemGenreChange: (genre: string) => void;
  onAlienRaceGenreChange: (genre: string) => void;
  onCreatureGenreChange: (genre: string) => void;
  onCustomSelectionChange?: (
    group: CustomSelectionGroup,
    field: string,
    isCustom: boolean,
  ) => void;
}
