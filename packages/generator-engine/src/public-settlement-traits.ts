/**
 * Semantic traits for the settlement generator's option pools (#2341).
 *
 * Kept beside `settlementConfig` rather than inside it so the option tables stay
 * plain strings: `SettlementFormFields.svelte` reads them directly, and the
 * smart framework coerces bare strings into options anyway. Annotating here
 * means a genre can gain coherence one entry at a time with no churn in the
 * 1,200-line constants file.
 *
 * Keys are the option value itself. Values that repeat across genres share their
 * traits, which is the intent: a "Trading post" is about trade in the Western
 * and in the Post-Apocalyptic pool alike.
 */

/**
 * The shared trait vocabulary. Deliberately closed: with roughly 300 annotated
 * options a typo would silently disable a rule, so the type catches it instead.
 * The free-text lexicon (#2338) will map descriptions onto these same names.
 */
export const SETTLEMENT_TRAIT_VOCABULARY = [
  // Where it is
  "coastal",
  "riverine",
  "inland",
  "mountain",
  "forest",
  "desert",
  "swamp",
  "plains",
  "tropical",
  "arctic",
  "volcanic",
  "urban",
  "underground",
  "orbital",
  "ruined",
  "wasteland",
  "isolated",
  // What it does
  "trade",
  "maritime",
  "military",
  "religious",
  "mining",
  "industrial",
  "agrarian",
  "academic",
  "research",
  "criminal",
  "refuge",
  "transit",
  "administrative",
  "entertainment",
  "medical",
  // How it feels
  "cosy",
  "grim",
  "mysterious",
  "heroic",
  "decadent",
  "prosperous",
  "declining",
  "frontier",
  "oppressive",
  "lawless",
  "eerie",
  "desperate",
  "sterile",
  "vibrant",
  "bureaucratic",
  "hopeful",
  "defiant",
  // What is going wrong
  "war",
  "siege",
  "crime",
  "disease",
  "supernatural",
  "scarcity",
  "politics",
  "betrayal",
  "environmental",
  "labour",
  "technology",
  // Who is in charge
  "feudal",
  "elected",
  "oligarchic",
  "criminal-rule",
  "autocratic",
  "imperial",
  "tribal",
  "artificial",
  // How big
  "tiny",
  "small",
  "medium",
  "large",
] as const;

export type SettlementTrait = (typeof SETTLEMENT_TRAIT_VOCABULARY)[number];

type TraitMap = Readonly<Record<string, readonly SettlementTrait[]>>;

/** Environments, keyed by the exact option value in `environmentsByGenre`. */
export const ENVIRONMENT_TRAITS: TraitMap = {
  // Fantasy
  "Forest edge": ["forest", "inland"],
  "Coastal harbour": ["coastal", "maritime"],
  "River crossing": ["riverine", "inland", "transit"],
  "Mountain pass": ["mountain", "inland", "transit", "isolated"],
  "Open plains": ["plains", "inland"],
  "Desert oasis": ["desert", "inland", "isolated"],
  "Underground cavern": ["underground", "isolated"],
  Marshland: ["swamp", "inland"],
  // Pirate
  "Sheltered island cove": ["coastal", "isolated", "tropical"],
  "Storm-exposed harbour": ["coastal", "maritime"],
  "Coral atoll": ["coastal", "tropical", "isolated"],
  "Mangrove coast": ["coastal", "swamp", "tropical"],
  "Volcanic island": ["coastal", "volcanic", "isolated"],
  "Reef passage": ["coastal", "maritime", "transit"],
  // Dark Fantasy
  "Blighted forest": ["forest", "inland", "ruined"],
  "Corrupted river valley": ["riverine", "inland", "ruined"],
  "Cursed ruins": ["ruined", "inland", "isolated"],
  "Ash wastes": ["wasteland", "inland", "isolated"],
  "Plague-touched coast": ["coastal", "ruined"],
  "Shadowmere swamp": ["swamp", "inland", "isolated"],
  // Cyberpunk
  "Dense urban sprawl": ["urban"],
  "Corporate arcology district": ["urban", "industrial"],
  "Underground tunnel network": ["underground", "urban"],
  "Rooftop colony": ["urban", "isolated"],
  "Industrial wasteland": ["wasteland", "industrial", "urban"],
  "Flooded lower city": ["urban", "ruined", "coastal"],
  // Sci-Fi
  "Orbital station": ["orbital", "isolated"],
  "Asteroid mining colony": ["orbital", "mining", "isolated"],
  "Terraformed moon surface": ["orbital"],
  "Deep space waystation": ["orbital", "transit", "isolated"],
  "Generation ship district": ["orbital", "isolated"],
  "Subterranean habitat": ["underground", "isolated"],
  // Post-Apocalyptic
  "Ruined city centre": ["urban", "ruined"],
  "Fortified hilltop": ["mountain", "inland", "military"],
  "Underground bunker complex": ["underground", "military", "isolated"],
  "Irradiated zone border": ["wasteland", "isolated"],
  "Salvage fields": ["wasteland", "industrial"],
  "River delta refuge": ["riverine", "coastal", "refuge"],
  // Modern
  "Coastal town": ["coastal"],
  "Rural countryside": ["plains", "inland", "agrarian"],
  "Urban suburb": ["urban"],
  "Mountain community": ["mountain", "inland", "isolated"],
  "Island village": ["coastal", "isolated"],
  "Desert border town": ["desert", "inland", "transit"],
  // Horror
  "Remote valley": ["inland", "isolated"],
  "Misty moorland": ["plains", "inland", "isolated"],
  "Ancient forest": ["forest", "inland", "isolated"],
  "Coastal cliffs": ["coastal", "isolated"],
  "Underground catacombs": ["underground", "ruined"],
  "Decaying city district": ["urban", "declining"],
  // Vampire
  "Neon-lit club district": ["urban", "entertainment", "decadent"],
  "Industrial waterfront": ["coastal", "industrial", "urban"],
  "Underground transit tunnels": ["underground", "transit", "urban"],
  "Historic brownstone quarter": ["urban", "feudal"],
  "After-hours financial district": ["urban", "trade", "prosperous"],
  // Cosmic Horror
  "Fog-bound coastline": ["coastal", "eerie"],
  "Highland observatory plateau": [
    "mountain",
    "inland",
    "research",
    "isolated",
  ],
  "Flooded river valley": ["riverine", "inland"],
  "Windswept island": ["coastal", "isolated"],
  "Forest around an old excavation": ["forest", "inland", "ruined"],
  "Industrial university quarter": ["urban", "academic", "industrial"],
  // Western
  "Desert plains": ["desert", "plains", "inland"],
  "Canyon river crossing": ["riverine", "inland", "transit"],
  "Mountain mining territory": ["mountain", "mining", "inland"],
  "Railroad junction": ["inland", "transit", "industrial"],
  "Frontier grassland": ["plains", "inland", "frontier"],
  "Border river town": ["riverine", "transit"],
  // Steampunk
  "Industrial river city": ["riverine", "urban", "industrial"],
  "Sky platform": ["isolated", "industrial"],
  "Underground rail hub": ["underground", "transit", "industrial"],
  "Coastal smog district": ["coastal", "urban", "industrial"],
  "Mountain factory town": ["mountain", "industrial", "inland"],
  "Imperial canal port": ["riverine", "maritime", "trade", "imperial"],
  // Space Opera Resistance
  "Desert wasteland": ["desert", "wasteland", "isolated"],
  "Ice planet": ["arctic", "isolated"],
  "Jungle moon": ["tropical", "forest", "isolated"],
  "Gas giant orbit": ["orbital", "isolated"],
  "Asteroid belt": ["orbital", "mining", "isolated"],
  "Volcanic world": ["volcanic", "wasteland"],
  // Optimistic Exploration Sci-Fi
  "Class M Planet": ["plains", "agrarian"],
  "Asteroid Belt": ["orbital", "mining", "isolated"],
  "Gas Giant Atmosphere": ["orbital", "isolated"],
  "Binary Star System": ["orbital", "research"],
  "Nebula Edge": ["orbital", "research", "isolated"],

  // Space Western
  "Arid Dust Basin": ["desert", "wasteland", "inland"],
  "Hollowed Asteroid Cavity": ["orbital", "mining", "isolated", "underground"],
  "Canyon Fault Line": ["inland", "isolated", "frontier"],
  "Orbital Scrapyard Cluster": ["orbital", "ruined", "industrial"],
  "Volcanic Moon Caldera": ["volcanic", "isolated", "frontier"],
  "Toxic Salt Flats": ["desert", "wasteland", "isolated"],

  // Superhero / Comic Book
  "Downtown high-rise core": ["urban"],
  "Harbor industrial waterfront": ["coastal", "maritime", "industrial"],
  "Underground transit warren": ["underground", "urban", "transit"],
  "Fringe suburb bordering a containment perimeter": ["urban", "isolated"],
  "Elevated skyway district": ["urban", "transit"],
  "Old quarter built over a collapsed landmark": ["urban", "ruined"],
};

