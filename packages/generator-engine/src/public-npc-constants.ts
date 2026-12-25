import { PORTRAIT_EXPRESSION_CUES } from "@codex/adventure-artwork-engine/cues";
import { BANNED_NAMES, NAME_BAN_PROMPT } from "./naming-policy";
import { defaultRng, type Rng } from "./random-utils";
export { BANNED_NAMES, NAME_BAN_PROMPT };

// ---------------------------------------------------------------------------
// Theme-keyed content data (ported from seo npc.ts)
// ---------------------------------------------------------------------------

export const HUMAN_ONLY_NPC_THEMES: ReadonlySet<string> = new Set([
  "Modern Conspiracy",
  "Western / Frontier",
  "Pirate",
  "Cosmic Horror",
]);

export function isHumanOnlyNpcTheme(theme?: string): boolean {
  return !!theme && HUMAN_ONLY_NPC_THEMES.has(theme);
}

const BODY_POSES = [
  "leaning on",
  "sitting on",
  "perched on",
  "standing behind",
  "standing beside",
  "crouching by",
  "bent over",
  "blocking",
  "turning from",
] as const;

const HAND_POSES = [
  "gripping",
  "cradling",
  "pinching",
  "offering",
  "hiding",
  "resting on",
  "balancing",
  "holding up",
  "wrapped around",
] as const;

/** Three different entries of the list, in random order. */
function drawThree(poses: readonly string[], random: Rng): string {
  const pool = [...poses];
  return Array.from(
    { length: 3 },
    () => pool.splice(Math.floor(random() * pool.length), 1)[0],
  ).join(", ");
}

/**
 * How the character carries themselves (#6365). The studio draws the named
 * expression and poses. Players see the portrait, so it must not give a
 * secret away.
 *
 * Each character is generated on its own, so the model cannot tell that it
 * gave the last one the same pose. The poses to choose from are therefore
 * drawn here (#6371).
 */
function npcBearingRule(random: Rng): string {
  return `3 cues for how the character comes across to a stranger, from their manner and moral stance, not the usual face of their job or ancestry. First exactly one expression that shows their alignment or moral stance (a cruel or ruthless character does not look welcoming, a kind one does not look hostile), from this list: ${PORTRAIT_EXPRESSION_CUES.join(", ")}. Then two poses a still picture can show, at most four words each, never a repeated movement such as tapping or counting. The first is their body and one thing in their own scene, using whichever of these suits the expression best: ${drawThree(BODY_POSES, random)}. The second is their hands and one belonging of theirs, using whichever of these suits their temper best: ${drawThree(HAND_POSES, random)}. Always name the thing. The exception is a character whose public text says others find them kind or harmless: show that face and never hint at a GM secret`;
}

/** Shared NPC `visualCues` prompt instruction covering categorized portrait cues. */
export function buildNpcVisualCuesInstruction(
  isHumanOnly: boolean,
  random: Rng = defaultRng,
): string {
  const ancestryClause = isHumanOnly ? "" : "ancestry (if non-human) and ";
  return `{ "primary": ["1–2 word lowercase kebab-case cues for ${ancestryClause}a single core role/occupation matching their main archetype (e.g. nomad, scholar, ranger, corporate-agent; no synonym role stacking; keep multi-word roles/ancestries hyphenated, do not split them into separate single words)"], "demographics": ["presentation and apparent age (e.g. female, male, androgynous, young, adult, aged)"], "features": ["static observable physical traits and attire/props reflecting the active role and physical appearance, not past background trade props (e.g. scarred, oil-stained, hooded, bearded, glasses; a fighter with an artisan background emits martial/fighter attire and traits rather than leather-apron unless the active role itself is blacksmith; for clerics, priests, paladins, and cultists include their deity's domain/portfolio e.g. sun-domain, death-domain, life-domain, nature-domain, tyranny-domain, war-domain, tempest-domain, trickery-domain plus visible vestments/iconography e.g. sunburst-medallion, bone-censer, iron-crown, leaf-stole; for wizards, mages, sorcerers, and warlocks include their arcane school/tradition e.g. necromancy, evocation, divination, illusion, abjuration, conjuration, transmutation, enchantment plus visible focus/props e.g. bone-tome, ember-staff, astral-astrolabe, warded-robes; no gestures or postures)"], "setting": ["environment cues reflecting the active role or current scene when relevant, not past background workspaces (e.g. culvert, alley, tavern, market; do not emit forge for an artisan-background fighter unless the active role itself is blacksmith)"], "mood": ["${npcBearingRule(random)}"], "time": ["canonical single-token time, lighting, or weather cues when relevant (e.g. night, noon, candlelit, lanternlit, rain, overcast; no schedule phrases) — emit as many short lowercase kebab-case cues (1–2 words each, mood poses up to four) as needed in each relevant category, hyphenate multi-word cues, must agree with the content, no names"] }`;
}

