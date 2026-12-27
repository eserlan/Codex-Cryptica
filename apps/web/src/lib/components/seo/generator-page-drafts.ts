import { generatePointCrawlLocal } from "generator-engine/public-point-crawl";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import type { ValidSlug } from "./generator-page-meta";
import { extendedSlugDrafts } from "./generator-page-drafts-extended";

const ADVENTURE_DRAFT: GeneratorOutput = {
  type: "note",
  kind: "adventure",
  title: "The Crown of Ash & Tide",
  summary:
    "When a sunken sea-vault breaches beneath a cliffside freeport, three rival factions race to claim its living storm-anchor before the city slides into the trench.",
  content: [
    "## Initial Situation",
    "**Cold Open:** Lanterns shatter along the harbour wall as brine-lit lightning erupts from the flooded cisterns below. A sunken storm-anchor has fractured its seal beneath Saltspire, threatening to drag the lower wards into the abyss at midnight high tide.",
    "## Primary Objective & Pressure",
    "Reach the Bell-Vault Sanctum and either bind or shatter the storm-anchor before the midnight spring tide collapses the harbour seawall.",
    "## Key Locations",
    "- **The Sunken Promenade**: Half-flooded marble arcades swaying over the breach as salvage crews haul iron chains through knee-deep surf.\n  - **Set-Piece / Hazard:** Surge-waves sweep the colonnade every minute, dragging loose masonry toward the sinkhole.\n  - **Connections:** The Clockwork Lockhouse, The Smugglers' Siphon\n  - **Leverage:** Seize the divers' grappling winch or bargain with the harbour pilots for flare-signals.\n  - **Dilemma:** Evacuate the trapped tenement families now or hold the winch line before the rival crew cuts it.",
    "- **The Clockwork Lockhouse**: A brass-geared bastion spanning the inner sea-gate, humming with pressure valves.\n  - **Set-Piece / Hazard:** Superheated steam vents and spinning counterweight chains.\n  - **Connections:** The Sunken Promenade, The Bell-Vault Sanctum\n  - **Leverage:** Reverse the floodgate gears to drain an alternate passage into the sanctum.\n  - **Dilemma:** Flood the smugglers' tunnels to buy time or keep them open as your only escape route.",
    "- **The Smugglers' Siphon**: A lantern-lit cavern beneath the cliff where tide-runners ferry contraband past naval patrols.\n  - **Set-Piece / Hazard:** Volatile alchemical bilge-oil slicks across narrow catwalks.\n  - **Connections:** The Sunken Promenade, The Bell-Vault Sanctum\n  - **Leverage:** Trade safe harbour charts for the tide-runners' submerged breach-key.\n  - **Dilemma:** Honour the smugglers' silence or warn the harbour watch of the incoming storm surge.",
    "- **The Bell-Vault Sanctum**: A drowned cathedral dome held dry by roaring storm-wards and a cracked brass bell.\n  - **Set-Piece / Hazard:** Lightning arcs between bronze pillars whenever the storm-anchor pulses.\n  - **Connections:** The Clockwork Lockhouse, The Smugglers' Siphon (Gated by: The Tide-Key Seal)\n  - **Leverage:** Strike the cracked bell to stun elemental defenders or sever the anchor's tether-chains.\n  - **Dilemma:** Bind the storm-anchor to save the upper citadel at the cost of drowning the docks, or shatter it and face the raw tempest.",
    "## Important NPCs & Factions",
    "- **Harbourmaster Vael**: Iron-jawed port commander gripping a cracked brass speaking-trumpet.\n  - **Drive & Faction:** Seal the inner seawall to protect the Admiralty's vaults | Operates at The Clockwork Lockhouse | Opposes Captain Marrow\n  - **Active Move:** Orders armed lock-wardens to weld the lower ward gates shut before midnight.\n  - **Secret & Leverage:** Signed the secret salvage charter that cracked the vault's first ward. | Leverage: Expose her seal to turn her own wardens.\n  - **Dilemma:** Aid her harsh quarantine to gain military backing or break the gates open for the trapped dockers.",
    "- **Captain Marrow**: One-eyed tide-runner who counts heartbeats on silver knuckles.\n  - **Drive & Faction:** Steal the storm-anchor's core for the Stormwright Guild | Operates at The Smugglers' Siphon | Opposes Inquisitor Solen\n  - **Active Move:** Sends divers down the siphon tunnel with breach charges.\n  - **Secret & Leverage:** Holds the stolen Tide-Key Seal needed to open the Bell-Vault without triggering its wards. | Leverage: Needs naval clearance out of the bay.\n  - **Dilemma:** Cut a deal for the Tide-Key or seize it by force and lose your only guide through the flooded shafts.",
    "- **Inquisitor Solen**: Rain-soaked archivist trailing copper lightning rods.\n  - **Drive & Faction:** Silence the breach and bury all record of the Admiralty's pact | Operates at The Sunken Promenade | Opposes Harbourmaster Vael\n  - **Active Move:** Quietly burns salvaged charts and interrogates surviving divers.\n  - **Secret & Leverage:** Knows the storm-anchor is bound to an ancient drowned leviathan that awakens if the anchor breaks. | Leverage: Fears public panic.\n  - **Dilemma:** Share intelligence with Solen to stabilize the wards or hide your findings before she purges the witnesses.",
    "## Threats & Antagonists",
    "- **The Rising Spring Tide**: Every hour narrows the air pockets and floods lower routes toward the Bell-Vault.",
    "- **Marrow's Breach-Divers**: Harpoon-armed salvagers racing through the siphon with unstable explosives.",
    "- **Admiralty Lock-Wardens**: Heavy infantry sealing the lower promenade behind iron bulkheads.",
    "## Clues, Secrets & Discoveries",
    "- **Cracked Ward Rubbing**: Found at The Sunken Promenade; reveals the storm-anchor's resonance frequency and opens a dry crawlway to The Bell-Vault Sanctum.",
    "- **The Admiralty Salvage Charter**: Found at The Clockwork Lockhouse; proves Harbourmaster Vael broke the seal and gives leverage to bypass the gate.",
    "- **Tide-Key Seal**: Held by Captain Marrow at The Smugglers' Siphon; unlocks The Bell-Vault Sanctum cleanly without waking the wards.",
  ].join("\n\n"),
  lore: [
    "### Hidden Truth & Midpoint Turn",
    "Harbourmaster Vael hired Captain Marrow to crack the vault months ago so the Admiralty could weaponize the storm-anchor against rival ports.\n\n**Midpoint Turn:** At the sixth bell, the leviathan stirring beneath the anchor snaps two mooring chains, collapsing the main promenade bridge and forcing every faction into an all-out scramble for the sanctum.",
    "### Escalation & Act Beats",
    "- **Act I (Breach at Dusk)**: Tremors shatter the promenade lanterns; Lock-Wardens begin welding the lower ward gates.",
    "- **Act II (The Siphon Race)**: Marrow's divers enter the tunnels; Solen moves to silence surviving witnesses at the promenade.",
    "- **Act II Turn (Snapped Moorings)**: The outer pier collapses into the trench, cutting off overland retreat.",
    "- **Act III (Midnight Surge)**: All three factions converge on the Bell-Vault Sanctum as storm-lightning shatters the dome.",
    "### Climax Crucible",
    "- **The Drowned Bell Standoff (The Bell-Vault Sanctum)**: Vael's wardens, Marrow's divers, and Solen's purge squad collide beneath the cracking cathedral dome. Dynamic Element: Rising tidewater, swinging bronze bell-chains, and live lightning arcs. Stakes: Whether Saltspire survives as a free port, falls under Admiralty martial law, or wakes the leviathan beneath.",
    "### Complications & Escalating Pressures",
    "- **Welded Bulkheads**: Vael seals the Promenade gate early unless persuaded or outmanoeuvred.",
    "- **Volatile Bilge-Slick**: Open flame or stray lightning ignites the Smugglers' Siphon.",
    "### Rewards & Stakes",
    "- **Storm-Tamed Charter**: Gratitude of the dockers and unchallenged berth rights in Saltspire.",
    "- **Leviathan Shard**: A condensed storm-crystal humming with dangerous elemental power.",
    "### Possible Outcomes",
    "- **Anchor Re-Bound**: Saltspire stands, Vael is arrested or discredited, and the Admiralty loses its grip on the harbour.",
    "- **Anchor Shattered**: The city survives the night, but the freed tempest reshapes the entire coastline and wakes what slept below.",
    "- **Marrow Escapes with the Core**: The Stormwright Guild claims the storm-anchor, turning the seas into a protection racket.",
    "### Adventure Hooks",
    "- **Sinking Pier**: The party's own vessel is trapped behind the seawall when the breach sirens blow.",
    "- **Diver's Plea**: A half-drowned salvage runner thrusts a brass ward-rubbing into the party's hands before collapsing.",
  ].join("\n\n"),
  labels: [
    "adventure",
    "event",
    "classic-fantasy",
    "rescue-recovery",
    "imported-draft",
  ],
  status: "draft",
  adventureGraph: {
    nodes: [
      {
        id: "situation",
        kind: "situation",
        title: "The Crown of Ash & Tide",
        act: 1,
        tier: "entry",
        detailState: "detailed",
      },
      {
        id: "loc-0",
        kind: "location",
        title: "The Sunken Promenade",
        act: 1,
        tier: "entry",
        detailState: "detailed",
        isEntry: true,
      },
      {
        id: "loc-1",
        kind: "location",
        title: "The Clockwork Lockhouse",
        act: 2,
        tier: "core",
        detailState: "detailed",
      },
      {
        id: "loc-2",
        kind: "location",
        title: "The Smugglers' Siphon",
        act: 2,
        tier: "core",
        detailState: "detailed",
      },
      {
        id: "loc-3",
        kind: "location",
        title: "The Bell-Vault Sanctum",
        act: 3,
        tier: "crucible",
        detailState: "detailed",
        gatedBy: "The Tide-Key Seal",
        isCrucible: true,
      },
      {
        id: "npc-0",
        kind: "npc",
        title: "Harbourmaster Vael",
        act: 2,
        tier: "core",
        detailState: "detailed",
        agenda: "Seal the inner seawall",
      },
      {
        id: "npc-1",
        kind: "npc",
        title: "Captain Marrow",
        act: 2,
        tier: "core",
        detailState: "detailed",
        agenda: "Steal the storm-anchor core",
      },
      {
        id: "npc-2",
        kind: "npc",
        title: "Inquisitor Solen",
        act: 1,
        tier: "entry",
        detailState: "detailed",
        agenda: "Silence the breach",
      },
      {
        id: "clue-0",
        kind: "clue",
        title: "Cracked Ward Rubbing",
        act: 1,
        tier: "core",
        detailState: "detailed",
      },
      {
        id: "clue-1",
        kind: "clue",
        title: "The Admiralty Salvage Charter",
        act: 2,
        tier: "core",
        detailState: "detailed",
      },
      {
        id: "clue-2",
        kind: "clue",
        title: "Tide-Key Seal",
        act: 2,
        tier: "core",
        detailState: "detailed",
      },
      {
        id: "threat-0",
        kind: "threat",
        title: "The Rising Spring Tide",
        act: 2,
        tier: "core",
        detailState: "detailed",
      },
      {
        id: "threat-1",
        kind: "threat",
        title: "Marrow's Breach-Divers",
        act: 2,
        tier: "core",
        detailState: "detailed",
      },
      {
        id: "threat-2",
        kind: "threat",
        title: "Admiralty Lock-Wardens",
        act: 2,
        tier: "core",
        detailState: "detailed",
      },
      {
        id: "outcome-0",
        kind: "outcome",
        title: "Anchor Re-Bound",
        act: 3,
        tier: "crucible",
        detailState: "detailed",
      },
      {
        id: "outcome-1",
        kind: "outcome",
        title: "Anchor Shattered",
        act: 3,
        tier: "crucible",
        detailState: "detailed",
      },
      {
        id: "outcome-2",
        kind: "outcome",
        title: "Marrow Escapes with the Core",
        act: 3,
        tier: "crucible",
        detailState: "detailed",
      },
    ],
    edges: [
      { from: "situation", to: "loc-0", type: "leads_to", label: "starts at" },
      { from: "loc-0", to: "loc-1", type: "leads_to", label: "connects to" },
      { from: "loc-0", to: "loc-2", type: "leads_to", label: "connects to" },
      { from: "loc-1", to: "loc-3", type: "leads_to", label: "connects to" },
      { from: "loc-2", to: "loc-3", type: "leads_to", label: "connects to" },
      { from: "loc-1", to: "npc-0", type: "leads_to", label: "operates at" },
      { from: "loc-2", to: "npc-1", type: "leads_to", label: "operates at" },
      { from: "loc-0", to: "npc-2", type: "leads_to", label: "operates at" },
      { from: "npc-0", to: "npc-1", type: "opposes", label: "opposes" },
      { from: "npc-1", to: "npc-2", type: "opposes", label: "opposes" },
      { from: "npc-2", to: "npc-0", type: "opposes", label: "opposes" },
      { from: "loc-0", to: "clue-0", type: "holds_clue", label: "holds clue" },
      { from: "clue-0", to: "loc-3", type: "leads_to", label: "opens" },
      { from: "loc-1", to: "clue-1", type: "holds_clue", label: "holds clue" },
      { from: "loc-2", to: "clue-2", type: "holds_clue", label: "holds clue" },
      { from: "loc-3", to: "clue-2", type: "requires", label: "requires" },
      { from: "clue-2", to: "loc-3", type: "leads_to", label: "opens" },
      {
        from: "situation",
        to: "threat-0",
        type: "threatens",
        label: "threatens",
      },
      {
        from: "situation",
        to: "threat-1",
        type: "threatens",
        label: "threatens",
      },
      {
        from: "situation",
        to: "threat-2",
        type: "threatens",
        label: "threatens",
      },
      {
        from: "loc-3",
        to: "outcome-0",
        type: "resolves_to",
        label: "resolves to",
      },
      {
        from: "loc-3",
        to: "outcome-1",
        type: "resolves_to",
        label: "resolves to",
      },
      {
        from: "loc-3",
        to: "outcome-2",
        type: "resolves_to",
        label: "resolves to",
      },
    ],
  },
};

