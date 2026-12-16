import { describe, expect, it } from "vitest";
import { classifyEntityForVisuals } from "../src/entity-classification";
import { resolveEntitySilhouette } from "../src/silhouettes";

describe("resolveEntitySilhouette Heuristic Inference", () => {
  it("honors explicit entity.silhouette override immediately", () => {
    const match = resolveEntitySilhouette({
      title: "Random Knight",
      silhouette: "cyberpunk-hacker-female",
    });
    expect(match.id).toBe("cyberpunk-hacker-female");
  });

  it("resolves female gothic vampire from title and labels", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Carmilla, Countess of Karnstein",
        labels: ["vampire", "noble", "undead"],
        content: "A blood-drinking aristocratic countess of the old world.",
      },
      { worldTheme: "gothic" },
    );
    expect(match.id).toBe("gothic-vampire-female");
  });

  it("resolves male fantasy warrior from labels and sword keywords", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Sir Gareth the Bold",
        labels: ["knight", "fighter"],
        kind: "NPC",
        content:
          "A veteran warrior clad in full plate armor wielding a broadsword.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("fantasy-warrior-male");
  });

  it("resolves the male fantasy shaman from totem and antler cues", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Old Bram Antlerhorn",
        labels: ["shaman", "elder"],
        kind: "NPC",
        content:
          "A tribal shaman in an antlered headdress who speaks to the spirits with a totem staff.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("fantasy-shaman-male");
  });

  it("resolves the female fantasy shaman from feather and spirit cues", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Judit Featherbraid",
        labels: ["shaman", "seer"],
        kind: "NPC",
        content:
          "A tribal shaman who walks among the spirits, wearing a feathered headband and beads. She is the clan's medicine woman.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("fantasy-shaman-female");
  });

  it("keeps legacy druid and oracle cues on the matching shaman silhouettes", () => {
    const male = resolveEntitySilhouette(
      { type: "character", labels: ["druid"] },
      { worldTheme: "fantasy" },
    );
    const female = resolveEntitySilhouette(
      { type: "character", labels: ["oracle"] },
      { worldTheme: "fantasy" },
    );

    expect(male.id).toBe("fantasy-shaman-male");
    expect(female.id).toBe("fantasy-shaman-female");
  });

  it("keeps ordinary wizards and witches on their own silhouettes", () => {
    const wizard = resolveEntitySilhouette(
      {
        type: "character",
        title: "Aldric the Archmage",
        labels: ["wizard"],
        kind: "NPC",
        content: "A male wizard in flowing robes who studies arcane magic.",
      },
      { worldTheme: "fantasy" },
    );
    expect(wizard.id).toBe("fantasy-caster-male");
  });

  it("resolves alien scientist in a sci-fi world context", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Overseer Xylar",
        labels: ["alien", "researcher", "scholar"],
        kind: "Specialist",
        content:
          "Conducting biological analysis in the extraterrestrial laboratory.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-scientist-alien");
  });

  it("resolves western gunslinger for outlaw in western theme", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Silas Vance",
        labels: ["outlaw", "gunslinger", "drifter"],
        content: "A feared bounty hunter with a quick draw revolver.",
      },
      { worldTheme: "western" },
    );
    expect(match.id).toBe("western-gunslinger-male");
  });

  it("resolves dire beast for creature entity", () => {
    const match = resolveEntitySilhouette(
      {
        type: "creature",
        title: "Shadow Worg",
        labels: ["beast", "hound", "feral"],
        content:
          "A large quadruped predator with glowing red eyes and lethal fangs.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("creature-beast-quadruped");
  });

  it("resolves eldritch aberration for cosmic horror creature", () => {
    const match = resolveEntitySilhouette(
      {
        type: "creature",
        title: "Lurker from the Deep",
        labels: ["eldritch", "horror", "tentacles"],
        content:
          "An ancient monstrosity rising from the void with writhing limbs.",
      },
      { worldTheme: "cosmic-horror" },
    );
    expect(match.id).toBe("creature-horror-aberrant");
  });

  it("resolves fortress / citadel for location entities", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Ironhold Fortress",
        labels: ["castle", "keep", "stronghold"],
        content: "An impenetrable stone citadel commanding the mountain pass.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-citadel-castle");
  });

  it("resolves fantasy village for rural hamlet location", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Oakhaven Village",
        labels: ["hamlet", "cottage", "settlement"],
        content:
          "A quiet farming community with thatched roof huts and a water mill.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-fantasy-village");
  });

  it("resolves fantasy kingdom for a realm location", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Kingdom of Valoria",
        labels: ["kingdom", "realm", "monarchy"],
        content:
          "A sovereign high realm spanning across mountain passes and fortified river valleys.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("fantasy-location-kingdom");
  });

  it("resolves fantasy province for a regional domain location", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Western Province",
        labels: ["province", "region", "fiefdom"],
        content: "A regional domain bordered by rolling hills and watchtowers.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("fantasy-location-province");
  });

  it("resolves fantasy sailing ship for a galleon vessel location", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "The Sea Dragon",
        labels: ["ship", "galleon", "sailing-ship"],
        content:
          "A majestic three-masted wooden galleon sailing the stormy archipelago.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("fantasy-location-sailing-ship");
  });

  it("does not assign sailing ship location silhouette to an item or character", () => {
    const match = resolveEntitySilhouette(
      {
        type: "item",
        title: "Ship in a Bottle",
        labels: ["relic", "curio"],
        content:
          "A delicate glass miniature containing an enchanted model ship.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.category).toBe("item");
    expect(match.id).not.toBe("fantasy-location-sailing-ship");
  });

  it("resolves a fantasy treasure map for a note", () => {
    const match = resolveEntitySilhouette(
      {
        type: "note",
        title: "Map of the Sunken Vault",
        labels: ["map", "treasure"],
        content: "A parchment chart marks the expedition route.",
      },
      { worldTheme: "fantasy" },
    );

    expect(match.id).toBe("fantasy-note-treasure-map");
  });

  it("resolves a sci-fi star chart for a note", () => {
    const match = resolveEntitySilhouette(
      {
        type: "note",
        title: "Survey Star Chart",
        labels: ["navigation", "astrogation"],
        content: "The plotted route marks the next stellar survey.",
      },
      { worldTheme: "scifi" },
    );

    expect(match.id).toBe("scifi-note-star-chart");
  });

  it("resolves a sci-fi solar storm as an event", () => {
    const match = resolveEntitySilhouette(
      {
        type: "event",
        title: "The Helios Solar Storm",
        labels: ["solar", "storm", "radiation"],
        content: "A stellar flare bathed the orbital station in radiation.",
      },
      { worldTheme: "scifi" },
    );

    expect(match.id).toBe("scifi-event-solar-storm");
  });

  it("resolves a stellar republic as a sci-fi faction", () => {
    const match = resolveEntitySilhouette(
      {
        type: "faction",
        title: "The Orphean Stellar Republic",
        labels: ["republic", "federation", "senate"],
        content: "A galactic civic union governed by an elected senate.",
      },
      { worldTheme: "scifi" },
    );

    expect(match.id).toBe("scifi-faction-stellar-republic");
  });

  it("does not assign note artwork to an item that mentions a map", () => {
    const match = resolveEntitySilhouette(
      {
        type: "item",
        title: "Map Case",
        labels: ["map"],
        content: "A case that protects a parchment chart on an expedition.",
      },
      { worldTheme: "fantasy" },
    );

    expect(match.category).toBe("item");
  });

  it("keeps semantic inference for unrecognised custom entity types", () => {
    const match = resolveEntitySilhouette(
      {
        type: "parchment",
        title: "Map of the Sunken Vault",
        labels: ["map", "treasure"],
        content: "A parchment chart marks the expedition route.",
      },
      { worldTheme: "fantasy" },
    );

    expect(match.id).toBe("fantasy-note-treasure-map");
  });

  it("does not apply a character baseline to custom types", () => {
    const match = resolveEntitySilhouette(
      {
        type: "custom-record",
        labels: ["chart"],
      },
      { worldTheme: "fantasy" },
    );

    expect(match.id).toBe("fantasy-note-treasure-map");
  });

  it("resolves fantasy town for fortified walled settlement", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Highgate Borough",
        labels: ["town", "city", "walled-town"],
        content:
          "A busy market town protected by stone battlements and towers.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-fantasy-town");
  });

  it("resolves inn & tavern for taverns and pubs", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "The Drunken Griffin Tavern",
        labels: ["inn", "pub", "alehouse"],
        content: "A warm roadside inn serving spiced mead by the hearth.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-inn-tavern");
  });

  it("resolves wizard tower for arcane spires", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Spire of Celestial Spheres",
        labels: ["tower", "observatory", "arcane-spire"],
        content:
          "A twisting stone tower surrounded by levitating astral rings.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-wizard-tower");
  });

  it("resolves dungeon & crypt for subterranean catacombs", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "The Sunken Catacombs",
        labels: ["dungeon", "crypt", "catacomb", "tomb"],
        content:
          "Dark stone corridors littered with bones beneath the ruined chapel.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-dungeon-crypt");
  });

  it("resolves port & harbor for coastal docks", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Kraken Cove Marina",
        labels: ["port", "harbor", "dock", "pier"],
        content:
          "A salty harbor packed with merchant galleons and fishing boats.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-port-harbor");
  });

  it("resolves temple & shrine for sacred sanctuaries", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "The Grand Solarium Shrine",
        labels: ["temple", "shrine", "sanctuary"],
        content: "A radiant marble temple dedicated to the Solar Archons.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-temple-shrine");
  });

  it("resolves faction heraldry for faction entities", () => {
    const match = resolveEntitySilhouette(
      {
        type: "faction",
        title: "The Golden Crest Guild",
        labels: ["guild", "nobility", "empire"],
        content:
          "An ancient alliance bearing the imperial banner and royal crest.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("faction-insignia-crest");
  });

  it("resolves event category for event entities even with sparse metadata", () => {
    const match = resolveEntitySilhouette(
      {
        type: "event",
        title: "Something Happened",
        labels: [],
        content: "",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.category).toBe("event");
  });

  // Generator share results carry the route slug (e.g. "dungeon-generator",
  // "quest", "encounter") as `type`, not a SilhouetteCategory — these confirm
  // that classification, not just the generic vault-entity types above.
  it("categorizes a dungeon-generator result as a location, not the character default", () => {
    const match = resolveEntitySilhouette({
      type: "dungeon-generator",
      title: "The Sunken Vault",
    });
    expect(match.category).toBe("location");
  });

  it("categorizes quest and encounter generator results as events", () => {
    expect(
      resolveEntitySilhouette({
        type: "quest",
        title: "The Vanished Caravan",
      }).category,
    ).toBe("event");
    expect(
      resolveEntitySilhouette({
        type: "encounter",
        title: "Ambush at Dusk",
      }).category,
    ).toBe("event");
  });

  it("falls back to generic silhouette when no specific metadata matches", () => {
    const match = resolveEntitySilhouette({
      title: "Unknown Entity",
    });
    expect(match.archetype).toBe("generic");
  });
});

describe("Iconic Fantasy NPC Silhouette Resolution", () => {
  it("resolves innkeeper / barkeep for tavern hosts", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Barnaby the Barkeep",
        labels: ["innkeeper", "tavern"],
        content: "Pouring ale for travelers by the hearth.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("character-npc-innkeeper");
  });

  it("resolves tavern server / barmaid for tavern servers", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Marta the Barmaid",
        labels: ["server", "waitress", "female"],
        content: "Carrying flagons and serving mead across the pub.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("character-npc-barmaid");
  });

  it("resolves wandering bard / minstrel for musicians", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Lyra Stringsong",
        labels: ["bard", "minstrel", "musician"],
        content: "Playing a lute at the tavern.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("character-npc-bard");
  });

  it("resolves noble lord / magistrate for male aristocrats", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Lord Chancellor Vane",
        labels: ["noble", "magistrate", "male"],
        content: "Issuing decrees from the grand manor.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("character-npc-noble-male");
  });

  it("resolves noble lady / aristocrat for female nobles", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Lady Genevieve",
        labels: ["noble", "aristocrat", "female"],
        content: "An influential duchess holding court in high society.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("character-npc-noble-female");
  });

  it("resolves town guard / sentry for watchmen", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "City Watch Sentry",
        labels: ["guard", "watchman", "sentry"],
        content: "Patrolling the battlements with a halberd.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("character-npc-guard");
  });

  it("resolves blacksmith / armorer for forge metalworkers", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Thorin Smith",
        labels: ["blacksmith", "armorer", "male"],
        content: "Hammering red-hot iron on the anvil at the forge.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("character-npc-blacksmith");
  });

  it("resolves traveling merchant / trader for caravan peddlers", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Garrick Trader",
        labels: ["merchant", "peddler", "caravan"],
        content: "A traveling vendor selling foreign wares and curiosities.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("character-npc-merchant");
  });

  it("resolves alchemist / apothecary for potionmakers", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Apothecary Helga",
        labels: ["alchemist", "apothecary", "herbalist"],
        content: "Brewing healing potions and remedies in glass vials.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("character-npc-alchemist");
  });

  it("resolves village priest / friar for holy clergy", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Father Francis",
        labels: ["priest", "friar", "monk", "male"],
        content: "Offering holy blessings in the village chapel.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("character-npc-priest");
  });

  it("resolves scholar / scribe for librarians and chroniclers", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Scribe Aldous",
        labels: ["scholar", "scribe", "librarian"],
        content: "Cataloging ancient manuscripts and chronicles.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("character-npc-scholar");
  });

  it("resolves peasant farmer for rural commoners", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Old Farmer Giles",
        labels: ["farmer", "peasant", "villager"],
        content: "Harvesting wheat with a pitchfork in the fields.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("character-npc-farmer");
  });

  it("resolves street urchin / pickpocket for scamps and beggars", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Pip the Urchin",
        labels: ["urchin", "pickpocket", "thief"],
        content: "A street beggar and clever pickpocket in the alleys.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("character-npc-urchin");
  });

  it("resolves village elder / matriarch for community leaders", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Village Matriarch Elspeth",
        labels: ["elder", "matriarch", "ancestor"],
        content: "The respected elder guiding the town council.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("character-npc-elder");
  });
});