/** Primary functions, keyed by the exact value in `primaryFunctionsByGenre`. */
export const FUNCTION_TRAITS: TraitMap = {
  // Fantasy
  "Trade hub": ["trade", "transit"],
  "Military fortress": ["military"],
  "Religious shrine": ["religious"],
  "Mining settlement": ["mining", "industrial"],
  "Noble seat": ["administrative", "feudal"],
  "Farming community": ["agrarian"],
  "Border checkpoint": ["military", "transit", "administrative"],
  "Pilgrimage town": ["religious", "transit"],
  "Academic city": ["academic", "research"],
  // Pirate
  "Free-trade harbour": ["trade", "maritime"],
  "Pirate haven": ["criminal", "maritime", "lawless"],
  "Ship repair and provisioning": ["maritime", "industrial"],
  "Smuggling exchange": ["criminal", "trade", "maritime"],
  "Naval resupply station": ["military", "maritime"],
  "Fishing and salvage community": ["maritime", "agrarian"],
  // Dark Fantasy
  "Cursed stronghold": ["military", "supernatural"],
  "Plague quarantine zone": ["medical", "disease"],
  "Necromancer's base": ["supernatural", "research"],
  "Warlord garrison": ["military", "autocratic"],
  "Desperate refuge": ["refuge"],
  "Fallen temple settlement": ["religious", "ruined"],
  // Cyberpunk
  "Corporate logistics hub": ["trade", "transit", "industrial"],
  "Black market district": ["criminal", "trade"],
  "Data brokerage centre": ["technology", "trade"],
  "Manufacturing zone": ["industrial"],
  "Entertainment district": ["entertainment"],
  "Gang headquarters": ["criminal"],
  "Refugee enclave": ["refuge"],
  // Sci-Fi
  "Resource extraction colony": ["mining", "industrial"],
  "Research station": ["research", "academic"],
  "Military outpost": ["military"],
  "Trade waystation": ["trade", "transit"],
  "Quarantine zone": ["medical", "disease"],
  "Administrative hub": ["administrative", "bureaucratic"],
  "Prison colony": ["military", "criminal"],
  // Post-Apocalyptic
  "Survivor refuge": ["refuge"],
  "Salvage base": ["industrial", "trade"],
  "Agricultural commune": ["agrarian"],
  "Trading post": ["trade", "transit"],
  "Fortified stronghold": ["military"],
  "Hidden sanctuary": ["refuge", "isolated"],
  "Cult community": ["religious", "supernatural"],
  // Modern
  "Tourist destination": ["entertainment", "trade"],
  "Administrative centre": ["administrative", "bureaucratic"],
  "Industrial town": ["industrial"],
  "Fishing community": ["maritime", "agrarian"],
  "University town": ["academic", "research"],
  // Horror
  "Isolated village": ["isolated", "agrarian"],
  "Hidden blood court": ["supernatural", "criminal"],
  "Cursed bloodline estate": ["supernatural", "feudal", "isolated"],
  // Vampire
  "Elysium neutral hub": ["supernatural", "politics", "entertainment"],
  "Smuggling & vitae market": ["criminal", "trade", "supernatural"],
  "Compromised precinct cover": ["administrative", "crime", "urban"],
  "Gentrified clan stronghold": ["urban", "oligarchic", "supernatural"],
  "Cult commune": ["religious", "supernatural"],
  "Ancient pilgrimage site": ["religious", "ruined"],
  "Research facility": ["research", "academic"],
  "Crumbling estate settlement": ["declining", "feudal"],
  // Cosmic Horror
  "Astronomical observation post": ["research", "academic", "isolated"],
  "Expedition supply town": ["trade", "transit", "research"],
  "University research district": ["academic", "research", "urban"],
  "Quarantine checkpoint": ["medical", "disease", "administrative"],
  "Archive and rare-book centre": ["academic", "research"],
  "Deep-water fishing community": ["maritime", "agrarian"],
  // Western
  "Railroad depot": ["transit", "industrial"],
  "Mining claim town": ["mining", "industrial"],
  "Cattle drive waystation": ["agrarian", "transit"],
  "Border sheriff outpost": ["military", "administrative"],
  "Outlaw hideout": ["criminal", "lawless", "isolated"],
  // Steampunk
  "Factory and works district": ["industrial"],
  "Airship port": ["transit", "trade"],
  "Rail junction hub": ["transit", "industrial"],
  "Inventor's enclave": ["research", "technology"],
  "Imperial administration post": [
    "administrative",
    "imperial",
    "bureaucratic",
  ],
  "Smuggling harbour": ["criminal", "trade", "maritime"],
  // Space Opera Resistance
  "Smuggler haven": ["criminal", "trade", "lawless"],
  "Imperial garrison": ["military", "imperial"],
  "Moisture farm": ["agrarian", "isolated"],
  "Rebel listening post": ["military", "isolated", "defiant"],
  "Scrap yard and salvage": ["industrial", "trade"],
  "Spice mining facility": ["mining", "industrial"],
  "Ancient temple ruins": ["religious", "ruined"],
  // Optimistic Exploration Sci-Fi
  "Scientific Research": ["research", "academic"],
  "Diplomatic Hub": ["administrative", "politics"],
  "Fleet Resupply": ["military", "transit"],
  "Agricultural Breadbasket": ["agrarian"],
  "First Contact Staging Area": ["research", "administrative"],

  // Space Western
  "Ore Smelting Depot": ["mining", "industrial"],
  "Black-Market Trading Hub": ["trade", "criminal"],
  "Sub-Light Refuelling Station": ["transit", "industrial"],
  "Salvage Scrapyard": ["industrial", "trade", "ruined"],
  "Smuggler Way-Station": ["transit", "criminal", "refuge"],
  "Agricultural Hydroponics Dome": ["agrarian", "research"],

  // Superhero / Comic Book
  "Hero headquarters city": ["military", "administrative"],
  "Corporate research capital": ["research", "administrative"],
  "Government oversight seat": ["administrative", "bureaucratic"],
  "Power-tech black market hub": ["criminal", "trade", "technology"],
  "Disaster recovery zone": ["refuge", "administrative"],
  "Media and press capital": ["entertainment"],
  "Containment and parole district": ["administrative", "criminal"],
};