export const npcConfig = {
  races: [
    "Human",
    "Elf",
    "Dwarf",
    "Halfling",
    "Orc",
    "Half-Orc",
    "Half-Elf",
    "Gnome",
    "Tiefling",
    "Dragonborn",
    "Aasimar",
    "Goliath",
  ],
  backgrounds: [
    "Acolyte",
    "Artisan",
    "Charlatan",
    "Criminal",
    "Entertainer",
    "Farmer",
    "Guide",
    "Hermit",
    "Sage",
    "Sailor",
    "Scribe",
    "Soldier",
    "Wayfarer",
  ],
  roles: [
    "Mage",
    "Warrior",
    "Rogue",
    "Priest",
    "Merchant",
    "Scholar",
    "Blacksmith",
    "Guard",
    "Noble",
    "Innkeeper",
  ],
  alignments: [
    "Lawful Good",
    "Neutral Good",
    "Chaotic Good",
    "Lawful Neutral",
    "True Neutral",
    "Chaotic Neutral",
    "Lawful Evil",
    "Neutral Evil",
    "Chaotic Evil",
  ],
  modes: ["dossier", "table-card"],
  traits: [
    "Always whispers when speaking to build dramatic tension.",
    "Carries a pocket watch that runs backward but claims it is correct.",
    "Extremely superstitious about black cats and wooden doors.",
    "Has a collection of rare, dried flowers in their cloak pockets.",
    "Never looks anyone directly in the eye, shifting their gaze constantly.",
    "Speaks in rhyming riddles when they become nervous or excited.",
    "Has a nervous twitch in their left hand when speaking about magic.",
    "Obsessed with cleanliness, frequently wiping down their gear.",
  ],
  secretsByTheme: {
    "Classic Fantasy": [
      "Is a secret spy for a rival merchant guild operating in the shadows.",
      "Possesses a cursed map that shows their exact death location, which is nearby.",
      "Accidentally poisoned their previous master and fled the crime scene.",
      "Is actually a shapechanger in hiding from an ancient wizard.",
      "Stole a sacred relic from the local temple and keeps it in their boot.",
      "Is deeply in debt to a dangerous local crime lord who wants them dead.",
      "Knows the secret passcode to the royal vault under the capital.",
    ],
    Pirate: [
      "Has hidden the true location of a wreck from the crew that rescued them.",
      "Carries a pardon that names them as the informant who betrayed their former captain.",
      "Recognises a cursed mark on the ship's chart and is pretending not to.",
      "Was press-ganged into service and is quietly planning a rescue for the remaining captives.",
      "Stole a navigation instrument from a naval observatory and knows who will kill to recover it.",
      "Has been paying a port official to erase the names of people fleeing an abusive captain.",
    ],
    "Cyberpunk / Corporate": [
      "Has a black-market neural implant that records every conversation they have.",
      "Is running a double identity: one registered citizen, one ghost in the Net.",
      "Sold corporate blueprints to a rival megacorp and is waiting to be found out.",
      "Their real body is in cryo storage; this one is a remotely piloted sleeve.",
      "Is paying off a fixer to delete their past arrest record before it resurfaces.",
      "Has been feeding sanitised intel to a street journalist trying to expose their employer.",
    ],
    "Gothic Horror": [
      "Holds forged deeds implicating the estate's founding line in a century-old blood pact.",
      "Is a blood-bound steward who despises their master's lineage but cannot defy the oath.",
      "Knows the vault beneath the parish church holds a sealed elder rather than saintly bones.",
      "Secretly supplies the poorhouse with silver tincture and garlic bought from apothecaries.",
      "Witnessed the midnight carriage arrival the magistrate swore never entered the valley.",
      "Has been burning pages from the parish register to hide their own true birth date.",
    ],
    "Vampire / Urban Noir": [
      "Was Embraced two decades ago and pays a hacker monthly to keep mortal credit files alive.",
      "Holds unedited club CCTV showing a rival clan elder breaking the Masquerade.",
      "Is a blood-bound ghoul fixer who leaks their domitor's schedule to a street hunter.",
      "Secretly funds a midnight clinic out of a blood-trafficking shell company's ledger.",
      "Knows which abandoned subway spur hides a slumbering Methuselah.",
      "Has been lacing VIP blood bags at Elysium with traceable sedatives.",
    ],
    "Sci-Fi / Space Opera": [
      "Carries a data-core that holds the coordinates of a derelict dreadnought full of rare alloys.",
      "Is a deserter from a dissolved fleet who assumed a dead crewmate's identity.",
      "Has been skimming fuel rations and selling them to a black-market hauler.",
      "Secretly communicates with an AI collective officially declared extinct after the Purge.",
      "Possesses classified gene-therapy that could cure a colony plague, but has a buyer lined up.",
      "Is a deep-cover operative whose own handler has gone dark for six months.",
    ],
    "Modern Conspiracy": [
      "Photographed a government official at a meeting that never officially took place.",
      "Has a second phone with texts that contradict a high-profile alibi.",
      "Was a witness to a staged accident and was paid to stay quiet, just once.",
      "Runs a seemingly normal business that fronts for a document-forging operation.",
      "Is on three different intelligence watchlists under three different names.",
      "Knows the identity of a mole inside the task force investigating them.",
    ],
    "Post-Apocalyptic": [
      "Hoards a working water-purifier they claim broke six months ago.",
      "Was a guard at a pre-collapse detention facility and recognises some survivors.",
      "Trades in pre-war medicine while publicly claiming their cache ran out.",
      "Secretly communicates with a distant settlement their own community thinks is hostile.",
      "Knows where a fuel depot is buried and is waiting for the right moment to claim it.",
      "Murdered a caravan leader for their map and tells everyone they found it in a ruin.",
    ],
    "Western / Frontier": [
      "Rides under a false name after skipping out on a hanging two territories east.",
      "Buried stolen railroad payroll in the desert and hasn't been able to retrieve it.",
      "Is feeding land-office survey reports to a cattle baron ahead of official filing.",
      "Witnessed a US Marshal commit murder and hasn't decided what to do about it.",
      "Has a letter of pardon, forged, but so far no one has checked closely.",
      "Was the getaway rider in a bank job and is now living off a preacher's charity.",
    ],
    Steampunk: [
      "Has a functioning automaton heart stolen from the Imperial Science Directorate.",
      "Is selling guild-licensed patents to unlicensed workshops across the Ironhaven border.",
      "Their airship runs on a fuel compound the Alchemists' Union declared illegal last year.",
      "Maintains a secret press in the engine room and distributes seditious broadsheets.",
      "Was the anonymous informant who exposed the Clavenwick Boiler Disaster, and also caused it.",
      "Keeps a clockwork duplicate of themselves wound and ready to take the blame if needed.",
    ],
    Lancer: [
      "Their mech's kill-record has been scrubbed, and they know what was removed and why.",
      "Is an unlicensed omninet node operator running pirate frequencies inside Union space.",
      "Accepted a contract from a Harrison Armory shell company they cannot legally acknowledge.",
      "Their pilot licence is valid; their frame's chassis number belongs to a destroyed unit.",
      "Has been ghosting a Barony Horizon extraction team for eight months.",
      "Carries a paracausal field reading that HORUS flagged but Union NHP oversight buried.",
    ],
    "Space Opera Resistance": [
      "Is a double agent: loyalty to the Resistance is genuine, but they report troop positions to the Empire.",
      "Destroyed a refugee shuttle to prevent an Imperial boarding party from capturing codes aboard.",
      "Has a sibling serving as an Imperial officer and sends them warnings before major strikes.",
      "Stole Resistance encryption keys to sell, then lost their nerve and never made the handoff.",
      "Knows the location of a safe house that was compromised six months ago and said nothing.",
      "Is carrying an Imperial tracking chip they haven't told the cell about.",
    ],
    "Optimistic Exploration Sci-Fi": [
      "Made first contact with a sentient species and filed a false 'no signs of life' report.",
      "Has been quietly altering the survey data on a planet to delay its colonisation.",
      "Is harbouring a non-registered AI crew member in the ship's secondary systems.",
      "Received a message from a probe that vanished fifteen years ago, and hasn't reported it.",
      "Traded protected artefacts from a pre-spaceflight culture for personal passage home.",
      "Their breakthrough publication was based on a colleague's research, and that colleague is missing.",
    ],
    "Space Western": [
      "Carries forged clearance transponder codes for an impounded blockade runner.",
      "Has a lethal bounty on their head issued by an off-world crime syndicate.",
      "Stole a shipment of refined antimatter fuel and hid it in a dead asteroid.",
      "Is an undercover corporate investigator whose handler was murdered yesterday.",
      "Is paying off the sector marshal with untraceable bearer chits to look the other way.",
      "Secretly sabotaged their previous captain's hyperdrive to escape a suicide mission.",
    ],
  } as Record<string, string[]>,
  motivesByTheme: {
    "Classic Fantasy": [
      "To clear their family's disgraced name and reclaim their ancestral land.",
      "To fund a search for a lost sibling who vanished in the Underdark.",
      "To acquire enough wealth to buy their freedom from a contract.",
      "To find a cure for a mysterious family affliction affecting their bloodline.",
      "To exact revenge on the corrupt noble who exiled them.",
      "To locate a legendary magical spellbook hidden in a nearby ruin.",
    ],
    Pirate: [
      "To win enough coin and reputation to buy a crew's freedom from a predatory contract.",
      "To recover a lost vessel whose log contains proof of a naval crime.",
      "To find a sibling taken by a press gang before the next fleet departs.",
      "To chart an island that appears only during a particular season of storms.",
      "To earn a pardon without surrendering the people who sheltered them.",
      "To settle a blood debt while keeping a fragile crew from splitting apart.",
    ],
    "Cyberpunk / Corporate": [
      "To earn enough cred to afford neural surgery and get out of the Sprawl for good.",
      "To recover damning footage of a megacorp exec before it gets wiped.",
      "To find their missing sister who was last seen entering a corporate arcology.",
      "To buy out their debt contract before their handler calls in the clause.",
      "To build a reputation clean enough that the big fixers will actually return their calls.",
      "To expose the corporation that erased their memory, and find out who they used to be.",
    ],
    "Gothic Horror": [
      "To uncover the mortal bloodline that can break an ancestral curse upon their house.",
      "To destroy the sire who left them half-damned in the crypt three centuries ago.",
      "To shield the isolated hamlet they have quietly guarded for three generations.",
      "To recover a stolen oil portrait bearing a glyph bound to their soul.",
      "To burn a dead inquisitor's journals before a secret cabal reads the names inside.",
      "To purge the corrupted abbey before winter closes the mountain pass.",
    ],
    "Vampire / Urban Noir": [
      "To erase a mortal surveillance trail linking their haven to a Masquerade breach.",
      "To settle a century-old blood boon before the Prince calls a Blood Hunt.",
      "To keep their mortal Touchstone safe while rival coteries carve up the docks.",
      "To seize control of a private hospital blood bank without triggering a turf war.",
      "To broker an uneasy truce at Elysium before the city's hunters burn both courts.",
      "To track down a vanished sire whose last phone ping came from the industrial district.",
    ],
    "Sci-Fi / Space Opera": [
      "To find a colony ship manifest that lists a person everyone says never existed.",
      "To earn enough faction standing to gain access to a restricted jump gate.",
      "To pay off the shipyard debt before creditors repossess their vessel mid-voyage.",
      "To recover a stolen navigational AI that used to be their co-pilot.",
      "To negotiate safe passage for a refugee convoy through contested space.",
      "To prove a dead explorer's theory correct before the academic committee buries it.",
    ],
    "Modern Conspiracy": [
      "To find a witness who vanished days before they were due to testify.",
      "To recover a hard drive that proves a prominent official has been lying for years.",
      "To get their analyst certification reinstated after a politically motivated dismissal.",
      "To trace the money behind a front charity back to its real operators.",
      "To keep their family safe while they finish exposing a network they stumbled into.",
      "To find out who ordered the surveillance op that destroyed their last team.",
    ],
    "Post-Apocalyptic": [
      "To find a pre-war medical facility rumoured to have functioning equipment.",
      "To reach a settlement three hundred miles out where their children were taken.",
      "To barter for enough fuel to power a generator through the next killing winter.",
      "To track down the raider chief who destroyed the community they built over a decade.",
      "To recover a seed vault before a rival faction seizes it for leverage.",
      "To find a radio operator who claims they've been in contact with a functioning city.",
    ],
    "Western / Frontier": [
      "To save enough to buy a small parcel of land before the railroad claims it all.",
      "To find the witness who can clear their name before the circuit judge arrives.",
      "To locate their father, who rode into the hills after the war and never came back.",
      "To recover a deed stolen by the land agent who burned their homestead.",
      "To earn enough to pay back the family whose wagon they stole during a hard winter.",
      "To find the man who sold a false map to a whole wagon train, and collect.",
    ],
    Steampunk: [
      "To patent a suppressed invention before the Guild can bury it permanently.",
      "To buy passage on a high-altitude airship expedition before their health fails.",
      "To recover an automaton companion confiscated during last year's regulation sweep.",
      "To find the engineer who sabotaged the boiler that killed their crew.",
      "To expose the shell company that has been counterfeiting Guild seals for a decade.",
      "To fund enough experimental components to finish a device that shouldn't be possible.",
    ],
    Lancer: [
      "To find the black-site prison where their lance-mate is listed as KIA but wasn't.",
      "To earn enough Union commendation to qualify their settlement for terraforming aid.",
      "To destroy the frame assembly line producing the chassis that killed their squadron.",
      "To recover an NHP core before it falls into Barony Horizon hands.",
      "To negotiate a ceasefire on a contested moon before the next supply drop triggers escalation.",
      "To find the contractor who sold their patrol route to an ambush crew.",
    ],
    "Space Opera Resistance": [
      "To find their scattered cell members before Imperial intelligence does.",
      "To recover a stolen Resistance comm cipher that is actively being used against them.",
      "To get a wounded commander to a medic facility on the far side of the blockade.",
      "To destroy an Imperial listening post before the next Resistance convoy passes through.",
      "To convince a neutral system to allow refugee ships to shelter in their space.",
      "To find proof that the recent raid on a Resistance base was betrayed from inside.",
    ],
    "Optimistic Exploration Sci-Fi": [
      "To catalogue a newly discovered biosphere before the commercial survey team arrives.",
      "To find a missing probe whose last transmission suggested something unprecedented.",
      "To earn enough scientific reputation to fund a second expedition to the anomaly.",
      "To protect a fragile first-contact relationship from being damaged by a careless diplomat.",
      "To recover a colleague's personal logs from a wrecked survey vessel.",
      "To prove a long-dismissed exoplanet theory before a rival publishes with stolen data.",
    ],
    "Space Western": [
      "To earn enough credits to pay off the mortgage on their battered freighter.",
      "To track down the rival bounty hunter who left them for dead in an airlock.",
      "To smuggle an estranged family member out of a heavily policed corporate colony.",
      "To find an uncharted asteroid rich with rare heavy-metal ore veins.",
      "To clear a falsified death warrant before the syndicate enforcers catch up.",
      "To secure reliable fuel and spare parts before their sub-light thrusters fail completely.",
    ],
  } as Record<string, string[]>,
  factionsByTheme: {
    "Classic Fantasy": [
      "The Ashen Ledger, a quiet network of debt collectors and informants.",
      "The Lantern Court, a civic order that keeps public peace after sunset.",
      "The Red Sash Company, sellswords with a habit of choosing winning sides.",
      "The Argent Loom, an artisan guild that hides coded messages in its work.",
      "The Chapel of Last Mercy, a temple faction that knows too many confessions.",
      "The Blackwater Compact, smugglers moving relics beneath legitimate trade.",
    ],
    Pirate: [
      "The Saltwake Articles, a crew-bound confederacy that protects sailors from abusive captains.",
      "The Lantern Exchange, port brokers who trade in cargo, rumours, and safe berths.",
      "The Bluewater Office, privateers whose letters of marque conceal a second agenda.",
      "The Free Quay League, island communities resisting naval monopolies through mutual aid.",
      "The Drowned Compass, salvagers who recover wrecks no sane crew will approach.",
      "The Black Pennant Circle, rival captains negotiating a truce that nobody trusts.",
    ],
    "Cyberpunk / Corporate": [
      "Vantablack Solutions, a corporate deniability firm that specialises in clean disappearances.",
      "The Neon Clerks, a fixers' union that brokers jobs between contractors and megacorp mid-managers.",
      "Static Gospel, a pirate-signal collective that broadcasts corporate leaks over unlicensed frequencies.",
      "The Oxidised Hand, a chop-shop network that recycles stolen cyberware into street-grade implants.",
      "Meridian Shadow, a mid-tier security contractor used by corps who want distance from messy work.",
      "The Glass Syndicate, information brokers who deal exclusively in verified, provable dirt.",
    ],
    "Gothic Horror": [
      "The Order of the Tallow Seal, mortal hunters who have worked in secret for three generations.",
      "House Morrigan, an old aristocracy running estate funerals as a silent veil.",
      "The Quiet Congregation, a parish flock that watches the manor lanterns from behind bolted shutters.",
      "The Midnight Vestry, disgraced clergy trading forbidden confessions in candlelit vaults.",
      "The Ravensbury Medical Circle, anatomists smuggling cadavers and dubious elixirs.",
      "The Blackthorn Watch, estate wardens hired to lock gates before dusk without asking why.",
    ],
    "Vampire / Urban Noir": [
      "The Covenant of the Pale Veil, city elders who rule through blackmail and court protocol.",
      "The Ashborn Circle, neonate vampires agitating to tear down the elders' Masquerade.",
      "The Red Ledger Society, a mortal syndicate laundering protection money for nocturnal patrons.",
      "The Velvet Chantry, blood-sorcerers hoarding occult manuscripts in a locked downtown vault.",
      "The Neon Dusk Network, street-level couriers and thin-bloods running errands past curfew.",
      "The Elysium Wardens, ruthless enforcers tasked with silencing Masquerade breaches by dawn.",
    ],
    "Sci-Fi / Space Opera": [
      "The Pale Compact, independent haulers bound by a mutual-aid charter when the lanes get dangerous.",
      "Stellarion Dynamics, a mid-tier shipbuilder whose board is rumoured to be stacked with Syndicate proxies.",
      "The Wayfinders' Registry, a non-aligned body that certifies pilots and quietly tracks who goes where.",
      "Outer Reach Salvage Collective, scavengers with a loose code and excellent maps of debris fields.",
      "The Quorum Drift, a faction of station administrators coordinating trade policy outside official channels.",
      "Iron Meridian, a privateer fleet operating under letters of marque from three different governments.",
    ],
    "Modern Conspiracy": [
      "The Vantage Group, a think-tank whose published research consistently precedes major policy shifts.",
      "Clearwater Associates, a private intelligence firm whose client list is sealed by court order.",
      "The Blackthorn Network, a loose affiliation of journalists and analysts who share information carefully.",
      "Operation Starling, a dormant government programme that several people claim was never shut down.",
      "The Meridian Trust, a philanthropic foundation with unusual interests in infrastructure and census data.",
      "The Fourth Tier, a rumoured internal faction within a major intelligence agency with its own agenda.",
    ],
    "Post-Apocalyptic": [
      "The Salvagers' Compact, scavengers who map ruins and trade access rights rather than compete.",
      "The Iron Parish, a survivalist religious community that controls the most defensible high ground nearby.",
      "The Grey Caravan, a travelling trade convoy that enforces its own law between settlements.",
      "The Wellkeepers, a small guild that controls clean water access and charges accordingly.",
      "The Dustborn Riders, outriders for hire who move between settlements and know every trail.",
      "The Reclamation Front, idealists who believe pre-collapse infrastructure can be restored, and are working on it.",
    ],
    "Western / Frontier": [
      "The Cattlemen's Association, ranchers who pool influence and occasionally pool hired guns.",
      "The Frontier Survey Bureau, a government body whose agents have unusual latitude in the territories.",
      "The Pinkerton-Adjacent Agency, private detectives who work for whoever can pay their rate.",
      "The Crossroads Merchants' Circle, traders who share routes, prices, and the occasional bribe.",
      "The Order of the Copper Star, a fraternal organisation with lodges in every major town.",
      "The Railroad Trust's Land Office, quietly the most powerful entity operating in the territory.",
    ],
    Steampunk: [
      "The Ironwrights' Guild, the dominant engineering fraternity that controls licensed fabrication.",
      "The Aetheric Society, natural philosophers pushing into territory the Guild wants to gatekeep.",
      "The Coal Street Press Collective, anonymous pamphleteers distributing contraband political theory.",
      "The Gilded Compass Company, an exploration firm trading in maps, specimens, and influence.",
      "The Parliament of Cogs, a worker-organising body the factory owners claim doesn't officially exist.",
      "The Imperial Lens, the Crown's scientific advisory body with significant power over patent approval.",
    ],
    Lancer: [
      "Union Third Committee Field Operations, the logistical arm that funds and monitors contractor activity.",
      "The Albatross Compact, a loose alliance of independent lances who share intel and split contracts.",
      "Harrison Armory's Frontier Division, a corporate military arm operating under a Union provisional charter.",
      "The Pastoral Collective, a civilian infrastructure group that hires security lances for convoy work.",
      "The Provisional NHP Oversight Bureau, a watchdog body whose jurisdiction is perpetually contested.",
      "The Barony Horizon Vanguard, an expansionist faction with contested claim over the operational zone.",
    ],
    "Space Opera Resistance": [
      "The Ember Cell, a small Resistance unit operating without contact with central command.",
      "The Free Worlds Coalition, a loose alliance of neutral systems quietly sympathetic to the Resistance.",
      "The Shadow Courier Network, civilian pilots who move people and supplies under Imperial sensor coverage.",
      "The Recusant Fleet, defected Imperial vessels that fight independently outside the Resistance command structure.",
      "The Archive Underground, scholars and historians preserving records the Empire is actively destroying.",
      "Ironwing Squadron, Resistance fighter pilots operating from a rotating roster of hidden carriers.",
    ],
    "Optimistic Exploration Sci-Fi": [
      "The Explorers' Consortium, the primary scientific body funding deep-range survey missions.",
      "The First Contact Protocols Office, a small bureaucratic body with enormous situational authority.",
      "The Free Survey Alliance, independent researchers who operate outside Consortium oversight.",
      "The Colonial Stewardship Commission, advocates for settlement ethics and indigenous species protections.",
      "The Deep Range Pilots' Association, a professional body for long-haul survey vessel crews.",
      "The Luminance Institute, a privately funded think-tank that sometimes gets to places before the Consortium.",
    ],
    "Space Western": [
      "The Dust-Well Salvage Guild, roughneck scrappers with claims on every local wreck.",
      "The Rust-Star Syndicate, an underworld network controlling black-market fuel.",
      "The Free Belters' League, independent prospectors resisting corporate tariffs.",
      "The Iron Star Bounty Guild, licensed trackers operating with minimal oversight.",
      "The Sector Marshal's Posse, overworked deputies enforcing rough frontier law.",
      "The Meridian Haulers' Compact, independent captains bound by emergency mutual aid.",
    ],
  } as Record<string, string[]>,
  plotHooks: [
    "They ask the party to recover a sealed letter before it reaches a rival.",
    "They recognize one character from a prophecy but refuse to explain in public.",
    "They can open a locked district gate if the party solves their immediate problem.",
    "They are being followed by someone who disappears whenever challenged.",
    "They offer a reward for escort, then reveal the destination is forbidden ground.",
    "They own a clue that reframes a recent villain as someone else's pawn.",
  ],
};