describe("Iconic Fantasy Location Silhouette Resolution", () => {
  it("resolves market square / bazaar for trading plazas", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Grand Bazaar Plaza",
        labels: ["market", "stalls", "commerce"],
        content: "Vibrant trade district with merchants and open-air booths.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-market-square");
  });

  it("resolves blacksmith forge & armory for smithies", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Ironhearth Smithy",
        labels: ["blacksmith", "armory", "smithy"],
        content:
          "A roaring forge where weaponsmiths hammer weapons on an anvil.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-blacksmith-forge");
  });

  it("resolves city gate & portcullis for fortified entrances", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Iron Gatehouse",
        labels: ["gate", "city-gate", "portcullis"],
        content:
          "The fortified entrance gate with a heavy iron portcullis and ramparts.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-city-gate");
  });

  it("resolves guardhouse & jail for constabularies and cells", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "The Town Constabulary",
        labels: ["guardhouse", "jail", "prison"],
        content: "Stone barracks and dungeon cells holding prisoners.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-guardhouse-jail");
  });

  it("resolves town hall / guildhall for civic council buildings", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Civic Council Guildhall",
        labels: ["townhall", "guildhall", "civic"],
        content: "Grand assembly building where the town council holds court.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-town-hall");
  });

  it("resolves thieves alley / slums for underworld tenements", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Shadow Cut Alley",
        labels: ["alley", "slums", "thieves"],
        content: "A dangerous backstreet alley in the underworld shanties.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-slums-alley");
  });

  it("resolves stone river bridge for river crossings", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Old River Causeway",
        labels: ["bridge", "river", "stone-bridge"],
        content:
          "A stone-bridge crossing the rushing waterway with a tollhouse.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-river-bridge");
  });

  it("resolves windmill & granary for grain mills and rural silos", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Highlands Granary",
        labels: ["windmill", "mill", "granary"],
        content:
          "A rustic flour-mill and granary silo surrounded by wheat farms.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-windmill");
  });

  it("resolves apothecary & herb shop for potion dispensaries", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "The Mandrake Apothecary",
        labels: ["apothecary", "alchemist-shop", "potions"],
        content: "A fragrant herb shop selling healing potions and tinctures.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-apothecary-shop");
  });

  it("resolves noble manor & estate for aristocratic villas", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Vanderbilt Manor Estate",
        labels: ["manor", "estate", "villa"],
        content:
          "An opulent aristocratic mansion with courtyards and manicured grounds.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-noble-manor");
  });

  it("resolves arena & fighting pit for gladiatorial colosseums", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "The Bloodsand Colosseum",
        labels: ["arena", "colosseum", "fighting-pit"],
        content:
          "A massive fighting arena where gladiators duel before roaring stands.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-fighting-arena");
  });

  it("resolves grand archives & library for book scriptoriums", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Great Athenaeum Archives",
        labels: ["library", "archives", "scriptorium"],
        content:
          "Ancient repository preserving thousands of magical tomes and scrolls.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-grand-library");
  });

  it("resolves bathhouse & thermal springs for thermal baths", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Imperial Thermae Baths",
        labels: ["bathhouse", "baths", "thermae"],
        content:
          "Natural thermal hot-springs and mineral steam baths for relaxation.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-bathhouse");
  });

  it("resolves city sewers & undercity for subterranean drainage canals", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Under-City Sluiceway",
        labels: ["sewers", "undercity", "subterranean"],
        content:
          "Dark subterranean drainage tunnels and sewer canals beneath the streets.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-city-sewers");
  });

  it("resolves waterfront docks for piers and harbor fisheries", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Saltwind Wharf & Pier",
        labels: ["docks", "pier", "wharf"],
        content:
          "Bustling waterfront docks and boardwalk filled with fisheries and ships.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-waterfront-docks");
  });

  it("resolves churchyard & parish chapel for sanctuary chapels", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "St. Jude Parish Churchyard",
        labels: ["churchyard", "chapel", "parish"],
        content:
          "A quiet countryside parish chapel surrounded by ancient graves.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-churchyard-cemetery");
  });

  it("resolves ancient ruins & fortress for fallen monoliths", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Fallen Monolith Ruins",
        labels: ["ruins", "ancient-ruins", "fallen-kingdom"],
        content:
          "Crumbled stone pillars and walls of a forgotten ancient fortress.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-ancient-ruins");
  });

  it("resolves enchanted forest for sylvan woodland groves", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Whispering Canopy Woods",
        labels: ["forest", "woods", "enchanted-forest"],
        content:
          "A sylvan woodland grove with giant trees and luminous mushrooms.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-enchanted-forest");
  });

  it("resolves subterranean cavern & cave for deep grottos", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Echoing Deep Grotto",
        labels: ["cavern", "cave", "grotto"],
        content:
          "A subterranean cave with hanging stalactites over an underground chasm.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-cavern-cave");
  });

  it("resolves mountain peak & eyrie for high summit crags", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Stormpeak Summit",
        labels: ["mountain", "peak", "cliffs"],
        content:
          "A jagged mountain summit with sheer precipice cliffs and an eagle eyrie.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-mountain-peak");
  });

  it("resolves murky swamp & bog for wetland mires", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Rotwater Quagmire",
        labels: ["swamp", "bog", "marsh"],
        content: "A murky mangrove mire and wetland bog shrouded in foul mist.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-swamp-bog");
  });

  it("resolves mage academy & observatory for arcane astronomical spires", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Astral Spires Observatory",
        labels: ["academy", "university", "observatory"],
        content:
          "Arcane academy with celestial spires and astronomical telescopes.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-mage-academy");
  });

  it("resolves haunted graveyard & necropolis for dark crypts and mausoleums", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "The Silent Necropolis",
        labels: ["graveyard", "necropolis", "mausoleum"],
        content:
          "A haunted cemetery filled with crypts, tombs, and crumbling headstones.",
      },
      { worldTheme: "gothic" },
    );
    expect(match.id).toBe("location-graveyard-necropolis");
  });

  it("resolves desert oasis & ruins for desert dune springs", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Mirage Springs Oasis",
        labels: ["oasis", "desert", "dunes"],
        content:
          "A lush freshwater pool with palms nestled among towering desert sand dunes.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-desert-oasis");
  });

  it("resolves volcanic caldera & forge for active craters and lava", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Mount Brimstone Caldera",
        labels: ["volcano", "caldera", "lava"],
        content:
          "An active volcanic crater bubbling with infernal magma and basalt chasms.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-volcano-caldera");
  });

  it("resolves frontier outpost & fort for border stockades and palisades", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Fort Redstone Outpost",
        labels: ["outpost", "fort", "palisade"],
        content:
          "A wooden palisade stockade and watchtower guarding the border frontier.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("location-frontier-outpost");
  });

  it("resolves kingdom & realm for royal realms and empires", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Kingdom of Valoria",
        labels: ["kingdom", "realm", "empire"],
        content: "A vast sovereign realm ruled by the high crown.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("fantasy-location-kingdom");
  });

  it("resolves province & duchy for regional fiefdoms and counties", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Duchy of Oakhaven",
        labels: ["province", "duchy", "county"],
        content: "A fertile northern province and feudal barony.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("fantasy-location-province");
  });

  it("resolves sailing ship & galleon for nautical vessels and frigates", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "The Sea Dragon",
        labels: ["ship", "galleon", "vessel"],
        content:
          "A three-masted wooden sailing galleon navigating the high seas.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("fantasy-location-sailing-ship");
  });
});