/** Tones, keyed by the exact value in `tonesByGenre`. */
export const TONE_TRAITS: TraitMap = {
  // Fantasy
  "Cosy and welcoming": ["cosy", "hopeful"],
  "Grim and weathered": ["grim"],
  "Mysterious and secretive": ["mysterious"],
  "Heroic and proud": ["heroic"],
  "Decadent and corrupt": ["decadent", "prosperous"],
  "Frontier and rough": ["frontier"],
  // Pirate
  "Salt-worn and defiant": ["defiant", "grim"],
  "Rowdy but watchful": ["vibrant", "lawless"],
  "Storm-dark and superstitious": ["grim", "mysterious"],
  "Prosperous and lawless": ["prosperous", "lawless"],
  "Heroic and free-spirited": ["heroic", "vibrant"],
  // Dark Fantasy
  "Oppressive and doomed": ["oppressive", "grim"],
  "Grimdark and hopeless": ["grim", "desperate"],
  "Eerie and cursed": ["eerie", "supernatural"],
  "Desperate and violent": ["desperate", "lawless"],
  "Cold and ruthless": ["oppressive", "grim"],
  // Cyberpunk
  "Oppressive and surveilled": ["oppressive"],
  "Chaotic and vibrant": ["vibrant", "lawless"],
  "Desperate and hungry": ["desperate", "declining"],
  "Neon-soaked and decadent": ["decadent", "vibrant"],
  "Underground and defiant": ["defiant", "mysterious"],
  // Sci-Fi
  "Sterile and efficient": ["sterile", "bureaucratic"],
  "Isolated and claustrophobic": ["isolated", "grim"],
  "Frontier and optimistic": ["frontier", "hopeful"],
  "Corporate and controlled": ["oppressive", "bureaucratic"],
  "Decaying and neglected": ["declining", "grim"],
  // Post-Apocalyptic
  "Grim and survivalist": ["grim", "desperate"],
  "Hopeful but fragile": ["hopeful"],
  "Paranoid and militarised": ["oppressive", "military"],
  "Desperate and fractured": ["desperate"],
  "Eerily peaceful": ["eerie", "cosy"],
  // Modern
  "Quiet and overlooked": ["cosy", "isolated"],
  "Tense and divided": ["politics"],
  "Prosperous and complacent": ["prosperous"],
  "Declining and nostalgic": ["declining"],
  "Vibrant and contested": ["vibrant", "politics"],
  // Horror
  "Gothic and oppressive": ["oppressive", "eerie"],
  "Eerily quiet": ["eerie", "isolated"],
  "Outwardly normal but deeply wrong": ["eerie", "mysterious"],
  "Desperate and hunted": ["desperate"],
  "Ancient and unknowable": ["mysterious", "supernatural"],
  // Vampire
  "Velvet and predatory": ["decadent", "oppressive", "supernatural"],
  "Paranoid and territorial": ["eerie", "politics", "oppressive"],
  "Noir and decadent": ["decadent", "mysterious", "grim"],
  "Silent and surveillance-watched": ["eerie", "oppressive", "technology"],
  "Tense under fragile truces": ["politics", "desperate"],
  // Cosmic Horror
  "Methodical but uneasy": ["research", "eerie"],
  "Outwardly ordinary, quietly strained": ["eerie", "mysterious"],
  "Fog-muted and watchful": ["eerie", "isolated"],
  "Scholarly and secretive": ["academic", "mysterious"],
  "Remote and underprepared": ["isolated", "desperate"],
  // Western
  "Lawless and dangerous": ["lawless"],
  "Dusty and hardscrabble": ["frontier", "grim"],
  "Tense standoff": ["politics", "grim"],
  "Boom-and-bust optimistic": ["prosperous", "frontier"],
  "Frontier lonely": ["frontier", "isolated"],
  // Steampunk
  "Industrial and ambitious": ["industrial", "prosperous"],
  "Class-divided and smoggy": ["industrial", "politics"],
  "Clockwork and eccentric": ["technology", "vibrant"],
  "Imperial and bureaucratic": ["imperial", "bureaucratic"],
  "Rebellious and inventive": ["defiant", "technology"],
  // Space Opera Resistance
  "Oppressive and militarised": ["oppressive", "military"],
  "Scrappy and defiant": ["defiant", "desperate"],
  "Desolate and lonely": ["isolated", "grim"],
  "Ancient and mystical": ["mysterious", "supernatural"],
  "Lawless and chaotic": ["lawless"],
  // Optimistic Exploration Sci-Fi
  Utopian: ["hopeful", "prosperous"],
  Curious: ["research", "hopeful"],
  Bureaucratic: ["bureaucratic", "administrative"],
  Pioneering: ["frontier", "hopeful"],
  Tense: ["politics"],

  // Space Western
  "Lawless and volatile": ["lawless", "frontier"],
  "Gritty and debt-ridden": ["grim", "desperate", "frontier"],
  "Rowdy and boomtown-busy": ["prosperous", "frontier", "vibrant"],
  "Desolate and resource-strapped": ["desperate", "declining", "isolated"],
  "Tense under corrupt oversight": ["oppressive", "crime", "politics"],

  // Superhero / Comic Book
  "Four-color hopeful": ["heroic", "hopeful"],
  "Street-level gritty": ["grim", "frontier"],
  "Surveilled and distrustful": ["oppressive", "politics"],
  "Media-saturated and image-obsessed": ["vibrant", "decadent"],
  "Recovering and resilient": ["hopeful", "declining"],
};

