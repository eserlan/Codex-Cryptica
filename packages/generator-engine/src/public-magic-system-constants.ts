import { factionConfig } from "./public-faction-constants";
import type { MagicSystemRigidity } from "./public-magic-system-types";

export const AUTO_OPTION = "Let System Choose (Match Design & Genre)";
export const OPTIONAL_SOFT_LIMITS =
  "Optional / Unquantified (Mystery & Wonder)";

export const magicSystemConfig = {
  genres: factionConfig.themes,
  designApproaches: [
    "Hybrid (Structured Craft, Uncanny Edges)",
    "Hard (Explicit Rules & Limits)",
    "Soft (Mysterious, Atmospheric & Unbounded)",
  ],
  tones: [
    "Grounded & Institutional",
    "Mythic & Wondrous",
    "Uncanny & Perilous",
    "Industrial & Regulated",
    "Folklore & Intimate",
    "Grim & Costly",
  ],
  sources: [
    AUTO_OPTION,
    "Disciplined Technique & Training",
    "Scarce Material Catalyst or Extraction",
    "Bargained Patronage, Oath or Debt",
    "Environmental Resonance & Place",
    "Inherited Aptitude or Awakening",
    "Sanctioned Rite & Institutional Office",
  ],
  capabilityFocuses: [
    AUTO_OPTION,
    "Sensing, Divination & Truth-Testing",
    "Warding, Sealing & Sanctuary",
    "Shaping Matter, Architecture & Craft",
    "Mending, Vitality & Flesh-Work",
    "Movement, Distance & Crossing",
    "Voice, Mind & Binding Oaths",
    "Weather, Growth & Terrain",
  ],
  limitStyles: [
    AUTO_OPTION,
    OPTIONAL_SOFT_LIMITS,
    "Tangible Material Burn & Scarcity",
    "Bodily Toll & Recovery Lag",
    "Environmental Fallout & Area Blight",
    "Social, Legal & Taboo Price",
    "Memory, Attention or Identity Erosion",
    "Hard Domain Prohibitions Only (No Casting Fee)",
  ],
  failureBehaviours: [
    AUTO_OPTION,
    "Quiet Fizzles & Wasted Preparation",
    "Unintended Side-Effects & Collateral Drift",
    "Runaway Backlash & Escalating Ruin",
    "Uncanny Attention & Cosmic Answer",
    "Corruption of Intent or Flawed Result",
  ],
  learningPaths: [
    AUTO_OPTION,
    "Apprenticeship & Guild Certification",
    "Secrecy, Ciphered Texts & Initiation",
    "Personal Ordeal, Loss or Pact Renewal",
    "Empirical Fieldwork & Marginal Experiment",
    "Intuitive Attunement & Seasoned Judgement",
  ],
  worldImpacts: [
    "Institutions, Law & Licensing",
    "Economy, Supply Chains & Labour",
    "Warfare, Borders & Civic Defence",
    "Daily Life, Settlement Design & Custom",
    "Belief, Class Stratification & Forbidden Lore",
  ],
} as const;

export const MAGIC_SYSTEM_DEFAULTS = {
  genre: magicSystemConfig.genres[0],
  designApproach: magicSystemConfig.designApproaches[0],
  tone: magicSystemConfig.tones[0],
  source: magicSystemConfig.sources[0],
  capabilities: magicSystemConfig.capabilityFocuses[0],
  limitsAndCosts: magicSystemConfig.limitStyles[0],
  failureBehaviour: magicSystemConfig.failureBehaviours[0],
  learningProgression: magicSystemConfig.learningPaths[0],
  worldImpact: magicSystemConfig.worldImpacts[0],
} as const;

export type GenreFamily =
  | "fantasy"
  | "gothic"
  | "horror"
  | "cyberpunk"
  | "scifi"
  | "modern"
  | "steampunk"
  | "postapoc"
  | "frontier";

export function classifyMagicGenre(genre: string): GenreFamily {
  const g = genre.toLowerCase();
  if (/cyberpunk|corporate/.test(g)) return "cyberpunk";
  if (/cosmic horror/.test(g)) return "horror";
  if (/vampire|gothic|noir|horror/.test(g)) return "gothic";
  if (/post-apocalyptic/.test(g)) return "postapoc";
  if (/steampunk/.test(g)) return "steampunk";
  if (/western|pirate|frontier/.test(g)) return "frontier";
  if (/sci-fi|space opera|lancer|optimistic/.test(g)) return "scifi";
  if (/modern|superhero|comic/.test(g)) return "modern";
  return "fantasy";
}

export interface TraditionCore {
  id: string;
  rigidity: MagicSystemRigidity;
  namesByFamily: Record<GenreFamily, string[]>;
  visualTell: string;
  mechanismByFamily: Record<GenreFamily, string>;
  preferredSource: string;
  preferredCapability: string;
  preferredLimit: string;
  preferredFailure: string;
  preferredLearning: string;
  institutionTemplates: Record<
    GenreFamily,
    { prefix: string[]; noun: string[]; role: string }
  >;
  resourceTemplates: Record<
    GenreFamily,
    {
      entityType: "item" | "note";
      titles: string[];
      description: string;
      scarcity: string;
      secret: string;
    }
  >;
}

/**
 * Coherent tradition cores where source, limits, failure and institutions
 * interlock around a single distinct magical logic rather than contradictory
 * random table fragments. Names avoid Ash-Weaving, Harbour Cords and Kiln-Glass Sigils.
 */