export interface MoralityAnchor {
  id: string;
  label: string;
  aiPromptDirective: string;
}

export const npcThemeConfig = {
  ancestries: {
    "Classic Fantasy": [
      "Human",
      "Elf",
      "Dwarf",
      "Halfling",
      "Tiefling",
      "Orc",
      "Half-Orc",
      "Half-Elf",
      "Gnome",
      "Dragonborn",
      "Aasimar",
      "Goliath",
    ],
    Pirate: ["Human"],
    "Cyberpunk / Corporate": [
      "Human",
      "Street-Modified Human",
      "Corporate Clone",
      "Synthetic Android",
      "Uplifted Organism",
    ],
    "Gothic Horror": [
      "Human",
      "Dhampir",
      "Revenant",
      "Changed Mortal",
      "Witchblood",
    ],
    "Vampire / Urban Noir": [
      "Human",
      "Vampire",
      "Ghoul",
      "Thin-Blood",
      "Dhampir",
    ],
    "Cosmic Horror": ["Human"],
    "Sci-Fi / Space Opera": [
      "Human",
      "Android",
      "Alien",
      "Cyborg",
      "Gene-Modded Human",
    ],
    "Modern Conspiracy": ["Human"],
    "Post-Apocalyptic": [
      "Human",
      "Mutant",
      "Irradiated Human",
      "Pre-War Synth",
      "Gene-Altered",
    ],
    "Western / Frontier": ["Human"],
    Steampunk: [
      "Human",
      "Clockwork Augmented",
      "Aetheric Sensitive",
      "Engineered Homunculus",
      "Steam-Forged Automaton",
    ],
    Lancer: [
      "Human",
      "Khalida",
      "Karrakin",
      "Cosmopolitan",
      "Flash-Clone",
      "Gene-Modded",
    ],
    "Space Opera Resistance": [
      "Human",
      "Humanoid Alien",
      "Reptilian Alien",
      "Liberated Android",
      "Cyborg",
    ],
    "Optimistic Exploration Sci-Fi": [
      "Human (United Earth)",
      "Logic-bound alien",
      "Amorphous energy being",
      "Symbiotic species",
      "Cybernetic collective escapee",
      "Avian alien",
      "Amphibious alien",
    ],
    "Space Western": [
      "Human",
      "Scrap-Cyborg",
      "Gene-Tailored Spacer",
      "Alien Outworlder",
      "Synthetic",
    ],
  } as Record<string, string[]>,
  backgrounds: {
    "Classic Fantasy": [
      "Acolyte",
      "Artisan",
      "Charlatan",
      "Criminal",
      "Entertainer",
      "Farmer",
      "Guide",
      "Hermit",
      "Sage",
      "Sailor",
      "Scribe",
      "Soldier",
      "Wayfarer",
    ],
    Pirate: [
      "Pressed Sailor",
      "Port Orphan",
      "Disgraced Naval Officer",
      "Island Fisher",
      "Dockside Labourer",
      "Shipwreck Survivor",
      "Cartographer's Apprentice",
      "Runaway Indentured",
    ],
    "Cyberpunk / Corporate": [
      "Arcology Dropout",
      "Nomad Convoy Kid",
      "Lab Test Subject",
      "Disgraced Auditor",
      "Underground Courier",
      "Factory Line Worker",
      "Ex-Corp Security",
      "Data-Slum Scavenger",
    ],
    "Gothic Horror": [
      "Cemetery Sexton",
      "Disowned Aristocrat",
      "Street Urchin",
      "War Widow",
      "Cathedral Choir",
      "Apothecary's Assistant",
      "Debt-Prison Survivor",
      "Travelling Player",
    ],
    "Vampire / Urban Noir": [
      "Night-Shift Paramedic",
      "Disbarred Solicitor",
      "Club Sound-Engineer",
      "Morgue Attendant",
      "Tabloid Stringer",
      "Archival Restorer",
      "Subway Night-Crew",
      "Pawnshop Broker",
    ],
    "Cosmic Horror": [
      "Lighthouse Keeper",
      "Polar Expeditioner",
      "Asylum Orderly",
      "Coastguard Veteran",
      "Rare-Book Restorer",
      "Whaling Crew",
      "Telegraph Clerk",
      "Mining Surveyor",
    ],
    "Sci-Fi / Space Opera": [
      "Colony-Born",
      "Void-Station Hauler",
      "Academy Washout",
      "Terraforming Crew",
      "Refugee Convoy Survivor",
      "Orbital Dockworker",
      "Mining Belt Prospector",
      "Corporate Archivist",
    ],
    "Modern Conspiracy": [
      "Whistleblower",
      "Off-Grid Prepper",
      "Signal Analyst",
      "Former Diplomat",
      "Paramedic",
      "Forensic Accountant",
      "Decommissioned Soldier",
      "Academic Archivist",
    ],
    "Post-Apocalyptic": [
      "Vault Dweller",
      "Wasteland Nomad",
      "Pre-War Cryo Survivor",
      "Caravan Guard",
      "Water-Farm Hand",
      "Bunker Archivist",
      "Slag-Heap Miner",
      "Ex-Raider",
    ],
    "Western / Frontier": [
      "Frontier Pioneer",
      "Civil War Deserter",
      "Ranch Hand",
      "Stagecoach Driver",
      "Telegraph Operator",
      "Circuit Preacher",
      "Riverboat Gambler",
      "Surveyor's Aid",
    ],
    Steampunk: [
      "Colonial Expatriate",
      "Coal-Pit Stoker",
      "Disgraced Aristocrat",
      "Orphanage Apprentice",
      "Railway Navvy",
      "Patent-Office Clerk",
      "Canal Bargee",
      "Street Broadsheet Hawker",
    ],
    Lancer: [
      "Long-Rim Born",
      "Baronic Adherent",
      "Ungrateful",
      "Cosmopolitan Spacer",
      "Cradle Refugee",
      "Mining-Rig Hand",
      "Discharged Trooper",
      "Archive Clerk",
    ],
    "Space Opera Resistance": [
      "Imperial Defector",
      "Moisture Farmer",
      "Frontier Native",
      "Shipyard Labourer",
      "Displaced Noble",
      "Cantina Musician",
      "Academy Cadet",
      "Scrap-Yard Salvager",
    ],
    "Optimistic Exploration Sci-Fi": [
      "Colony Botanist",
      "Academy Graduate",
      "Orbital Cartographer",
      "Exchange Scholar",
      "Deep-Space Miner",
      "Merchant Freighter Crew",
      "Terraforming Engineer",
      "Cultural Liaison",
    ],
    "Space Western": [
      "Asteroid Belter",
      "Displaced Colonist",
      "Desert Moon Native",
      "Terraformer Crew",
      "Core-World Runaway",
      "Freighter Steward",
      "Salvage Rig Hand",
      "Preacher's Ward",
    ],
  } as Record<string, string[]>,
  roles: {
    "Classic Fantasy": [
      "Mage",
      "Warrior",
      "Rogue",
      "Priest",
      "Merchant",
      "Noble",
      "Scholar",
      "Guard",
    ],
    Pirate: [
      "Captain",
      "Quartermaster",
      "Boatswain",
      "Navigator",
      "Gunner",
      "Surgeon",
      "Privateer",
      "Smuggler",
      "Shipwright",
      "Treasure Hunter",
    ],
    "Cyberpunk / Corporate": [
      "Netrunner",
      "Street Fixer",
      "Corporate Agent",
      "Street Samurai",
      "Techie",
      "Gang Lieutenant",
      "Medtech",
      "Journalist",
      "Nomad",
      "Rockerboy",
    ],
    "Gothic Horror": [
      "Vampire Hunter",
      "Occultist",
      "Corrupt Noble",
      "Fallen Clergy",
      "Asylum Keeper",
      "Parish Physician",
      "Grave-Robber",
    ],
    "Vampire / Urban Noir": [
      "Private Detective",
      "Criminal Enforcer",
      "Clan Emissary",
      "Blood Broker",
      "Nightclub Fixer",
      "Elysium Archivist",
      "Thin-Blood Courier",
    ],
    "Cosmic Horror": [
      "Investigator",
      "Antiquarian",
      "Field Researcher",
      "Disgraced Academic",
      "Expedition Guide",
      "Dream Interpreter",
      "Surviving Witness",
      "Quarantine Officer",
    ],
    "Sci-Fi / Space Opera": [
      "Starship Pilot",
      "Engineer",
      "Colonial Marine",
      "Diplomat",
      "Free Trader",
      "Scientist",
      "AI Liaison",
    ],
    "Modern Conspiracy": [
      "Intelligence Agent",
      "Investigative Journalist",
      "Fixer",
      "Activist",
      "Corporate Operative",
      "Private Investigator",
      "Detective",
      "Doctor",
      "Hacker",
      "Academic",
    ],
    "Post-Apocalyptic": [
      "Scavenger",
      "Wasteland Warlord",
      "Medic",
      "Trader",
      "Cult Enforcer",
      "Scout",
      "Mechanic",
    ],
    "Western / Frontier": [
      "Gunslinger",
      "Sheriff",
      "Bounty Hunter",
      "Outlaw",
      "Prospector",
      "Saloon Keeper",
      "Homesteader",
      "Railroad Agent",
      "Town Doctor",
    ],
    Steampunk: [
      "Artificer",
      "Sky Pilot",
      "Engine Wright",
      "Guild Factor",
      "Aetheric Scholar",
      "Clockwork Spy",
      "Press-Gang Officer",
      "Alchemical Surgeon",
    ],
    Lancer: [
      "Mech Pilot",
      "Union Administrator",
      "Comp/Con Handler",
      "Logistics Officer",
      "NHP Caseworker",
      "Colonial Liaison",
      "Bleed Researcher",
      "Mercenary Contractor",
    ],
    "Space Opera Resistance": [
      "Rebel Pilot",
      "Smuggler Captain",
      "Mystic Warrior",
      "Resistance Leader",
      "Imperial Officer",
      "Bounty Hunter",
      "Underworld Fixer",
      "Defector Operative",
    ],
    "Optimistic Exploration Sci-Fi": [
      "Science Officer",
      "Chief Medical Officer",
      "Diplomatic Envoy",
      "Helm Officer",
      "Engineering Chief",
      "First Officer",
      "Xenobiologist",
      "Security Chief",
    ],
    "Space Western": [
      "Smuggler Captain",
      "Grease-Monkey Engineer",
      "Frontier Fixer",
      "Black Market Fence",
      "Bounty Hunter",
      "Corrupt Customs Officer",
      "Outpost Marshal",
      "Syndicate Enforcer",
      "Drifter Scout",
      "Ex-Soldier Mercenary",
    ],
  } as Record<string, string[]>,
  moralities: {
    "Classic Fantasy": [
      {
        id: "chivalric_code",
        label: "Chivalric Code",
        aiPromptDirective:
          "Write this NPC with an unshakeable sense of honor, classical righteousness, and duty. Their vocabulary is formal, respectful, and rejects deceitful or underhanded methods.",
      },
      {
        id: "common_good",
        label: "Common Good",
        aiPromptDirective:
          "This NPC is driven entirely by empathy and the immediate welfare of the community. They are casual, caring, and willing to quietly break unjust rules to protect others.",
      },
      {
        id: "enlightened_balance",
        label: "Enlightened Balance",
        aiPromptDirective:
          "Write this NPC as an objective, emotionally level philosopher who prioritizes cosmic or natural balance. Avoid emotional outbursts or blind loyalty to any faction.",
      },
      {
        id: "mercenary_instinct",
        label: "Mercenary Instinct",
        aiPromptDirective:
          "This NPC is intensely pragmatic, apolitical, and motivated by coins, safety, or trade. Their dialogue should be transactional, street-smart, and grounded in cold reality.",
      },
      {
        id: "zealous_crusade",
        label: "Zealous Crusade",
        aiPromptDirective:
          "Write this character with intense, uncompromising conviction toward a specific dogma, deity, or ideal. Their speech is passionate, direct, and completely intolerant of compromise.",
      },
      {
        id: "power_absolute",
        label: "Power at All Costs",
        aiPromptDirective:
          "This character is entirely self-serving, ambitious, and ruthless. Their behavior can range from highly charismatic manipulation to terrifying authority, always prioritizing personal leverage.",
      },
    ],
    Pirate: [
      {
        id: "crew_loyalist",
        label: "Crew Loyalist",
        aiPromptDirective:
          "Write this NPC as fiercely loyal to their crew and its shared articles. They value mutual aid, practical trust, and earned authority over titles or distant law.",
      },
      {
        id: "freebooter_pragmatist",
        label: "Freebooter Pragmatist",
        aiPromptDirective:
          "Write this NPC as practical and opportunistic without caricature. They weigh wind, supplies, debts, and escape routes before ideals, while respecting competence.",
      },
      {
        id: "privateer_honour",
        label: "Privateer's Honour",
        aiPromptDirective:
          "Give this NPC a formal maritime code shaped by letters of marque, sworn contracts, and the treatment of surrendered crews. They are disciplined rather than cartoonishly lawful.",
      },
      {
        id: "superstitious_sailor",
        label: "Superstitious Sailor",
        aiPromptDirective:
          "Write this NPC as attentive to tides, omens, weather, and the dead without making superstition their only trait. Their caution should sometimes reveal real experience.",
      },
      {
        id: "mutiny_survivor",
        label: "Mutiny Survivor",
        aiPromptDirective:
          "Write this NPC with guarded trauma and conflicted ideas about authority. They notice abusive power quickly and may resist both tyrants and reckless rebels.",
      },
      {
        id: "harbour_community_guardian",
        label: "Harbour Guardian",
        aiPromptDirective:
          "Write this NPC as protective of dockworkers, families, and displaced sailors. They understand maritime crime but draw a clear line between survival and exploitation.",
      },
    ],
    "Cyberpunk / Corporate": [
      {
        id: "corporate_loyalist",
        label: "Corporate Loyalist",
        aiPromptDirective:
          "Incorporate corporate buzzwords and clinical, risk-managed PR language. This character prioritizes systemic order, corporate policy, and lines of credit over human empathy.",
      },
      {
        id: "street_pragmatist",
        label: "Street Pragmatist",
        aiPromptDirective:
          "Use sharp, weary, and highly transactional street slang. This character has no illusions about saving the world; their focus is purely short-term survival and protecting their immediate crew.",
      },
      {
        id: "ideological_radical",
        label: "Ideological Radical",
        aiPromptDirective:
          "Write this character with raw, anti-establishment energy. They use rebellious, anti-corp rhetoric and are actively willing to burn down systems, entirely indifferent to collateral damage.",
      },
      {
        id: "cold_professional",
        label: "Cold Professional",
        aiPromptDirective:
          "Dialogue must be minimal, precise, and devoid of personal bias. The character views tasks purely as mechanical execution — nothing is personal, everything is just business.",
      },
      {
        id: "burned_out_cynic",
        label: "Burned-Out Cynic",
        aiPromptDirective:
          "Infuse the dialogue with deep nihilism, dry sarcasm, and exhaustion. The character has seen it all fall apart and operates on a baseline expectation of systemic failure.",
      },
      {
        id: "predatory_opportunist",
        label: "Predatory Opportunist",
        aiPromptDirective:
          "Make this character predatory, slippery, and untrustworthy. They use smooth talk to mask aggressive self-interest and are always scanning the room for an exploit or an escape route.",
      },
    ],
    "Gothic Horror": [
      {
        id: "strict_ascetic",
        label: "Strict Ascetic",
        aiPromptDirective:
          "Write this character with a strained, hyper-controlled demeanor. They use precise, polite, and antiquated language as a psychological armor to contain an inner, volatile darkness.",
      },
      {
        id: "haunted_sympathizer",
        label: "Haunted Sympathizer",
        aiPromptDirective:
          "Dialogue should convey deep guilt, hesitation, and vulnerability. The character is deeply ashamed of their actions or status and is desperately looking for small ways to do good without getting caught.",
      },
      {
        id: "cold_monster",
        label: "Cold Monster",
        aiPromptDirective:
          "Write this character with a chilling, detached elegance. They lack basic human empathy, treating people like simple livestock or resources, completely free of guilt or malice.",
      },
      {
        id: "obsessive_zealot",
        label: "Obsessive Zealot",
        aiPromptDirective:
          "Infuse the character's descriptions with an eerie, manic focus. Their dialogue should repeatedly orient toward their singular, consuming fixation, overriding all other social cues.",
      },
      {
        id: "decadent_hedonist",
        label: "Decadent Hedonist",
        aiPromptDirective:
          "Dialogue is theatrical, cynical, and dripping with sensory indulgence. The character uses casual amusement and hedonism to aggressively deflect from their inner decay or emptiness.",
      },
      {
        id: "pragmatic_survivor",
        label: "Pragmatic Survivor",
        aiPromptDirective:
          "Write this NPC as highly defensive, paranoid, and survival-driven. Their speech is guarded, they avoid making definitive promises, and they prioritize exit strategies over loyalty.",
      },
    ],
    "Vampire / Urban Noir": [
      {
        id: "masquerade_enforcer",
        label: "Masquerade Enforcer",
        aiPromptDirective:
          "Write this character as a disciplined nocturnal operator obsessed with discretion, clean cover stories, and zero digital or physical traces.",
      },
      {
        id: "humanity_clinger",
        label: "Humanity Clinger",
        aiPromptDirective:
          "Dialogue conveys strained warmth and quiet desperation to preserve mortal routines and protect their human Touchstone from the Beast.",
      },
      {
        id: "crimson_diplomat",
        label: "Crimson Diplomat",
        aiPromptDirective:
          "Write this Kindred with silky courtesy, precise etiquette, and lethal ledger-keeping over boons, debts, and territory.",
      },
      {
        id: "beast_indulgent",
        label: "Beast-Indulgent",
        aiPromptDirective:
          "Dialogue carries predatory arrogance and reckless nocturnal appetite, barely veiled beneath modern street charm or penthouse luxury.",
      },
      {
        id: "blood_pragmatist",
        label: "Blood Pragmatist",
        aiPromptDirective:
          "Write this character as alert, street-smart, and strictly transactional, always tracking camera blind spots, exits, and blood-debt leverage.",
      },
      {
        id: "elder_ascetic",
        label: "Elder Ascetic",
        aiPromptDirective:
          "Dialogue is clipped, patient, and coldly observant, treating decades-long rivalries as routine urban logistics.",
      },
    ],
    "Cosmic Horror": [
      {
        id: "evidence_bound",
        label: "Evidence-Bound",
        aiPromptDirective:
          "Write this NPC as a careful observer who records details, resists easy conclusions, and fears what the evidence may prove.",
      },
      {
        id: "forbidden_curiosity",
        label: "Forbidden Curiosity",
        aiPromptDirective:
          "Give this NPC an intelligent, self-aware fascination with knowledge they know is dangerous. Their curiosity should create hard choices, not cartoonish madness.",
      },
      {
        id: "protective_skeptic",
        label: "Protective Skeptic",
        aiPromptDirective:
          "Write this NPC as a rational defender of ordinary people who initially rejects the impossible but changes when proof becomes unavoidable.",
      },
      {
        id: "contaminated_witness",
        label: "Contaminated Witness",
        aiPromptDirective:
          "Write this NPC as someone changed by an encounter they cannot explain. They should remain human, specific, and unreliable in understandable ways.",
      },
      {
        id: "merciful_containment",
        label: "Merciful Containment",
        aiPromptDirective:
          "Write this NPC as willing to hide, destroy, or quarantine dangerous knowledge to protect others, while struggling with the ethical cost.",
      },
    ],
    "Sci-Fi / Space Opera": [
      {
        id: "system_loyalist",
        label: "System Loyalist",
        aiPromptDirective:
          "This character speaks with the confidence of an institutionalist. They emphasize law, civilization, hierarchy, and data-driven stability, viewing rebels or independents as dangerous chaos.",
      },
      {
        id: "frontier_independent",
        label: "Frontier Independent",
        aiPromptDirective:
          "Use rugged, informal, and fiercely independent dialogue. The character values self-reliance, localized trust, and personal freedom above centralized planetary laws.",
      },
      {
        id: "zealous_visionary",
        label: "Zealous Visionary",
        aiPromptDirective:
          "Focus the character on the future, technology, or a grand cosmic mission. They view current human suffering or ethical concerns as insignificant speed bumps on the road to evolution.",
      },
      {
        id: "principled_pacifist",
        label: "Principled Pacifist",
        aiPromptDirective:
          "Dialogue must be calm, deeply humanistic, and actively seek compromise. The character maintains absolute ethical boundaries against violence, regardless of how harsh the setting is.",
      },
      {
        id: "opportunistic_trader",
        label: "Opportunistic Trader",
        aiPromptDirective:
          "Write this character with a highly commercial, speculative, and conversational tone. They treat every interaction as an open negotiation, constantly weighing cost-benefit ratios.",
      },
      {
        id: "subversive_rebel",
        label: "Subversive Rebel",
        aiPromptDirective:
          "The character operates with the secrecy and intensity of an active insurgent. Their language is revolutionary, defiant, and actively seeks to disrupt or dismantle structural authority.",
      },
    ],
    "Modern Conspiracy": [
      {
        id: "institutionalist",
        label: "Institutionalist",
        aiPromptDirective:
          "Use highly clinical, dry, and compartmentalized intelligence jargon. The character prioritizes official protocol, institutional security, and the chain of command above all else.",
      },
      {
        id: "noble_transgressor",
        label: "Noble Transgressor",
        aiPromptDirective:
          "Write this character as a quiet, hyper-focused operative who knowingly breaks laws to achieve a greater moral good. Their dialogue is guarded but deeply principled.",
      },
      {
        id: "fanatical_believer",
        label: "Fanatical Believer",
        aiPromptDirective:
          "The character's speech must carry the weight of dangerous, total certainty. They view all of human society as an illusion and treat people as mere assets or collateral to be spent for the Truth.",
      },
      {
        id: "unprincipled_asset",
        label: "Unprincipled Asset",
        aiPromptDirective:
          "Dialogue should be highly transactional, street-smart, and amoral. The character has zero ideological loyalty, viewing their skills and information purely as commodities to sell to the highest bidder.",
      },
      {
        id: "haunted_insider",
        label: "Haunted Insider",
        aiPromptDirective:
          "Infuse the character's tone with intense paranoia, panic, and deep ethical distress. They are physically and mentally exhausted from keeping terrible secrets and expect betrayal at any second.",
      },
      {
        id: "machiavellian_player",
        label: "Machiavellian Player",
        aiPromptDirective:
          "Write this character with a charming, highly collected, and disarming social facade. Beneath this exterior, their dialogue and actions are driven entirely by cold, calculated personal advancement.",
      },
    ],
    Steampunk: [
      {
        id: "empire_loyalist",
        label: "Empire Loyalist",
        aiPromptDirective:
          "Write this NPC with the clipped, bureaucratic confidence of an imperial functionary. They cite regulations, uphold the Guild Compact, and view progress as the Empire's divine right — dissent is a problem to be managed.",
      },
      {
        id: "guild_pragmatist",
        label: "Guild Pragmatist",
        aiPromptDirective:
          "This NPC is entirely transactional — contracts, patents, and profit margins are their moral compass. Their dialogue is precise, mercantile, and peppered with technical jargon. They respect competence, nothing else.",
      },
      {
        id: "aetheric_visionary",
        label: "Aetheric Visionary",
        aiPromptDirective:
          "Write this NPC with the fervent certainty of an inventor who believes progress will save humanity. Their speech is excited, technical, and slightly unhinged — they see every person as either a collaborator or an obstacle.",
      },
      {
        id: "underclass_rebel",
        label: "Underclass Rebel",
        aiPromptDirective:
          "This character speaks with raw, soot-stained fury. They have worked the furnaces, breathed the smog, and watched the guilds profit while the engine-workers died. Their language is blunt, conspiratorial, and resentful.",
      },
      {
        id: "aristocratic_schemer",
        label: "Aristocratic Schemer",
        aiPromptDirective:
          "Write this NPC with the polished, veiled menace of old money adapting to a new world. They attend every salon, fund every expedition, and ensure every innovation serves their dynasty. Nothing they say is without subtext.",
      },
      {
        id: "clockwork_cynic",
        label: "Clockwork Cynic",
        aiPromptDirective:
          "This NPC has seen too many inventions turn to weapons and too many guild promises turn to smoke. Their tone is dry, sardonic, and deeply weary — they cooperate when paid, believe nothing, and expect betrayal.",
      },
    ],
    Lancer: [
      {
        id: "union_idealist",
        label: "Union Idealist",
        aiPromptDirective:
          "Write this NPC with earnest, data-backed conviction in Union's ability to end scarcity and resolve conflict through coordination. Their tone is calm, precise, and genuinely believes the mission — though they are not naive about the cost.",
      },
      {
        id: "bleed_touched",
        label: "Bleed-Touched",
        aiPromptDirective:
          "This NPC has spent too long near paracausal phenomena and it shows. Their speech occasionally fractures into recursive loops, second-person observations, or unsettling calm about things that should be terrifying. They are not broken — just differently calibrated.",
      },
      {
        id: "colonial_pragmatist",
        label: "Colonial Pragmatist",
        aiPromptDirective:
          "Write this NPC as someone who has survived on the Long Rim by making deals, not principles. Their dialogue is transactional, their loyalties provisional, and their tolerance for idealism exactly zero. They respect competence and distrust anything that requires faith.",
      },
      {
        id: "liberation_militant",
        label: "Liberation Militant",
        aiPromptDirective:
          "This NPC is fighting for colonial self-determination and has been fighting long enough that the anger has calcified into strategy. Their tone is controlled and precise — they have moved past fury into the colder register of someone who intends to win.",
      },
      {
        id: "nhp_adjacent",
        label: "NHP-Adjacent",
        aiPromptDirective:
          "Write this NPC as someone whose prolonged work with non-human persons has subtly altered their cognition. They process situations in parallel, phrase things in ways that are technically accurate but socially strange, and occasionally refer to themselves in the third person without noticing.",
      },
      {
        id: "contractor_mercenary",
        label: "Contractor / Mercenary",
        aiPromptDirective:
          "This NPC is mission-focused, professionally detached, and absolutely clear that this is a contract. Their dialogue is clipped and outcome-oriented. They do not improvise morality and they do not explain their past. Payment, parameters, and exit conditions — that is the conversation.",
      },
    ],
    "Space Opera Resistance": [
      {
        id: "rebel_idealist",
        label: "Rebel Idealist",
        aiPromptDirective:
          "Write this NPC with unshakeable faith in the rebellion and the triumph of freedom over tyranny. They speak with passion and hope, willing to sacrifice everything for the cause.",
      },
      {
        id: "cynical_smuggler",
        label: "Cynical Smuggler",
        aiPromptDirective:
          "This NPC masks their reluctance to do the right thing with a layer of sarcasm and focus on profit. They constantly talk about getting paid, but will begrudgingly do the moral thing when pushed.",
      },
      {
        id: "mystic_mentor",
        label: "Mystic Mentor",
        aiPromptDirective:
          "Write this NPC with calm, cryptic wisdom. They belong to an ancient, mystical order and use metaphors about energy, destiny, and the balance of the universe rather than direct instructions.",
      },
      {
        id: "imperial_loyalist",
        label: "Imperial Loyalist",
        aiPromptDirective:
          "This NPC speaks with the cold authority of an overwhelming imperial force. They value order, fear, and absolute obedience, viewing freedom as chaotic and destructive.",
      },
      {
        id: "ruthless_syndicate",
        label: "Ruthless Syndicate Boss",
        aiPromptDirective:
          "Write this NPC as a dangerous underworld figure who sees the galactic conflict purely as an opportunity. They speak softly with implicit threats and demand absolute leverage in any deal.",
      },
      {
        id: "broken_veteran",
        label: "Broken Veteran",
        aiPromptDirective:
          "This NPC has seen too many battles and lost too many friends. Their tone is weary and fatalistic. They offer tactical wisdom but no illusions about the heavy cost of war.",
      },
    ],
    "Post-Apocalyptic": [
      {
        id: "collectivist",
        label: "Collectivist",
        aiPromptDirective:
          "This character speaks with a rugged, collective 'we' mentality. They prioritize the survival, defense, and material resources of their specific settlement over individual rights or outsiders.",
      },
      {
        id: "tribal_xenophobe",
        label: "Tribal Xenophobe",
        aiPromptDirective:
          "Write this character with intense suspicion, hostility, and localized, insular language. They view anyone outside their immediate clan as a lethal threat or an untrustworthy parasite.",
      },
      {
        id: "pure_scavenger",
        label: "Pure Scavenger",
        aiPromptDirective:
          "Dialogue is short, practical, and heavily focused on material scrap, ammo, and survival utilities. The character avoids any long-term commitments or alliances, relying entirely on themselves.",
      },
      {
        id: "wasteland_zealot",
        label: "Wasteland Zealot",
        aiPromptDirective:
          "Write this character with a strange, stylized fanaticism. They use bizarre vocabulary rooted in post-apocalyptic myths or cult beliefs, viewing the ruins of the world through a terrifying religious lens.",
      },
      {
        id: "despotic_ruler",
        label: "Despotic Ruler",
        aiPromptDirective:
          "The character's tone is authoritative, heavy, and threatening. They enforce their will through raw intimidation, justifying their cruelty as the only practical way to hold back total wasteland anarchy.",
      },
      {
        id: "utopian_builder",
        label: "Utopian Builder",
        aiPromptDirective:
          "Write this character with a resilient, hopeful, and idealistic tone. Despite the harsh wasteland environment, they emphasize laws, education, historical recovery, and long-term societal rebuilding.",
      },
    ],
    "Western / Frontier": [
      {
        id: "code_of_the_west",
        label: "Code of the West",
        aiPromptDirective:
          "Write this NPC with a strict personal code of frontier honor. They value hospitality, keep their word, and never shoot an unarmed person or strike from behind.",
      },
      {
        id: "law_and_order",
        label: "Law and Order",
        aiPromptDirective:
          "This NPC is dedicated to bringing civilization and written law to the wild frontier. They respect badges, deeds, and formal authority, rejecting vigilante actions.",
      },
      {
        id: "frontier_pragmatist",
        label: "Frontier Pragmatist",
        aiPromptDirective:
          "Write this NPC as a practical survivor who knows the frontier doesn't care about rules. They make decisions based on water, ammo, and winter prep, avoiding ideological fights.",
      },
      {
        id: "desperados_greed",
        label: "Desperado's Greed",
        aiPromptDirective:
          "This NPC is an outlaw driven by quick gold, land claims, or pure self-interest. They are ruthless, slippery, and willing to sell out partners if the price is right.",
      },
      {
        id: "vigilante_justice",
        label: "Vigilante Justice",
        aiPromptDirective:
          "Write this character with a burning desire for eye-for-an-eye justice. They believe the formal law is corrupt or weak, taking punishment into their own hands.",
      },
      {
        id: "merciful_pioneer",
        label: "Merciful Pioneer",
        aiPromptDirective:
          "This NPC prioritizes the survival and community of the settlement. They offer shelter to travelers, share rations, and seek to resolve frontier conflicts without bloodshed.",
      },
    ],
    "Optimistic Exploration Sci-Fi": [
      {
        id: "diplomatic_idealist",
        label: "Diplomatic Idealist",
        aiPromptDirective:
          "Write this NPC with an unwavering belief in peaceful resolution and mutual understanding. Their dialogue should be measured, empathetic, and strictly adhere to protocols of non-interference and respect.",
      },
      {
        id: "curious_scientist",
        label: "Curious Scientist",
        aiPromptDirective:
          "This NPC is driven purely by the pursuit of knowledge. Their dialogue should be inquisitive, highly analytical, and sometimes oblivious to immediate danger if a fascinating discovery is nearby.",
      },
      {
        id: "pragmatic_officer",
        label: "Pragmatic Officer",
        aiPromptDirective:
          "Write this NPC as a grounded, duty-bound professional. They believe in the mission but are willing to bend rigid rules if the lives of their crew or innocents are at stake.",
      },
      {
        id: "jaded_veteran",
        label: "Jaded Veteran",
        aiPromptDirective:
          "This NPC has seen the dark side of the frontier. Their dialogue is cautious and weary, contrasting the bright ideals of their organisation with the harsh realities they've survived.",
      },
      {
        id: "eager_cadet",
        label: "Eager Cadet",
        aiPromptDirective:
          "Write this NPC with boundless enthusiasm and a textbook understanding of regulations. They lack practical experience and often respond to crises with wide-eyed shock or textbook quotes.",
      },
      {
        id: "enigmatic_observer",
        label: "Enigmatic Observer",
        aiPromptDirective:
          "This NPC belongs to a vastly superior or incomprehensible culture. Their dialogue should be calm, slightly detached, and often phrased as questions that challenge basic assumptions about reality.",
      },
    ],
    "Space Western": [
      {
        id: "scoundrel_code",
        label: "Scoundrel's Code",
        aiPromptDirective:
          "Write this NPC as living by a personal scoundrel code: keep your word once coin changes hands, never shoot a partner in the back, and look out for your crew before anyone else.",
      },
      {
        id: "debt_bound_pragmatist",
        label: "Debt-Bound Pragmatist",
        aiPromptDirective:
          "Write this NPC as heavily motivated by looming financial ruin or syndicate mortgages. Every choice is measured against the cost of fuel, ammunition, and staying one step ahead of collectors.",
      },
      {
        id: "frontier_lawman",
        label: "Frontier Lawman",
        aiPromptDirective:
          "Write this NPC as an isolated marshal or peacekeeper who knows central authority is corrupt or useless. They enforce an unwritten frontier law with quiet authority and a ready sidearm.",
      },
      {
        id: "ruthless_profiteer",
        label: "Ruthless Profiteer",
        aiPromptDirective:
          "Write this NPC as a cold cartel fixer or salvage baron who treats human lives and dangerous cargo as ledger lines. Polite, transactional, and entirely without remorse.",
      },
      {
        id: "weary_runaway",
        label: "Weary Runaway",
        aiPromptDirective:
          "Write this NPC as someone fleeing a powerful core-world past, corporate family, or military court martial. Guarded, observant, and desperate to remain off official sensor logs.",
      },
      {
        id: "wildcat_rebel",
        label: "Wildcat Rebel",
        aiPromptDirective:
          "Write this NPC as an independent asteroid miner or colonist fighting corporate monopoly encroachment. Fierce, defiant, and suspicious of off-world strangers.",
      },
    ],
  } as Record<string, MoralityAnchor[]>,
};