/** Dominant tensions, keyed by the exact value in `mainTensionsByGenre`. */
export const TENSION_TRAITS: TraitMap = {
  // Fantasy
  "Succession crisis": ["politics"],
  "Religious schism": ["religious", "politics"],
  "Monster threat on the border": ["supernatural", "siege"],
  "Corrupt leadership": ["politics", "crime"],
  "Famine or drought": ["scarcity", "environmental"],
  "Trade route cut off": ["scarcity", "trade"],
  "Ancient curse awakening": ["supernatural"],
  // Pirate
  "Naval blockade tightening": ["siege", "military", "scarcity"],
  "Rival crews contesting the harbour": ["crime", "war"],
  "A mutiny spreading through anchored ships": ["betrayal", "labour"],
  "A cursed wreck washing ashore": ["supernatural", "maritime"],
  "Trade monopoly strangling local families": ["trade", "politics", "scarcity"],
  "Storm season arriving before repairs are finished": ["environmental"],
  // Dark Fantasy
  "Spreading corruption": ["supernatural", "disease"],
  "Warlord conquest": ["war", "siege"],
  "Plague outbreak": ["disease"],
  "Undead rising": ["supernatural"],
  "Dark pact unravelling": ["supernatural", "betrayal"],
  "Chosen champion gone wrong": ["betrayal", "supernatural"],
  // Cyberpunk
  "Labour unrest": ["labour", "politics"],
  "Corporate hostile takeover": ["politics", "trade"],
  "Gang war": ["crime", "war"],
  "Data breach": ["technology", "crime"],
  "AI malfunction": ["technology"],
  "Blackout threat": ["technology", "scarcity"],
  "Underground resistance rising": ["politics", "defiant"],
  // Sci-Fi
  "Life support failure": ["technology", "environmental"],
  "Communication blackout": ["technology", "isolated"],
  "Resource depletion": ["scarcity"],
  Mutiny: ["betrayal", "labour"],
  "First contact situation": ["politics", "research"],
  "Quarantine breach": ["disease", "medical"],
  "Corporate exploitation": ["labour", "politics"],
  // Post-Apocalyptic
  "Raider siege incoming": ["siege", "war"],
  "Resource scarcity": ["scarcity"],
  "Leadership collapse": ["politics"],
  "Contamination spreading": ["environmental", "disease"],
  "Faction civil war": ["war", "politics"],
  "Hidden betrayal": ["betrayal"],
  "Cult infiltration": ["religious", "betrayal"],
  // Modern
  "Political scandal": ["politics"],
  "Economic collapse": ["scarcity", "trade"],
  "Environmental threat": ["environmental"],
  "Crime wave": ["crime"],
  "Cultural conflict": ["politics"],
  "Hidden crime network": ["crime", "betrayal"],
  // Horror
  "Supernatural haunting": ["supernatural"],
  "Vampire feeding ring": ["supernatural", "crime"],
  "Cursed bloodline feud": ["supernatural", "feudal", "betrayal"],
  // Vampire
  "Masquerade breach cover-up": ["betrayal", "crime", "supernatural"],
  "Rival coterie turf war": ["war", "crime", "supernatural"],
  "Mortal hunter surveillance": ["politics", "betrayal"],
  "Elder succession crisis": ["politics", "supernatural", "feudal"],
  "Ancient entity awakening": ["supernatural"],
  "Mass disappearances": ["supernatural", "crime"],
  "Forbidden ritual": ["supernatural", "religious"],
  "Hidden monster in plain sight": ["supernatural", "betrayal"],
  // Cosmic Horror
  "A survey team returned with one member missing from every photograph": [
    "supernatural",
    "research",
  ],
  "The town's tide tables now predict events on land": [
    "supernatural",
    "maritime",
  ],
  "A sealed archive has begun issuing requests for materials": [
    "supernatural",
    "academic",
  ],
  "Residents disagree about whether last week's eclipse happened": [
    "supernatural",
  ],
  "A quarantine order is hiding an anomaly rather than an illness": [
    "medical",
    "betrayal",
  ],
  // Western
  "Range war": ["war", "agrarian"],
  "Railroad company pressure": ["politics", "trade"],
  "Outlaw gang threat": ["crime"],
  "Sheriff corruption": ["crime", "politics"],
  "Water rights dispute": ["scarcity", "environmental"],
  "Mining claim fraud": ["crime", "mining"],
  // Steampunk
  "Labour strike turning violent": ["labour", "industrial"],
  "Imperial annexation": ["imperial", "politics", "war"],
  "Saboteur in the works": ["betrayal", "industrial"],
  "Inventor's experiment gone wrong": ["technology"],
  "Guild power struggle": ["politics", "labour"],
  "Airship piracy": ["crime", "transit"],
  // Space Opera Resistance
  "Imperial crackdown imminent": ["imperial", "oppressive", "siege"],
  "Syndicate gang war": ["crime", "war"],
  "Rebel cell compromised": ["betrayal", "politics"],
  "Ancient weapon discovered": ["technology", "war"],
  "Blockade causing starvation": ["siege", "scarcity"],
  "Bounty hunters searching the streets": ["crime"],
  // Optimistic Exploration Sci-Fi
  "Threat of a border skirmish": ["war", "politics"],
  "A failing planetary life support system": ["technology", "environmental"],
  "A diplomatic breakdown between two alien delegations": ["politics"],
  "A mysterious viral outbreak in the medical bay": ["disease", "medical"],
  "Sabotage of the main warp reactor": ["betrayal", "technology"],

  // Space Western
  "A greedy mining consortium is attempting a hostile takeover of independent claims.":
    ["mining", "politics", "trade"],
  "The local water purification condensers are failing, and the repair parts are locked in customs.":
    ["scarcity", "environmental", "technology"],
  "A bounty hunter syndicate has set up blockades to trap an elusive fugitive.":
    ["crime", "siege"],
  "Wildcat strikers have shut down the main ore conveyor, demanding fair fuel rations.":
    ["labour", "industrial", "mining", "scarcity"],
  "A syndicate enforcer boss is demanding protection money from every docked vessel.":
    ["crime", "oppressive"],

  // Superhero / Comic Book
  "A hero registration vote splitting public opinion": ["politics"],
  "A corporate cover-up of a botched power experiment": [
    "betrayal",
    "technology",
  ],
  "A containment breach nobody will publicly acknowledge": [
    "technology",
    "betrayal",
  ],
  "Vigilante backlash from residents tired of collateral damage": [
    "politics",
    "crime",
  ],
  "A legacy villain's return exploiting an old grudge": ["crime", "betrayal"],
  "A press exposé threatening to unmask a local hero": ["betrayal", "politics"],
  "A turf war between rival power-tech gangs": ["crime", "war"],
};

