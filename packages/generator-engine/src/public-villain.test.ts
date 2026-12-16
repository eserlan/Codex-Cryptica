import { describe, expect, it } from "vitest";
import {
  buildVillainPrompt,
  generateVillainLocal,
  getVillainThreatScales,
  parseVillainResponse,
  villainConfig,
} from "./public-villain";
import { NAME_BAN_PROMPT } from "./public-npc";

function seededRng(seed = 1): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

describe("generateVillainLocal", () => {
  it("returns the character villain structure", () => {
    const out = generateVillainLocal({}, seededRng(5));
    expect(out.type).toBe("character");
    expect(out.content).toContain("### Public Face");
    expect(out.content).toContain("### First Signs");
    expect(out.lore).toContain("### Core Concept");
    expect(out.lore).toContain("### The Villain's Plan");
    expect(out.lore).toContain("### Discovery Layers");
    expect(out.labels).toContain("bbeg-generator");
  });

  it("honours explicit options", () => {
    const out = generateVillainLocal(
      {
        genre: "Cyberpunk / Corporate",
        threatScale: "Global",
        archetype: "Crime Lord",
        sympathy: "Purely Monstrous",
      },
      seededRng(2),
    );
    expect(out.lore).toContain("global-scale crime lord");
    expect(out.content).toContain("openly feared threat");
  });

  it("draws the threat scale from the Superhero Power Scale for that genre, not the generic pool", () => {
    for (let seed = 0; seed < 20; seed++) {
      const out = generateVillainLocal(
        { genre: "Superhero / Comic Book" },
        seededRng(seed),
      );
      expect([
        "street",
        "city",
        "national",
        "global",
        "cosmic",
        "multiversal",
      ]).toContain(out.lore.match(/(\w+)-scale/i)?.[1]?.toLowerCase());
    }
  });

  it("uses scale-aware framing in the superhero local fallback", () => {
    const out = generateVillainLocal(
      { genre: "Superhero / Comic Book", threatScale: "Multiversal" },
      seededRng(2),
    );

    expect(out.lore).toContain("Act across realities");
    expect(out.lore).toContain("A nexus between realities");
    expect(out.lore).toContain("**Stage 1: Map the divergences**");
    expect(out.lore).not.toContain("**Stage 1: Fail the independents**");
  });

  it("resolves the Random archetype to a concrete one", () => {
    const out = generateVillainLocal({ archetype: "Random" }, seededRng(3));
    expect(out.lore).not.toMatch(/a random-scale random\b/i);
  });

  it("is deterministic for a fixed seed and omits visualCues locally", () => {
    const out = generateVillainLocal({}, seededRng(9));
    expect(out).toEqual(generateVillainLocal({}, seededRng(9)));
    expect(out).not.toHaveProperty("visualCues");
    expect(out).not.toHaveProperty("visualCueGroups");
  });

  it("tags a conflictDomain and varies it across seeds instead of always defaulting to one domain", () => {
    const domains = new Set(
      [1, 2, 3, 4, 5, 6, 7, 8].map(
        (seed) => generateVillainLocal({}, seededRng(seed)).conflictDomain,
      ),
    );
    for (const domain of domains) {
      expect(typeof domain).toBe("string");
    }
    expect(domains.size).toBeGreaterThan(1);
  });

  it("varies the Ultimate Goal text by World Relation instead of always reading Reformer/Guardian", () => {
    const predator = generateVillainLocal(
      { worldRelation: "Predator" },
      seededRng(1),
    );
    const escapee = generateVillainLocal(
      { worldRelation: "Escapee" },
      seededRng(1),
    );
    const servant = generateVillainLocal(
      { worldRelation: "Servant" },
      seededRng(1),
    );
    expect(predator.lore).toContain(
      "wants the current system left standing but quietly rigged",
    );
    expect(escapee.lore).toContain("wants out of an obligation");
    expect(servant.lore).toContain("is carrying out the will of something");
    expect(predator.lore).not.toContain("wants out of an obligation");
    expect(escapee.lore).not.toContain(
      "wants the current system left standing but quietly rigged",
    );
  });

  it("resolves the Random world relation to a concrete one", () => {
    const out = generateVillainLocal({ worldRelation: "Random" }, seededRng(3));
    expect(out.lore).not.toMatch(/at heart a random,/i);
  });
});