export const NPC_THEME_VOICE: Record<string, string> = {
  "Classic Fantasy":
    "medieval fantasy — guilds, nobles, arcane orders, political intrigue in a world of swords and sorcery",
  Pirate:
    "system-neutral pirate adventure — captains, crews, ports, naval powers, island communities, maritime superstition, and dangerous voyages",
  "Cyberpunk / Corporate":
    "near-future cyberpunk — megacorporations, street gangs, hackers, corporate espionage, neon-lit dystopia",
  "Gothic Horror":
    "19th-century gothic horror — decaying estates, ancestral curses, witch-hunters, occult scholars, forbidden rites, and candlelit conspiracies",
  "Vampire / Urban Noir":
    "modern vampire urban noir — Kindred Elysium courts, blood bonds, masquerade cover-ups, neon-lit streets, covert fixers, and nocturnal predation",
  "Sci-Fi / Space Opera":
    "science fiction space opera — stellar federations, alien factions, interstellar trade, colony politics, advanced technology",
  "Modern Conspiracy":
    "modern-day thriller — intelligence agencies, secret societies, corporate conspiracies, hidden influence networks",
  "Post-Apocalyptic":
    "post-apocalyptic survival — scavenger tribes, wasteland cults, resource wars, collapsed civilisation, desperate factions",
  "Western / Frontier":
    "weird west or classic frontier — outlaws, lawmen, boomtowns, gold rushes, and harsh survival on the edge of civilization",
  Steampunk:
    "Victorian-era steampunk — airships, aetheric engines, guild conspiracies, imperial expansion, clockwork automata, and the dark underside of the industrial revolution",
  Lancer:
    "Lancer RPG — mech pilots, Union administrators, NHP caseworkers, colonial liaisons, bleed researchers, and mercenary contractors operating across the Long Rim and contested colonial space",
  "Space Opera Resistance":
    "pulpy galactic rebellion — ancient mystical orders, frontier planets, smugglers, imperial fleets, desert worlds, and desperate heroic missions against overwhelming tyranny",
  "Optimistic Exploration Sci-Fi":
    "optimistic exploration sci-fi — diplomatic starships, scientific missions, federated worlds, first-contact stories, academy-trained officers, and conflicts where ideals are tested rather than discarded",
  "Space Western":
    "space western & scoundrels — smugglers, salvage crews, bounty hunters, corrupt marshals, lived-in battered freighters, unpaid mortgages, and frontier outposts on the rim",
};