/** Official authorities, keyed by the exact value in `authorityTypesByGenre`. */
export const AUTHORITY_TRAITS: TraitMap = {
  // Fantasy
  "Feudal lord": ["feudal", "autocratic"],
  "Elected council": ["elected"],
  "Merchant guild": ["oligarchic", "trade"],
  "Military commander": ["military", "autocratic"],
  "High priest / priestess": ["religious", "autocratic"],
  "Arcane council": ["academic", "supernatural"],
  "Tribal elders": ["tribal"],
  // Pirate
  "An elected harbour council": ["elected", "maritime"],
  "A pirate captain under shared articles": ["criminal-rule", "maritime"],
  "A merchant syndicate": ["oligarchic", "trade"],
  "A naval governor": ["military", "maritime", "imperial"],
  "A loose coalition of ship crews": ["elected", "maritime", "lawless"],
  // Dark Fantasy
  Warlord: ["military", "autocratic"],
  "Dark sorcerer": ["supernatural", "autocratic"],
  "Iron council": ["oligarchic", "oppressive"],
  Despot: ["autocratic", "oppressive"],
  "Cult master": ["religious", "autocratic"],
  "Undead overlord": ["supernatural", "autocratic"],
  // Cyberpunk
  "Corporate overseer": ["oligarchic", "bureaucratic"],
  "Gang boss": ["criminal-rule"],
  "AI system": ["artificial", "bureaucratic"],
  "Criminal syndicate": ["criminal-rule", "oligarchic"],
  // Sci-Fi
  "Station director": ["administrative", "autocratic"],
  "Colonial authority": ["administrative", "imperial"],
  "AI administrator": ["artificial", "bureaucratic"],
  "Military command": ["military"],
  "Corporate board": ["oligarchic", "bureaucratic"],
  // Post-Apocalyptic
  "Council of survivors": ["elected"],
  "Cult leader": ["religious", "autocratic"],
  "AI remnant": ["artificial", "ruined"],
  // Modern
  "Elected mayor": ["elected"],
  "Corporate management": ["oligarchic", "bureaucratic"],
  "Military governor": ["military", "autocratic"],
  "Criminal boss": ["criminal-rule"],
  "Traditional chief": ["tribal"],
  "Religious leader": ["religious"],
  // Horror
  "Ancient vampire lord": ["supernatural", "autocratic"],
  "Undead manor lord": ["supernatural", "feudal", "autocratic"],
  // Vampire
  "City Prince and Primogen": ["oligarchic", "supernatural", "politics"],
  "Harpy court consensus": ["politics", "supernatural", "decadent"],
  "Barony council": ["elected", "supernatural", "crime"],
  "Enforcer Sheriff": ["military", "supernatural", "oppressive"],
  "Old family council": ["oligarchic", "feudal"],
  "Hidden entity's puppet": ["supernatural", "betrayal"],
  "Corrupt official": ["bureaucratic", "crime"],
  "Religious authority": ["religious"],
  // Cosmic Horror
  "University field director": ["academic", "research"],
  "Harbour and quarantine board": ["administrative", "maritime", "medical"],
  "Inherited town council": ["oligarchic", "feudal"],
  "Expedition sponsor's representative": ["oligarchic", "research"],
  "Archive custodian with emergency powers": ["academic", "autocratic"],
  // Western
  Sheriff: ["administrative", "military"],
  "Railroad company agent": ["oligarchic", "trade"],
  "Cattle baron": ["oligarchic", "agrarian"],
  "Outlaw boss": ["criminal-rule", "lawless"],
  "Town council": ["elected"],
  "Military fort commander": ["military"],
  // Steampunk
  "Guild master": ["oligarchic", "labour"],
  "Imperial administrator": ["imperial", "bureaucratic"],
  "Factory owner": ["oligarchic", "industrial"],
  "Elected alderman": ["elected"],
  "Inventor-patriarch": ["technology", "autocratic"],
  // Space Opera Resistance
  "Imperial Governor": ["imperial", "oppressive"],
  "Syndicate Boss": ["criminal-rule", "oligarchic"],
  "Rebel General": ["military", "defiant"],
  "Corrupt Prefect": ["imperial", "crime"],
  "Mystic Elder": ["religious", "supernatural"],
  "Frontier Mayor": ["elected", "frontier"],
  // Optimistic Exploration Sci-Fi
  "Station Commander": ["military", "administrative"],
  "Planetary Governor": ["administrative", "elected"],
  "Science Director": ["research", "academic"],
  "Fleet Admiral": ["military"],
  Ambassador: ["administrative", "politics"],

  // Space Western
  "Under-resourced Outpost Marshal": [
    "administrative",
    "frontier",
    "desperate",
  ],
  "Corrupt Station Factor": ["oligarchic", "crime", "trade"],
  "Mining Claim Council": ["elected", "mining", "frontier"],
  "Syndicate Enforcer Boss": ["criminal-rule", "autocratic"],
  "Elected Saloon Proprietor": ["elected", "entertainment", "frontier"],
  "None / Lawless Anarchy": ["lawless", "desperate"],

  // Superhero / Comic Book
  "Elected mayor with a metahuman task force": ["elected", "administrative"],
  "Federal superhuman affairs bureau": ["administrative", "bureaucratic"],
  "Corporate security consortium": ["oligarchic", "bureaucratic"],
  "Independent hero council": ["elected", "military"],
  "Police commissioner under public pressure": ["administrative", "military"],
  "Reform board for paroled villains": ["bureaucratic", "criminal"],
};

