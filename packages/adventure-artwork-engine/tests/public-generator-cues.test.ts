import { describe, expect, it } from "vitest";
import {
  capitalisedNameTokens,
  extractRoleCandidateEntries,
  sanitizePublicGeneratorCues,
} from "../src/public-generator-cues";

describe("sanitizePublicGeneratorCues (#5977)", () => {
  it("normalizes curated structured options into open kebab-case cues", () => {
    expect(
      sanitizePublicGeneratorCues({
        curatedFields: ["Human", "Farmer", "Custom Note!"],
      }),
    ).toEqual(["human", "farmer"]);

    expect(
      sanitizePublicGeneratorCues({
        curatedFields: ["Tiefling", "Smuggler"],
        visualCues: ["scarred", "tavern"],
      }),
    ).toEqual(["tiefling", "smuggler", "scarred", "tavern"]);

    expect(
      sanitizePublicGeneratorCues({
        curatedFields: ["Large", "Undead", "Void Stalker"],
      }),
    ).toEqual(["large", "undead", "void-stalker"]);
  });

  it("scrubs userText, title tokens, blocked names, capitalised prose names, digits, and meta labels", () => {
    const cues = sanitizePublicGeneratorCues({
      curatedFields: ["Human", "Guard", "Alaric"],
      visualCues: ["table-card", "secret", "scarred", "guard-12", "korvath"],
      title: "Alaric Vance",
      blockedNames: ["Vance"],
      userText: ["Secret underground contact"], // line-initial "Secret" stays blocked when absent lowercase
      generatedText: [
        "Guard at the gate. Later Korvath arrived from Portcrest.",
      ],
    });
    expect(cues).toEqual(["human", "guard", "scarred"]);
  });

  it("preserves curatedFields despite userText or capitalised prose and keeps known artwork cues in visualCues", () => {
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        curatedFields: ["Nomad", "Rogue", "Half-Elf"],
        visualCues: ["rogue", "guard", "tavern", "korvath", "scarred"],
        title: "Toma Zoric",
        userText: ["Nomad Convoy Kid", "secret contact"],
        generatedText: [
          "Toma Zoric is a Nomad and a Rogue who met a Guard in the Tavern near Korvath.",
        ],
      }),
    ).toEqual(["nomad", "rogue", "half-elf", "guard", "tavern", "scarred"]);
  });

  it("rejects negative / invalid inputs safely and caps at 16 cues", () => {
    expect(
      sanitizePublicGeneratorCues({
        curatedFields: [null, undefined, 42, "", "   ", "bad_token!"],
      }),
    ).toEqual([]);

    const many = Array.from(
      { length: 24 },
      (_, i) => `role-${String.fromCharCode(97 + i)}`,
    );
    expect(sanitizePublicGeneratorCues({ curatedFields: many }).length).toBe(
      16,
    );
  });

  it("extracts bounded role candidates while protecting sentence-interior proper names", () => {
    expect(capitalisedNameTokens("Brave Knight met Alaric at dawn.")).toEqual([
      "knight",
      "alaric",
    ]);
    expect(
      extractRoleCandidateEntries({
        roles: ["Forensic Accountant", "Alaric"],
        generatedText: ["Met Alaric in town."],
        userText: ["secret"],
      }),
    ).toEqual([{ word: "forensic-accountant", source: "role" }]);
  });

  it("normalises monster multi-word anatomy, preserves curatedFields across markdown headings, enforces priority budgeting, and blocks compound proper names (#6002)", () => {
    const cues = sanitizePublicGeneratorCues({
      type: "monster",
      curatedFields: [
        "Magical Beast / Chimera",
        "Large / Steed-sized",
        "Deserts & Arid Badlands",
      ],
      visualCues: [
        "monster-generator",
        "creature-generator",
        "ominous",
        "night",
        "tawny-fur",
        "pebbled-flanks",
        "heat-shimmer",
        "sapient",
        "three-heads-total",
        "lioness main head",
        "ibex shoulder head",
        "serpent headed tail",
        "feline-forebody",
        "Split Hind Hooves",
        "pale-feathered-spine",
        "Alaric-horned-chimera",
        "3-heads",
        "quiet",
        "dusk",
        "mysterious",
        "extra-preferred-aura",
      ],
      title: "Mirage Cantor",
      blockedNames: ["Alaric"],
      userText: ["oasis-secret"],
      generatedText: [
        "### At a Glance\n- **Classification**: Magical Beast / Chimera\n- **Habitat**: Deserts & Arid Badlands\n### Appearance & Anatomy\nA desert chimera.",
      ],
      limit: 16,
    });

    // Curated "chimera", "large", and "desert" survive markdown headings
    expect(cues).toContain("chimera");
    expect(cues).toContain("large");
    expect(cues).toContain("desert");
    // Safe multi-word phrases normalize to kebab-case
    expect(cues).toContain("lioness-main-head");
    expect(cues).toContain("ibex-shoulder-head");
    expect(cues).toContain("serpent-headed-tail");
    expect(cues).toContain("split-hind-hooves");
    expect(cues).toContain("pale-feathered-spine");
    // Meta labels, blocked compound tokens, and digits are scrubbed
    expect(cues).not.toContain("monster-generator");
    expect(cues).not.toContain("creature-generator");
    expect(cues).not.toContain("alaric-horned-chimera");
    expect(cues).not.toContain("3-heads");
    // Budgeted to 16 with required anatomy + setting + preferred ahead of optional mood/time
    expect(cues).toHaveLength(16);
    expect(cues.indexOf("three-heads-total")).toBeLessThan(
      cues.indexOf("tawny-fur"),
    );
    expect(cues.indexOf("pale-feathered-spine")).toBeLessThan(
      cues.indexOf("ominous"),
    );
    expect(cues).not.toContain("night");
    expect(cues).not.toContain("quiet");
    expect(cues).not.toContain("dusk");

    const withOptionalRoom = sanitizePublicGeneratorCues({
      type: "monster",
      curatedFields: ["Magical Beast / Chimera"],
      visualCues: ["ominous", "pale-feathered-spine", "tawny-fur"],
    });
    expect(withOptionalRoom).toEqual([
      "chimera",
      "pale-feathered-spine",
      "tawny-fur",
      "ominous",
    ]);
  });

  it("preserves explicit conflicting monster cues rather than silently dropping one", () => {
    const cues = sanitizePublicGeneratorCues({
      type: "monster",
      curatedFields: ["Magical Beast / Chimera"],
      visualCues: ["two-heads-total", "three-heads-total", "quadruped"],
    });
    expect(cues).toEqual([
      "chimera",
      "two-heads-total",
      "three-heads-total",
      "quadruped",
    ]);
  });

  it("normalizes 2-word cues with allowSpaceToKebab while scrubbing blocked names and suppresses non-curated compound sub-tokens for non-monsters", () => {
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        visualCues: ["wire glasses", "alley wall", "neon lit", "Toma Zoric"],
        title: "Toma Zoric",
        allowSpaceToKebab: true,
      }),
    ).toEqual(["wire-glasses", "alley-wall", "neon-lit"]);

    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        curatedFields: ["Corporate Agent", "Corporate Clone"],
        visualCues: [
          "corporate agent",
          "agent",
          "corporate-clone",
          "clone",
          "corporate",
        ],
        allowSpaceToKebab: true,
      }),
    ).toEqual(["corporate-agent", "corporate-clone"]);

    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        curatedFields: ["Half-Elf"],
        visualCues: ["elf", "half-elf"],
        allowSpaceToKebab: true,
      }),
    ).toEqual(["half-elf"]);

    // Curated fields themselves stay intact even if one is a segment of another
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        curatedFields: ["Half-Elf", "Elf"],
        visualCues: ["elf"],
      }),
    ).toEqual(["half-elf", "elf"]);

    // Monster cues must never suppress relational sub-tokens
    expect(
      sanitizePublicGeneratorCues({
        type: "monster",
        curatedFields: ["Wolf"],
        visualCues: ["dire-wolf", "wolf"],
      }),
    ).toEqual(["wolf", "dire-wolf"]);
  });

  it("rejects unmapped multi-word non-monster visualCues unless allowSpaceToKebab is enabled while keeping space-separated aliases", () => {
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        curatedFields: ["Void Stalker"],
        visualCues: ["old road", "wire glasses", "Tavern Keeper", "scarred"],
      }),
    ).toEqual(["void-stalker", "innkeeper", "scarred"]);

    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        visualCues: ["old road", "wire glasses", "Tavern Keeper", "scarred"],
        allowSpaceToKebab: true,
      }),
    ).toEqual(["old-road", "wire-glasses", "innkeeper", "scarred"]);
  });

  it("keeps generic place cues on Gooseberry Moon while scrubbing proper names, possessives, and multi-word blocked phrases", () => {
    const gooseberryInput = {
      type: "location" as const,
      title: "The Dragon Beneath the Gooseberry Moon",
      blockedNames: [
        "Orroth's Tower",
        "Orroth’s Tower",
        "Gooseberry Market",
        "Gooseberry Green",
        "Merrigold Dye-Works",
        "Hushwing",
        "Pella Wren",
      ],
      generatedText: [
        "They approached Orroth's Tower above Gooseberry Market and crossed Gooseberry Green before meeting Pella Wren.",
      ],
      allowSpaceToKebab: true,
    };

    expect(
      sanitizePublicGeneratorCues({
        ...gooseberryInput,
        visualCues: [
          "floating-tower",
          "ruined-tower",
          "market-square",
          "village-green",
          "crater",
          "orroth-tower",
          "orroths-tower",
          "gooseberry-market",
          "gooseberry-green",
          "merrigold-dye-works",
          "pella-wren",
          "hushwing-spire",
          "pella-keep",
        ],
      }),
    ).toEqual([
      "floating-tower",
      "ruined-tower",
      "market-square",
      "village-green",
      "crater",
    ]);

    expect(
      sanitizePublicGeneratorCues({
        ...gooseberryInput,
        visualCues: ["tower", "market", "green", "moon", "dragon"],
      }),
    ).toEqual(["tower", "market", "green", "moon", "dragon"]);
  });

  it("handles possessives, curly apostrophes, and internal apostrophes without spurious 1-char blocking", () => {
    expect(
      sanitizePublicGeneratorCues({
        type: "location",
        title: "Orroth’s Tower",
        blockedNames: ["O'Brien", "O’Brien’s Keep"],
        generatedText: [
          "Inside Orroth’s Tower, Captain O’Brien inspected the s-curve and o-ring.",
        ],
        visualCues: [
          "floating-tower",
          "tower",
          "s-curve",
          "o-ring",
          "obrien",
          "o-brien",
          "brien",
          "obrien-mill",
          "o-brien-mill",
          "orroth-tower",
          "orroths-tower",
        ],
      }),
    ).toEqual(["floating-tower", "s-curve", "o-ring"]);

    expect(
      sanitizePublicGeneratorCues({
        type: "location",
        blockedNames: ["Green Market", "Market"],
        visualCues: [
          "green-market",
          "market-square",
          "village-green",
          "market",
        ],
      }),
    ).toEqual(["market-square", "village-green"]);

    expect(
      sanitizePublicGeneratorCues({
        type: "location",
        blockedNames: ["Market"],
        visualCues: ["market"],
      }),
    ).toEqual(["market"]);
  });

  it("preserves generic cues against capitalised prose nouns while keeping userText and role candidates strict", () => {
    expect(
      sanitizePublicGeneratorCues({
        type: "location",
        generatedText: [
          "At dusk the Tower overlooked the Market and the Green where Pell and Hushwing waited.",
        ],
        visualCues: [
          "floating-tower",
          "market-square",
          "village-green",
          "pell-tower",
          "hushwing-gate",
        ],
      }),
    ).toEqual(["floating-tower", "market-square", "village-green"]);

    expect(
      sanitizePublicGeneratorCues({
        type: "location",
        curatedFields: ["Tower", "Market"],
        userText: ["a tower in the market"],
        visualCues: ["tower", "market", "a-frame", "crater"],
      }),
    ).toEqual(["tower", "market", "a-frame", "crater"]);

    // Lowercase userText words without PII/proper-name signals are not blanket-blocked
    expect(
      sanitizePublicGeneratorCues({
        type: "location",
        userText: ["a tower in the market beside secret korvath"],
        visualCues: [
          "tower",
          "floating-tower",
          "market",
          "secret",
          "secret-tower",
          "korvath",
          "a-frame",
          "crater",
        ],
      }),
    ).toEqual([
      "floating-tower",
      "market",
      "secret-tower",
      "korvath",
      "a-frame",
      "crater",
    ]);

    expect(
      sanitizePublicGeneratorCues({
        type: "location",
        userText: ["a tower in the market beside secret korvath"],
        visualCues: ["tower", "market", "secret", "korvath"],
      }),
    ).toEqual(["tower", "market", "secret", "korvath"]);

    // Capitalised proper names and PII in userText stay blocked
    expect(
      sanitizePublicGeneratorCues({
        type: "location",
        userText: ["A tower beside Korvath and alice@example.com"],
        visualCues: ["tower", "korvath", "alice", "example", "crater"],
      }),
    ).toEqual(["tower", "crater"]);

    expect(
      extractRoleCandidateEntries({
        roles: ["o-ring-smith", "obrien-clerk", "orroth-ward", "s-guard"],
        blockedNames: ["Orroth's", "O'Brien"],
        generatedText: ["Captain Orroth’s envoy met O’Brien."],
        userText: ["a"],
      }),
    ).toEqual([
      { word: "o-ring-smith", source: "role" },
      { word: "s-guard", source: "role" },
    ]);
  });

  it("preserves open descriptors with lowercase prose evidence while keeping exclusively capitalised prose names, title, blockedNames, userText, digits, and long cues blocked", () => {
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        title: "Captain Casse",
        blockedNames: ["Casse"],
        userText: ["secret oath"],
        generatedText: [
          "Captain Casse is a Warforged Paladin. Though warforged and clockwork-driven, Casse remains honor-bound beside Alaric.",
        ],
        visualCues: [
          "paladin",
          "warforged",
          "clockwork-driven",
          "honor-bound",
          "female-presenting",
          "casse",
          "alaric",
          "tier-3",
          "table-card",
          "a".repeat(65),
          "bad_token!",
        ],
      }),
    ).toEqual([
      "paladin",
      "warforged",
      "clockwork-driven",
      "honor-bound",
      "female",
    ]);

    // Gooseberry Moon mixed-case prose descriptors survive while prose-only proper names stay blocked
    expect(
      sanitizePublicGeneratorCues({
        type: "location",
        title: "The Dragon Beneath the Gooseberry Moon",
        blockedNames: ["Orroth's Tower", "Hushwing"],
        generatedText: [
          "A floating spire and crystal arch anchor Floating Tower and Crystal Bridge, while Pell and Hushwing watch.",
        ],
        visualCues: [
          "floating-tower",
          "crystal-bridge",
          "ruined-tower",
          "crater",
          "orroth-tower",
          "pell-tower",
          "hushwing-gate",
        ],
      }),
    ).toEqual(["floating-tower", "crystal-bridge", "ruined-tower", "crater"]);

    // Exclusively capitalised unknown prose words stay blocked as potential unnamed NPCs
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        generatedText: ["Later Warforged spoke with Alaric."],
        visualCues: ["warforged", "alaric", "paladin"],
      }),
    ).toEqual(["paladin"]);
  });

  it("allows guarded customConceptText while scrubbing unsafe taxonomy inputs and keeping free-form userText and role candidates strict", () => {
    // Positive: custom race/concept with lowercase prose evidence + SAFE_GENERIC_CUE_TOKENS in userText
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        title: "Captain Casse",
        blockedNames: ["Casse"],
        customConceptText: ["warforged", "clockwork", "thri-kreen"],
        userText: ["A paladin inspired by My secret NPC Bob Vance"],
        generatedText: [
          "Captain Casse is a warforged paladin with clockwork joints and thri-kreen allies.",
        ],
        visualCues: [
          "paladin",
          "warforged",
          "clockwork",
          "thri-kreen",
          "bob",
          "vance",
          "bob-vance",
          "secret",
          "secret-npc",
          "my",
          "inspired",
          "casse",
        ],
      }),
    ).toEqual([
      "paladin",
      "warforged",
      "clockwork",
      "thri-kreen",
      "secret",
      "inspired",
    ]);

    // Auto-capitalised single-word customConceptText ("Warforged") is rescued only by lowercase prose evidence
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        customConceptText: ["Warforged"],
        generatedText: [
          "Captain Casse is a Warforged knight, and warforged endure.",
        ],
        visualCues: ["warforged"],
      }),
    ).toEqual(["warforged"]);

    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        customConceptText: ["Warforged", "Bob"],
        title: "Bob",
        generatedText: ["Later Warforged spoke with Bob."],
        visualCues: ["warforged", "bob"],
      }),
    ).toEqual([]);

    // snow-golem survives in both customConceptText and free-form userText (both tokens are SAFE_GENERIC_CUE_TOKENS)
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        customConceptText: ["snow-golem"],
        visualCues: ["snow-golem"],
      }),
    ).toEqual(["snow-golem"]);
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        userText: ["snow-golem"],
        visualCues: ["snow-golem"],
      }),
    ).toEqual(["snow-golem"]);

    // Negative / PII: unsafe shapes in customConceptText fall into userBlocked
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        customConceptText: [
          "Alaric Vance",
          "Bob Vance",
          "Shadow Auditor",
          "alice@example.com",
          "https://evil.test",
          "level-5",
          "O'Brien",
          "warforged!",
          "My secret NPC Bob Vance",
          "a".repeat(33),
          null,
          undefined,
          42,
        ],
        generatedText: [
          "A warforged scout met alaric, bob, vance, shadow auditor, alice, level, and obrien.",
        ],
        visualCues: [
          "alaric",
          "bob",
          "vance",
          "shadow-auditor",
          "alice",
          "example",
          "evil",
          "level",
          "obrien",
          "o-brien",
          "brien",
          "warforged",
          "secret",
          "scout",
        ],
      }),
    ).toEqual(["scout"]);

    // extractRoleCandidateEntries stays 100% strict on all userText (including safe tokens and custom concepts)
    expect(
      extractRoleCandidateEntries({
        roles: ["warforged", "paladin", "oathbreaker", "clockwork-smith"],
        userText: ["warforged oathbreaker"],
      }),
    ).toEqual([{ word: "clockwork-smith", source: "role" }]);
  });

  it("keeps validated customConceptText cues when repeated in free-form userText while keeping unsafe concepts blocked", () => {
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        customConceptText: ["warforged"],
        userText: [
          "A brightly lacquered warforged paladin inspired by Bob Vance",
        ],
        visualCues: ["warforged", "paladin", "bob", "vance"],
      }),
    ).toEqual(["warforged", "paladin"]);

    // Safe 2-word customConceptText ("void stalker") also survives hyphenated mention in userText
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        customConceptText: ["void stalker"],
        userText: ["A void-stalker paladin working for Bob Vance"],
        visualCues: ["void-stalker", "paladin", "bob", "vance"],
      }),
    ).toEqual(["void-stalker", "paladin"]);

    // Unsafe customConceptText entries remain blocked even when repeated in userText
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        customConceptText: ["Alaric Vance", "alice@example.com"],
        userText: ["Alaric Vance met alice@example.com"],
        visualCues: [
          "alaric",
          "vance",
          "alaric-vance",
          "alice",
          "example",
          "paladin",
        ],
      }),
    ).toEqual(["paladin"]);
  });

  it("handles Bram Kramp prompt with targeted PII and proper-name scrubbing", () => {
    const bramPrompt =
      'Bram "The Switch" Kramp (The Solstice Bounty Hunter)\nA towering, horned tiefling ranger who wears heavy rusted chains and carries a massive wicker pack. He only takes contracts on the truly wicked—corrupt tax collectors, cruel landlords, and oathbreakers—and prefers to stuff his targets alive into his enchanted sack rather than kill them.';

    // With lowercase "bounty hunter" in prose: bounty-hunter, tiefling-ranger, rusted-chains, wicker-pack survive
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        title: 'Bram "The Switch" Kramp',
        userText: [bramPrompt],
        generatedText: [
          'Bram "The Switch" Kramp is a bounty hunter, a towering horned tiefling ranger in rusted chains with a wicker pack.',
        ],
        visualCues: [
          "bounty-hunter",
          "tiefling-ranger",
          "solstice-bounty-hunter",
          "rusted-chains",
          "wicker-pack",
          "oathbreaker",
          "bram",
          "kramp",
          "bram-kramp",
          "switch",
          "solstice",
        ],
      }),
    ).toEqual([
      "bounty-hunter",
      "tiefling-ranger",
      "rusted-chains",
      "wicker-pack",
      "oathbreaker",
    ]);

    // Without lowercase "bounty"/"hunter" in prose: strict capitalisation keeps bounty-hunter blocked
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        title: 'Bram "The Switch" Kramp',
        userText: [bramPrompt],
        generatedText: [
          'Bram "The Switch" Kramp is a towering horned tiefling ranger in rusted chains.',
        ],
        visualCues: [
          "bounty-hunter",
          "tiefling-bounty-hunter",
          "tiefling-ranger",
          "rusted-chains",
          "wicker-pack",
        ],
      }),
    ).toEqual(["tiefling-ranger", "rusted-chains", "wicker-pack"]);

    // When title echoes "(The Solstice Bounty Hunter)" and prose uses lowercase "bounty hunter":
    // "bounty-hunter" survives while full title phrase "solstice-bounty-hunter", "bram", "kramp", "switch", "solstice" stay blocked
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        title: 'Bram "The Switch" Kramp (The Solstice Bounty Hunter)',
        userText: [bramPrompt],
        generatedText: ["A bounty hunter in rusted chains."],
        visualCues: [
          "bounty-hunter",
          "solstice-bounty-hunter",
          "tiefling-ranger",
          "rusted-chains",
        ],
      }),
    ).toEqual(["bounty-hunter", "tiefling-ranger", "rusted-chains"]);
  });

  it("preserves Lady Dulce lowercase-prose title descriptors while keeping names, blockedNames, and PII scrubbed", () => {
    // With lowercase "archfey" in prose, "archfey" survives for NPCs even when "Archfey" appears in title
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        title: "Lady Dulce the Confectioner (Archfey)",
        generatedText: [
          "Lady Dulce the Confectioner is an archfey noble holding court in a sugar-spun conservatory.",
        ],
        visualCues: [
          "archfey",
          "noble",
          "dulce",
          "lady-dulce",
          "lady-dulce-the-confectioner-archfey",
          "vex",
        ],
        userText: [
          "Contact alice@example.com or @dulce_handle in Vex's court.",
        ],
      }),
    ).toEqual(["archfey", "noble"]);

    // Works both with and without customConceptText: ["Archfey"] and blockedNames: ["Lady Dulce"]
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        title: "Lady Dulce the Confectioner (Archfey)",
        customConceptText: ["Archfey"],
        blockedNames: ["Lady Dulce"],
        generatedText: [
          "An archfey noble with spun-sugar filigree and sharp courtly poise.",
        ],
        visualCues: [
          "archfey",
          "noble",
          "dulce",
          "lady-dulce",
          "lady-dulce-the-confectioner-archfey",
          "alice",
          "example",
        ],
        userText: ["Reach alice@example.com or @vex_handle."],
      }),
    ).toEqual(["archfey", "noble"]);

    // Negative: "Archfey" appearing ONLY capitalised in title and prose (no lowercase evidence) remains blocked
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        title: "Lady Dulce the Confectioner (Archfey)",
        generatedText: [
          "Lady Dulce the Confectioner spoke to Archfey retainers.",
        ],
        visualCues: ["archfey", "noble"],
      }),
    ).toEqual(["noble"]);

    // Negative: customConceptText: ["Bob"] with title: "Bob" (no lowercase prose evidence) stays scrubbed
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        title: "Bob",
        customConceptText: ["Bob"],
        generatedText: ["Bob met the noble."],
        visualCues: ["bob", "noble"],
      }),
    ).toEqual(["noble"]);

    // Negative: explicit blockedNames still scrubs tokens even when echoed lowercase in generatedText
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        title: "Masked Envoy",
        blockedNames: ["Dulce", "Vex"],
        generatedText: ["A dulce vex noble stood in the hall."],
        visualCues: ["dulce", "vex", "noble"],
      }),
    ).toEqual(["noble"]);
  });

  it("blocks line-initial names, parenthetical names, emails, URLs, domains, handles, and digit tokens while allowing Title-Cased generic headings and sentence typos", () => {
    // Line-initial Bram / Bob Vance / parenthetical (The Bob Vance) blocked even when absent from title
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        title: "Stranger",
        userText: ["Bram\nBob Vance\nA guard (The Bob Vance)"],
        visualCues: ["bram", "bob", "vance", "bob-vance", "guard"],
      }),
    ).toEqual(["guard"]);

    // Title-Cased generic heading does not form a blocking phrase
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        userText: ["Tiefling Ranger"],
        visualCues: ["tiefling-ranger"],
      }),
    ).toEqual(["tiefling-ranger"]);

    // Emails, URLs, bare domains, @handles, and digit tokens stay blocked even if echoed lowercase or in SAFE_GENERIC_CUE_TOKENS
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        userText: [
          "Contact alice@example.com, o'brien@example.com, https://evil.test/secret, www.secret.org, foo.io, @bobby_v, level-5, guard-12, alice123, 555-0199",
        ],
        generatedText: [
          "alice o'brien obrien example evil secret foo bobby bobbyv level guard",
        ],
        visualCues: [
          "alice",
          "o-brien",
          "obrien",
          "brien",
          "example",
          "com",
          "https",
          "evil",
          "test",
          "secret",
          "org",
          "foo",
          "io",
          "bobby",
          "bobbyv",
          "level",
          "level-5",
          "guard",
          "guard-12",
          "scarred",
        ],
      }),
    ).toEqual(["scarred"]);

    // Missing-space typo like oathbreaker.He does not trigger bare-domain blocking
    expect(
      sanitizePublicGeneratorCues({
        type: "npc",
        userText: ["An oathbreaker.He wears rusted chains."],
        visualCues: ["oathbreaker", "rusted-chains"],
      }),
    ).toEqual(["oathbreaker", "rusted-chains"]);

    // capitalisedNameTokens exported behaviour remains unchanged
    expect(capitalisedNameTokens("Brave Knight met Alaric at dawn.")).toEqual([
      "knight",
      "alaric",
    ]);
  });
});