export const MAGIC_TRADITION_CORES: readonly TraditionCore[] = [
  {
    id: "ledger-calculus",
    rigidity: "hard",
    namesByFamily: {
      fantasy: ["Tally-Cant", "Wax-Reckoning", "Chalk Measure"],
      gothic: ["Probate Bindings", "Mourning Tally", "Ink Covenants"],
      horror: ["Angle Geometry", "Hollow Numeration", "Null Equations"],
      cyberpunk: ["Checksum Weave", "Sub-Ledger Protocol", "Zero-Sum Hashing"],
      scifi: ["Lattice Calibration", "Vector Accounting", "Phase-Ledger"],
      modern: ["Docket Thaumaturgy", "Charter Audits", "Blind Signalling"],
      steampunk: [
        "Brass Logarithms",
        "Escapement Drafting",
        "Calibrated Steam",
      ],
      postapoc: ["Ratio Marking", "Scrap Calculus", "Battery Banking"],
      frontier: ["Claim Surveying", "Dead-Reckon Marks", "Rail-Gauge Lore"],
    },
    visualTell:
      "fine dust or static settling into parallel ruled lines right before an effect snaps shut",
    mechanismByFamily: {
      fantasy:
        "Practitioners scribe symmetrical balances onto prepared horn, slate or brass plates before transferring the weight of one condition onto another.",
      gothic:
        "Practitioners bind obligations into notched wax tablets and witnessed ledgers so every unnatural favour carries a counter-entry.",
      horror:
        "Practitioners align non-Euclidean survey pins that force distant realities to trade small invariants for seconds at a time.",
      cyberpunk:
        "Operators bridge wetware timing crystals with encrypted kinetic tags, trading biological latency for brief reality overrides.",
      scifi:
        "Engineers tune paired phase-capacitors that conserve momentum or thermal load across a strictly measured spatial radius.",
      modern:
        "Specialists draft notarised diagrams whose physical symmetries hold only while two countersigned tokens stay unbroken.",
      steampunk:
        "Artificers lock differential springs and engraved copper gauges into series, discharging exact mechanical work into protective seals.",
      postapoc:
        "Scavengers stamp salvaged punch-plates in paired ratios, siphoning residual charge from buried gridlines into short-lived wards.",
      frontier:
        "Surveyors drive copper pegs in measured triangles so the boundary lines resist crossing until a peg is pulled.",
    },
    preferredSource: "Scarce Material Catalyst or Extraction",
    preferredCapability: "Warding, Sealing & Sanctuary",
    preferredLimit: "Tangible Material Burn & Scarcity",
    preferredFailure: "Quiet Fizzles & Wasted Preparation",
    preferredLearning: "Apprenticeship & Guild Certification",
    institutionTemplates: {
      fantasy: {
        prefix: ["The Chancery", "Board of", "Guild of"],
        noun: ["True Scales", "Sealed Weights", "Assay Marks"],
        role: "Registers licensed practitioners, stamps purity seals on reagents and audits contested bindings.",
      },
      gothic: {
        prefix: ["The Probate", "Society of", "Chamber of"],
        noun: ["Nocturnal Seals", "Vellum Debts", "Closed Audits"],
        role: "Arbitrates inheritance covenants and collects forfeits from households that default on magical contracts.",
      },
      horror: {
        prefix: ["Bureau of", "Threshold", "Commission for"],
        noun: ["Metric Containment", "Quiet Bearings", "Null Surveys"],
        role: "Monitors anomaly baselines in basements and mines while suppressing uncertified geometric journals.",
      },
      cyberpunk: {
        prefix: ["Kestrel", "Veridian", "Sable Line"],
        noun: ["Assurance Group", "Protocol Trust", "Lattice Clearinghouse"],
        role: "Licenses registered catalyst chips and contracts compliance teams to confiscate grey-market rigs.",
      },
      scifi: {
        prefix: ["Habitat", "Orbital", "Sub-Beacon"],
        noun: ["Standards Directorate", "Calibrators Union", "Resonance Board"],
        role: "Allocates catalyst quotas across station bulkheads and certifies dockside ward engineers.",
      },
      modern: {
        prefix: ["Office of", "Municipal", "Independent"],
        noun: ["Boundary Standards", "Compliance Registry", "Surety Bench"],
        role: "Inspects commercial wards disguised as fire suppression codes and disputes unlicensed installations.",
      },
      steampunk: {
        prefix: ["Royal", "Copperworks", "Chartered"],
        noun: ["Gauge Inspectorate", "Assayers Guild", "Pressure Bench"],
        role: "Stamps spring tolerances for licensed engines and fines workshops running overloaded coils.",
      },
      postapoc: {
        prefix: ["The Filter", "Citadel", "Depot"],
        noun: ["Stewards", "Battery Keepers", "Tally Watch"],
        role: "Rations working calibration plates across caravan routes and denies water rights to oath-breakers.",
      },
      frontier: {
        prefix: ["Boundary", "Creek-Claim", "District"],
        noun: ["Assayers", "Marshals Bench", "Pin-Surveyors"],
        role: "Holds land-line ward maps in lockboxes and mediates claim disputes when boundary pegs vanish.",
      },
    },
    resourceTemplates: {
      fantasy: {
        entityType: "item",
        titles: ["Stamped Bismuth Slips", "Calibrated Lodestone Slugs"],
        description:
          "Thin scored metal slips that tarnish matte grey the instant their geometric charge is spent.",
        scarcity:
          "Refined only in bonded smelters where purity marks are recorded against workshop quotas.",
        secret:
          "Twenty percent of the last minting came from debased ore that snaps unpredictably when pushed past three layers.",
      },
      gothic: {
        entityType: "item",
        titles: ["Iron-Gall Seal Sticks", "Bone-Ash Ledger Cakes"],
        description:
          "Brittle resin sticks that release cold blue smoke when melted across a boundary threshold.",
        scarcity:
          "Distributed weekly to licensed chapels and estate stewards through sealed couriers.",
        secret:
          "Old cemetery clay makes a sharper seal than abbey resin, a fact the Probate Chamber punishes with exile.",
      },
      horror: {
        entityType: "item",
        titles: ["Vitreous Plumb Weights", "Etched Lead Prisms"],
        description:
          "Heavy glass-clad weights whose hairline markings shift slightly out of focus under fluorescent light.",
        scarcity:
          "Salvaged from pre-collapse observatory stores and strictly logged after each survey.",
        secret:
          "Repeating the same angle twice in one week warms the prism and pulls subtle notice from across the boundary.",
      },
      cyberpunk: {
        entityType: "item",
        titles: ["Sintered Quartz Cartridges", "Cryo-Doped Timing wafers"],
        description:
          "Thumb-sized ceramic cartridges bearing embossed corporate serial bars that burn white after discharge.",
        scarcity:
          "Controlled through quarterly cleanroom allocations and tracked by harbour customs scanners.",
        secret:
          "Refurbished clinic pacemakers can be flashed into working cartridges for a fraction of guild prices.",
      },
      scifi: {
        entityType: "item",
        titles: ["Beryllium Tune-Rods", "Phase-Locked Crystal Ampoules"],
        description:
          "Thumb-thick alloy rods that hum at an audible pitch until the stored tension drains away.",
        scarcity:
          "Mined only in high-radiation belt pockets and rationed by dockyard directors.",
        secret:
          "Two ampoules in the current station consignment carry hairline resonance fractures that reverse polarity on shock.",
      },
      modern: {
        entityType: "item",
        titles: ["Foil Compliance Seals", "Sintered Ferrite Strips"],
        description:
          "Inconspicuous adhesive metal ribbons indistinguishable from utility tags until heated during activation.",
        scarcity:
          "Supplied through licensed civil contractors and accounted for by batch barcode.",
        secret:
          "Cheap hardware-store grounding tape mimics sixty percent of the effect but degrades without warning.",
      },
      steampunk: {
        entityType: "item",
        titles: ["Phosphor-Bronze Leaf Springs", "Aether-Tempered Manometers"],
        description:
          "Hand-ground clockwork springs engraved with vernier ticks that snap cleanly once fatigued.",
        scarcity:
          "Produced by three master foundry families holding an exclusive municipal patent.",
        secret:
          "Stolen patent dies are circulating in the lower slums, flooding docks with uninspected springs.",
      },
      postapoc: {
        entityType: "item",
        titles: ["Punched Copper Cards", "Salt-Cell Stabilisers"],
        description:
          "Finger-long metal cards perforated in tight patterns that pit with green corrosion as work is spent.",
        scarcity:
          "Extracted from flooded pre-collapse substations and traded by carat weight.",
        secret:
          "One sealed bunker holds thousands of blank cards behind an automated airlock nobody can read safely.",
      },
      frontier: {
        entityType: "item",
        titles: ["Notched Survey Pins", "Quicksilver Transit Vials"],
        description:
          "Heavy iron stakes capped in brass that shiver upright for an hour after a border line is struck.",
        scarcity:
          "Cast at a single mountain foundry whose wagon trains run only in dry season.",
        secret:
          "Railroad crews pulled fifty pins from a forbidden ridge and melted them down for bridge bolts.",
      },
    },
  },
  {
    id: "echoed-thresholds",
    rigidity: "hybrid",
    namesByFamily: {
      fantasy: ["Threshold Craft", "Rime-Singing", "Loom of Quiet Bells"],
      gothic: ["Belfry Calling", "Candle-Drift", "Hearth-Echo Lore"],
      horror: ["Deep Attenuation", "Mist-Listening", "Dead-Air Resonance"],
      cyberpunk: ["Ghost-Packet Hum", "Echo Modulation", "Sub-Band Drift"],
      scifi: ["Subspace Harmonics", "Hull-Whispering", "Drift-Resonance"],
      modern: ["Crosswalk Harmonics", "Transit Echo", "Signal Folie"],
      steampunk: ["Acoustical Dampening", "Foghorn Craft", "Resonator Lore"],
      postapoc: ["Ruin-Chanting", "Siren-Listening", "Dust-Echoes"],
      frontier: ["Canyon Calling", "Lantern Drift", "Creek-Whispering"],
    },
    visualTell:
      "distant sounds flatten into a hollow room-tone while shadows tilt slightly toward the practitioner",
    mechanismByFamily: {
      fantasy:
        "Practitioners hold reliable baseline routines taught by elders, yet pushing further invites older echoes trapped in bridges, wells or crossroads to answer on their own terms.",
      gothic:
        "Routine wards and detections work with clockwork steadiness, but deeper crossings must bargain with echoes lingering in drowned cellars and bell towers.",
      horror:
        "Small daily techniques stay dependable within lit rooms; reaching past thresholds bends acoustics toward nameless depths that remember every voice.",
      cyberpunk:
        "Standard interference patches run predictably on local hardware, while deep carrier modulation taps emergent ghosts inside legacy transit mesh.",
      scifi:
        "Everyday navigation senses follow shipboard tables reliably; deeper phase listening drifts into unmapped void harmonics where charts disagree.",
      modern:
        "Urban practitioners learn predictable sensory tricks around doors and escalators, though late-night rituals bend into unrecorded sub-basements.",
      steampunk:
        "Factory resonance bells damp tremors reliably; overdriving the brass throats awakens standing waves older than the city foundations.",
      postapoc:
        "Camp wardens rely on steady warning chimes at dawn, while scavengers entering deep vaults listen for capricious echoes that barter safe passage.",
      frontier:
        "Simple trail protections follow familiar camp lore, yet deep canyon work wakes spirits tied to forgotten ferry crossings and dry riverbeds.",
    },
    preferredSource: "Environmental Resonance & Place",
    preferredCapability: "Sensing, Divination & Truth-Testing",
    preferredLimit: "Bodily Toll & Recovery Lag",
    preferredFailure: "Unintended Side-Effects & Collateral Drift",
    preferredLearning: "Empirical Fieldwork & Marginal Experiment",
    institutionTemplates: {
      fantasy: {
        prefix: ["Wardens of", "The Belfry", "Collegium of"],
        noun: ["Still Thresholds", "Ferry Bells", "Acoustic Paths"],
        role: "Maintains beacon towers and public crossing chimes while suppressing unverified lore about the deep echoes.",
      },
      gothic: {
        prefix: ["Confraternity of", "The Watchers at", "Hospice of"],
        noun: ["Quiet Doors", "Ash Bells", "Night Passages"],
        role: "Watches cemetery gates and river locks, training licensed wardens in safe baseline techniques.",
      },
      horror: {
        prefix: ["Maritime", "Deep-Sounding", "Observatory"],
        noun: ["Acoustic Guild", "Archive Circle", "Threshold Bench"],
        role: "Catalogues safe frequency tables for coastal stations and quarantines crews returning with auditory bleed.",
      },
      cyberpunk: {
        prefix: ["Subway", "Dead-Carrier", "Grid-Siren"],
        noun: ["Mesh Collective", "Relay Custodians", "Null Switchboard"],
        role: "Maintains underground signal relays for couriers while fending off corporate sweepers.",
      },
      scifi: {
        prefix: ["Void-Beacon", "Bulkhead", "Deep-Array"],
        noun: ["Navigators", "Harmonic Guild", "Relay Syndicate"],
        role: "Calibrates orbital transit buoys and keeps standard charts separate from unverified drift reports.",
      },
      modern: {
        prefix: ["Night-Shift", "Civic Tunnel", "Crossing"],
        noun: ["Custodians", "Resonance Club", "Switchboard"],
        role: "Maps safe city crossings on pocket notebooks while concealing how old stations echo back.",
      },
      steampunk: {
        prefix: ["Harbour", "Guild of", "Municipal"],
        noun: ["Fog-Bell Keepers", "Tidal Acousticians", "Resonance Engineers"],
        role: "Operates harbour guidance bells and sells licensed dampeners to ironworks along the river.",
      },
      postapoc: {
        prefix: ["Tunnel", "Bridge-Camp", "Wind-Chime"],
        noun: ["Listeners", "Bell-Keepers", "Route Watch"],
        role: "Guards safe caravan passes with tuned metal chimes and turns back travellers carrying strange echoes.",
      },
      frontier: {
        prefix: ["Red-Canyon", "River-Ford", "Bell-Post"],
        noun: ["Pilots", "Bridge Watch", "Signal Keepers"],
        role: "Certifies night guides for mountain passes and taxes merchant trains crossing marked valleys.",
      },
    },
    resourceTemplates: {
      fantasy: {
        entityType: "item",
        titles: ["Salt-Spun Tuning Forks", "Lead-Cored Ferry Bells"],
        description:
          "Twin prongs forged from river-cooled iron that shiver silently whenever a threshold has been altered.",
        scarcity:
          "Each bell must cure for an entire season in tidal silt before it holds a clean tone.",
        secret:
          "Old ferry bells cracked along the rim carry past voices that an enemy can eavesdrop on from downstream.",
      },
      gothic: {
        entityType: "item",
        titles: ["Tallows dipped in Rainwater", "Silvered Clapper Pins"],
        description:
          "Slender pins wrapped in waxed cord that catch faint frost before a threshold opens unexpectedly.",
        scarcity:
          "Crafted only by bell-founders permitted to cast metal near old parish graves.",
        secret:
          "A clapper cast from melted court seals silences witness wards completely for three breaths.",
      },
      horror: {
        entityType: "note",
        titles: ["The Tidal Echo Concordance", "Annotated Buoyancy Soundings"],
        description:
          "A dog-eared field ledger indexing safe harmonic intervals against seasonal flood tables.",
        scarcity:
          "Hand-copied between coastal stations after two printed editions vanished with their editors.",
        secret:
          "An omitted appendix lists three sub-bass intervals capable of calling buried sunken locks open.",
      },
      cyberpunk: {
        entityType: "item",
        titles: ["Ceramic Bone-Conduction Pins", "Sub-Band Notch Filters"],
        description:
          "Matte-black ear-studs that isolate synthetic echo bands without showing on civic radio scans.",
        scarcity:
          "Salvaged from decommissioned transit dispatchers and rebuilt in back-alley repair stalls.",
        secret:
          "The third revision firmware logs every carrier echo straight to an unclaimed corporate black-box.",
      },
      scifi: {
        entityType: "item",
        titles: ["Tuned Quartz Stethoscopes", "Bulkhead Echo Transponders"],
        description:
          "Brass-necked hull probes that translate distant stress vibrations into clear directional pulses.",
        scarcity:
          "Supplied only to accredited deep-hull surveyors and long-range pilots.",
        secret:
          "Three probes returned from a derelict relay carry identical phantom signatures no hull material makes.",
      },
      modern: {
        entityType: "note",
        titles: ["The Late-Train Frequency Map", "Service-Stair Field Notes"],
        description:
          "A spiral-bound notebook tracing safe threshold timings beneath old civic interchanges.",
        scarcity:
          "Passed among trusted night dispatchers with strict rules against scanning or photographing pages.",
        secret:
          "Margins written in green ink record a fourth underground platform no city blueprint acknowledges.",
      },
      steampunk: {
        entityType: "item",
        titles: ["Baffled Brass Listening Horns", "Mercury Dampener Phials"],
        description:
          "Engraved acoustic horns hinged to clamp directly over lock-plates and masonry seams.",
        scarcity:
          "Hand-lathed by master instrument makers under dock-commission patents.",
        secret:
          "Several horns sold to railway inspectors were sabotaged to mask hollow smugglers vaults beneath stations.",
      },
      postapoc: {
        entityType: "item",
        titles: ["Riveted Wind-Forks", "Sealed Siren Cones"],
        description:
          "Pitted steel forks lashed with copper wire that hum when buried machinery or anomalies stir ahead.",
        scarcity:
          "Cut from pre-collapse turbine blades using hand files over weeks.",
        secret:
          "The silence of the wind-forks is more dangerous than their hum — something nearby is dampening the zone.",
      },
      frontier: {
        entityType: "item",
        titles: ["Brass Ridge Whistles", "Canyon Echo Stones"],
        description:
          "Hollow river stones plugged with beeswax that whistle faintly across flooded fords.",
        scarcity:
          "Gathered along high upstream gravel bars only after winter ice melts.",
        secret:
          "A whistle blown twice at dusk answers someone walking the opposite ridge, whether friend or ambush.",
      },
    },
  },
  {
    id: "unwritten-covenant",
    rigidity: "soft",
    namesByFamily: {
      fantasy: ["The Unspoken Debt", "Wildwood Grace", "Dusk-Oaths"],
      gothic: ["Thorn-Pacts", "Candle-Mercy", "Sorrow-Keeping"],
      horror: ["Pale Recognition", "Tide-Favor", "Sleepless Grace"],
      cyberpunk: ["Ghost-Patronage", "Zero-Hour Mercy", "Wildcard Debt"],
      scifi: ["Star-Drift Omens", "Void-Kinship", "Quiet Providence"],
      modern: ["Sidewalk Favours", "Crossroads Debt", "Unlogged Mercy"],
      steampunk: ["Fog-Covenants", "Iron-Luck", "Chimney Omens"],
      postapoc: ["Ash-Oaths", "Rain-Calling", "Dust-Sanctuary"],
      frontier: ["Windbreak Oaths", "Hearth-Grace", "Red-Moon Lore"],
    },
    visualTell:
      "candle flames or indicator lamps lean without wind and promises feel suddenly audible in the quiet",
    mechanismByFamily: {
      fantasy:
        "No fixed spellbook exists; wonders arrive as rare answers to sworn hospitality, perilous debts, or crisis moments, leaving witnesses unsure whether fortune, oath or spirit intervened.",
      gothic:
        "No tidy formula governs the work; mercies, blights and uncanny coincidences answer unspoken family debts, broken sanctuary, and terrible sincerity.",
      horror:
        "Practitioners cannot command reliable miracles; instead they notice terrifying signs and negotiate fleeting reprieves whose full price surfaces months later.",
      cyberpunk:
        "Unexplained miracles surface when desperate crews honour forgotten street codes or trigger emergent anomalies across blind transit nodes, defying corporate metrics.",
      scifi:
        "Deep-void crews speak softly of ship-omens and inexplicable reprieves that no telemetry sensor logs, thriving where human endurance meets uncharted space.",
      modern:
        "Wonders slip through ordinary moments like shared shelter in storms or lost letters arriving on time, refusing laboratory measurement or fixed spell lists.",
      steampunk:
        "Guild clocks skip a beat without mechanical fault and storms part around humble charity, leaving natural philosophers unable to write a repeatable law.",
      postapoc:
        "Wanderers trust unspoken hearth-rules and rain omens that sometimes shield settlements from blight, though no elder claims to own or repeat the miracle on demand.",
      frontier:
        "Travellers honour trail hospitality and canyon omens that appear only when mercy or survival hangs in the balance, never for trivial coin.",
    },
    preferredSource: "Bargained Patronage, Oath or Debt",
    preferredCapability: "Warding, Sealing & Sanctuary",
    preferredLimit: "Optional / Unquantified (Mystery & Wonder)",
    preferredFailure: "Uncanny Attention & Cosmic Answer",
    preferredLearning: "Intuitive Attunement & Seasoned Judgement",
    institutionTemplates: {
      fantasy: {
        prefix: ["Keepers of", "The Hearth", "Stewards of"],
        noun: ["Cold Oaths", "Sanctuary Stones", "The Grey Mantle"],
        role: "Records folklore precedents and cautions reckless nobles against testing ancient hospitality laws.",
      },
      gothic: {
        prefix: ["The Chapel of", "Keepers of", "Order of"],
        noun: ["Small Mercies", "Dim Lamps", "Silent Vows"],
        role: "Shelters oath-bound fugitives and arbitrates ancient debts nobody dares put on paper.",
      },
      horror: {
        prefix: ["The Salt-Watch", "Archivists of", "Vigil of"],
        noun: ["Open Water", "Quiet Doors", "The Pale Shore"],
        role: "Maintains oral warnings about forbidden names and helps survivors avoid drawing second notice.",
      },
      cyberpunk: {
        prefix: ["Crosswalk", "Sanctuary", "Safe-Line"],
        noun: ["Switchboard", "Keepers", "Night Shelters"],
        role: "Runs unmarked clinics and honours street oaths that override corporate bounty contracts.",
      },
      scifi: {
        prefix: ["Long-Drift", "Harbour", "Signal"],
        noun: ["Chaplains", "Watchers", "Waystation Ring"],
        role: "Guides deep-space crews through unwritten hospitality codes and logs unexplained survival accounts.",
      },
      modern: {
        prefix: ["All-Hours", "Threshold", "Neighbourhood"],
        noun: ["Sanctuary Trust", "Lamp Keepers", "Almanac"],
        role: "Connects quiet helpers across rail lines and settles unspoken favours without formal rosters.",
      },
      steampunk: {
        prefix: ["Bridge-End", "Lantern", "Old-Ward"],
        noun: ["Almoners", "Stewards", "Watchmen"],
        role: "Interprets factory omens and protects sanctuary tenements from heavy-handed bailiffs.",
      },
      postapoc: {
        prefix: ["Waystation", "Well-Spring", "Rain"],
        noun: ["Elders", "Keepers", "Caravan Mothers"],
        role: "Holds oral memory of safe water oaths and bars truce-breakers from winter shelters.",
      },
      frontier: {
        prefix: ["Circuit", "Trail-End", "Cold-Spring"],
        noun: ["Mediators", "Preachers", "Waykeepers"],
        role: "Witnesses truce oaths at river crossings and warns settlers away from cursed homesteads.",
      },
    },
    resourceTemplates: {
      fantasy: {
        entityType: "note",
        titles: ["The Ballad of Cold Hearth", "Oral Precedents of the Mantle"],
        description:
          "A cycle of fireside ballads remembering when the grace turned away armies and when pride ruined it.",
        scarcity:
          "Taught aloud in winter kitchens; written copies repeatedly smudge or misquote the crucial stanza.",
        secret:
          "The third stanza was altered by an old steward to hide a vow that binds the reigning duke's line.",
      },
      gothic: {
        entityType: "note",
        titles: ["Book of Witnessed Mercies", "The Dim Lamp Custom"],
        description:
          "An unindexed chronicle of vows honoured in storm-struck districts and strange escapes at dawn.",
        scarcity:
          "Kept inside a parish drawer; elders forbid copying entries into court evidence.",
        secret:
          "The latest entry names an unknown benefactor who may be the missing heir thought dead.",
      },
      horror: {
        entityType: "note",
        titles: ["Warnings of the Pale Shore", "Fishermen's Salt Proverbs"],
        description:
          "Oral rules passed from captain to apprentice detailing what must never be asked twice over dark water.",
        scarcity:
          "Remembered silently at sea; sailors refuse to speak them inside stone harbours.",
        secret:
          "Someone etched two outlawed proverbs onto a lighthouse lens, waking old attention in the bay.",
      },
      cyberpunk: {
        entityType: "note",
        titles: ["The Unindexed Street Accord", "Safe-Room Graffiti Code"],
        description:
          "A shared chalk notation beside freight elevators marking doors where old debts still shelter anyone fleeing.",
        scarcity:
          "Erased weekly and redrawn by hand so no drone camera captures a stable pattern.",
        secret:
          "Corporate trackers began chalking fake safe-marks to lure oath-bound runners into ambush.",
      },
      scifi: {
        entityType: "note",
        titles: ["The Waystation Almanac", "Oral Logs of the Long Drift"],
        description:
          "Crew stories passed across shuttle galleys describing inexplicable reprieves and quiet lights in dead lanes.",
        scarcity:
          "Unrecorded on official ship drives; pilots recite passages only after clearing customs.",
        secret:
          "Two independent logs describe the same unscheduled beacon aiding doomed ships — possibly an ancient AI or alien watcher.",
      },
      modern: {
        entityType: "note",
        titles: ["The Crossroads Notebook", "Pocket Rules for Late Storms"],
        description:
          "A handwritten collection of neighbourly precedents that never seem to work if cited for personal profit.",
        scarcity:
          "Lined in pencil inside secondhand books traded across small bookshops.",
        secret:
          "A city magistrate owns an annotated copy and quietly honours sanctuary tokens on rainy nights.",
      },
      steampunk: {
        entityType: "note",
        titles: ["Broadside of Old-Ward Omens", "The Lantern Custom"],
        description:
          "A soot-smudged chapbook listing when foundry fires burn gentle green and warn crews off unsafe shifts.",
        scarcity:
          "Passed among furnace stokers despite company fines against superstitious pamphlets.",
        secret:
          "The chapbook omits one furnace omen that always precedes a subsidence beneath the old canal.",
      },
      postapoc: {
        entityType: "note",
        titles: ["The Well-Spring Parables", "Caravan Hospitality Law"],
        description:
          "Spoken rules that bind shelters together: share water at dusk, keep knives sheathed near cisterns, never turn away children.",
        scarcity:
          "Memorised by caravan speakers; breaking the rule brings quiet ostracism across ten settlements.",
        secret:
          "One caravan leader discovered an old shelter AI still enforcing those rules with automated rain-seals.",
      },
      frontier: {
        entityType: "note",
        titles: [
          "Trailside Stories of the Windbreak",
          "Red-Moon Truce Customs",
        ],
        description:
          "Campfire customs telling how desperate riders found dry shelter in impossible storms when carrying an enemy's wound.",
        scarcity:
          "Taught only when sharing firelight with strangers under open sky.",
        secret:
          "An outlaw band pretends to honour Windbreak truces only to map rival cattle camps.",
      },
    },
  },
  {
    id: "vital-seamcraft",
    rigidity: "hard",
    namesByFamily: {
      fantasy: ["Pulse-Suturing", "Silt-Marrow Lore", "Vein-Grafting"],
      gothic: ["Pulse Alchemy", "Fever-Spinning", "Stitched Vigour"],
      horror: ["Cellular Recall", "Blood-Splicing", "Symbiotic Graft"],
      cyberpunk: ["Bio-Resin Stitching", "Wet-Lattice Graft", "Myelin Routing"],
      scifi: ["Tissue-Weaving", "Regen Synthesis", "Bio-Conduit Engineering"],
      modern: ["Triage Weaving", "Metabolic Shunting", "Somatic Drafting"],
      steampunk: ["Galvanic Mending", "Brass-Vein Tincture", "Surgical Aether"],
      postapoc: ["Marrow-Mending", "Clean-Blood Craft", "Scar-Sealing"],
      frontier: ["Poultice-Binding", "Spine-Mending", "Salve-Drafting"],
    },
    visualTell:
      "the air smells sharply of antiseptic herbs or ozone while frost beads momentarily along skin",
    mechanismByFamily: {
      fantasy:
        "Healers trace anatomical meridian patterns with mineral needles, borrowing warmth or metabolic reserve from practitioner or prepared host tissue.",
      gothic:
        "Physicians draw vital elasticity across silver-tipped pins, trading short-term recovery for deep physical exhaustion.",
      horror:
        "Surgeons coax rapid cellular mending by waking ancient biological memory in human flesh — always limited by strict mass conservation.",
      cyberpunk:
        "Street medics drive catalytic bio-resins into nerve clusters, accelerating repair at steep thermal and caloric cost.",
      scifi:
        "Cryo-surgeons run precise enzymatic fields through damaged limbs, hard-limited by tissue rejection and heat dissipation.",
      modern:
        "Underground trauma specialists trigger targeted clotting and nerve repair by pairing chemical conductors with manual focus.",
      steampunk:
        "Apothecary-surgeons pass measured galvanic pulses through mineral salves, knitting bone without generating missing matter.",
      postapoc:
        "Wasteland medics transfer cellular warmth between willing donors and wounded survivors inside shielded clean-tents.",
      frontier:
        "Sawbones align torn tendons over warmed mineral poultices that demand days of iron-rich broth recovery afterward.",
    },
    preferredSource: "Disciplined Technique & Training",
    preferredCapability: "Mending, Vitality & Flesh-Work",
    preferredLimit: "Bodily Toll & Recovery Lag",
    preferredFailure: "Corruption of Intent or Flawed Result",
    preferredLearning: "Apprenticeship & Guild Certification",
    institutionTemplates: {
      fantasy: {
        prefix: ["The Hospital", "Guild of", "Physick College of"],
        noun: ["Merciful Needles", "Measured Blood", "White Aprons"],
        role: "Certifies travelling chirurgeons, supplies fever houses and blacklists anyone trading stolen life-force.",
      },
      gothic: {
        prefix: ["Saint", "Chamber of", "Clinical Order of"],
        noun: ["Marrow", "Cold Silver", "Quiet Wards"],
        role: "Administers plague triage and hides aristocratic patrons paying for unlawful youth restorations.",
      },
      horror: {
        prefix: ["Sanatorium", "Clinical", "Quarantine"],
        noun: ["Review Board", "Morphology Trust", "Triage Archive"],
        role: "Maintains strict surgical limits to stop regenerative drift from turning patients into non-human colonies.",
      },
      cyberpunk: {
        prefix: ["Red-Cross", "Apex Bio", "Harbour Trauma"],
        noun: ["Syndicate", "Clinics Guild", "Med-Clearinghouse"],
        role: "Contracts accredited trauma teams for corporate towers while underground medics steal their coolant.",
      },
      scifi: {
        prefix: ["Orbital", "Zero-G", "Expeditionary"],
        noun: ["Biomed Directorate", "Suture Guild", "Med-Bay Watch"],
        role: "Rations surgical catalysts across colony ships and audits crew recovery logs before EVA clearances.",
      },
      modern: {
        prefix: ["Night", "Mercy-Line", "Civic Trauma"],
        noun: ["Medical Network", "Clinic Collective", "Oversight Board"],
        role: "Operates off-hours triage suites for masked operatives and monitors burn-out among licensed practitioners.",
      },
      steampunk: {
        prefix: ["Royal", "St Jude's", "Apothecary"],
        noun: ["Infirmary Guild", "Galvanic Surgeons", "Ward Board"],
        role: "Runs boiler-heated charity hospitals and investigates factories concealing galvanic nerve injuries.",
      },
      postapoc: {
        prefix: ["Clean-Water", "Cistern", "Red-Tent"],
        noun: ["Healers", "Medics Union", "Apothecaries"],
        role: "Maintains disease-free quarantine pens and charges steep food tolls for advanced bone reconstruction.",
      },
      frontier: {
        prefix: ["Railhead", "Mining-Camp", "River-Doctor"],
        noun: ["Mutual", "Apothecary", "Circuit"],
        role: "Rides circuits between timber camps, rationing pain-salves and settling injury indemnities.",
      },
    },
    resourceTemplates: {
      fantasy: {
        entityType: "item",
        titles: ["Cold-Drawn Silver Sutures", "Iron-Root Distillate"],
        description:
          "Hair-fine metallic threads that glow pale blue while knitting torn tissue before turning brittle.",
        scarcity:
          "Drawn by guild smiths under strict hygienic oaths; reusable needles dull after three operations.",
        secret:
          "A desperate clinic captain began coating cheap copper pins in banned marsh resin that heals fast but numbs empathy.",
      },
      gothic: {
        entityType: "item",
        titles: ["Amber Blood-Warmers", "Quicksilver Salve Tins"],
        description:
          "Stoppered glass vessels that stay blood-warm even during frost while holding regenerative tinctures.",
        scarcity:
          "Imported along shadowed northern rivers where smugglers guard the spring sources.",
        secret:
          "Old tincture batches carry traces of an infected donor, subtly passing nightmares onto nobles who use them.",
      },
      horror: {
        entityType: "item",
        titles: ["Preserved Morphic Salves", "Barium Triage Markers"],
        description:
          "Lead-sealed jars smelling sharply of brine; smears vanish directly into scarred flesh.",
        scarcity:
          "Supplied sparingly to frontier clinics after three warehouses suffered runaway growth incidents.",
        secret:
          "The active brine comes from a living abyssal organism kept sedated beneath the city's oldest asylum.",
      },
      cyberpunk: {
        entityType: "item",
        titles: ["Chilled Bio-Gel Ampoules", "Cryo-Stasis Coolers"],
        description:
          "Snap-top polymer injectors carrying pale blue suspension that prevents fatal fever during field grafting.",
        scarcity:
          "Price-gouged by pharmaceutical cartels; empty ampoules still carry corporate tracking dust.",
        secret:
          "One street batch cuts synthetic gel with illicit brain-stem extract from missing contract workers.",
      },
      scifi: {
        entityType: "item",
        titles: ["Enzymatic Foam Cartridges", "Thermal Shunt Patches"],
        description:
          "Sterile vacuum-packed injectors that pull excess fever out into crystalline disposable plates.",
        scarcity:
          "Allocated strictly by colony life-support officers after three deep-space medbays exhausted coolant stocks.",
        secret:
          "An automated med-freighter diverted forty percent of the quarter's foam to a quarantined research rock.",
      },
      modern: {
        entityType: "item",
        titles: ["Buffered Coolant Pouches", "Saline Conductive Pads"],
        description:
          "Unmarked foil trauma pads that ice rapidly when torn open to bleed heat from rapid cellular work.",
        scarcity:
          "Diverted from hospital supply depots in small batches to avoid DEA/regulator inventory flags.",
        secret:
          "One supplier substituted industrial solvent pouches into grey-market kits, leaving dangerous scar tissue.",
      },
      steampunk: {
        entityType: "item",
        titles: ["Zinc-Cased Electrolyte Cells", "Tincture of Bog-Myrtle"],
        description:
          "Leather-wrapped wet batteries fitted with ivory handles for controlled surgical discharge.",
        scarcity:
          "Assembled by guild glassblowers using rare imported zinc ore.",
        secret:
          "Overcharged cells secretly record faint muscle spasms that rival spies pay fortunes to decode.",
      },
      postapoc: {
        entityType: "item",
        titles: ["Distilled Marrow Broths", "Copper Triage Bracers"],
        description:
          "Heavy metal cuffs padded in boiled wool that spread heat safely across donor and wounded limbs.",
        scarcity:
          "Passed hand-to-hand across settlement healers; losing a cuff means losing half a camp's surgical safety.",
        secret:
          "One raider gang captured a set of triage cuffs to force prisoners to absorb battlefield trauma for them.",
      },
      frontier: {
        entityType: "item",
        titles: ["Cedar-Tar Salve Crocs", "Hand-Beaten Copper Pins"],
        description:
          "Waxed stoneware jars smelling strongly of smoke and turpentine used in every camp surgery.",
        scarcity:
          "Prepared once a year by backcountry herbalists before autumn passes close.",
        secret:
          "A mining company poisoned an upstream cedar grove, cutting next winter's genuine salve supply in half.",
      },
    },
  },
];