export const slugDrafts: Partial<Record<ValidSlug, GeneratorOutput>> = {
  ...extendedSlugDrafts,
  holiday: {
    type: "note",
    title: "Lanterns for the Returning Tide",
    summary:
      "A harbour remembrance for the rescuers who kept the river gate open and those who did not return.",
    content:
      "## Lanterns for the Returning Tide\n\n**Type:** Memorial and seasonal observance\n**When:** The first calm night after the autumn equinox\n**Observed by:** Harbour families and river pilots\n\n### Origin\nThe lower quay survived the autumn flood when the rope crews kept the river gate open long enough for the last rescue boats to return.\n\n### Traditions\nAt dusk, residents carry covered lanterns to the quay, then leave one place empty at supper for the crews lost that night.\n\n### Food, dress and symbols\nSalt cakes, blue wool cords and lamps with a single covered pane.\n\n### Taboos and variations\nNever extinguish another family's lantern. The governor's procession stops at the gate; river pilots walk the full rescue route and name the missing crews.\n\n### What outsiders misunderstand\nThe empty place is not an invitation for a traveller to join the meal.\n\n### What people believe\nThe official account credits the governor for the rescue. Dock families honour the rope crews who worked through the flood.\n\n### At the table\nA pilot asks the party to protect a newly found gate ledger until the procession reaches the quay. They could escort the pilot or persuade the governor's heir to hear the evidence privately. If they decline, the pilot reads it alone.",
    lore: "## GM-only history\nThe ledger is authentic: the governor ordered the gate closed, and the crews disobeyed. The heir does not know what her predecessor did.",
    labels: ["holiday-generator", "observance", "memorial"],
    status: "active",
    observances: [
      {
        name: "Lanterns for the Returning Tide",
        type: "Memorial and seasonal observance",
        when: "The first calm night after the autumn equinox",
        observers: "Harbour families and river pilots",
        traditions:
          "Carry covered lanterns to the quay and leave one place empty at supper.",
        hiddenTruth:
          "The governor ordered the gate closed and the crews disobeyed.",
        tension:
          "A pilot asks the party to protect a ledger until the procession reaches the quay.",
      },
    ],
  },
  npc: {
    type: "character",
    title: "Mara Reed",
    summary:
      "A human harbour guard who needs the last ferry to leave before the tide turns.",
    content:
      "### The Six Elements\n- **Immediate Want**: Get the party to escort two families onto the last ferry before the harbour closes.\n- **Physical Mannerism**: Counts the passengers on her fingers whenever interrupted.\n- **Sharp Contradiction**: Enforces every dock rule except the one banning unregistered children from boarding.\n- **Relationship Hook**: Owes ferryman Joss Flint a favour for carrying her injured sister home.\n- **Sensory Tag**: Her wool coat smells of creosote and wet rope.\n- **Knowledge & Secrets**: Saw the harbourmaster change the sailing ledger; does not know where the missing cargo went; conceals a second manifest in her boot.\n\n### Table Delivery\nBegin with Mara counting the waiting families. She asks the party to carry their bags aboard before the watch bell; if they challenge the passenger list, she quietly points them towards Joss.",
    lore: "### At a Glance\n- **Theme / Genre**: Classic Fantasy\n- **Ancestry**: Human\n- **Background**: Soldier\n- **Role**: Guard\n- **Immediate Want**: Get the families onto the last ferry.\n- **Mannerism / Vocal Tell**: Counts passengers on her fingers.\n- **Contradiction**: Breaks the registration rule to protect children.\n- **Relationship Hook**: Owes Joss Flint a favour.\n- **Sensory Tag**: Creosote and wet rope.\n- **Knowledge & Secrets**: Saw the harbourmaster change the sailing ledger; does not know where the missing cargo went; conceals a second manifest in her boot.\n- **Moral Stance**: Common Good\n\n### Faction Connection\nThe Harbour Watch expects her to enforce registration; she prioritises the safety of the families.",
    labels: [
      "table-card",
      "guard",
      "rpg-character",
      "npc-generator",
      "imported-draft",
    ],
    status: "draft",
  },
  settlement: {
    type: "location",
    title: "Cinderveil",
    summary:
      "A highland trade town where miners and toll collectors depend on the same pass.",
    content:
      "## Core Concept\nCinderveil grew around the northern pass where ore carts descend from the mines.\n\n## First Impression\nAsh-grey roofs and the clang of a toll bell. A queue of ore carts fills the gate.\n\n## Inhabitants\nMiners, muleteers, smelters and traders live around the furnace yards.\n\n## Life Here\nA weekly market trades worked iron for grain. The innkeepers lend storage space when storms close the pass.\n\n## History\nThe miners built their own road before the merchant guild purchased the tollhouse.",
    lore: "### Current Tension\nThe guild has doubled the toll after a rockslide. The miners threaten to close the road if the fee stands.\n\n### Points of Interest\n- **Tollhouse**: Where permits and objections are recorded.\n- **Old Smelter**: Closed furnace where miners meet.\n- **Copper Boar Inn**: A meeting place for mule drivers.\n- **South Granary**: Holds the grain reserve.\n- **High Pass Shrine**: Offers shelter to travellers.\n\n### Notable Inhabitants\n- **Mara (guild clerk):** Will show the party the disputed toll books if protected.\n- **Oren (miner):** Wants a winter maintenance fund, not a higher fee.\n- **Tess (innkeeper):** Knows which caravans bypassed the toll.\n\n### Controlling / Important Factions\n- **Pass Guild**: Runs the tollhouse.\n- **Mine Wardens**: Maintain the road.\n\n### Adventure Hooks\nA mule driver brings a bogus permit with the new toll seal; Mara asks the party to find its source before tomorrow's market.\n\n### GM Reference Information\n- **Scale**: Town\n- **Genre / Setting**: Fantasy\n- **Environment**: Mountain pass\n- **Primary Function**: Trade hub\n- **Official Authority**: Merchant guild\n- **Tone**: Grim and weathered",
    labels: ["rpg-location", "imported-draft"],
    status: "active",
  },
  "magic-item": {
    type: "item",
    title: "Frostbite Blade",
    summary: "A pale steel sword marked with the smiths' winter runes.",
    content:
      "### Description\nA longsword with a leather-bound grip and a crescent of pale runes near its guard. The steel feels cold even beside a fire. The final rune is chipped where an old owner's crest was struck away.",
    lore: "### GM Reference Information\n- **Type**: Weapon\n- **Rarity**: Uncommon\n- **Theme**: Classic Fantasy\n\n### Magical Properties\n- **Passive Effect**: The runes emit a faint blue light when an undead creature comes within thirty feet. The glow reveals neither direction nor number and fades when the creature leaves. Ordinary cold does not trigger it.\n\n### Lore & History\nForged for the winter watch of a northern mountain pass whose smiths delivered identical blades to three guard captains. The chipped crest matches a memorial at the abandoned watchtower.",
    labels: ["rpg-item", "imported-draft"],
    status: "draft",
  },
  faction: {
    type: "faction",
    title: "The Iron Syndicate",
    summary:
      "A merchant guild whose seals determine which cargo may pass the city gates.",
    content:
      "### What they control\nThe Syndicate licenses river barges and maintains a guarded bonded warehouse.\n\n### What they want\nSecure exclusive rights to the northern grain route before winter.\n\n### Why they are dangerous\nThe treasurer has forged toll receipts to discredit the independent ferrymen.\n\n### How to use them at the table\nOffer the party passage through a closed checkpoint if they deliver a sealed contract to the ferrymen's council.",
    lore: "### At a Glance\n- **Theme / Genre**: Classic Fantasy\n- **📍 Base**: The Weighhouse on Grey Quay\n- **Resource**: Licences and bonded storage\n- **Symbol**: An iron key stamped into wax\n- **Secret**: The treasurer has forged toll receipts to discredit the independent ferrymen.\n- **Immediate Hook**: The treasurer offers a licence in exchange for a delivery before the council vote.\n\n### Notable NPCs\n- **👤 Treasurer Nessa Voss**: Needs the council vote to pass.\n- **👤 Quaymaster Iven Reed**: Wants safe passage for smaller crews.\n\n### Internal Conflict\nThe quaymaster suspects the receipts are forged but cannot expose the guild without losing his own licence.\n\n### Rival Faction\n- **👥 The Free Ferrymen**: Will offer the party an alternative route if they disclose the contract.",
    labels: ["rpg-faction", "faction-generator", "imported-draft"],
    status: "draft",
  },
  kingdom: {
    type: "faction",
    title: "The Kingdom of Vaelthorn",
    summary:
      "A highland kingdom held together by old oaths and a disputed winter road.",
    content:
      "### The Realm\nVaelthorn spans three river valleys and two mountain passes. The capital, Thornkeep, guards the only road open through winter.\n\n### Government & Power\nKing Aldren rules by hereditary right through a council of noble houses. Licensed mages keep the pass markers lit. One house has been diverting maintenance funds to finance a rival claim.\n\n### Society & Culture\nVillages share winter shelters and pay grain duties into the royal storehouses. Travellers leave a lantern at the pass shrines.\n\n### How to use it at the table\nThe party is hired to escort a grain convoy and must choose between the crown's toll road and an unlicensed route protected by the rival house.",
    lore: "### At a Glance\n- **Polity Type**: Kingdom\n- **Ruler**: King Aldren\n- **Capital**: Thornkeep\n- **Scale**: Mid-sized nation\n- **Magic Level**: Common but regulated\n- **Conflict Level**: Simmering tensions\n- **Hidden Problem**: One house has been diverting maintenance funds to finance a rival claim.\n- **Immediate Hook**: Pass markers have gone dark before a grain convoy arrives.\n\n### Major Factions\n- **Lantern Council**: Wants the crown to restore the road and its licence.\n- **House Wren**: Seeks support for a rival heir and controls a second route.\n\n### Rumours & Hooks\n- The lamp oil was sold before the storm warning.\n- Wren riders have offered free passage to merchants who swear loyalty.\n- The keeper of the royal accounts has gone missing.\n\n### Entity Seeds\n- **King Aldren (ruler)**: The threatened heir.\n- **House Wren**: The rival house.\n- **Thornkeep (capital)**: The fortified seat.\n- **Winter pass**: The disputed route.",
    labels: ["rpg-kingdom", "kingdom-generator", "imported-draft"],
    status: "active",
  },
  nation: {
    type: "faction",
    title: "Axiom Industrial Authority",
    summary:
      "A cyberpunk megacorp-state in three river districts where the corporate board faces simmering tensions.",
    content:
      "### The State\nAxiom owns the pumping stations and the only freight bridge into the river districts. The board meets at Tide Exchange, but the eastern pumping station answers to a regional director.\n\n### Power Structure\nCEO-Governor Reyes signs executive orders; the board controls the maintenance budget, and the Transit Directorate controls bridge permits.\n\n### Society & Tensions\nWorkers face a freeze on water credits while the board continues to grant industrial allocations.\n\n### How to use it at the table\nA convoy carrying replacement valves arrives just as the bridge permits are suspended. The party must decide whose authority to recognise.",
    lore: "### At a Glance\n- **Theme / Genre**: Cyberpunk\n- **Type**: Megacorp-State\n- **Leader / Authority**: CEO-Governor Reyes\n- **Centre of Power**: Tide Exchange\n- **Scale**: Small region (handful of towns)\n- **Conflict Level**: Simmering tensions\n- **Hidden Problem**: The eastern station's reserve pumps have failed and the board is concealing the shortage.\n- **Immediate Hook**: The convoy's bridge permits are suspended.\n\n### Power Blocs\n- **Transit Directorate**: Controls freight access and wants the right to set its own tolls.\n- **Water Workers' Assembly**: Can halt the pumping stations; demands the release of the maintenance budget.\n\n### Rumours & Hooks\n- A director is selling priority water credits to a neighbouring state.\n- A maintenance ledger shows that the reserve pumps failed weeks ago.\n\n### Entity Seeds\n- **👤 CEO-Governor Reyes (leader)**: Signs orders but needs the board to fund them.\n- **👥 Transit Directorate**: Controls access to the river districts.\n- **👥 Water Workers' Assembly**: Can strike before the next allocation.\n- **📍 Tide Exchange (centre of power)**: Headquarters and venue for the allocation vote.\n- **📅 Crisis: Concealed pump failure**: The eastern station's reserve pumps have failed.",
    labels: ["rpg-nation", "nation-generator", "imported-draft"],
    status: "draft",
  },
  "social-hub": {
    type: "location",
    title: "Reyes' Noodle Hole",
    summary:
      "A cramped noodle bar below an elevated transit station, with cheap broth and a counter shared by couriers and security workers.",
    content:
      "### The Place\nA steam-filled counter beneath the elevated rail. Reyes serves broth in chipped bowls and charges extra for a closed booth.\n\n### The People\nA courier named Lin keeps a bicycle helmet on the next stool. Vale, an off-duty station guard, comes for the evening shift change. Reyes knows both by their orders.\n\n### The Trouble\nThe station manager demands footage from Reyes' security camera before the morning inspection.\n\n### How to use it at the table\nStart with a meal or message delivery. Lin wants a copy of the recording; Vale wants it suppressed. Either can tell the party when the manager will arrive.",
    lore: "### At a Glance\n- **Theme / Genre**: Cyberpunk\n- **Type**: Noodle bar\n- **Atmosphere**: Busy and unpretentious\n- **Wealth Level**: Modest\n- **Owner / Operator**: Reyes, who remembers orders but avoids names\n- **Signature Drink or Service**: Broth and a quiet booth\n- **Hidden Problem**: The footage shows an inspector being led through a closed platform by the station manager.\n- **Immediate Hook**: Lin asks the party to retrieve a copy before the manager arrives at dawn.\n\n### Notable Regulars\n- **Lin**: Courier, wants evidence to protect a friend.\n- **Vale**: Guard, fears losing access to the station.\n\n### Rumours\n- Unmarked maintenance crews arrive before the first train.\n- Reyes sometimes keeps the last booth closed without explanation.\n\n### Entity Seeds\n- **Reyes**: Operator.\n- **Lin**: Courier.\n- **Vale**: Station guard.\n- **Closed platform**: Site shown in the recording.",
    labels: ["rpg-location", "social-hub-generator", "imported-draft"],
    status: "draft",
  },
  world: {
    type: "location",
    title: "Khepri IV",
    summary:
      "A tidally locked desert world whose twilight colonies compete for water and power.",
    content:
      "## World Profile\nKhepri IV is a frontier world where settlements follow the narrow belt between a molten dayside and a frozen nightside.\n\n## Climate & Geography\nA migrating terminator divides the world into habitable routes, glass deserts, and ice-bound exclusion zones.",
    lore: "",
    labels: ["world", "hard-sci-fi", "imported-draft"],
    status: "draft",
  },
  tavern: {
    type: "location",
    title: "The Copper Boar",
    summary:
      "A modest market-town inn where caravan crews warm themselves beside a furnace.",
    content:
      "### The Place\nThe Copper Boar is a low-ceilinged inn beside the market road. Its benches fill at sunset and its smoke-stained rafters bear the name of every caravan that survived the winter.\n\n### The People\nThe owner, Tess, knows which drivers are looking for work. Regulars Oren the muleteer and Ivara the toll clerk have stopped sitting at the same table.\n\n### The Trouble\nA creditor has been hiding forged toll permits beneath the inn's cellar floor and threatens to seize Tess's inn if she talks.\n\n### How to use it at the table\nLet the party enjoy a meal and hear a driver mention a changed toll. Give Tess a reason to trust them before she asks for help.",
    lore: "### At a Glance\n- **Type**: Tavern / Inn\n- **Atmosphere**: Rowdy and welcoming\n- **Owner**: Tess, a former caravan cook\n- **Signature Drink or Dish**: Barley stew and dark cellar ale\n- **Hidden Problem**: A creditor hides forged toll permits in the cellar.\n- **Immediate Hook**: Oren is turned away at the gate with a permit purchased from the creditor.\n\n### Notable Patrons\n- **Oren**: A muleteer who has lost a week's wages.\n- **Ivara**: A toll clerk who recognises the forged seal but fears her employer.\n\n### Rumours\n- The creditor only visits when the market closes.\n- A driver saw a sack carried into the cellar.\n- Traders complain that the south road is flooded.\n\n### Entity Seeds\n- **The Copper Boar**: The inn.\n- **Tess**: Owner.\n- **Oren**: Regular.\n- **The tollhouse**: The source of the disputed permits.",
    labels: ["rpg-location", "tavern-generator", "imported-draft"],
    status: "active",
  },
  "vampire-clan": {
    type: "faction",
    title: "House of the Glass Lantern",
    summary:
      "A vampire court that uses charitable salons to build influence across the city.",
    content:
      "### Overview\nHouse of the Glass Lantern is an aristocratic vampire court whose daytime assets are managed by a patron of the city's hospitals.\n\n### Public Facade\nTheir candlelit salons host artists, physicians and creditors. Invitations admit the wealthy after sundown and earn guests introductions to powerful patrons.\n\n### Table Use\nThe party needs a physician to examine a poisoned witness. The clan offers access in return for the return of a stolen salon guest list.",
    lore: "### GM Reference Information\n- **Faction Type**: Vampire Clan (Aristocratic Court)\n- **Bloodline**: Sanguine Nobles (Charismatic Mind-Benders)\n- **Scope**: Old city's hospital quarter\n- **Moral Posture**: Pragmatic and power-driven\n- **Feeding Habit**: High-Society Salons (Elite & Consent-based)\n- **Clan Weakness**: Mirror & Reflection Absence (Exposes their nature)\n- **Entity Type**: Faction\n\n### Dark Agenda\nSecure control of the hospital trust by placing the sire's mortal steward on its board.\n\n### Internal Conflict\nThe younger vampires want the salons to remain voluntary; the sire demands access to vulnerable patients.\n\n### Notable NPCs\n- **Sire Morcant**: Insists the trust is the clan's only protection from discovery.\n- **Steward Ivara**: Can open hospital doors but secretly keeps a record of consent.\n\n### Rival Faction\n- **The Lantern Watch**: An investigator's guild that suspects the hospital's finances conceal something worse.\n\n### Adventure Hook\nA guest whose reflection vanished from a polished silver tray asks the party to retrieve the guest list before Morcant identifies those who witnessed it.",
    labels: ["rpg-faction", "vampire-clan", "imported-draft"],
    status: "active",
  },
  "nomad-clan": {
    type: "faction",
    title: "Dustborn Convoy",
    summary:
      "A nomad clan (smuggler band) operating across sealed highway corridors and arcology outskirts.",
    content:
      "### Who they are\nDustborn Convoy is a nomad clan (smuggler band) operating across sealed highway corridors and arcology outskirts. Their tone is grounded, gritty survival — every decision is shaped by the road and the people who depend on the convoy.\n\n### How they survive\nKeep the outer fuel depots supplied before winter dust storms close the passes. Their economy runs on what the roads provide — cargo runs, repairs, protection contracts, and trade at waystation markets. Nothing is wasted; everything has a price.\n\n### What threatens them\nCorporate pressure to surrender a cargo or a person. This is the crisis that cannot be deferred. The clan must resolve it before it costs them a route, a vehicle, or a member.\n\n### How to use them at the table\nDustborn Convoy works best as a faction the party keeps running into — on the road, at fuel stops, in waystation bars. They are reliable in a way most factions are not, but their code has limits and their patience for outsiders who cause problems is short.",
    lore: "### Clan Profile\n- **📍 Territory**: Sealed highway corridors and arcology outskirts\n- **Fleet**: Mixed convoy — a lead rig, two cargo haulers, and two scout bikes. Plus whatever they have salvaged this season.\n- **Code**: Grounded — don't burn bridges you might need to cross again.\n- **Secret**: The convoy's lead rig carries a black-box transponder that a megacorp thinks was destroyed three years ago.\n- **Immediate Hook**: A clan outrider offers safe passage through a corporate checkpoint in exchange for silence about what is in the lead rig.\n\n### Notable Members\n- **👤 Sera Vane**: Convoy lead who makes the calls and takes the blame when they go wrong.\n- **👤 Kaelen Voss**: Head mechanic whose hands keep the fleet running; knows every vehicle's secrets.\n- **👤 Tomas Rell**: Point rider who has memorised three hundred kilometres of road and is running out of safe routes.\n\n### Current Crisis\nCorporate pressure to surrender a cargo or a person. The clan is managing it — for now — but every day without a resolution narrows their options.\n\n### Rival Faction\n- **👥 Rustline Syndicate**: Competing for the same routes, safe stops, or cargo contracts. The rivalry is old enough to have its own code of conduct — and new enough that someone recently broke it.",
    labels: ["rpg-faction", "nomad-clan", "imported-draft"],
    status: "active",
  },
  names: {
    type: "character",
    title: "Generic Fantasy Names — Person",
    content:
      "Here are 10 Generic Fantasy style character names.\n\n- **Mara Ashford**\n- **Tovin Reedmere**\n- **Elira Stonewake**\n- **Bren Flint**\n- **Nessa Vale**\n- **Jorin Brookward**\n- **Sela Thorn**\n- **Daven Greymoss**\n- **Iria Hallow**\n- **Oren Brightwater**",
    lore: "### Generator Settings\n- **Culture**: Generic Fantasy\n- **Gender / Presentation**: Any\n- **Name Type**: Person\n\n### Usage Suggestions\nUse Ashford for a family or district; Reedmere and Brookward can tie separate households to the river. Pick two or three names with different first syllables for the next scene and keep the remainder for unplanned contacts.",
    labels: ["fantasy-name", "name-generator", "imported-draft"],
    status: "draft",
  },
  "fantasy-names": {
    type: "character",
    title: "Generic Fantasy Names — Person",
    summary: "Ten example names with style notes, ready to copy and adapt.",
    content:
      "A detailed Generic Fantasy person-name example. These are invented names and style suggestions, not real-language translations. Choose a few distinct sounds for characters the party will meet; reuse surnames only when you intend a household connection.\n\n- **Iridian Vespera**: Long, flowing given name and a sharp surname; useful for a scholar whose name should sound different from nearby merchants.\n- **Bramwell Hallowfist**: Two strong stresses and a craft-like compound; suits a border guild roll.\n- **Sylvara Quint**: A liquid opening and a short ending, easy to distinguish from Bramwell aloud.\n- **Mordantus Krell**: Hard consonants and a compact surname give a distinct call sign for a rival.\n- **Fennelora Brightspire**: Long given name and a landmark compound; shorten to Fen in ordinary conversation.\n- **Theron Greybourne**: A two-syllable name paired with a river-related compound.\n- **Kaelen Stonehart**: A short given name and a solid two-part surname; useful for a frontier contact.\n- **Mirelle Ashworth**: Soft opening and a grounded ending; keep the surname for a household rather than a profession.\n- **Orla Reedwatch**: Short given name and a watchpost compound; distinguish Orla from the other contacts.\n- **Joren Hillward**: A concise name with a place-related surname; useful for a scout or courier.",
    lore: "### Culture & Naming Conventions\nA shared fantasy style can combine soft given names with compound surnames connected to places, trade or household history.\n\n### Structure & Components\n- Vary the opening sounds in a cast so characters do not sound alike.\n- Reuse surname stems when characters genuinely share a household or community.\n\n### Usage Suggestions\n- Pin three names for the session, then refresh the rest.\n- Copy the shortlist and paste names into your existing campaign notes; an unused name does not need a Character entry.",
    labels: ["fantasy-name", "name-generator", "imported-draft"],
    status: "draft",
  },
  "dnd-npc": {
    type: "character",
    title: "Elowen Ashford",
    summary:
      "A chaotic neutral half-elf rogue. Needs someone expendable to retrieve a sealed ledger from the harbour master's office before midnight.",
    content:
      "### The Six Elements\n- **Immediate Want**: Needs someone expendable to retrieve a sealed ledger from the harbour master's office before midnight.\n- **Physical Mannerism**: Keeps one thumb hooked in her belt while scanning every doorway.\n- **Sharp Contradiction**: A sharp-tongued fence who quietly pays off the debts of dockside apprentices.\n- **Relationship Hook**: Owes a favour to a disgraced watch captain who still holds her real name.\n- **Sensory Tag**: Smells of damp saltwool and cheap clove oil; speaks in clipped, unhurried sentences.\n- **Knowledge & Secrets**: Knows which warehouse guards take coin; does not know the ledger is a forgery; will never reveal the stolen signet ring sewn into her cloak lining.\n\n### Table Delivery\nIntroduce Elowen through her saltwool scent and doorway-scanning habit before she names the midnight ledger job. Let her dry generosity toward an apprentice show through if the party presses her terms.",
    lore: "### At a Glance\n- **Class / Archetype**: Rogue / Level 4\n- **Table Rating**: CR 2\n- **Ancestry**: Half-Elf\n- **Background**: Criminal\n- **Role**: Rogue\n- **Immediate Want**: Needs someone expendable to retrieve a sealed ledger from the harbour master's office before midnight.\n- **Mannerism / Vocal Tell**: Keeps one thumb hooked in her belt while scanning every doorway.\n- **Contradiction**: A sharp-tongued fence who quietly pays off the debts of dockside apprentices.\n- **Relationship Hook**: Owes a favour to a disgraced watch captain who still holds her real name.\n- **Sensory Tag**: Smells of damp saltwool and cheap clove oil; speaks in clipped, unhurried sentences.\n- **Knowledge & Secrets**: Knows which warehouse guards take coin; does not know the ledger is a forgery; will never reveal the stolen signet ring sewn into her cloak lining.\n- **Moral Stance**: Chaotic Neutral\n\n### Faction Connection\nThe Lantern Guild, smugglers who treat harbour tariffs as an optional suggestion.",
    labels: [
      "table-card",
      "rogue",
      "rpg-character",
      "npc-generator",
      "imported-draft",
    ],
    status: "active",
  },
  "pantheon-generator": {
    type: "faction",
    title: "The Silent Maw",
    summary:
      "A collection of deities bound by the theme of cosmic balance in a classic fantasy world with shadow at its center.",
    content:
      "### Origin & Dogma\nThe oldest texts describe these deities emerging not at the beginning of time but at its first break — the moment when cosmic balance entered the cosmos and forced a division of responsibility.\n\n### Pantheon Structure\nThe pantheon consists of 3 deities:\n1. **Vaelor**: Represents the domain of Shadow.\n2. **Kaelith**: Serves as a rival claimant challenging the old order.\n3. **Morgath**: Serves as a neutral arbiter holding the balance.\n\n### Divine Alliances & Rivalries\n- **Vaelor** is allied with **Morgath**, but stands in direct opposition to **Kaelith**.\n- **Kaelith** seeks to overthrow the established order of the other deities.",
    lore: "### At a Glance\n- **Pantheon Name**: The Silent Maw\n- **Conflict Theme**: Cosmic Balance\n- **Worshippers**: Mystery Cult\n- **Hidden Problem**: A sealed relic from the pantheon's founding pact has cracked, weakening the oaths sworn in their name.\n- **Immediate Hook**: Two rival temples in the same city have declared the same holy day, and both demand the streets.\n\n### Deities of the Pantheon\n- **Vaelor**: The primary deity of Shadow.\n- **Kaelith**: Known as a rival claimant challenging the old order.\n- **Morgath**: Known as a neutral arbiter holding the balance.\n\n### Clergy & Temples\n- **Clergy Roles**: Rotating stewards hold office for one lunar cycle, splitting duties between public alms and sealed tribunal judgements.\n- **Temples & Shrines**: Vaulted sanctuaries sit beside busy markets, backed by modest wayside shrines along trade routes.\n\n### Rumours & Legends\n- One of the pantheon's sacred relics was pawned decades ago and now sits in a noble's private vault.\n- The high priests of rival deities are meeting in secret to avert an open schism.\n\n### Entity Seeds\n- **👥 Mystery Cult**: A major temple order or mystery cult dedicated to the worship of the pantheon.",
    labels: ["rpg-pantheon", "pantheon-generator", "imported-draft"],
    status: "active",
  },
  "god-generator": {
    type: "character",
    title: "Oros, the Light of Dawn",
    summary:
      "A god of first light and second chances, whose worshippers dispute who deserves sanctuary.",
    content:
      "### Deity Description\nOros is depicted as a traveller holding a bronze lamp. Shrines stand beside city gates and at east-facing windows.\n\n### Divine Portfolio\nOros governs the first light and the chance to begin again. Pilgrims seek courage to return home, acknowledge a wrong or start a new trade.\n\n### Worship & Cults\nHouseholds light a lamp before dawn and offer a place at the breakfast table to strangers. The gate priests keep lists of people who need shelter, but a wealthy order claims only initiated citizens may receive the blessing.",
    lore: "### At a Glance\n- **Deity Type**: God\n- **Primary Domain**: Light\n- **Worshippers**: Folk Devotion\n- **Sacred Symbol**: A bronze lamp with a split flame.\n- **Secret**: The oldest shrine's founding oath granted sanctuary to everyone, but the gate order has removed that passage from its copy.\n- **Immediate Hook**: Lamps have begun lighting themselves at the windows of people refused sanctuary.\n\n### Rituals & Taboos\n- **Ritual**: Share the dawn flame with a neighbour or traveller.\n- **Taboo**: Never extinguish the lamp of someone seeking refuge.\n\n### Myths & Legends\nOros lit the first lamp from a traveller's hearth and carried it through the longest night. Every new fire thereafter was borrowed, never owned.\n\n### Adventure Hooks\n- The gate priests hire the party to investigate the unexplained lamps before the next public rite.\n- A household keeper has found the original oath and needs protection while the clergy debate whether to read it aloud.",
    labels: ["rpg-deity", "deity-generator", "imported-draft"],
    status: "active",
  },
  "ship-generator": {
    type: "location",
    title: "CSV Meridian",
    summary:
      "A worn freighter operating under a registry that does not quite hold up to scrutiny.",
    content:
      "## Core Concept\nThe Meridian is a small crew freighter in worn condition - functional, lived-in, and carrying more history than its logbook admits. Independent in name, it earns its living on routes other captains decline.\n\n## First Look\nThe approach is all geometry - hard angles, running lights on slow rotation, hull plating scarred by re-entry or something worse. The docking bay smells of recycled air and machine oil.\n\n## History\nThe Meridian has served as a freighter long enough that its original documentation no longer tells the whole story. The current operator holds the registration, though how that arrangement came about is a matter of some discretion.",
    lore: "### Ship Profile\n- **Class**: Freighter / Small crew ship\n- **Condition**: Worn - lived-in, functional but showing age\n- **Owner / Affiliation**: Independent operator\n- **Current Mission**: Cargo delivery - manifest details undisclosed\n- **Crew Complement**: Mixed-species crew\n- **Tone**: Tense\n\n### Key Zones\n- **🚀 Cargo Hold**: The real story is in here - if you know how to look\n- **🚀 Bridge**: Small, cluttered, with a pilot who watches the rear sensors\n- **🚀 Crew Quarters**: Three bunks for four people; someone is sleeping in shifts\n\n### Complication\nThe cargo manifest lists machine parts. The hold contains neither machines nor parts. The crew is managing it, but the window is narrowing.\n\n### Secret\nThe ship was declared lost seven years ago. The captain has a very good reason for keeping it that way.\n\n### Adventure Hooks\n- The party learns the manifest is fiction - and they are the only ones who can act before the ship jumps\n- Someone on the docks knows the ship's real registration history and is selling that information\n- A faction needs something delivered to a location only the Meridian's captain knows how to reach",
    labels: ["rpg-ship", "rpg-location", "ship-generator", "imported-draft"],
    status: "draft",
  },
  "news-sheet-generator": {
    type: "note",
    title: "The Gutter Signal - Issue 47",
    summary:
      "A pirate-press street screamsheet whose lead story about a district blackout carefully avoids naming the corporation that caused it.",
    content:
      "# The Gutter Signal\n*Read it before they deny it - Issue No. 47*\n\n## BLACKOUT HITS THE STACKS - GRID AUTHORITY BLAMES 'MAINTENANCE'\nFour blocks went dark at 0300 and stayed dark until the private towers came back online first. The Grid Authority calls it scheduled maintenance. Nobody in the Stacks was told about a schedule.\n\n### Notices & Classifieds\n- LOST: one courier bag, contents personal. Generous reward, no questions asked.\n\n### Word on the Street\n- Someone has been buying up debts around the old quarter - quietly, and at full price",
    lore: "",
    labels: ["rpg-handout", "news-sheet-generator", "imported-draft"],
    status: "draft",
  },
  "dungeon-generator": {
    type: "location",
    kind: "dungeon",
    title: "The Submerged Vault of Sunken Runes",
    summary:
      "An ancient flooded dwarven temple whose inner sanctum preserves an active celestial beacon.",
    content:
      "## History & Original Purpose\nEight centuries ago dwarven pilgrims built a sanctuary around a celestial beacon. Refugees sealed the lower vault during the Dragon War, then subterranean rivers flooded the chambers.\n\n## Current State & Function\nTwo clans now need the remaining dry ground. Goblins hold the gate; kobold miners have reached the old maintenance channel. The next surge will flood that channel unless someone opens the inner sluice.\n\n## Signature Feature\nThe Levitating Sunstone hangs above an inverted fountain, illuminating the central hall. Its reflection shows a second door invisible from the stairs.\n\n## Key Sectors & Layout\n\n### Sector 1: The Guarded Gateway\nFortified entrance halls contain a sagging lintel and a safe raised walkway. Fresh scuffs along the wall show how the goblins avoid the pressure plates.\n\n### Sector 2: The Inverted Fountain\nA half-flooded hall with the Sunstone overhead. A stair descends to the inner shrine, while a maintenance hatch opens into the drain gallery.\n\n### Sector 3: The Drain Gallery\nThe kobolds hold the narrow gallery and have wedged its sluice shut. The old inspection ledge provides a route around the flooded passage if travellers move slowly.\n\n### Sector 4: The Deep Arcana Vault\nWarding circles surround a sealed pedestal; the reflected door in the fountain is a shortcut into the chamber. The cracked lower ward pulses whenever water touches it.\n\n## Faction Situation\nThe goblins want to shelter their families above the next flood. The kobolds want to recover an ancient survey tool before their tunnel floods.\n\n### The Reedbone Clan\n**Identity:** Goblin refugees. They welcome travellers who bring food but distrust anyone wearing mining gear.\n**Goal:** Keep a dry refuge.\n**Drive:** Protect their dependants.\n**Obstacle:** The kobolds control the sluice.\n**Origin:** Fled fighting in the upper tunnels.\n**Belief:** The Sunstone protects those who shelter beneath it.\n**Territory:** Gate and fountain.\n**Strength:** Knowledge of the old traps.\n**Leader:** Rill Moss, who will trade safe passage for repairing the sluice.\n**Notable:** Ketta, a scout who knows the reflected door.\n**Relationship:** Resents the kobolds but needs their engineering.\n\n### The Copperclaw Crew\n**Identity:** Kobold surveyors. Skilled engineers, but impatient with negotiation.\n**Goal:** Retrieve the survey tool and leave.\n**Drive:** Earn enough to return home.\n**Obstacle:** No access to the inner shrine.\n**Origin:** Followed a dwarven maintenance map.\n**Belief:** The shrine's light is a warning, not a blessing.\n**Territory:** Drain Gallery.\n**Strength:** Pumps and climbing gear.\n**Leader:** Vek Coil, prepared to reopen the sluice in exchange for a guided visit.\n**Notable:** Til, who can read the warding marks.\n**Relationship:** Assumes the goblins are deliberately blocking rescue.",
    lore: "### Dungeon Layout\nGateway to Fountain to Deep Arcana Vault; Fountain to Drain Gallery to Vault through the inspection ledge. Reveal the shortcut through the reflected door when someone examines the fountain.\n\n### Central Secret / Boss Mystery\nThe Sunstone is part of the seal around an elemental planar core. The core is harmless if the lower ward stays dry. Removing the Sunstone before draining the vault releases it.\n\n### Hazards & Traps\n- Pressure-plate needles deliver paralysing wyvern venom. Bent needles near the gate and the goblin walkway warn of the trap.\n- The next surge arrives after two exploration turns; open the sluice or rig a pump to keep the lower ward dry.\n\n### Treasures & Artifacts\n- A bronze survey tool in the vault reveals the reflected door; the kobolds need it.\n- Offering coins rest on a dry shelf and can be removed without disturbing the seal.\n\n### Adventure Hooks & Rumours\n- A riverside village seeks the source of warm, glowing floodwater.\n- Both clans offer access if the party helps reopen the sluice. If ignored, the kobolds force it open and flood the goblin route.",
    labels: ["dungeon", "location", "dungeon-generator", "imported-draft"],
    status: "draft",
  },
  "adventure-generator": ADVENTURE_DRAFT,
  "adventure-idea-generator": ADVENTURE_DRAFT,
  tome: {
    type: "item",
    title: "The Drowned Liturgy of the Fen Gate",
    summary:
      "An annotated liturgy kept at Reed Priory describes a bell rite for a submerged shrine.",
    content:
      "### Physical Description & Format\nAn illuminated vellum folio bound in damp-stained calfskin and rusted iron clasps. The lower edges of three leaves are trimmed; a blue wash marks each tide table.\n\n### Provenance & Transmission\nSister Velin compiled the liturgy during the Second Age of Strife to record a shrine's flood rites. One annotated copy survives in the Reed Priory archive. A later copyist removed the names of the gate keepers.\n\n### Contents & Revelations\nThe text purports to describe how a bronze bell opens the shrine's gate at high tide.\n\n> *\"Ring at the full water, and the gate shall yield to the faithful. Let the keeper stand where the bird faces east.\"*\n\nThe east-facing bird is a painted heron in the margins. The bell instruction sits above an erased line, and the tide diagrams mark low water in blue. A separate gate log could confirm which operation the diagrams describe.\n\n### Risks & Costs of Study\n- **Primary hazard (Supernatural / Entity Attraction):** Speaking the corrupted instruction beside the gate raises the water inside the shrine.\n- **Social / Legal:** The priory limits access to supervised reading sessions, and a rival collector wants the annotated copy.\n- **Mental:** The repeated formula tempts readers to accept the later text without checking the damaged pages.\n\n### Adventure Hooks\n1. The archivist offers access if the investigators recover the missing gate log from a river pilot's estate.\n2. A collector offers to pay for a copy, but intends to ring the bell before the flood recedes.\n3. The party can reach the submerged shrine by following the painted heron marks on the old floodwall.",
    lore: "### At the Table Reference\nGive the visible excerpt and trimmed edges before explaining the erased line. The tide table and independent gate log both point to low water.\n\n### Ground Truth for the GM\n- **What the Book Claims:** The bell opens the gate at high tide.\n- **The Deception / Flaw:** A copyist reversed the timing to prevent rival pilgrims entering safely.\n- **The Objective Truth:** The bell releases a drainage sluice at low water; using it at high tide admits water instead.\n- **Actionable Clue:** The blue low-water marks align with the painted heron; the gate log records low-water bell tests.\n\n### Connected Entities\n- **Sister Velin** (Author / Compiler): Recorded the original rite.\n- **Reed Priory** (Current Custodian / Archive): Restricts access to the surviving annotated copy.\n- **Silver Lamp Society** (Interested Faction): Wants exclusive control of the shrine.\n- **Fen Gate** (Associated Location): Holds the bell and sluice.\n\n### Quick Checks & Mechanics\n- **Deciphering:** Read the High Gothic script or employ a translator. A second source confirms the tide notation.\n- **The Failure Condition:** Ringing at high tide opens the intake, flooding the lower shrine over two exploration turns.\n- **Safe Handling:** Translate at the archive; inspect the tide and gate log before trying the instruction.",
    labels: ["tome-generator", "forbidden-book", "liturgy", "item"],
    status: "draft",
  },
};

let cachedPointCrawlDraft: GeneratorOutput | null = null;
export function getSlugDraft(slug: ValidSlug): GeneratorOutput | null {
  if (slug !== "point-crawl") {
    return Object.prototype.hasOwnProperty.call(slugDrafts, slug)
      ? (slugDrafts[slug] ?? null)
      : null;
  }
  return (cachedPointCrawlDraft ??= generatePointCrawlLocal({
    genre: "Classic Fantasy",
    scale: "Wilderness",
    pointCount: 8,
    density: "Balanced branching",
    dangerLevel: "Moderate / Hazardous",
    secretFrequency: "Standard (1-2 secret routes)",
    instruction:
      "A mist-choked pilgrimage trail climbing through flooded watchtowers and basalt ravines toward the Sunken Reliquary.",
  }) as GeneratorOutput);
}