describe("Iconic Sci-Fi Character Silhouette Resolution", () => {
  it("resolves starship captain / commander for fleet officers", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Captain Travis",
        labels: ["captain", "officer", "commander"],
        content: "Commanding the starship fleet from the main bridge.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-captain-commander");
  });

  it("resolves heavy armored marine for exo-suit assault troopers", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Sgt. Vance",
        labels: ["marine", "soldier", "exo-suit"],
        content: "Heavy assault trooper in sealed powered combat armor.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-marine-soldier");
  });

  it("resolves starship engineer / mechanic for repair specialists", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Chief Engineer Novak",
        labels: ["engineer", "mechanic", "technician"],
        content: "Repairing plasma drive conduits with a fusion torch.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-engineer-mechanic");
  });

  it("resolves cyber-medic / field surgeon for doctors and triage healers", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Dr. Aris Thorne",
        labels: ["medic", "surgeon", "doctor"],
        content: "Scanning vital signs and running triage in the medical bay.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-field-medic");
  });

  it("resolves synthetic android for artificial chassis humanoids", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Unit 734 Synth",
        labels: ["android", "synth", "synthetic"],
        content: "An artificial android chassis with neural processing cores.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-android-synth");
  });

  it("resolves psionic / biotic operative for psychic espers", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Kaelen Vane",
        labels: ["psionic", "psychic", "esper"],
        content:
          "Channeling telekinetic force fields and psychic kinetic energy.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-psionic-operative");
  });

  it("resolves space trader / privateer for smugglers and cargo pilots", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Jax Corvo",
        labels: ["trader", "smuggler", "scoundrel"],
        content: "Hauling unregistered contraband in a rusty light freighter.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-trader-smuggler");
  });

  it("resolves starship astrogator for deep space navigators and cartographers", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Chief Astrogator Vance",
        labels: ["astrogator", "navigator", "surveyor"],
        content:
          "Experienced stellar cartographer in an explorer spacesuit consulting starcharts.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-navigator-astrogator");
  });
});

