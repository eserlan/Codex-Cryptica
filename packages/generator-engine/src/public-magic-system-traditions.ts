import type { TraditionCore } from "./public-magic-system-constants";

export const EXTRA_MAGIC_TRADITION_CORES: readonly TraditionCore[] = [
  {
    id: "weather-and-crossing",
    rigidity: "hybrid",
    namesByFamily: {
      fantasy: ["Gale-Chartering", "Barometer Lore", "Tide-Slinging"],
      gothic: ["Fog-Weaving", "Moorland Crossings", "Storm-Knotting"],
      horror: ["Barometric Drift", "Squall-Listening", "Abyssal Swell"],
      cyberpunk: [
        "Micro-Climate Routing",
        "Slipstream Hacking",
        "Static Surfing",
      ],
      scifi: ["Eddy Navigation", "Solar-Wind Rigging", "Drift-Skimming"],
      modern: ["Detour Intuition", "Grid-Current Lore", "Storm Routing"],
      steampunk: ["Barometric Rigging", "Isobaric Sails", "Boiler-Drafting"],
      postapoc: ["Dust-Runner Lore", "Windbreak Craft", "Beacon Crossing"],
      frontier: ["Crosswind Riding", "Flash-Flood Lore", "Trail-Cutting"],
    },
    visualTell:
      "damp salt air stirs around doorways and compass needles or anemometers lag three seconds behind movement",
    mechanismByFamily: {
      fantasy:
        "Practitioners anchor short, dependable wind-slips and shelter charms onto brass sextants or waxed coats, yet deep storm-steering depends on unsettled currents that refuse rigid obedience.",
      gothic:
        "Routine lanterns hold rain off a funeral coach with dependable precision, while cross-fen shortcuts pass along forgotten boundary ditches whose toll no almanac prints twice the same.",
      horror:
        "Navigators use steady barometer tables for harbour clearance, but deeper crossings slide through thin salt mists where stars sit at unfamiliar angles.",
      cyberpunk:
        "Couriers run reliable pressure-routing patches along maglev corridors, though deep slipstream cuts pull ghost echoes from decommissioned sub-station relays.",
      scifi:
        "Pilots follow calibrated beacon formulas through normal orbital drift; riding unmapped eddies requires gut timing and risks emerging days off schedule.",
      modern:
        "Field messengers rely on modest green-light timing and rain deflection during ordinary hours, while midnight shortcuts slip through service alleys missing from city maps.",
      steampunk:
        "Aeronauts trim brass pressure vanes along predictable wind-tables, yet storm-front sails answer erratic high-altitude currents no gauge has quantified.",
      postapoc:
        "Convoy guides follow clear dust-front bearings across marked ruins; crossing deep ash-flats requires bargains with shifting thermal eddies.",
      frontier:
        "Stage drivers trust familiar canyon windbreaks by day, yet night crossings along flooded washes ask a steadier truce than almanacs teach.",
    },
    preferredSource: "Environmental Resonance & Place",
    preferredCapability: "Movement, Distance & Crossing",
    preferredLimit: "Environmental Fallout & Area Blight",
    preferredFailure: "Unintended Side-Effects & Collateral Drift",
    preferredLearning: "Empirical Fieldwork & Marginal Experiment",
    institutionTemplates: {
      fantasy: {
        prefix: ["Brotherhood of", "Harbour", "The Mariners'"],
        noun: ["Clear Bearings", "Storm Pilots", "The High Quay"],
        role: "Licenses harbour pilots, maintains storm beacons and confiscates contraband weather-vanes from unlicensed captains.",
      },
      gothic: {
        prefix: ["The Ferrymen's", "Old-Moor", "Watchers of"],
        noun: ["Safe Roads", "Turnpike Lanterns", "Sunken Ways"],
        role: "Guards flooded toll roads and decides which noble carriages cross during seasonal fogs.",
      },
      horror: {
        prefix: ["Hydrographic", "Station", "North-Channel"],
        noun: ["Beacon Office", "Fog Bench", "Pilots Trust"],
        role: "Issues safe crossing notices to coastal towns while scrubbing anomalous sea-log entries before publication.",
      },
      cyberpunk: {
        prefix: ["Slipstream", "Kuro-Freight", "Orbital-Gate"],
        noun: ["Transit Guild", "Route Brokers", "Freight Dispatch"],
        role: "Controls rush-hour lane clearances and employs interceptors against rogue courier crews.",
      },
      scifi: {
        prefix: ["Beacon", "Sub-Orbital", "Transit"],
        noun: ["Pilots Guild", "Navigators Assembly", "Harbour Authority"],
        role: "Sells certified slip-route updates and revokes docking charters from vessels carrying off-chart ballast.",
      },
      modern: {
        prefix: ["Transit", "Clearance", "Night-Runners"],
        noun: ["Stewards", "Courier Syndicate", "Alley Bench"],
        role: "Maintains off-book courier shortcuts and arbitrates turf disputes around interstate junctions.",
      },
      steampunk: {
        prefix: ["Royal", "Cloud-Dock", "Isobaric"],
        noun: ["Aeronautic League", "Weatherers Union", "Tower Keepers"],
        role: "Taxes mooring masts and settles freight disputes when private airships divert municipal rainstorms.",
      },
      postapoc: {
        prefix: ["Convoy", "Canyon-Gate", "Ash-Sea"],
        noun: ["Pathfinders", "Flagmen", "Pass Keepers"],
        role: "Marks safe caravan tracks after dust storms and charges grain levies at reinforced ridge shelters.",
      },
      frontier: {
        prefix: ["Stage-Line", "Creek-Crossing", "Territory"],
        noun: ["Pathfinders", "Ferry Guild", "Signal Riders"],
        role: "Escorts mail coaches through canyon storms and disputes water-hole access with cattle barons.",
      },
    },
    resourceTemplates: {
      fantasy: {
        entityType: "item",
        titles: ["Glass-Cased Barometer Pins", "Lead-Line Storm Plumbs"],
        description:
          "Pocket-sized brass rings holding trembling sea-mercury that freezes straight toward open passes.",
        scarcity:
          "Issued one per licensed pilot after passing cold-water practical examinations.",
        secret:
          "An unlicensed glassblower on the outer jetty learned how to fill cheaper pins using rainwater struck by lightning.",
      },
      gothic: {
        entityType: "item",
        titles: ["Turnpike Wax Lanterns", "Bitumen Seal Horns"],
        description:
          "Heavy hooded lamps burning sluggish blue around safe crossings and guttering green near unmapped paths.",
        scarcity:
          "Supplied only to tollhouse wardens through the estate commissioners.",
        secret:
          "Certain inns quietly trim wicks with grave-tallow to hide fugitives along unlisted shortcuts.",
      },
      horror: {
        entityType: "note",
        titles: ["The Barometric Anomaly Log", "Channel Drift Soundings"],
        description:
          "Oilcloth charts listing safe tide hours alongside scratched-out warnings around black reefs.",
        scarcity:
          "Kept locked in lighthouse cupolas; harbour masters fine captains caught copying pages privately.",
        secret:
          "Every missing ship from the past winter drifted past the exact reef erased from the public chart.",
      },
      cyberpunk: {
        entityType: "item",
        titles: ["Gyro-Keyed Route Chips", "Dead-Lane Transponders"],
        description:
          "Magnetic passcards etched with shifting micro-baffles that fool freight barriers for six seconds.",
        scarcity:
          "Compiled weekly by independent courier dispatchers before corporate patrols rotate lane frequencies.",
        secret:
          "One dispatcher secretly feeds stolen transponder keys to a corporate security chief in exchange for family immunity.",
      },
      scifi: {
        entityType: "item",
        titles: ["Cryo-Trimmed Gyro Rings", "Amber Jump Weights"],
        description:
          "Palm-sized flywheel rings that vibrate warmly whenever an orbital current aligns with safe mass limits.",
        scarcity:
          "Machined exclusively at high-orbit foundries using reclaimed pre-collapse bearings.",
        secret:
          "A syndicate smuggler discovered broken rings can still force blind jumps into unmapped dead pockets.",
      },
      modern: {
        entityType: "note",
        titles: ["The Unlisted Transfer Directory", "Storm-Drain Pocket Atlas"],
        description:
          "A grease-spotted transit folder marking maintenance doors that stay open only during heavy rain.",
        scarcity:
          "Hand-updated by senior night messengers; photocopied pages go stale within days.",
        secret:
          "A transit engineer realised city drainage upgrades will seal the oldest crossing permanently next month.",
      },
      steampunk: {
        entityType: "item",
        titles: ["Aneroid Copper Sextants", "Liquefied Gale Ampoules"],
        description:
          "Pocket dials set with quivering brass needles that register pressure pockets invisible to eye or spyglass.",
        scarcity:
          "Assembled only inside the Aeronautic League clock-lofts on seven-year waiting lists.",
        secret:
          "Guild elders secretly divert city windfalls toward wealthy dockyards, parching farms upstream.",
      },
      postapoc: {
        entityType: "item",
        titles: ["Ribboned Copper Weathervanes", "Sealed Compass Flasks"],
        description:
          "Hand-welded vane staves hung with coloured tin strips that ring sharply before lethal dust fronts break.",
        scarcity:
          "Built from intact instrument panels prized across frontier trading posts.",
        secret:
          "One settlement hoards extra vanes inside a cellar while charging desperate travellers water for shelter warnings.",
      },
      frontier: {
        entityType: "item",
        titles: ["Braided Bridle Flags", "Copper Spur-Compasses"],
        description:
          "Oiled cloth pennants sewn with copper beads that lie flat against saddle leather before flash floods crest.",
        scarcity:
          "Tanned and beaded only at winter solstice camps along the upper canyon.",
        secret:
          "Railsmen burned two canyon groves to keep horse riders dependent on guarded railway bridges.",
      },
    },
  },
  {
    id: "binding-oathwork",
    rigidity: "hard",
    namesByFamily: {
      fantasy: ["Seal-Witness Craft", "Bell-Swearing", "Chartered Bindings"],
      gothic: ["Votive Debt-Lore", "Witnessed Vows", "Silver-Tongue Law"],
      horror: ["Mnemonic Covenants", "Verdict Seals", "Silent Attestation"],
      cyberpunk: [
        "Smart-Contract Bio-Locks",
        "Verity Hashing",
        "Memory Escrows",
      ],
      scifi: ["Accord Resonance", "Treaty Matrices", "Telemetry Oaths"],
      modern: ["Attestation Lore", "Signed-Witness Craft", "Blind Pledges"],
      steampunk: [
        "Notarised Resonance",
        "Brass-Seal Covenants",
        "Chartered Pacts",
      ],
      postapoc: ["Water-Oath Law", "Iron-Tally Vows", "Council Bindings"],
      frontier: ["Hand-Shake Seals", "Ranch-Law Marks", "Stage-Oath Lore"],
    },
    visualTell:
      "brass or glass nearby emits a single clear ring while witnesses feel a cold weight across the wrists",
    mechanismByFamily: {
      fantasy:
        "Practitioners strike twin wax or iron seals across spoken terms; the binding stays exact, literal and indifferent to unstated spirit, rewarding precise drafting.",
      gothic:
        "Jurists bind sworn promises to physical collateral held by neutral keepers so wilful breach immediately triggers the agreed penalty.",
      horror:
        "Specially conditioned witnesses bind testimony into lead capsules, enforcing literal phrasing while leaving every unmentioned loophole open.",
      cyberpunk:
        "Corporate arbiters pair sub-dermal neural hashes with cryptographic escrow keys that lock muscle compliance strictly to signed clauses.",
      scifi:
        "Diplomatic envoys anchor ceasefire treaties onto paired quantum resonators that detect intentional deceit within literal clause definitions.",
      modern:
        "Arbiters draft tight verbal commitments over inked bearer-notes whose power holds only on explicitly named dates and parties.",
      steampunk:
        "Patent-lawyers punch punched-brass covenant ribbons fed into witness bells that chime sharply when spoken clauses are broken.",
      postapoc:
        "Caravan judges seal grain debts into stamped tin washers; breaking sworn passage voids shelter protection across allied stations.",
      frontier:
        "Circuit judges press cattle-iron oath marks onto oak staves so rustlers lose shelter rights the instant terms break.",
    },
    preferredSource: "Sanctioned Rite & Institutional Office",
    preferredCapability: "Voice, Mind & Binding Oaths",
    preferredLimit: "Hard Domain Prohibitions Only (No Casting Fee)",
    preferredFailure: "Corruption of Intent or Flawed Result",
    preferredLearning: "Apprenticeship & Guild Certification",
    institutionTemplates: {
      fantasy: {
        prefix: ["The Chancery", "Bench of", "College of"],
        noun: ["Notaries", "True Witness", "Sealed Treaties"],
        role: "Holds duplicate oath-seals in fireproof vaults and adjudicates literal breaches before city magistrates.",
      },
      gothic: {
        prefix: ["Court of", "Keepers of", "Sacred"],
        noun: ["Dark Pledges", "Witness Bells", "Debt Chambers"],
        role: "Registers aristocratic marriage compacts and auctions defaulted estates under armed escort.",
      },
      horror: {
        prefix: ["Archive of", "Covenant", "Neutral"],
        noun: ["Silent Notaries", "Closed Testimony", "Lead Vaults"],
        role: "Locks dangerous testimony inside shielded chambers so witnesses cannot accidentally invoke what they swore.",
      },
      cyberpunk: {
        prefix: ["VellumNet", "Escrow", "Concord"],
        noun: ["Compliance Trust", "Oath Clearance", "Arbitrage Desk"],
        role: "Enforces corporate NDAs and extracts forfeited biometric collateral from defectors.",
      },
      scifi: {
        prefix: ["Treaty", "Accord", "Neutral"],
        noun: ["Arbiters Directorate", "Diplomatic Vault", "Witness Bench"],
        role: "Holds interstellar trade compacts and verifies treaty compliance across frontier ports.",
      },
      modern: {
        prefix: ["Independent", "Chancery", "Clear-Word"],
        noun: ["Arbitration Guild", "Witness Registry", "Escrow Bench"],
        role: "Brokers high-stakes truces between rival syndicates using enforceable physical tokens.",
      },
      steampunk: {
        prefix: ["Chartered", "Royal", "Guildhall"],
        noun: ["Pact Notaries", "Brass Clerks", "Patent Arbiters"],
        role: "Attests trade monopolies and strikes down counterfeit covenant ribbons in guild courts.",
      },
      postapoc: {
        prefix: ["Truce-Bell", "Barter", "Cistern"],
        noun: ["Judges", "Tally Clerks", "Watch Council"],
        role: "Safeguards winter truces between rival towns and records stolen-water indictments.",
      },
      frontier: {
        prefix: ["County", "Border", "River-Bench"],
        noun: ["Notaries", "Oath Keepers", "Assize Clerks"],
        role: "Certifies deed transfers and mining claims at seasonal circuit courts.",
      },
    },
    resourceTemplates: {
      fantasy: {
        entityType: "item",
        titles: ["Split-Iron Notary Rings", "Counter-Stamped Vellum Ribbons"],
        description:
          "Twin interlocking iron seals broken cleanly at contract signing; each side carries half until terms close.",
        scarcity:
          "Struck exclusively at the Chancery Mint with numbered die-marks logged in public rolls.",
        secret:
          "Someone stole blank Chancery dies from last autumn's foundry shipment and is issuing void contracts.",
      },
      gothic: {
        entityType: "item",
        titles: ["Leaded Bell-Seals", "Crimson Probate Ink"],
        description:
          "Heavy glass bottles of mineral ink that refuses to fade so long as both covenant signatories live.",
        scarcity: "Distilled yearly behind locked monastery grates.",
        secret:
          "When one signatory fakes death through alchemical stasis, the ink turns amber instead of black.",
      },
      horror: {
        entityType: "item",
        titles: ["Sheathed Lead Witness Capsules", "Blank Ivory Tallies"],
        description:
          "Cylindrical lead sleeves housing inscribed bone strips that hum faintly when opened near perjury.",
        scarcity:
          "Maintained inside subterranean vaults after older archives shattered during a mass trial.",
        secret:
          "Three capsules contain vows sworn to an entity pretending to be an ordinary port magistrate.",
      },
      cyberpunk: {
        entityType: "item",
        titles: ["Paired Escrow Keyfobs", "Zero-Knowledge Ink Strips"],
        description:
          "Tamper-evident biometric tokens that flash crimson the moment a signed clause is violated.",
        scarcity:
          "Issued per contract at exorbitant underwriting fees by Concord Compliance Trust.",
        secret:
          "A grey-hat tinkerer found an emergency override pin allowing wealthy executives to break vows silently.",
      },
      scifi: {
        entityType: "item",
        titles: ["Entangled Resonance Chips", "Treaty Slate Foils"],
        description:
          "Matched crystalline plates carried by each delegation; stress fractures appear across both if either breaks truce.",
        scarcity:
          "Manufactured only aboard neutral diplomatic stations under multi-faction inspection.",
        secret:
          "A border commander replaced his delegation's foil with a dead inert copy prior to peace talks.",
      },
      modern: {
        entityType: "item",
        titles: ["Numbered Bearer Seals", "Counter-Notched Keys"],
        description:
          "Small blackened brass keys split down the blade so neither party unlocks the escrow terms alone.",
        scarcity:
          "Hand-cut by neutral locksmiths loyal to the Arbitration Guild.",
        secret:
          "One senior notary secretly copies every split key before sealing contracts for a rival crime family.",
      },
      steampunk: {
        entityType: "item",
        titles: ["Perforated Brass Ribbons", "Witness-Bell Counterweights"],
        description:
          "Precision-punched strips fed through courtroom bells; altered grammar jams the gearwork visibly.",
        scarcity:
          "Punched solely on guild-chartered presses inspected monthly for wear.",
        secret:
          "Two factory barons slipped extra clauses into the machine punch, binding apprentices for lifetime debt.",
      },
      postapoc: {
        entityType: "item",
        titles: ["Stamped Tin Oath Washers", "Branded Cedar Tallies"],
        description:
          "Two-part metal discs clipped together on leather cords whenever caravans seal seasonal truce.",
        scarcity:
          "Minted from salvage plate by Tally Clerks who guard the heavy hand-presses.",
        secret:
          "Forged washers lacking the inner hairline burr have surfaced along the northern salt trail.",
      },
      frontier: {
        entityType: "item",
        titles: ["Split-Oak Deed Sticks", "Assize Iron Stamps"],
        description:
          "Notched hardwood staves split lengthwise so grain lines prove both copies match.",
        scarcity:
          "Cut from single ironwood trunks preserved near county courthouses.",
        secret:
          "A cattle syndicate bought the court clerk to burn original matching halves of homestead deeds.",
      },
    },
  },
  {
    id: "veil-and-omen",
    rigidity: "soft",
    namesByFamily: {
      fantasy: ["Silver-Moth Dreaming", "Salt-Sight", "Hollow Calling"],
      gothic: ["Lantern Divining", "Mourning Sight", "Ashes on Water"],
      horror: ["Deep Tide Signs", "Blind Listening", "Pale Horizon Lore"],
      cyberpunk: ["Signal Omens", "Static Divination", "Null-Drift Sight"],
      scifi: ["Ghost-Star Portents", "Drift Visions", "Void-Mirrors"],
      modern: ["Night-Glass Omens", "Rain-Seeing", "Static Whispers"],
      steampunk: ["Smoke-Glassing", "Aether-Mirrors", "Pendulum Lore"],
      postapoc: ["Ruin-Seeing", "Ash-Portents", "Sky-Omens"],
      frontier: ["Smoke-Reading", "Dry-Well Sight", "Star-Shadows"],
    },
    visualTell:
      "still liquids briefly double their reflections while distant voices sound half a sentence ahead",
    mechanismByFamily: {
      fantasy:
        "No scholar agrees where the visions originate; quiet moments beside still water, hearth smoke or crossroads reveal truths nobody can force on schedule.",
      gothic:
        "Omens drift unbidden through cracked mirrors, candle soot and half-remembered dreams, illuminating dangers without offering tidy instructions.",
      horror:
        "Sensitivity grows subtly through dread and exposure, revealing impossible connections in static or reflections while keeping real limits unsettlingly obscure.",
      cyberpunk:
        "Strange patterns emerge across dead-channel snow and cracked screens, offering uncanny warnings that corporate analytics dismiss as statistical noise.",
      scifi:
        "Watchers along deep-space sensors experience inexplicable precognitions and ship-board omens that evade repeatable physics or command tests.",
      modern:
        "Faint portents surface in rainy windshields, transit delays and misprinted headlines, resisting scientific capture or mercenary exploitation.",
      steampunk:
        "Unclear visions coalesce inside cooling boiler-glass and soot clouds, resisting every attempt by chartered colleges to reduce them to tables.",
      postapoc:
        "Elders read wind shifts, ruined dials and strange animal behaviour for coming peril, never able to prove whether insight comes from craft or ruin ghosts.",
      frontier:
        "Scouts catch sudden stillness before ambushes and dreams of dry wells turning sour, trusting the signs without claiming command over them.",
    },
    preferredSource: "Inherited Aptitude or Awakening",
    preferredCapability: "Sensing, Divination & Truth-Testing",
    preferredLimit: "Optional / Unquantified (Mystery & Wonder)",
    preferredFailure: "Uncanny Attention & Cosmic Answer",
    preferredLearning: "Personal Ordeal, Loss or Pact Renewal",
    institutionTemplates: {
      fantasy: {
        prefix: ["The Quiet", "Sisters of", "Watchers of"],
        noun: ["Still Water", "Dusk Portents", "The Grey Reed"],
        role: "Collects folk portents in quiet archives and counsels villagers against mistaking an omen for a command.",
      },
      gothic: {
        prefix: ["The Vesper", "Society of", "Keepers of"],
        noun: ["Cracked Mirrors", "Night Signs", "Bell-Smoke"],
        role: "Records haunting warnings for parish elders while keeping sensationalists away from mourners.",
      },
      horror: {
        prefix: ["Marginal", "Black-Glass", "Midnight"],
        noun: ["Observation Circle", "Tide Archivists", "Quiet Witness"],
        role: "Cross-checks nightmare accounts across ports and quietly quarantines sites where reflections linger.",
      },
      cyberpunk: {
        prefix: ["Dead-Channel", "Static", "Ghost-Frame"],
        noun: ["Collective", "Lookouts", "Midnight Operators"],
        role: "Swaps anomaly clips across encrypted local boards and warns crews off doomed corporate runs.",
      },
      scifi: {
        prefix: ["Null-Watch", "Rim", "Horizon"],
        noun: ["Readers", "Deep-Signal Circle", "Drift Keepers"],
        role: "Logs unexplained navigation warnings from outer beacons while official fleets ignore them.",
      },
      modern: {
        prefix: ["Late-Hour", "Rain-Glass", "Threshold"],
        noun: ["Watchers", "Readers Circle", "Observatory"],
        role: "Keeps a handwritten ledger of improbable coincidences around urban landmarks.",
      },
      steampunk: {
        prefix: ["Coal-Fog", "Observatory", "Old-Clock"],
        noun: ["Diviners", "Lamp-Watchers", "Soothsayers"],
        role: "Tracks city-wide atmospheric signs outside the Academy's approved scientific journals.",
      },
      postapoc: {
        prefix: ["Ashen", "Ridge-Fire", "Sky-Watch"],
        noun: ["Seers", "Listeners", "Elders Circle"],
        role: "Calls winter truce meetings when shared omens warn of bunker leaks or migrating dangers.",
      },
      frontier: {
        prefix: ["Rimrock", "Creek-Bend", "Long-Trail"],
        noun: ["Watchers", "Sign-Keepers", "Night Scouts"],
        role: "Shares silent trail warnings around campfires before rival cattle companies notice trouble.",
      },
    },
    resourceTemplates: {
      fantasy: {
        entityType: "note",
        titles: ["The Grey-Reed Almanac", "Parish Book of Doubled Shadows"],
        description:
          "A worn stitch-bound book recording hundreds of witnessed portents without ever claiming an iron rule.",
        scarcity:
          "Kept in a cottage hearth-niche; anyone trying to dictate its prophecies aloud misreads the ink.",
        secret:
          "Seven recent entries match events in the royal household before the royal messenger even rode out.",
      },
      gothic: {
        entityType: "item",
        titles: ["Silvered Pocket Speculums", "Soot-Frosted Looking Shards"],
        description:
          "Small convex glass discs tarnished at the rim that sometimes hold a scene for three breaths after candlelight dies.",
        scarcity:
          "Salvaged from ruined chapels; fresh silvering never reproduces the quirk.",
        secret:
          "One shard kept in the magistrate's chamber always shows an empty dockyard three nights ahead.",
      },
      horror: {
        entityType: "note",
        titles: ["Black-Glass Margin Sheets", "Tide-Warning Scrapbooks"],
        description:
          "Water-stained pages pasted with newspaper clippings and scribbled wave heights before ships vanished.",
        scarcity:
          "Hidden beneath floorboards after coastal police confiscated earlier collections.",
        secret:
          "Comparing three coastal scrapbooks reveals all the disappearances form one expanding ring offshore.",
      },
      cyberpunk: {
        entityType: "note",
        titles: ["The Ghost-Frame Feed Log", "Offline Noise Archive"],
        description:
          "An air-gapped flash ledger storing still-frames lifted from dead cameras moments before sector failures.",
        scarcity:
          "Passed only on physical memory sticks between trusted street watchers.",
        secret:
          "A corporate black-site AI began seeding deliberate false omens into the street feed to smoke out leaks.",
      },
      scifi: {
        entityType: "note",
        titles: ["Outer-Beacon Dream Ledger", "Unlogged Telemetry Transcripts"],
        description:
          "Hand-transcribed bridge logs recording identical dreams reported by isolated relay crews.",
        scarcity:
          "Kept in paper notebooks because official ship recorders flag the transcripts as corruption.",
        secret:
          "Three outer colonies evacuated peacefully right before solar flares struck, thanks solely to these notebooks.",
      },
      modern: {
        entityType: "note",
        titles: ["Index of Missed Trains", "The Rain-Glass Notebook"],
        description:
          "A pocket field book tracking coincidences that stopped disasters along one stretch of old railway.",
        scarcity:
          "Carried by a single elderly station agent who loans pages only to people in real trouble.",
        secret:
          "The demolition schedule marks that exact overpass for Friday midnight, and every omen now points there.",
      },
      steampunk: {
        entityType: "item",
        titles: ["Smoked Boiler Lenses", "Weighted Pendulum Plumbs"],
        description:
          "Hand-held soot-darkened eyepieces that sometimes reveal faint heat trails where cold murder occurred.",
        scarcity:
          "Ground only from slag glass cooled after great foundry fires.",
        secret:
          "An underworld assassin buys flawed lenses to test whether witnesses lingered near their safehouses.",
      },
      postapoc: {
        entityType: "note",
        titles: ["The Ridge-Fire Tally", "Caravan Omen Markers"],
        description:
          "Charcoal sketches of migratory birds, cracked glass and rusted chimes indicating safe seasonal routes.",
        scarcity: "Painted on cured leather scrolls carried by elderly scouts.",
        secret:
          "Every caravan that followed the new eastern mark never returned — someone altered the guide scroll.",
      },
      frontier: {
        entityType: "note",
        titles: ["Long-Trail Sign Almanac", "Painted Horn Strips"],
        description:
          "Incised horn strips hung near campfires reminding riders which birds, clouds or wells foretell ambush.",
        scarcity: "Carved slowly over winters by veteran trail scouts.",
        secret:
          "An outlaw boss hired a turncoat scout to teach misleading signs to incoming sheriff posses.",
      },
    },
  },
];