/**
 * Hard rules, expressed once against traits rather than repeated per option.
 * Deliberately few: the pools are already genre-scoped, so most contradictions
 * cannot arise, and a rule that fires too often just costs variety.
 */
export const SETTLEMENT_RULES: readonly {
  /** Applies to any option carrying this trait. */
  trait: SettlementTrait;
  /** The option is unavailable unless an earlier axis satisfies this. */
  requiresTraitOf?: readonly SettlementTrait[];
  /** The option is unavailable if an earlier axis carries one of these. */
  excludesTraitOf?: readonly SettlementTrait[];
}[] = [
  // A fishing fleet or a harbour board needs water to sit on.
  { trait: "maritime", requiresTraitOf: ["coastal", "riverine"] },
  // Nothing farms an orbital dock or an irradiated salvage field.
  {
    trait: "agrarian",
    excludesTraitOf: ["orbital", "underground", "wasteland"],
  },
];

/**
 * Soft coherence. An option carrying `favour` is weighted up when an
 * already-resolved axis carries `when`, which keeps settlements internally
 * plausible without ever forcing a single answer.
 */
export const SETTLEMENT_AFFINITIES: readonly {
  when: SettlementTrait;
  favour: SettlementTrait;
  multiplier: number;
}[] = [
  { when: "coastal", favour: "trade", multiplier: 2 },
  { when: "riverine", favour: "trade", multiplier: 1.5 },
  { when: "transit", favour: "trade", multiplier: 2 },
  { when: "isolated", favour: "refuge", multiplier: 2 },
  { when: "ruined", favour: "supernatural", multiplier: 2 },
  { when: "urban", favour: "criminal", multiplier: 1.5 },
  // A place echoes its own setting: derived lists lean on the environment.
  { when: "coastal", favour: "maritime", multiplier: 2 },
  { when: "forest", favour: "forest", multiplier: 2 },
  { when: "mountain", favour: "mountain", multiplier: 2 },
  { when: "underground", favour: "underground", multiplier: 2 },
  { when: "urban", favour: "urban", multiplier: 2 },
  { when: "ruined", favour: "ruined", multiplier: 2 },
  { when: "orbital", favour: "orbital", multiplier: 2 },
  { when: "mining", favour: "industrial", multiplier: 2 },
  // Who ends up in charge follows what the place is for.
  { when: "trade", favour: "oligarchic", multiplier: 2.5 },
  { when: "military", favour: "military", multiplier: 2.5 },
  { when: "religious", favour: "religious", multiplier: 2.5 },
  { when: "criminal", favour: "criminal-rule", multiplier: 2.5 },
  { when: "academic", favour: "academic", multiplier: 2.5 },
  { when: "research", favour: "academic", multiplier: 2 },
  { when: "agrarian", favour: "tribal", multiplier: 1.5 },
  { when: "industrial", favour: "oligarchic", multiplier: 2 },
  // Tone follows circumstance.
  { when: "trade", favour: "prosperous", multiplier: 2 },
  { when: "isolated", favour: "frontier", multiplier: 2 },
  { when: "ruined", favour: "declining", multiplier: 2 },
  { when: "refuge", favour: "desperate", multiplier: 2 },
  { when: "imperial", favour: "oppressive", multiplier: 2 },
  { when: "criminal-rule", favour: "lawless", multiplier: 2 },
  // And the crisis follows the tone and the power structure.
  { when: "military", favour: "siege", multiplier: 2 },
  { when: "industrial", favour: "labour", multiplier: 2 },
  { when: "mining", favour: "labour", multiplier: 2 },
  { when: "criminal-rule", favour: "crime", multiplier: 2 },
  { when: "supernatural", favour: "supernatural", multiplier: 2.5 },
  { when: "medical", favour: "disease", multiplier: 2.5 },
  { when: "scarcity", favour: "scarcity", multiplier: 1.5 },
  { when: "politics", favour: "politics", multiplier: 2 },
  // Scale resolves last, so it can follow what the place turned out to be:
  // a university or an administrative seat implies a crowd, a refuge does not.
  { when: "academic", favour: "large", multiplier: 2.5 },
  { when: "urban", favour: "large", multiplier: 2 },
  { when: "administrative", favour: "large", multiplier: 2 },
  { when: "isolated", favour: "tiny", multiplier: 2 },
  { when: "refuge", favour: "small", multiplier: 2 },
  { when: "mining", favour: "small", multiplier: 1.5 },
];

/**
 * Points of interest, keyed by the exact value in `notableLocationsByGenre`.
 *
 * These are drawn as a list rather than resolved as an axis, so they carry
 * traits only to stay consistent with what the axes already decided: no marina
 * in a mountain pass, and a temple is likelier where the place is religious.
 * An empty list is a legitimate annotation for somewhere that fits anywhere.
 */