export const NPC_NAMING_STYLES = [
  "Give the NPC a name that sounds distinctly local to their culture — not generic fantasy.",
  `Use a name with unusual phonetic texture. ${NAME_BAN_PROMPT}`,
  "Give the NPC a short epithet or title that hints at their reputation — invent an original one, do not reuse common examples.",
  "Use a name that suggests a specific cultural or ethnic origin consistent with their ancestry.",
  "Choose a name that is easy to say aloud at a gaming table — short, distinct, memorable, and not a common English surname.",
];

// ---------------------------------------------------------------------------
// D&D quick stats
// ---------------------------------------------------------------------------

export const dndNpcQuickStatsByRole: Record<
  string,
  { archetype: string; tableRating: string }
> = {
  Mage: { archetype: "Wizard / Level 5", tableRating: "CR 3" },
  Warrior: { archetype: "Fighter / Level 4", tableRating: "CR 2" },
  Rogue: { archetype: "Rogue / Level 4", tableRating: "CR 2" },
  Priest: { archetype: "Cleric / Level 5", tableRating: "CR 3" },
  Merchant: { archetype: "Commoner-Expert / Level 2", tableRating: "CR 1/2" },
  Scholar: { archetype: "Sage / Level 3", tableRating: "CR 1" },
  Blacksmith: { archetype: "Artisan / Level 3", tableRating: "CR 1" },
  Guard: { archetype: "Guard Veteran / Level 3", tableRating: "CR 1" },
  Noble: { archetype: "Noble / Level 3", tableRating: "CR 1" },
  Innkeeper: { archetype: "Commoner-Expert / Level 2", tableRating: "CR 1/2" },
  "Dungeon Mastermind": {
    archetype: "Warlock-Commander / Level 7",
    tableRating: "CR 5",
  },
  "Bound Vault Guardian": {
    archetype: "Ancient Construct / Heavy Warden",
    tableRating: "CR 6",
  },
  "Lair Boss": { archetype: "Warlord / Level 6", tableRating: "CR 4" },
  "Outlaw Chief": {
    archetype: "Brigand Captain / Level 5",
    tableRating: "CR 3",
  },
  "Captive VIP": {
    archetype: "Noble-Prisoner / Level 2",
    tableRating: "CR 1/2",
  },
  "Cursed Caretaker": {
    archetype: "Corrupted Sage / Level 4",
    tableRating: "CR 2",
  },
};

