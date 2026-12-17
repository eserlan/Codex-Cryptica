import { describe, it, expect } from "vitest";
import {
  buildNpcPrompt,
  parseNpcResponse,
  generateNpcLocal,
  HUMAN_ONLY_NPC_THEMES,
  injectDndNpcQuickStats,
  isHumanOnlyNpcTheme,
  npcConfig,
  npcThemeConfig,
  NAME_BAN_PROMPT,
  resolveNpc,
} from "./public-npc";
import { NPC_ROLE_TRAITS, NPC_TRAIT_VOCABULARY } from "./public-npc-traits";

// Deterministic rng (LCG) so prompt/local output is stable across runs.
function seededRng(seed = 1): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

describe("generateNpcLocal", () => {
  it("returns a full PublicGeneratorOutput with the four content sections", () => {
    const out = generateNpcLocal({}, seededRng(42));
    expect(out.type).toBe("character");
    expect(out.title.length).toBeGreaterThan(0);
    expect(out.content).toContain("### Who they are");
    expect(out.content).toContain("### What they want");
    expect(out.content).toContain("### Why they are useful");
    expect(out.content).toContain("### How to use them at the table");
    expect(out.lore).toContain("### At a Glance");
    expect(out.labels).toContain("npc-generator");
    expect(out.status).toBe("active");
  });

  it("honours explicit race/role/alignment options", () => {
    const out = generateNpcLocal(
      { race: "Dwarf", role: "Blacksmith", alignment: "Lawful Good" },
      seededRng(1),
    );
    expect(out.lore).toContain("- **Ancestry**: Dwarf");
    expect(out.lore).toContain("- **Role**: Blacksmith");
    expect(out.summary).toContain("dwarf");
  });

  it("uses the theme morality label when a theme is provided", () => {
    const morality = npcThemeConfig.moralities["Gothic Horror"][0];
    const out = generateNpcLocal(
      { theme: "Gothic Horror", alignment: morality.id },
      seededRng(7),
    );
    expect(out.lore).toContain(`- **Moral Stance**: ${morality.label}`);
  });

  it("contains all 10 D&D 2024 core species plus Half-Orc and Half-Elf in npcConfig.races and Classic Fantasy ancestries", () => {
    const required = [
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
    ];
    for (const r of required) {
      expect(npcConfig.races).toContain(r);
      expect(npcThemeConfig.ancestries["Classic Fantasy"]).toContain(r);
    }
  });

  it("generates cleanly for Aasimar, Goliath, Half-Orc, and Half-Elf without error", () => {
    for (const race of ["Aasimar", "Goliath", "Half-Orc", "Half-Elf"]) {
      const out = generateNpcLocal({ race }, seededRng(42));
      expect(out.type).toBe("character");
      expect(out.lore).toContain(`- **Ancestry**: ${race}`);
    }
  });

  it("falls back cleanly on unknown race input", () => {
    const out = generateNpcLocal({ race: "UnknownSpeciesXYZ" }, seededRng(42));
    expect(out.type).toBe("character");
  });

  it("injects D&D quick stats only when requested", () => {
    const without = generateNpcLocal({ role: "Mage" }, seededRng(3));
    expect(without.lore).not.toContain("Class / Archetype");
    const withStats = generateNpcLocal(
      { role: "Mage", includeDndQuickStats: true },
      seededRng(3),
    );
    expect(withStats.lore).toContain("Class / Archetype");
    expect(withStats.lore).toContain("Wizard / Level 5");
  });

  it("is deterministic for a fixed rng seed", () => {
    expect(generateNpcLocal({}, seededRng(99))).toEqual(
      generateNpcLocal({}, seededRng(99)),
    );
  });
});