export const LOCATION_TRAITS: TraitMap = {
  // Fantasy
  "The Rusty Anchor Tavern": ["entertainment"],
  "Temple of the Sun": ["religious"],
  "Grand Archive": ["academic", "research"],
  "Whispering Woods Gate": ["forest"],
  "Vault of Secrets": ["mysterious"],
  "Alchemist's Greenhouse": ["research"],
  "Market Bazaar": ["trade"],
  "Ruined Watchtower": ["ruined", "military"],
  // Pirate
  "A tide-clock tower with a hidden signal room": ["maritime", "mysterious"],
  "A ropewalk and shipwright's yard": ["maritime", "industrial"],
  "A neutral tavern where crews negotiate shares": ["entertainment", "trade"],
  "A wreck market selling recovered cargo": ["maritime", "trade"],
  "A sea cave used as a prison and safe berth": ["maritime", "criminal"],
  "A lighthouse whose keeper records every passing flag": ["maritime"],
  // Dark Fantasy
  "The Charnel House": ["grim", "medical"],
  "Cursed Temple Ruins": ["religious", "ruined", "supernatural"],
  "Warlord's Palisade": ["military"],
  "The Black Well": ["supernatural", "mysterious"],
  "Plague Hospice": ["medical", "disease"],
  "Forbidden Library": ["academic", "supernatural"],
  // Cyberpunk
  "Neon Noodle Bar": ["entertainment", "urban"],
  "Data Vault": ["technology"],
  "Black Market Alley": ["criminal", "trade"],
  "Corporate Security Office": ["bureaucratic", "military"],
  "Underground Fight Club": ["entertainment", "criminal", "underground"],
  "Hacker Den": ["technology", "criminal"],
  "Medtech Clinic": ["medical"],
  "Abandoned Factory Floor": ["industrial", "ruined"],
  // Sci-Fi
  "Docking Bay Alpha": ["transit"],
  "Research Lab": ["research"],
  "Life Support Centre": ["technology"],
  "Quartermaster's Store": ["trade"],
  "Communications Array": ["technology"],
  // Deliberately not agrarian: hydroponics is how you farm somewhere you cannot.
  "Hydroponics Bay": ["research", "technology"],
  Armoury: ["military"],
  "Observation Deck": ["orbital"],
  // Post-Apocalyptic
  "The Scrap Yard": ["industrial", "trade"],
  "Water Purification Plant": ["technology", "scarcity"],
  "Wall Command Post": ["military"],
  "Underground Cache": ["underground", "refuge"],
  "Old Hospital": ["medical", "ruined"],
  "Radio Tower": ["technology"],
  "Fuel Depot": ["industrial"],
  "Trade Tent": ["trade"],
  // Modern
  "The Local Diner": ["entertainment"],
  "Town Hall": ["administrative"],
  "Police Station": ["administrative", "military"],
  "Community Centre": ["cosy"],
  "Old Church": ["religious"],
  "Industrial Warehouse": ["industrial"],
  Marina: ["maritime"],
  "Local School": ["academic"],
  // Horror
  "The Old Manor House": ["feudal", "eerie"],
  "Abandoned Church": ["religious", "ruined"],
  "Locked Cemetery": ["eerie", "supernatural"],
  "Crooked Inn": ["entertainment"],
  "Forgotten Archive": ["academic", "mysterious"],
  "Hidden Catacombs": ["underground", "supernatural"],
  "Witchwood Gate": ["forest", "supernatural"],
  "Ruined Mill": ["ruined", "industrial"],
  // Vampire
  "The Velvet Elysium Lounge": ["entertainment", "decadent", "supernatural"],
  "Precinct 4 Cold Storage": ["administrative", "medical", "crime"],
  "Underground Transit Annex": ["underground", "transit", "urban"],
  "Old Foundry Haven": ["industrial", "ruined", "supernatural"],
  "The All-Night Blood Clinic": ["medical", "criminal", "supernatural"],
  "Glass Penthouse Suite": ["prosperous", "decadent", "urban"],
  // Cosmic Horror
  "The tidal observatory with its lenses covered at noon": [
    "maritime",
    "research",
  ],
  "A reading room whose catalogue omits one entire floor": [
    "academic",
    "mysterious",
  ],
  "The weather station that no longer records wind": ["research", "eerie"],
  "A boarding house used by every expedition since the first survey": [
    "research",
  ],
  "The sealed pier where unregistered boats arrive at dawn": [
    "maritime",
    "criminal",
  ],
  "A civic hall built over an excavation nobody discusses": [
    "administrative",
    "mysterious",
  ],
  // Western
  "The Saloon": ["entertainment"],
  "Sheriff's Office": ["administrative", "military"],
  "General Store": ["trade"],
  "Livery Stable": ["agrarian", "transit"],
  Bank: ["trade"],
  "The Undertaker's": ["grim"],
  "Railroad Depot": ["transit", "industrial"],
  Church: ["religious"],
  // Steampunk
  "The Gear and Piston Inn": ["entertainment"],
  "Factory Floor": ["industrial"],
  "Airship Mooring": ["transit"],
  "Guild Hall": ["labour", "oligarchic"],
  "Steam Baths": ["entertainment"],
  "Automaton Repair Shop": ["technology", "industrial"],
  "Imperial Tax Office": ["imperial", "bureaucratic"],
  "Underground Press": ["defiant", "underground"],
  // Space Opera Resistance
  "The Cantina": ["entertainment"],
  "Imperial Garrison Headquarters": ["imperial", "military"],
  "Smuggler's Docking Bay": ["criminal", "transit"],
  "Hidden Mystic Shrine": ["religious", "supernatural"],
  "Jawa-style Scrap Market": ["trade", "industrial"],
  "Planetary Shield Generator": ["technology", "military"],
  "Rebel Command Center": ["defiant", "military"],
  "Bounty Hunter Guildhouse": ["criminal"],
  // Optimistic Exploration Sci-Fi
  "The Promenade": ["trade", "entertainment"],
  "Main Engineering": ["technology"],
  "Astrophysics Lab": ["research", "academic"],
  "Diplomatic Quarters": ["administrative", "politics"],
  "The Arboretum": ["research"],
  Shuttlebay: ["transit"],

  // Space Western
  "The Dust-Well Cantina & Exchange": ["entertainment", "trade", "frontier"],
  "Automated Atmospheric Recycler Station": ["industrial", "artificial"],
  "Gantry 4 Drydock & Repair Crane": ["industrial", "transit"],
  "Assay Office & Claim Registry": ["administrative", "mining", "trade"],
  "Pressurised Hydroponics Greenhouse": ["agrarian", "research"],
  "The Boneyard Scrap Heap": ["ruined", "industrial", "trade"],

  // Superhero / Comic Book
  "The Cape and Cowl Diner": ["entertainment"],
  "Skyline Memorial to the Fallen": ["mysterious"],
  "Municipal Superhuman Registry Office": ["administrative"],
  "The Underlight Exchange": ["criminal", "trade"],
  "Containment Perimeter Checkpoint": ["military", "administrative"],
  "The Old Watchtower, Abandoned": ["ruined", "mysterious"],
  "Press Row Broadcast Tower": ["entertainment"],
  "Ward Seven Trauma Center": ["medical"],
};