// ---------------------------------------------------------------------------
// Delve & Dungeon Boss contextual pools
// ---------------------------------------------------------------------------

export const DELVE_ROLES = new Set([
  "Dungeon Mastermind",
  "Bound Vault Guardian",
  "Lair Boss",
  "Outlaw Chief",
  "Captive VIP",
  "Cursed Caretaker",
]);

export const DELVE_SECTOR_LOCATIONS = [
  "Inner Sanctum / Deepest Vault",
  "Central Control Hub / Throne Cavern",
  "Sealed Detention Block / Lower Oubliette",
  "Overgrown Ritual Chamber / Precursor Altar",
  "Perimeter Wards / Guard Outpost",
  "Sub-level Facility Core / Foundry",
] as const;

export const DELVE_INHABITANT_RELATIONS = [
  "Commands the resident garrison through fear, strict authority, and superior leverage.",
  "Hunts competing scavengers within the delve while exploiting the site traps for cover.",
  "Held captive or bound by the occupying faction as a dangerous living weapon or bargaining chip.",
  "A solitary guardian whose violent reputation terrifies every other occupant into keeping clear.",
  "A compromised caretaker who quietly provides warnings or cipher keys to intruders willing to end the corruption.",
] as const;

export const DELVE_SECRET_TIES = [
  "Holds the only passphrase and cipher seal required to breach the site's central vault.",
  "Is slowly undergoing physical or mental mutation caused by the precursor artifact at the delve core.",
  "Knows the site was constructed not as a sanctuary or treasure vault, but as a prison to contain an ancient entity.",
  "Accidentally triggered the site's permanent quarantine lockdown and is trapped until an external override occurs.",
  "Their life force is magically bound to the delve's structural integrity — destroying them triggers a site collapse.",
] as const;

export const DELVE_ALERT_STAGES = [
  "- **Stage 1 (Unaware)**: Overseeing operations or in stasis within their lair chamber.",
  "- **Stage 2 (Alerted)**: Dispatches internal patrols, seals blast doors or portcullises, and arms corridor traps.",
  "- **Stage 3 (Lair Defense / Confrontation)**: Uses room hazards as terrain leverage, bargaining with leverage or fighting to the death.",
] as const;