describe("buildNpcPrompt", () => {
  it("embeds the theme voice, ban prompt, and session context", () => {
    const { systemInstruction, userMessage } = buildNpcPrompt(
      { theme: "Cyberpunk / Corporate", role: "Netrunner" },
      "- Existing: The Grid (faction)",
      seededRng(5),
    );
    expect(systemInstruction).toContain("near-future cyberpunk");
    expect(systemInstruction).toContain(NAME_BAN_PROMPT);
    expect(systemInstruction).toContain("- Existing: The Grid (faction)");
    expect(userMessage).toContain("- Role: Netrunner");
    expect(userMessage).toContain("Genre/Theme: Cyberpunk / Corporate");
  });

  it("uses the morality behavioral directive when the theme defines one", () => {
    const morality = npcThemeConfig.moralities["Classic Fantasy"][0];
    const { userMessage } = buildNpcPrompt(
      { theme: "Classic Fantasy", alignment: morality.id },
      "",
      seededRng(2),
    );
    expect(userMessage).toContain(`- Moral Stance: ${morality.label}`);
    expect(userMessage).toContain(morality.aiPromptDirective);
  });

  it("uses the Western / Frontier morality anchors and voice", () => {
    const morality = npcThemeConfig.moralities["Western / Frontier"][0];
    const { systemInstruction, userMessage } = buildNpcPrompt(
      { theme: "Western / Frontier", alignment: morality.id },
      "",
      seededRng(2),
    );
    expect(systemInstruction).toContain("weird west or classic frontier");
    expect(userMessage).toContain(`- Moral Stance: ${morality.label}`);
    expect(userMessage).toContain(morality.aiPromptDirective);
  });

  it("falls back to a generic voice for an unknown theme", () => {
    const { systemInstruction } = buildNpcPrompt(
      { theme: "Nonsense" },
      "",
      seededRng(1),
    );
    expect(systemInstruction).toContain("tabletop RPG");
  });

  it("rotates presentation and age deterministically via seeded rng", () => {
    const first = buildNpcPrompt(
      { role: "Merchant", background: "Artisan" },
      "",
      seededRng(7),
    );
    const second = buildNpcPrompt(
      { role: "Merchant", background: "Artisan" },
      "",
      seededRng(7),
    );
    expect(first.userMessage).toBe(second.userMessage);

    const presentations = new Map<string, number>();
    const ages = new Map<string, number>();
    const demoRegex =
      /- Demographic Focus \(unless Campaign Context specifies otherwise\): (female|male|androgynous), (young adult|adult in their 30s-50s|older \/ elderly)/;

    for (let seed = 1; seed <= 400; seed++) {
      const { userMessage } = buildNpcPrompt(
        {
          role: "Merchant",
          background: "Artisan",
          includeDndQuickStats: true,
        },
        "",
        seededRng(seed),
      );
      const match = userMessage.match(demoRegex);
      expect(match).not.toBeNull();
      presentations.set(match![1], (presentations.get(match![1]) ?? 0) + 1);
      ages.set(match![2], (ages.get(match![2]) ?? 0) + 1);
    }

    expect(new Set(presentations.keys())).toEqual(
      new Set(["female", "male", "androgynous"]),
    );
    expect(presentations.get("female")!).toBeGreaterThan(
      presentations.get("androgynous")! * 2,
    );
    expect(presentations.get("male")!).toBeGreaterThan(
      presentations.get("androgynous")! * 2,
    );

    expect(new Set(ages.keys())).toEqual(
      new Set(["young adult", "adult in their 30s-50s", "older / elderly"]),
    );
    expect(ages.get("adult in their 30s-50s")!).toBeGreaterThan(
      ages.get("young adult")!,
    );
    expect(ages.get("adult in their 30s-50s")!).toBeGreaterThan(
      ages.get("older / elderly")!,
    );
  });

  it("keeps both demographic picks when campaign context mentions age cues", () => {
    for (const context of [
      "an elderly retired fisherman",
      "a 45-year-old guild archivist",
      "an adult courier from the harbor",
    ]) {
      const { userMessage } = buildNpcPrompt(
        { role: "Scholar", background: "Sage", campaignContext: context },
        "",
        seededRng(11),
      );
      const line = userMessage.match(
        /- Demographic Focus \(unless Campaign Context specifies otherwise\): (.+)/,
      )?.[1];
      expect(line).toMatch(
        /^(?:female|male|androgynous), (?:young adult|adult in their 30s-50s|older \/ elderly)$/,
      );
    }
  });

  it("keeps both demographic picks when campaign context mentions unrelated pronouns", () => {
    for (const context of [
      "my sister's rival",
      "she runs the harbor watch",
      "they patrol the outer ward",
      "everyone owes them a favor",
      "their ledger never balances",
      "that stall is theirs alone",
    ]) {
      const { userMessage } = buildNpcPrompt(
        { role: "Guard", background: "Soldier", campaignContext: context },
        "",
        seededRng(13),
      );
      const line = userMessage.match(
        /- Demographic Focus \(unless Campaign Context specifies otherwise\): (.+)/,
      )?.[1];
      expect(line).toMatch(
        /^(?:female|male|androgynous), (?:young adult|adult in their 30s-50s|older \/ elderly)$/,
      );
    }
  });

  it("ignores demographic words in campaign context but honors cues in role/background", () => {
    const unrelatedContext = buildNpcPrompt(
      {
        role: "Merchant",
        background: "Sailor",
        campaignContext: "an old man watching the pier",
      },
      "",
      seededRng(5),
    );
    expect(unrelatedContext.userMessage).toMatch(
      /- Demographic Focus \(unless Campaign Context specifies otherwise\): (?:female|male|androgynous), (?:young adult|adult in their 30s-50s|older \/ elderly)/,
    );

    const genderedContext = buildNpcPrompt(
      {
        role: "Merchant",
        background: "Sailor",
        campaignContext: "The king's men guard their bridge by the old ruins.",
      },
      "",
      seededRng(6),
    );
    expect(genderedContext.userMessage).toMatch(
      /- Demographic Focus \(unless Campaign Context specifies otherwise\): (?:female|male|androgynous), (?:young adult|adult in their 30s-50s|older \/ elderly)/,
    );

    const explicitRole = buildNpcPrompt(
      { role: "A grandmother who runs the inn", background: "Merchant" },
      "",
      seededRng(7),
    );
    expect(explicitRole.userMessage).toMatch(
      /- Demographic Focus \(unless Campaign Context specifies otherwise\): (?:young adult|adult in their 30s-50s|older \/ elderly)/,
    );
    expect(explicitRole.userMessage).not.toMatch(
      /, (?:young adult|adult in their 30s-50s|older \/ elderly)/,
    );

    const genderRoleAgeBg = buildNpcPrompt(
      {
        role: "Guild Matron",
        background: "Retired Soldier",
      },
      "",
      seededRng(5),
    );
    expect(genderRoleAgeBg.userMessage).not.toContain("- Demographic Focus");
  });

  it("leaves campaign context about this NPC to the model", () => {
    // Campaign context is never scanned: the directive defers to it in words,
    // and the context itself reaches the prompt for the model to apply.
    for (const campaignContext of [
      "The NPC is a 70-year-old woman.",
      "The old king is a 70-year-old woman and the NPC guards the archive.",
      "The old king is a 70-year-old woman, while the NPC guards the archive.",
    ]) {
      const { userMessage } = buildNpcPrompt(
        { role: "Scholar", background: "Sage", campaignContext },
        "",
        seededRng(8),
      );
      expect(userMessage).toMatch(
        /- Demographic Focus \(unless Campaign Context specifies otherwise\): (?:female|male|androgynous), (?:young adult|adult in their 30s-50s|older \/ elderly)/,
      );
      expect(userMessage).toContain(campaignContext);
    }
  });

  it("does not suppress demographic focus on substring false-positives", () => {
    const { userMessage } = buildNpcPrompt(
      {
        role: "Merchant",
        background: "Hermit",
        race: "Human",
        campaignContext:
          "a hero from the ancient shelter who managed the eastern road",
      },
      "",
      seededRng(9),
    );
    expect(userMessage).toMatch(
      /- Demographic Focus \(unless Campaign Context specifies otherwise\): (?:female|male|androgynous), (?:young adult|adult in their 30s-50s|older \/ elderly)/,
    );
  });
});