describe("buildVillainPrompt", () => {
  it("returns the theme-specific scale pool with a generic fallback", () => {
    expect(getVillainThreatScales("Superhero / Comic Book")).toEqual([
      "Street",
      "City",
      "National",
      "Global",
      "Cosmic",
      "Multiversal",
    ]);
    expect(getVillainThreatScales("Classic Fantasy")).toEqual([
      "Local",
      "Regional",
      "National",
      "Continental / Planetary",
      "Global",
      "Cosmic",
    ]);
  });

  it("embeds options, the consistency pass, ban prompt, and session context", () => {
    const { userMessage, resolved } = buildVillainPrompt(
      {
        genre: "Cosmic Horror",
        tone: "Bleak",
        threatScale: "Cosmic",
        archetype: "Cosmic Entity",
        sympathy: "Arguably Justified",
        campaignContext: "a coastal town hiding a drowned cult",
      },
      "- Existing: The Salt Concord (faction)",
      seededRng(4),
    );
    expect(userMessage).toContain("- Genre / Theme: Cosmic Horror");
    expect(userMessage).toContain("- Threat Scale: Cosmic");
    expect(userMessage).toContain("- Villain Archetype: Cosmic Entity");
    expect(userMessage).toContain("a coastal town hiding a drowned cult");
    expect(userMessage).toContain(NAME_BAN_PROMPT);
    expect(userMessage).toContain("The Salt Concord");
    expect(resolved.threatScale).toBe("Cosmic");
  });

  it("weaves the Superhero Power Scale hint into the prompt for that genre", () => {
    const { userMessage } = buildVillainPrompt(
      { genre: "Superhero / Comic Book", threatScale: "City" },
      "",
      seededRng(4),
    );
    expect(userMessage).toContain(
      "- Threat Scale: City — One metropolitan area.",
    );
  });

  it("does not append a Power Scale hint for a non-Superhero genre", () => {
    const { userMessage } = buildVillainPrompt(
      { genre: "Cyberpunk / Corporate", threatScale: "City" },
      "",
      seededRng(4),
    );
    expect(userMessage).toContain("- Threat Scale: City\n");

    // Consistency-pass phrases (add-generator skill requires field-specific
    // assertions, not just "some text exists").
    expect(userMessage).toContain("escalate logically stage-to-stage");
    expect(userMessage).toContain(
      "connect coherently to the fatal flaw, methods, or organisation",
    );
    expect(userMessage).toContain(
      "lieutenant's stated loyalty and motivation must not contradict",
    );
    expect(userMessage).toContain(
      "threat scale must be reflected consistently across resources, methods, and the plan's scope",
    );

    // Conflict-domain variety guardrail.
    expect(userMessage).toContain('"conflictDomain"');
    expect(userMessage).toContain(
      "Avoid using logistics, supply chains, corporate consolidation, municipal bureaucracy, data-routing as that dominant domain",
    );

    // Motif-variety guardrail (avoid one symbolic image reused across sections).
    expect(userMessage).toContain(
      "Avoid repeatedly expressing the villain's theme through the same symbolic object, image, or vocabulary across sections",
    );
    expect(userMessage).toContain(
      "subsequent fields must reveal a different dimension of the villain rather than restating the same image",
    );
    expect(userMessage).toContain(
      "no single symbolic motif, object, or turn of phrase should be reused verbatim or near-verbatim across more than one of Signature/Calling Card, Territory/Lair, Methods, Resources, and Weakness/Vulnerability",
    );
  });

  it("embeds the World Relation option, its definition, and the anti-default guardrail", () => {
    const { userMessage, resolved } = buildVillainPrompt(
      { worldRelation: "Escapee" },
      "",
      seededRng(1),
    );
    expect(resolved.worldRelation).toBe("Escapee");
    expect(userMessage).toContain("- World Relation: Escapee");
    expect(userMessage).toContain(
      "wants out of their situation or obligations, regardless of what collateral damage",
    );
    expect(userMessage).toContain(
      "MUST shape 'Ultimate Goal', 'Motivation', and 'Why Now' directly",
    );
    expect(userMessage).toContain(
      'do not default to a Reformer/Guardian "the existing institutions have failed, I must take control" framing unless World Relation is literally Reformer or Guardian',
    );
  });

  it("reuses the canonical 12-relation world-relation vocabulary", () => {
    expect(villainConfig.worldRelations).toContain("Predator");
    expect(villainConfig.worldRelations).toContain("Servant");
    // 12 relations + "Random".
    expect(villainConfig.worldRelations.length).toBe(13);
  });

  it("includes recent conflict domains in the variety guardrail when provided", () => {
    const { userMessage } = buildVillainPrompt({}, "", seededRng(1), [
      "Cult Ritual",
      "Military Conquest",
    ]);
    expect(userMessage).toContain(
      "Domains used in this session's recent villains, most recent first: Cult Ritual, Military Conquest",
    );
  });

  it("omits the recent-domains note when no history is provided", () => {
    const { userMessage } = buildVillainPrompt({}, "", seededRng(1), []);
    expect(userMessage).not.toContain("Domains used in this session");
  });

  it("reuses the canonical 16-theme genre vocabulary and resolves legacy alias", () => {
    expect(villainConfig.genres).toContain("Classic Fantasy");
    expect(villainConfig.genres).toContain("Cyberpunk / Corporate");
    expect(villainConfig.genres).toContain("Gothic Horror");
    expect(villainConfig.genres).toContain("Vampire / Urban Noir");
    expect(villainConfig.genres).toContain("Space Western");
    expect(villainConfig.genres).toContain("Superhero / Comic Book");
    expect(villainConfig.genres.length).toBe(16);

    expect(
      buildVillainPrompt({ genre: "Vampire / Gothic Noir" }, "", seededRng(2))
        .resolved.genre,
    ).toBe("Gothic Horror");
    expect(
      buildVillainPrompt({ genre: "vampire" }, "", seededRng(2)).resolved.genre,
    ).toBe("Vampire / Urban Noir");
  });

  it("includes categorized visualCues schema scoped by human-only theme and non-spoiler guardrail", () => {
    const fantasy = buildVillainPrompt(
      { genre: "Classic Fantasy" },
      "",
      seededRng(2),
    ).userMessage;
    expect(fantasy).toContain('"visualCues"');
    expect(fantasy).toContain('"primary"');
    expect(fantasy).toContain('"demographics"');
    expect(fantasy).toContain('"features"');
    expect(fantasy).toContain('"setting"');
    expect(fantasy).toContain('"mood"');
    expect(fantasy).toContain('"time"');
    expect(fantasy).toContain("ancestry (if non-human)");
    expect(fantasy).toContain("observable, public appearance");
    expect(fantasy).toContain("without spoiling GM-only secret 'lore'");

    const humanOnly = buildVillainPrompt(
      { genre: "Modern Conspiracy" },
      "",
      seededRng(2),
    ).userMessage;
    expect(humanOnly).toContain('"visualCues"');
    expect(humanOnly).not.toContain("ancestry (if non-human)");
  });
});