describe("Iconic Sci-Fi Ships, Vehicles & Locations Silhouette Resolution", () => {
  it("resolves scout ship / light freighter for transport starships", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "The Rusty Pelican",
        labels: ["freighter", "starship", "cargo"],
        content:
          "A worn interstellar light freighter hauling bulk cargo containers across trade lanes.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-ship-freighter");
  });

  it("resolves starfighter / interceptor for single-pilot combat craft", () => {
    const match = resolveEntitySilhouette(
      {
        type: "item",
        title: "X-7 Interceptor",
        labels: ["starfighter", "fighter", "interceptor"],
        content:
          "Single-pilot delta-wing assault fighter with dual laser cannons.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-ship-fighter");
  });

  it("resolves fleet dreadnought for capital warships", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Leviathan Battleship",
        labels: ["dreadnought", "warship", "capital-ship"],
        content:
          "Massive dreadnought warship bristling with broadside battery turrets.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-ship-dreadnought");
  });

  it("resolves tactical dropship for planetary troop transports", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Valkyrie Shuttle",
        labels: ["dropship", "shuttle", "transport"],
        content:
          "Armored planetary dropship with VTOL thrusters and deployment ramp.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-ship-dropship");
  });

  it("resolves combat mech for bipedal battle walkers", () => {
    const match = resolveEntitySilhouette(
      {
        type: "item",
        title: "Titan War Walker",
        labels: ["mech", "walker", "chassis"],
        content:
          "Bipedal armored assault mech with twin autocannons and missile pods.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-vehicle-mech");
  });

  it("resolves planetary rover for all-terrain surface crawlers", () => {
    const match = resolveEntitySilhouette(
      {
        type: "item",
        title: "Nomad Expedition Rover",
        labels: ["rover", "buggy", "all-terrain"],
        content:
          "Six-wheeled heavy surface rover with pressurized observation cabin.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-vehicle-rover");
  });

  it("resolves orbital space station for toroidal satellite platforms", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Port Helios Orbital",
        labels: ["station", "space-station", "orbital"],
        content:
          "Massive toroidal space station with rotating habitat ring and docking spire.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-location-space-station");
  });

  it("resolves asteroid mining outpost for deep-space quarries", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Belt Quarry 9",
        labels: ["asteroid", "mining", "outpost"],
        content:
          "Industrial mineral mining outpost carved into a craggy asteroid core.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-location-asteroid-base");
  });

  it("resolves planetary colony biodome for pressurized biospheres", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "New Eden Biosphere",
        labels: ["biodome", "dome", "colony"],
        content:
          "Geodesic planetary colony dome shielding a thriving metropolis.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-location-colony-dome");
  });

  it("resolves derelict space hulk for abandoned starship wrecks", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Wreck of the Chimera",
        labels: ["derelict", "wreck", "hulk"],
        content:
          "Cracked starship wreckage adrift in deep space with shattered ribs.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-location-derelict-hulk");
  });

  it("resolves starport hangar docking bay for arrival terminals", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Hangar Bay 4",
        labels: ["starport", "hangar", "docking-bay"],
        content:
          "Cavernous starport hangar bay with gantry cranes and open space doors.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-location-starport-bay");
  });

  it("resolves cryo-stasis chamber for suspended animation pods", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Vault of Sleepers",
        labels: ["stasis", "cryo", "hibernation"],
        content:
          "Row of cylindrical cryo stasis pods keeping colonists in deep freeze.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-location-stasis-chamber");
  });

  it("resolves fusion reactor core for antimatter power plants", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Antimatter Containment",
        labels: ["reactor", "core", "warp-core"],
        content:
          "Pulsing plasma fusion reactor core surrounded by magnetic containment coils.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-location-reactor-core");
  });

  it("resolves xenomorph alien predator for extraterrestrial stalkers", () => {
    const match = resolveEntitySilhouette(
      {
        type: "creature",
        title: "Apex Stalker",
        labels: ["xenomorph", "alien", "predator"],
        content:
          "Elongated biomechanical carapace with deadly claws and razor tail stalking the corridors.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-creature-xenomorph");
  });

  it("resolves hive drone insectoid for chitinous swarm beasts", () => {
    const match = resolveEntitySilhouette(
      {
        type: "creature",
        title: "Hive Brood Soldier",
        labels: ["swarm", "insectoid", "hive"],
        content:
          "Chitin-armored insectoid drone with scythe limbs and clicking mandibles.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-creature-swarm");
  });

  it("resolves security drone for automated surveillance sentries", () => {
    const match = resolveEntitySilhouette(
      {
        type: "creature",
        title: "Patrol Sentry 9",
        labels: ["drone", "sentry", "security"],
        content:
          "Hovering repulsor drone with glowing scanner eye patrolling the perimeter.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-construct-drone");
  });

  it("resolves plasma energy blade for beam sabers and laser weapons", () => {
    const match = resolveEntitySilhouette(
      {
        type: "item",
        title: "Thermal Plasma Cutter",
        labels: ["blade", "plasma", "weapon"],
        content:
          "Compact hilt projecting a focused energy beam capable of slicing through bulkheads.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-item-energy-blade");
  });

  it("resolves hyperspace jump gate for interstellar warp rings", () => {
    const match = resolveEntitySilhouette(
      {
        type: "location",
        title: "Orion Gate Station",
        labels: ["jumpgate", "warp", "portal"],
        content:
          "Massive accelerator ring pulsing with hyperspace energy for transit across sectors.",
      },
      { worldTheme: "scifi" },
    );
    expect(match.id).toBe("scifi-location-jump-gate");
  });
});

describe("Iconic Fantasy Faction and Event Silhouette Resolution", () => {
  it("resolves martial knight order for chivalric military factions", () => {
    const match = resolveEntitySilhouette(
      {
        type: "faction",
        title: "Order of the Silver Shield",
        labels: ["knights", "paladin", "martial", "order"],
        content:
          "A chivalric brotherhood of paladins dedicated to defending the frontier.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("fantasy-faction-martial-order");
  });

  it("resolves arcane wizard circle for mage guilds and colleges", () => {
    const match = resolveEntitySilhouette(
      {
        type: "faction",
        title: "Circle of the Astral Eye",
        labels: ["conclave", "arcane", "wizard", "college"],
        content:
          "An elite assembly of arcane scholars and astrologers studying cosmic runes.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("fantasy-faction-arcane-circle");
  });

  it("resolves shadow thieves guild for underworld syndicates", () => {
    const match = resolveEntitySilhouette(
      {
        type: "faction",
        title: "The Raven Claw Syndicate",
        labels: ["thieves", "underworld", "shadow", "guild"],
        content:
          "A secretive network of cutpurses, lockpicks, and underworld smugglers.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("fantasy-faction-thieves-guild");
  });

  it("resolves great battle / war for warfare and siege events", () => {
    const match = resolveEntitySilhouette(
      {
        type: "event",
        title: "The Siege of Highspire",
        labels: ["battle", "war", "siege", "campaign"],
        content:
          "The climactic battle where two mighty armies clashed beneath the citadel.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("fantasy-event-battle-war");
  });

  it("resolves arcane ritual / conjunction for celestial and magical events", () => {
    const match = resolveEntitySilhouette(
      {
        type: "event",
        title: "The Solar Conjunction",
        labels: ["ritual", "conjunction", "eclipse", "celestial"],
        content:
          "A rare cosmic alignment where wizards gathered at the ancient standing stones.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("fantasy-event-arcane-ritual");
  });

  it("resolves royal coronation / summit for diplomatic treaties and crownings", () => {
    const match = resolveEntitySilhouette(
      {
        type: "event",
        title: "The Coronation of Queen Yvaine",
        labels: ["coronation", "summit", "treaty", "council"],
        content:
          "The solemn crowning ceremony and signing of the grand alliance charter.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("fantasy-event-coronation-treaty");
  });

  it("resolves merchant trade league for commercial guilds and trading consortia", () => {
    const match = resolveEntitySilhouette(
      {
        type: "faction",
        title: "The Golden Scale Consortium",
        labels: ["merchant", "trade", "league", "commerce"],
        content:
          "A wealthy syndicate of traders, bankers, and galleon captains controlling sea trade.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("fantasy-faction-merchant-league");
  });

  it("resolves sacred holy order for temple inquisitions and divine churches", () => {
    const match = resolveEntitySilhouette(
      {
        type: "faction",
        title: "Order of the Radiant Sun",
        labels: ["church", "temple", "holy", "inquisition"],
        content:
          "A zealous religious brotherhood wielding flaming blades in defence of the faith.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("fantasy-faction-holy-order");
  });

  it("resolves cataclysm / falling ruin for disaster and apocalyptic events", () => {
    const match = resolveEntitySilhouette(
      {
        type: "event",
        title: "The Fall of Starspire",
        labels: ["cataclysm", "disaster", "ruin", "meteor"],
        content:
          "The tragic day a blazing comet struck the citadel and shattered the eastern ramparts.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("fantasy-event-cataclysm-ruin");
  });

  it("resolves grand festival / tournament for festive tourneys and tourney jousts", () => {
    const match = resolveEntitySilhouette(
      {
        type: "event",
        title: "The Midsummer Grand Joust",
        labels: ["festival", "tournament", "joust", "celebration"],
        content:
          "A grand carnival where knights clash in heraldic pavilions before thousands of onlookers.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("fantasy-event-festival-tournament");
  });

  it("resolves sylvan griffin for flying beast mounts", () => {
    const match = resolveEntitySilhouette(
      {
        type: "creature",
        title: "Highland Feathered Gryphon",
        labels: ["griffin", "gryphon", "beast", "eagle"],
        content:
          "A noble predator with razor talons, golden plumage, and a thunderous cry.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("fantasy-creature-griffin");
  });

  it("resolves multi-headed swamp hydra for serpentine regeneration monsters", () => {
    const match = resolveEntitySilhouette(
      {
        type: "creature",
        title: "Mire-Crawl Venomous Hydra",
        labels: ["hydra", "serpent", "monster", "swamp"],
        content:
          "A multi-headed reptilian terror lurking in the fen whose severed necks sprout twin heads.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("fantasy-creature-hydra");
  });

  it("resolves stone colossus for ancient megalith guardians and titans", () => {
    const match = resolveEntitySilhouette(
      {
        type: "creature",
        title: "Ancient Megalith Colossus",
        labels: ["colossus", "titan", "megalith", "golem"],
        content:
          "A towering animated titan composed of mossy granite slabs bound by primeval wards.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).toBe("fantasy-creature-stone-colossus");
  });
});

describe("resolveEntitySilhouette guarded prose classification", () => {
  it("ignores negated traits in prose so they do not override the entity", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Elara the Guard",
        labels: ["guard"],
        content:
          "She is a city watchman. She is not a vampire and never studied arcane wizardry.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).not.toContain("vampire");
    expect(match.id).not.toContain("caster");
  });

  it("ignores third-party role mentions in prose", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        title: "Bram the Smith",
        labels: ["smith"],
        content:
          "A village blacksmith. His brother is a famous wizard who met an orc necromancer.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).not.toContain("caster");
    expect(match.id).not.toContain("necromancer");
  });

  it("ignores hypothetical or rumoured creature traits in prose while matching asserted dragons", () => {
    const asserted = resolveEntitySilhouette(
      {
        type: "creature",
        content: "A winged dragon circles the mountain.",
      },
      { worldTheme: "fantasy" },
    );
    expect(asserted.id).toContain("dragon");

    const rumoured = resolveEntitySilhouette(
      {
        type: "creature",
        content: "Reportedly, a dragon exists.",
      },
      { worldTheme: "fantasy" },
    );
    expect(rumoured.id).not.toContain("dragon");

    const rumourFrame = resolveEntitySilhouette(
      { type: "creature", content: "Rumours say a dragon is nearby." },
      { worldTheme: "fantasy" },
    );
    expect(rumourFrame.id).not.toContain("dragon");

    for (const content of [
      "It is rumoured to be a dragon.",
      "It is supposedly a dragon.",
      "It is allegedly a dragon.",
    ]) {
      const uncertain = resolveEntitySilhouette(
        { type: "creature", content },
        { worldTheme: "fantasy" },
      );
      expect(uncertain.id, content).not.toContain("dragon");
    }

    const adjectiveRumoured = resolveEntitySilhouette(
      {
        type: "creature",
        content: "Rumoured dragon",
      },
      { worldTheme: "fantasy" },
    );
    expect(adjectiveRumoured.id).not.toContain("dragon");
  });

  it("preserves affirmative title-subject descriptions when no possessive prefix is used", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        content: "The lord is a vampire.",
      },
      { worldTheme: "gothic" },
    );
    expect(match.id).toContain("vampire");
  });

  it("preserves affirmative identity before negated, hypothetical, or departure spans", () => {
    const withoutBeard = resolveEntitySilhouette(
      { type: "character", content: "A wizard without a beard." },
      { worldTheme: "fantasy" },
    );
    expect(withoutBeard.id).toBe("fantasy-caster-male");

    const whoCouldHelp = resolveEntitySilhouette(
      { type: "character", content: "A wizard who could help the party." },
      { worldTheme: "fantasy" },
    );
    expect(whoCouldHelp.id).toBe("fantasy-caster-male");

    const hasLeft = resolveEntitySilhouette(
      { type: "character", content: "A wizard has left the city." },
      { worldTheme: "fantasy" },
    );
    expect(hasLeft.id).toBe("fantasy-caster-male");
  });

  it("preserves current identity before historical spans only", () => {
    const currentIdentity = resolveEntitySilhouette(
      { type: "character", content: "A wizard formerly served the king." },
      { worldTheme: "fantasy" },
    );
    expect(currentIdentity.id).toBe("fantasy-caster-male");

    const historicalIdentity = resolveEntitySilhouette(
      { type: "character", content: "He was formerly a wizard." },
      { worldTheme: "fantasy" },
    );
    expect(historicalIdentity.id).not.toBe("fantasy-caster-male");
  });

  it("scopes prose scoring tokens to the described subject rather than nearby people", () => {
    const match = resolveEntitySilhouette(
      {
        type: "character",
        content: "A guard beside a wizard with a magic staff and robe.",
      },
      { worldTheme: "fantasy" },
    );
    expect(match.id).not.toBe("fantasy-caster-male");
    expect(match.tags).toContain("guard");

    const nearSightedWizard = resolveEntitySilhouette(
      { type: "character", content: "A near-sighted wizard." },
      { worldTheme: "fantasy" },
    );
    expect(nearSightedWizard.id).toBe("fantasy-caster-male");
  });

  it("falls back safely on empty or invalid entity inputs (negative)", () => {
    const empty = resolveEntitySilhouette({});
    expect(empty.id).toBe("fantasy-note-sealed-letter");

    const invalidOverride = resolveEntitySilhouette({
      silhouette: "nonexistent-silhouette-id",
      type: "character",
    });
    expect(invalidOverride.id).toBeTruthy();
  });

  it("separates modern Vampire / Urban Noir worldStyle from Gothic Horror while sharing gothic silhouettes", () => {
    expect(
      classifyEntityForVisuals(
        { type: "character", title: "Nadia" },
        { worldTheme: "vampire" },
      ).worldStyle,
    ).toBe("modern");
    expect(
      classifyEntityForVisuals(
        { type: "character", title: "Nadia" },
        { worldTheme: "Vampire / Urban Noir" },
      ).worldStyle,
    ).toBe("modern");
    expect(
      classifyEntityForVisuals(
        { type: "character", title: "Nadia" },
        { worldTheme: "Vampire / Gothic Noir" },
      ).worldStyle,
    ).toBe("gothic");
    expect(
      classifyEntityForVisuals(
        { type: "character", title: "Nadia" },
        { worldTheme: "Blood & Noir" },
      ).worldStyle,
    ).toBe("gothic");

    const urbanVampire = resolveEntitySilhouette(
      {
        type: "character",
        title: "Elena, Neon Kindred",
        labels: ["vampire", "female"],
        content: "A modern vampire enforcer in downtown alleyways.",
      },
      { worldTheme: "vampire" },
    );
    expect(urbanVampire.id).toBe("gothic-vampire-female");

    const untaggedModern = resolveEntitySilhouette(
      {
        type: "character",
        title: "Detective Novak",
        content: "A homicide investigator carrying a badge and notebook.",
      },
      { worldTheme: "vampire" },
    );
    expect(untaggedModern.id).toBe("generic-humanoid-unknown");
  });
});