describe("parseNpcResponse", () => {
  const { resolved } = buildNpcPrompt({ role: "Mage" }, "", seededRng(11));

  it("parses a fenced JSON payload", () => {
    const json =
      '```json\n{"title":"Sora","summary":"A mage.","content":"### Who they are\\nSora.","lore":"### At a Glance\\n- **Role**: Mage","labels":["mage"]}\n```';
    const out = parseNpcResponse(json, { role: "Mage" }, resolved);
    expect(out.title).toBe("Sora");
    expect(out.content).toContain("Sora");
    expect(out.labels).toEqual(["mage"]);
  });

  it("keeps bounded visual cues across categories (>8) and asks both modes for them without 3-8 cap", () => {
    const richCues = [
      " Female ",
      "elderly",
      "female",
      "Sora of the Ninth Gate",
      7,
      "x".repeat(30),
      "dragonborn",
      "mage",
      "scarred",
      "hooded",
      "bearded",
      "glasses",
      "staff",
      "library",
      "candlelit",
      "night",
      "sombre",
    ];
    const json = JSON.stringify({
      title: "Sora",
      content: "x",
      lore: "y",
      labels: ["mage"],
      visualCues: richCues,
    });
    const out = parseNpcResponse(json, { role: "Mage" }, resolved);
    expect(out.visualCues).toEqual([
      "female",
      "elderly",
      "dragonborn",
      "mage",
      "scarred",
      "hooded",
      "bearded",
      "glasses",
      "staff",
      "library",
      "candlelit",
      "night",
      "sombre",
    ]);
    expect(out.visualCues?.length).toBeGreaterThan(8);
    // Visual cues never leak into vault labels.
    expect(out.labels).toEqual(["mage"]);
    for (const mode of ["dossier", "table-card"] as const) {
      const instruction = buildNpcPrompt(
        { role: "Mage", mode },
        "",
        seededRng(3),
      ).systemInstruction;
      expect(instruction).toContain('"visualCues"');
      expect(instruction).not.toContain("3-8");
      expect(instruction).toContain('"primary"');
      expect(instruction).toContain('"demographics"');
      expect(instruction).toContain('"features"');
      expect(instruction).toContain('"setting"');
      expect(instruction).toContain('"mood"');
      expect(instruction).toContain('"time"');
      expect(instruction).toContain("attire/props");
      expect(instruction).toContain("time, lighting, or weather");
      expect(instruction).toContain("ancestry (if non-human)");
      expect(instruction).toContain("kebab-case");
      expect(instruction).toContain("do not split");
      expect(instruction).toContain("single core role");
      expect(instruction).toContain("no synonym role stacking");
      expect(instruction).toContain("static observable physical traits");
      expect(instruction).toContain("reflecting the active role");
      expect(instruction).toContain("not past background trade props");
      expect(instruction).toContain("not past background workspaces");
      expect(instruction).toContain("no gestures or postures");
      expect(instruction).toContain("canonical single-token");
      expect(instruction).toContain("no schedule phrases");
    }
    const humanOnlyInstruction = buildNpcPrompt(
      { role: "Detective", theme: "Modern Conspiracy", mode: "table-card" },
      "",
      seededRng(3),
    ).systemInstruction;
    expect(humanOnlyInstruction).not.toContain("ancestry (if non-human)");
    expect(humanOnlyInstruction).not.toContain("3-8");
    expect(humanOnlyInstruction).toContain("reflecting the active role");
    expect(humanOnlyInstruction).toContain("not past background trade props");
    expect(humanOnlyInstruction).toContain("sun-domain");
    expect(humanOnlyInstruction).toContain("tyranny-domain");
    expect(humanOnlyInstruction).toContain("sunburst-medallion");
    expect(humanOnlyInstruction).toContain("bone-censer");
    expect(humanOnlyInstruction).toContain("iron-crown");
    expect(humanOnlyInstruction).toContain("leaf-stole");
    expect(humanOnlyInstruction).toContain("necromancy");
    expect(humanOnlyInstruction).toContain("evocation");
    expect(humanOnlyInstruction).toContain("bone-tome");
    expect(humanOnlyInstruction).toContain("ember-staff");
    expect(humanOnlyInstruction).toContain("astral-astrolabe");
    expect(humanOnlyInstruction).toContain("warded-robes");
  });

  it("injects divine/arcane role guidance only for divine and arcane roles, not unrelated roles", () => {
    for (const mode of ["dossier", "table-card"] as const) {
      for (const divineRole of ["Cleric", "Priest", "Paladin", "Cultist"]) {
        const { userMessage } = buildNpcPrompt(
          { role: divineRole, mode },
          "",
          seededRng(19),
        );
        expect(userMessage).toContain("- Role Guidance:");
        expect(userMessage).toContain("deity's domain/portfolio");
        expect(userMessage).not.toContain("arcane school or magical specialty");
      }

      for (const arcaneRole of ["Wizard", "Mage", "Sorcerer", "Warlock"]) {
        const { userMessage } = buildNpcPrompt(
          { role: arcaneRole, mode },
          "",
          seededRng(19),
        );
        expect(userMessage).toContain("- Role Guidance:");
        expect(userMessage).toContain("arcane school or magical specialty");
        expect(userMessage).not.toContain("deity's domain/portfolio");
      }

      for (const unrelatedRole of [
        "Smith",
        "Guard",
        "Merchant",
        "Damage Assessor",
      ]) {
        const { userMessage } = buildNpcPrompt(
          {
            role: unrelatedRole,
            mode,
            campaignContext:
              "Serves near the king's wizard tower and the high priest's temple.",
          },
          "",
          seededRng(19),
        );
        expect(userMessage).not.toContain("- Role Guidance:");
        expect(userMessage).not.toContain("deity's domain/portfolio");
        expect(userMessage).not.toContain("arcane school or magical specialty");
      }
    }
  });

  it("parses categorized visualCues into both flattened visualCues and visualCueGroups while preserving legacy flat arrays", () => {
    const categorizedJson = JSON.stringify({
      title: "Toma Zoric",
      content: "### Who they are\nToma.",
      lore: "### At a Glance\n- **Role**: Nomad",
      labels: ["nomad"],
      visualCues: {
        primary: ["nomad"],
        demographics: ["male", "adult"],
        features: ["oil-stained", "scarred"],
        setting: ["culvert", "alley"],
        mood: ["tense"],
        time: ["night"],
      },
    });
    const categorizedOut = parseNpcResponse(
      categorizedJson,
      { role: "Nomad", theme: "Cyberpunk / Corporate" },
      resolved,
    );
    expect(categorizedOut.visualCues).toEqual([
      "nomad",
      "male",
      "adult",
      "oil-stained",
      "scarred",
      "culvert",
      "alley",
      "tense",
      "night",
    ]);
    expect(categorizedOut.visualCueGroups).toEqual({
      primary: ["nomad"],
      demographics: ["male", "adult"],
      features: ["oil-stained", "scarred"],
      setting: ["culvert", "alley"],
      mood: ["tense"],
      time: ["night"],
    });

    const legacyJson = JSON.stringify({
      title: "Sora",
      content: "x",
      lore: "y",
      labels: ["mage"],
      visualCues: ["female", "mage", "scarred"],
    });
    const legacyOut = parseNpcResponse(legacyJson, { role: "Mage" }, resolved);
    expect(legacyOut.visualCues).toEqual(["female", "mage", "scarred"]);
    expect(legacyOut).not.toHaveProperty("visualCueGroups");
  });

  it("omits visual cues when the model sends none or only invalid ones", () => {
    for (const visualCues of [
      undefined,
      "female",
      [],
      [42, "a name with: punctuation"],
      {},
      { primary: [], features: ["bad:cue"] },
    ]) {
      const out = parseNpcResponse(
        JSON.stringify({
          title: "Sora",
          content: "x",
          lore: "y",
          labels: [],
          visualCues,
        }),
        { role: "Mage" },
        resolved,
      );
      expect(out).not.toHaveProperty("visualCues");
      expect(out).not.toHaveProperty("visualCueGroups");
    }
  });

  it("injects quick stats into parsed lore when requested", () => {
    const json =
      '{"title":"Sora","summary":"x","content":"y","lore":"### At a Glance\\n- **Role**: Mage","labels":[]}';
    const out = parseNpcResponse(
      json,
      { role: "Mage", includeDndQuickStats: true },
      resolved,
    );
    expect(out.lore).toContain("Class / Archetype");
  });

  it("throws on invalid JSON so the caller can fall back", () => {
    expect(() =>
      parseNpcResponse("not json", { role: "Mage" }, resolved),
    ).toThrow();
  });
});