describe("parseVillainResponse", () => {
  const { resolved } = buildVillainPrompt({}, "", seededRng(3));

  it("parses fenced JSON and keeps the rich body", () => {
    const json =
      '```json\n{"title":"Vesk Ashgrave","conflictDomain":"Cosmic Incursion","content":"### Public Face\\ny","lore":"### Core Concept","labels":["villain"]}\n```';
    const out = parseVillainResponse(json, resolved);
    expect(out.title).toBe("Vesk Ashgrave");
    expect(out.content).toContain("Public Face");
    expect(out.type).toBe("character");
    expect(out.conflictDomain).toBe("Cosmic Incursion");
  });

  it("falls back to the resolved name and throws on bad JSON", () => {
    const out = parseVillainResponse('{"content":"x","lore":"y"}', resolved);
    expect(out.title).toBe(resolved.villainName);
    expect(out.conflictDomain).toBeUndefined();
    expect(() => parseVillainResponse("nope", resolved)).toThrow();
  });

  it("parses categorized visualCues into visualCues and visualCueGroups, keeps flat arrays, and omits invalid cues", () => {
    const categorized = parseVillainResponse(
      JSON.stringify({
        title: "Lord Vane",
        conflictDomain: "Political Corruption",
        content: "### Public Face\nA court magistrate.",
        lore: "### Core Concept\nSecretly a lich.",
        labels: ["villain", "bbeg-generator"],
        visualCues: {
          primary: ["magistrate", "human"],
          demographics: ["male", "aged"],
          features: ["velvet-robe", "silver-cane"],
          setting: ["courtroom"],
          mood: ["austere"],
          time: ["candlelit"],
        },
      }),
      resolved,
    );
    expect(categorized.visualCues).toEqual([
      "magistrate",
      "human",
      "male",
      "aged",
      "velvet-robe",
      "silver-cane",
      "courtroom",
      "austere",
      "candlelit",
    ]);
    expect(categorized.visualCueGroups).toEqual({
      primary: ["magistrate", "human"],
      demographics: ["male", "aged"],
      features: ["velvet-robe", "silver-cane"],
      setting: ["courtroom"],
      mood: ["austere"],
      time: ["candlelit"],
    });

    const flat = parseVillainResponse(
      JSON.stringify({
        title: "Lord Vane",
        content: "### Public Face\nA magistrate.",
        lore: "### Core Concept\nCorrupt.",
        visualCues: ["male", "magistrate", "scarred"],
      }),
      resolved,
    );
    expect(flat.visualCues).toEqual(["male", "magistrate", "scarred"]);
    expect(flat).not.toHaveProperty("visualCueGroups");

    for (const bad of [
      undefined,
      "male",
      [],
      ["bad:cue"],
      {},
      { primary: [], features: ["123bad"] },
    ]) {
      const out = parseVillainResponse(
        JSON.stringify({
          title: "Lord Vane",
          content: "x",
          lore: "y",
          visualCues: bad,
        }),
        resolved,
      );
      expect(out).not.toHaveProperty("visualCues");
      expect(out).not.toHaveProperty("visualCueGroups");
    }
  });
});