/** Controlling factions, keyed by the exact value in `factionsByGenre`. */
export const FACTION_TRAITS: TraitMap = {
  // Fantasy
  "The Iron Shield Guard": ["military"],
  "The Shadow Thieves Guild": ["criminal"],
  "The Whispering Monks": ["religious"],
  "The Gilded Merchants": ["trade", "oligarchic"],
  "The Arcane Assembly": ["academic", "supernatural"],
  // Pirate
  "A crew-bound pirate council": ["criminal", "maritime"],
  "A privateer office with disputed letters of marque": [
    "military",
    "maritime",
  ],
  "A merchant family controlling the warehouses": ["trade", "oligarchic"],
  "A dockworkers' mutual-aid society": ["labour", "maritime"],
  "A sea cult guarding an offshore shrine": ["religious", "maritime"],
  "A naval intelligence cell embedded in the port": ["military", "maritime"],
  // Dark Fantasy
  "The Iron Legion": ["military"],
  "The Carrion Cult": ["religious", "supernatural"],
  "The Last Survivors' Council": ["refuge", "elected"],
  "The Dark Patrons": ["supernatural", "oligarchic"],
  "The Resistance Cell": ["defiant"],
  // Cyberpunk
  "The Chrome Wolves": ["criminal"],
  "Axiom Corporation": ["oligarchic", "trade"],
  "The Underground Wire": ["technology", "defiant"],
  "The Street Docs Collective": ["medical"],
  "Data Liberation Front": ["technology", "defiant"],
  // Sci-Fi
  "Colonial Authority": ["administrative", "imperial"],
  "The Freighter's Union": ["labour", "trade"],
  "Systems Research Division": ["research"],
  "The Separatist Cell": ["defiant", "politics"],
  "Station Security Corps": ["military"],
  // Post-Apocalyptic
  "The Ironclad Raiders": ["criminal", "military"],
  "The Water Keepers": ["scarcity"],
  "The Old World Faithful": ["religious"],
  "The Scavenger Collective": ["trade", "industrial"],
  "The Wall Guard": ["military"],
  // Modern
  "The Town Council": ["administrative", "elected"],
  "Local Crime Family": ["criminal"],
  "Environmental Activists": ["environmental", "defiant"],
  "The Business Association": ["trade", "oligarchic"],
  "Underground Resistance": ["defiant"],
  // Horror
  "The Old Bloodline": ["feudal", "supernatural"],
  "The Hollow Cult": ["religious", "supernatural"],
  "The Watchmen": ["military"],
  "The Whispering Circle": ["mysterious", "supernatural"],
  "The Fallen Church": ["religious", "ruined"],
  // Vampire
  "The Primogen Council": ["oligarchic", "supernatural", "politics"],
  "The Velvet Court": ["decadent", "supernatural"],
  "The Alleyway Pack": ["criminal", "lawless", "supernatural"],
  "The Mortal Watchers": ["military", "mysterious"],
  "The Thin-Blood Collective": ["defiant", "supernatural", "urban"],
  // Cosmic Horror
  "The Miskatonic field office": ["academic", "research"],
  "The harbour quarantine committee": ["maritime", "medical"],
  "A discreet antiquarian society": ["academic", "mysterious"],
  "The families who financed the first expedition": ["oligarchic", "research"],
  "The volunteer coast-watch service": ["maritime"],
  // Western
  "The Railroad Company": ["trade", "industrial"],
  "The Cattle Baron's Men": ["agrarian", "oligarchic"],
  "The Outlaw Gang": ["criminal"],
  "The Townsfolk's Posse": ["elected"],
  "The Native Nation": ["tribal"],
  // Steampunk
  "The Gearworkers' Union": ["labour", "industrial"],
  "The Imperial Oversight Bureau": ["imperial", "bureaucratic"],
  "The Inventor's Guild": ["technology", "research"],
  "The Smoke Brotherhood": ["criminal"],
  "The Underground Press": ["defiant"],
  // Space Opera Resistance
  "The Imperial Legion": ["imperial", "military"],
  "The Rebel Alliance Cell": ["defiant", "military"],
  "The Crimson Syndicate": ["criminal"],
  "The Mystic Order Vanguard": ["religious", "supernatural"],
  "The Bounty Hunter Guild": ["criminal"],
  // Optimistic Exploration Sci-Fi
  "Starfleet equivalent": ["military", "research"],
  "Romulan equivalent": ["politics", "military"],
  "Klingon equivalent": ["military"],
  "Maquis equivalent": ["defiant"],
  "Section 31 equivalent": ["mysterious", "military"],
  "Orion Syndicate equivalent": ["criminal"],

  // Space Western
  "Independent Belters' League": ["mining", "elected", "frontier"],
  "Rust-Star Smuggling Ring": ["criminal", "transit"],
  "Consortium Security Enforcers": ["military", "oligarchic", "oppressive"],
  "The Scrappers' Mutual Union": ["industrial", "trade", "elected"],
  "Frontier Marshals' Posse": ["military", "frontier", "administrative"],

  // Superhero / Comic Book
  "The Skyline Vanguard": ["military"],
  "The Underlight Syndicate": ["criminal", "trade"],
  "Halcyon Dynamics": ["oligarchic", "research"],
  "The Registry Office": ["administrative"],
  "The Parole Watch": ["bureaucratic", "criminal"],
};