describe("injectDndNpcQuickStats", () => {
  it("is idempotent", () => {
    const once = injectDndNpcQuickStats(
      "### At a Glance\n- **Role**: Mage",
      "Mage",
    );
    expect(injectDndNpcQuickStats(once, "Mage")).toBe(once);
  });
});

describe("Delve Boss / Key NPC contextual generation", () => {
  it("generates local delve boss output with lair sector, alert response, and secret tie", () => {
    const out = generateNpcLocal(
      {
        role: "Dungeon Mastermind",
        theme: "Classic Fantasy",
        delveContext: {
          delveTitle: "The Sunken Vault",
          conflict: "Goblins vs Kobold miners",
          secret: "Houses an active planar core",
          sectors: ["Guarded Gateway", "Deep Arcana Vault"],
        },
      },
      seededRng(42),
    );

    expect(out.lore).toContain("- **Delve Sector / Lair**:");
    expect(out.lore).toContain("- **Relation to Inhabitants**:");
    expect(out.lore).toContain("- **Tie to Central Secret**:");
    expect(out.lore).toContain("### Alert & Lair Response");
    expect(out.lore).toContain("Stage 1 (Unaware)");
    expect(out.lore).toContain("Stage 2 (Alerted)");
    expect(out.lore).toContain("Stage 3 (Lair Defense / Confrontation)");
    expect(out.labels).toContain("delve-boss");
    expect(out.labels).toContain("dungeon-npc");
  });

  it("builds an AI prompt with delve instructions and structured delve context block", () => {
    const { systemInstruction, userMessage, resolved } = buildNpcPrompt(
      {
        role: "Bound Vault Guardian",
        delveContext: {
          delveTitle: "Submerged Crypt",
          theme: "Gothic Horror",
          conflict: "Vampire spawn feasting on trapped ghouls",
          secret: "A silver sarcophagus contains a star beast",
          sectors: ["Flooded Nave", "Inner Crypt"],
        },
      },
      "",
      seededRng(10),
    );

    expect(resolved.isDelve).toBe(true);
    expect(systemInstruction).toContain("DELVE / DUNGEON CONTEXT ACTIVE");
    expect(systemInstruction).toContain("Alert & Lair Response");
    expect(userMessage).toContain("[Delve Source Context]");
    expect(userMessage).toContain("- Dungeon Location: Submerged Crypt");
    expect(userMessage).toContain(
      "- Central Secret / Mystery: A silver sarcophagus contains a star beast",
    );
    expect(userMessage).toContain("- Key Sectors: Flooded Nave, Inner Crypt");
  });

  it("parses AI response and injects delve-boss and dungeon-npc labels", () => {
    const { resolved } = buildNpcPrompt(
      {
        role: "Dungeon Mastermind",
        delveContext: "Ancient Necropolis",
      },
      "",
      seededRng(15),
    );

    const json =
      '{"title":"Xalvador","summary":"Lair master.","content":"### Who they are\\nXalvador.","lore":"### At a Glance\\n- **Role**: Dungeon Mastermind","labels":["rpg-character"]}';
    const out = parseNpcResponse(json, {}, resolved);
    expect(out.labels).toContain("delve-boss");
    expect(out.labels).toContain("dungeon-npc");
  });
});

describe("Table Card (6-Element) NPC mode", () => {
  it("generates 6-element table card locally with want, mannerism, contradiction, relationship, sensory tag, and knowledge/secrets", () => {
    const out = generateNpcLocal(
      {
        role: "Blacksmith",
        theme: "Classic Fantasy",
        mode: "table-card",
      },
      seededRng(42),
    );

    expect(out.content).toContain("### The Six Elements");
    expect(out.content).toContain("- **Immediate Want**:");
    expect(out.content).toContain("- **Physical Mannerism**:");
    expect(out.content).toContain("- **Sharp Contradiction**:");
    expect(out.content).toContain("- **Relationship Hook**:");
    expect(out.content).toContain("- **Sensory Tag**:");
    expect(out.content).toContain("- **Knowledge & Secrets**:");
    expect(out.content).toContain("### Table Delivery");

    expect(out.lore).toContain("- **Immediate Want**:");
    expect(out.lore).toContain("- **Contradiction**:");
    expect(out.lore).toContain("- **Relationship Hook**:");
    expect(out.lore).toContain("- **Sensory Tag**:");
    expect(out.lore).toContain("- **Knowledge & Secrets**:");

    expect(out.labels).toContain("table-card");
  });

  it("supports mode: 'short' as an alias for table-card", () => {
    const out = generateNpcLocal(
      {
        role: "Guard",
        mode: "short",
      },
      seededRng(7),
    );

    expect(out.content).toContain("### The Six Elements");
    expect(out.labels).toContain("table-card");
  });

  it("keeps local knowledge and secrets usable across genres", () => {
    for (let seed = 0; seed < 30; seed++) {
      const out = generateNpcLocal(
        { theme: "Cyberpunk", role: "Street Fixer", mode: "table-card" },
        seededRng(seed),
      );
      const knowledgeSecrets = out.content.match(
        /- \*\*Knowledge & Secrets\*\*: (.+)/,
      )?.[1];

      expect(knowledgeSecrets).toBeTruthy();
      expect(knowledgeSecrets).not.toMatch(
        /\b(?:baron|archmage|apothecary|garrison|crown|royal)\b/i,
      );
    }
  });

  it("builds an AI prompt tailored for the 6-element memorable NPC anatomy", () => {
    const { systemInstruction, resolved } = buildNpcPrompt(
      {
        role: "Merchant",
        mode: "table-card",
      },
      "",
      seededRng(9),
    );

    expect(resolved.mode).toBe("table-card");
    expect(systemInstruction).toContain("6-element memorable NPC anatomy");
    expect(systemInstruction).toContain("### The Six Elements");
    expect(systemInstruction).toContain("### Table Delivery");
    expect(systemInstruction).toContain("Immediate Want");
    expect(systemInstruction).toContain("Sharp Contradiction");
    expect(systemInstruction).toContain("Sensory Tag");
    expect(systemInstruction).toContain("Knowledge & Secrets");
  });

  it("parses AI response and injects table-card label in table-card mode", () => {
    const { resolved } = buildNpcPrompt(
      {
        role: "Scholar",
        mode: "table-card",
      },
      "",
      seededRng(12),
    );

    const json =
      '{"title":"Master Eldon","summary":"Scholastic fence.","content":"### The Six Elements\\n- **Immediate Want**: Needs ink.","lore":"### At a Glance\\n- **Role**: Scholar","labels":["rpg-character"]}';
    const out = parseNpcResponse(json, {}, resolved);
    expect(out.labels).toContain("table-card");
  });

  it("does not consume table-card RNG picks in dossier mode", () => {
    const resolved = resolveNpc({ role: "Guard" }, seededRng(42));

    expect(resolved.mode).toBe("dossier");
    expect(resolved.immediateWant).toBeUndefined();
    expect(resolved.contradiction).toBeUndefined();
    expect(resolved.relationshipHook).toBeUndefined();
    expect(resolved.sensoryTag).toBeUndefined();
    expect(resolved.knowledgeSecrets).toBeUndefined();
  });

  it("consumes exactly 5 fewer RNG calls in dossier mode than table-card mode", () => {
    function countRngCalls(mode: "dossier" | "table-card"): number {
      let calls = 0;
      const base = seededRng(42);
      const counting = () => {
        calls++;
        return base();
      };
      resolveNpc({ role: "Guard", mode }, counting);
      return calls;
    }

    expect(countRngCalls("table-card") - countRngCalls("dossier")).toBe(5);
  });

  it("produces grammatically sound summaries for every immediate-want variant", () => {
    for (let seed = 0; seed < 30; seed++) {
      const out = generateNpcLocal(
        { role: "Guard", mode: "table-card" },
        seededRng(seed),
      );
      expect(out.summary).not.toMatch(
        /who urgently (needs|desperate|seeking|searching|wants|looking)/i,
      );
    }
  });

  it("keeps table-card Sharp Contradiction free of mismatched occupation or ancestry prefixes", () => {
    for (let seed = 0; seed < 30; seed++) {
      const out = generateNpcLocal(
        {
          race: "Elf",
          role: "Mage",
          alignment: "True Neutral",
          mode: "table-card",
          includeDndQuickStats: true,
        },
        seededRng(seed),
      );
      const contradiction = out.content.match(
        /- \*\*Sharp Contradiction\*\*: (.+)/,
      )?.[1];
      expect(contradiction).toBeTruthy();
      expect(contradiction).not.toMatch(
        /^(?:A|An)\s+(?:ruthless mercenary|austere inquisitor|terrifying underworld|burly town blacksmith|haughty elven scholar|greedy moneylender|reclusive hedge wizard|grim cemetery keeper|paranoid smuggler|veteran city watch|aristocratic magistrate|zealous temple priest)\b/i,
      );
    }
  });
});

describe("NPC background field and theme-aware ancestry (Option B)", () => {
  it("resolves explicit or themed background and ignores ancestry on human-only themes", () => {
    const fantasy = resolveNpc(
      {
        theme: "Classic Fantasy",
        ancestry: "Elf",
        background: "Hermit",
        role: "Scholar",
      },
      seededRng(11),
    );
    expect(fantasy.isHumanOnly).toBe(false);
    expect(fantasy.race).toBe("Elf");
    expect(fantasy.background).toBe("Hermit");

    for (const theme of HUMAN_ONLY_NPC_THEMES) {
      expect(isHumanOnlyNpcTheme(theme)).toBe(true);
      const resolved = resolveNpc(
        {
          theme,
          ancestry: "Elf",
          race: "Dwarf",
          background: "Custom Drifter",
        },
        seededRng(12),
      );
      expect(resolved.isHumanOnly).toBe(true);
      expect(resolved.race).toBe("Human");
      expect(resolved.background).toBe("Custom Drifter");
    }
  });

  it("omits Ancestry and includes Background on human-only themes across prompts and both local modes", () => {
    for (const theme of HUMAN_ONLY_NPC_THEMES) {
      const bg = npcThemeConfig.backgrounds[theme][0];
      for (const mode of ["dossier", "table-card"] as const) {
        const prompt = buildNpcPrompt(
          {
            theme,
            ancestry: "Elf",
            race: "Dwarf",
            background: bg,
            mode,
          },
          "",
          seededRng(7),
        );
        expect(prompt.userMessage).not.toContain("Ancestry");
        expect(prompt.systemInstruction).not.toContain("- **Ancestry**:");
        expect(prompt.userMessage).toContain(`- Background: ${bg}`);
        expect(prompt.systemInstruction).toContain("- **Background**:");

        const local = generateNpcLocal(
          {
            theme,
            ancestry: "Elf",
            race: "Dwarf",
            background: bg,
            mode,
          },
          seededRng(7),
        );
        expect(local.lore).not.toContain("- **Ancestry**:");
        expect(local.lore).toContain(`- **Background**: ${bg}`);
        const summary = (local.summary ?? "").toLowerCase();
        expect(summary).not.toContain("elf");
        expect(summary).not.toContain("dwarf");
        expect(summary).toContain(bg.toLowerCase());
      }
    }
  });

  it("includes both Ancestry and Background on multi-species themes and custom backgrounds", () => {
    for (const mode of ["dossier", "table-card"] as const) {
      const prompt = buildNpcPrompt(
        {
          theme: "Sci-Fi / Space Opera",
          ancestry: "Android",
          background: "Shipwrecked Astrologer",
          role: "Free Trader",
          mode,
        },
        "",
        seededRng(9),
      );
      expect(prompt.userMessage).toContain("- Ancestry/Race: Android");
      expect(prompt.userMessage).toContain(
        "- Background: Shipwrecked Astrologer",
      );
      expect(prompt.systemInstruction).toContain("- **Ancestry**:");
      expect(prompt.systemInstruction).toContain("- **Background**:");

      const local = generateNpcLocal(
        {
          theme: "Sci-Fi / Space Opera",
          ancestry: "Android",
          background: "Shipwrecked Astrologer",
          role: "Free Trader",
          mode,
        },
        seededRng(9),
      );
      expect(local.lore).toContain("- **Ancestry**: Android");
      expect(local.lore).toContain("- **Background**: Shipwrecked Astrologer");
      const summary = (local.summary ?? "").toLowerCase();
      expect(summary).toContain("android");
      expect(summary).toContain("shipwrecked astrologer");
    }
  });

  it("omits race from parseNpcResponse fallback summary on human-only themes", () => {
    const { resolved } = buildNpcPrompt(
      {
        theme: "Modern Conspiracy",
        background: "Whistleblower",
        role: "Journalist",
      },
      "",
      seededRng(3),
    );
    const out = parseNpcResponse(
      JSON.stringify({
        title: "Vera Cole",
        content: "### Who they are\nVera watches the wire.",
        lore: "### At a Glance\n- **Background**: Whistleblower",
        labels: ["journalist"],
      }),
      { theme: "Modern Conspiracy" },
      resolved,
    );
    expect(out.title).toBe("Vera Cole");
    const summary = (out.summary ?? "").toLowerCase();
    expect(summary).not.toContain("human");
    expect(summary).toContain("journalist");
    expect(summary).toContain("whistleblower");
  });

  it("includes Nomad and Rockerboy under Cyberpunk / Corporate with valid trait definitions", () => {
    const vocab = new Set<string>(NPC_TRAIT_VOCABULARY);
    const roles = npcThemeConfig.roles["Cyberpunk / Corporate"];
    for (const role of ["Nomad", "Rockerboy"] as const) {
      expect(roles).toContain(role);
      const traits = NPC_ROLE_TRAITS[role];
      expect(traits?.length).toBeGreaterThan(0);
      for (const trait of traits ?? []) {
        expect(vocab.has(trait)).toBe(true);
      }

      const resolved = resolveNpc(
        { theme: "Cyberpunk / Corporate", role },
        seededRng(17),
      );
      expect(resolved.role).toBe(role);

      const local = generateNpcLocal(
        { theme: "Cyberpunk / Corporate", role },
        seededRng(17),
      );
      expect(local.lore).toContain(`- **Role**: ${role}`);

      const prompt = buildNpcPrompt(
        { theme: "Cyberpunk / Corporate", role },
        "",
        seededRng(17),
      );
      expect(prompt.userMessage).toContain(`- Role: ${role}`);
    }
  });

  it("includes Detective, Doctor, Hacker, and Academic under Modern Conspiracy with valid trait definitions", () => {
    const vocab = new Set<string>(NPC_TRAIT_VOCABULARY);
    const roles = npcThemeConfig.roles["Modern Conspiracy"];
    for (const role of ["Detective", "Doctor", "Hacker", "Academic"] as const) {
      expect(roles).toContain(role);
      const traits = NPC_ROLE_TRAITS[role];
      expect(traits?.length).toBeGreaterThan(0);
      for (const trait of traits ?? []) {
        expect(vocab.has(trait)).toBe(true);
      }

      const resolved = resolveNpc(
        { theme: "Modern Conspiracy", role },
        seededRng(23),
      );
      expect(resolved.role).toBe(role);
      expect(resolved.isHumanOnly).toBe(true);

      const local = generateNpcLocal(
        { theme: "Modern Conspiracy", role },
        seededRng(23),
      );
      expect(local.lore).toContain(`- **Role**: ${role}`);
      expect(local.lore).not.toContain("- **Ancestry**:");

      const prompt = buildNpcPrompt(
        { theme: "Modern Conspiracy", role },
        "",
        seededRng(23),
      );
      expect(prompt.userMessage).toContain(`- Role: ${role}`);
    }
  });

  it("splits Gothic Horror and Vampire / Urban Noir pools cleanly and preserves legacy Vampire / Gothic Noir alias", () => {
    expect(npcThemeConfig.ancestries["Gothic Horror"]).not.toContain("Vampire");
    expect(npcThemeConfig.ancestries["Gothic Horror"]).toContain("Dhampir");
    expect(npcThemeConfig.ancestries["Vampire / Urban Noir"]).toContain(
      "Vampire",
    );
    expect(npcThemeConfig.ancestries["Vampire / Urban Noir"]).toContain(
      "Thin-Blood",
    );
    expect(npcThemeConfig.roles["Gothic Horror"]).not.toContain(
      "Private Detective",
    );
    expect(npcThemeConfig.roles["Vampire / Urban Noir"]).toContain(
      "Private Detective",
    );

    const legacyResolved = resolveNpc(
      { theme: "Vampire / Gothic Noir" },
      seededRng(13),
    );
    expect(legacyResolved.theme).toBe("Gothic Horror");
    expect(npcThemeConfig.ancestries["Gothic Horror"]).toContain(
      legacyResolved.race,
    );

    const vampireResolved = resolveNpc({ theme: "vampire" }, seededRng(13));
    expect(vampireResolved.theme).toBe("Vampire / Urban Noir");
    expect(npcThemeConfig.roles["Vampire / Urban Noir"]).toContain(
      vampireResolved.role,
    );

    const unknownResolved = resolveNpc(
      { theme: "Nonexistent Genre" },
      seededRng(13),
    );
    expect(npcConfig.races).toContain(unknownResolved.race);
  });
});
