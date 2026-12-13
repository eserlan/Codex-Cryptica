import { describe, expect, it } from "vitest";
import {
  buildMagicSystemPrompt,
  extractMagicSystemNames,
  generateMagicSystemLocal,
  magicSystemConfig,
  parseMagicSystemResponse,
  resolveMagicSystem,
  tryParseMagicSystemResponse,
} from "./public-magic-system";
import { OPTIONAL_SOFT_LIMITS } from "./public-magic-system-constants";
import { getGenerator } from "./campaign-generator-registry";

describe("public-magic-system", () => {
  it("resolves hard, hybrid and soft designs with coherent defaults and optional limits on soft magic", () => {
    const soft = resolveMagicSystem({
      genre: "Classic Fantasy",
      designApproach: "Soft (Mysterious, Atmospheric & Unbounded)",
    });
    expect(soft.resolved.rigidity).toBe("soft");
    expect(soft.resolved.hasExplicitCosts).toBe(false);
    expect(soft.resolved.limitsAndCosts).toBe(OPTIONAL_SOFT_LIMITS);
    expect(soft.core.rigidity).toBe("soft");

    const softWithExplicitCost = resolveMagicSystem({
      genre: "Classic Fantasy",
      designApproach: "Soft (Mysterious, Atmospheric & Unbounded)",
      limitsAndCosts: "Memory, Attention or Identity Erosion",
    });
    expect(softWithExplicitCost.resolved.rigidity).toBe("soft");
    expect(softWithExplicitCost.resolved.hasExplicitCosts).toBe(true);
    expect(softWithExplicitCost.resolved.limitsAndCosts).toBe(
      "Memory, Attention or Identity Erosion",
    );

    const hard = resolveMagicSystem({
      genre: "Classic Fantasy",
      designApproach: "Hard (Explicit Rules & Limits)",
    });
    expect(hard.resolved.rigidity).toBe("hard");
    expect(hard.resolved.hasExplicitCosts).toBe(true);
    expect(hard.resolved.limitsAndCosts).not.toBe(OPTIONAL_SOFT_LIMITS);
    expect(hard.core.rigidity).toBe("hard");
  });

  it("generates coherent local soft magic without inventing rigid casting fees", () => {
    const out = generateMagicSystemLocal(
      {
        genre: "Classic Fantasy",
        designApproach: "Soft (Mysterious, Atmospheric & Unbounded)",
      },
      () => 0,
    );
    expect(out.type).toBe("note");
    expect(out.kind).toBe("magic-system");
    expect(out.content).toContain("## Boundaries & Unspoken Restraint");
    expect(out.content).not.toContain("## Limits, Costs & Hard Prohibitions");
    expect(out.magicSystem?.hasExplicitCosts).toBe(false);
    expect(out.magicSystem?.institution.title).toBeTruthy();
    expect(out.magicSystem?.resource.title).toBeTruthy();
    expect(out.lore).toContain("### Hidden Truths, Loopholes & Escalation");
    expect(out.lore).toContain(out.magicSystem!.institution.secret);
    expect(out.content).not.toContain(out.magicSystem!.institution.secret);
  });

  it("adapts vocabulary and institutions cleanly across non-fantasy genres", () => {
    const cyber = generateMagicSystemLocal(
      {
        genre: "Cyberpunk / Corporate",
        designApproach: "Hard (Explicit Rules & Limits)",
        worldImpact: "Economy, Supply Chains & Labour",
      },
      () => 0,
    );
    expect(cyber.content).toMatch(/wetware|cartridge|faraday|corporate/i);
    expect(cyber.content).not.toMatch(/parchment|chivalry|wizard tower/i);
    expect(cyber.magicSystem?.institution.title).toBeTruthy();
    expect(cyber.magicSystem?.resource.title).toBeTruthy();
  });

  it("avoids already used names and never collides with reserved example names", () => {
    const first = generateMagicSystemLocal(
      {
        genre: "Classic Fantasy",
        designApproach: "Hard (Explicit Rules & Limits)",
      },
      () => 0,
    );
    const avoidNames = extractMagicSystemNames(first);
    const second = generateMagicSystemLocal(
      {
        genre: "Classic Fantasy",
        designApproach: "Hard (Explicit Rules & Limits)",
        avoidNames,
      },
      () => 0,
    );

    const lowerFirst = avoidNames.map((n) => n.toLowerCase());
    for (const name of extractMagicSystemNames(second)) {
      expect(lowerFirst).not.toContain(name.toLowerCase());
      expect([
        "ash-weaving",
        "harbour cords",
        "kiln-glass sigils",
      ]).not.toContain(name.toLowerCase());
    }
  });

  it("builds prompts respecting soft-magic optional limits and session context", () => {
    const prompt = buildMagicSystemPrompt({
      genre: "Cosmic Horror",
      designApproach: "Soft (Mysterious, Atmospheric & Unbounded)",
      campaignContext: "Port Halden customs houses are burning",
      avoidNames: ["Pale Horizon Lore"],
    });
    expect(prompt.userMessage).toContain("Do NOT invent hard casting fees");
    expect(prompt.userMessage).toContain(
      "Port Halden customs houses are burning",
    );
    expect(prompt.userMessage).toContain("Pale Horizon Lore");
  });

  it("parses valid AI JSON and rejects malformed JSON or leaked secrets", () => {
    const valid = tryParseMagicSystemResponse(
      JSON.stringify({
        title: "Salt-Line Charter",
        summary: "Harbour surveyors trade brine-weights for brief sanctuary.",
        content: "## Overview & Sensory Signature\nClean salt crystals align.",
        lore: "### At a Glance\nGM prep notes only.",
        institution: {
          title: "Dockside Assay Office",
          publicRole: "Stamps purity seals.",
          internalTension: "Clerks strike over hazard pay.",
          secret:
            "Senior assayers secretly diluted winter salt allocations with river silt.",
          relationshipLabel: "regulated by",
        },
        resource: {
          title: "Sealed Brine Phials",
          entityType: "item",
          description: "Stoppered flasks of tidal brine.",
          scarcityOrAccess: "Distributed monthly.",
          gmSecret:
            "Every fourth crate came from a condemned cistern under the hospital.",
          relationshipLabel: "channels",
        },
        labels: ["coastal"],
      }),
      { genre: "Classic Fantasy" },
    );

    expect(valid).not.toBeNull();
    expect(valid?.title).toBe("Salt-Line Charter");
    expect(valid?.magicSystem?.institution.title).toBe("Dockside Assay Office");
    expect(valid?.magicSystem?.resource.entityType).toBe("item");

    const leaked = tryParseMagicSystemResponse(
      JSON.stringify({
        title: "Salt-Line Charter",
        content:
          "Senior assayers secretly diluted winter salt allocations with river silt.",
        lore: "GM notes.",
        institution: {
          title: "Dockside Assay Office",
          secret:
            "Senior assayers secretly diluted winter salt allocations with river silt.",
        },
      }),
    );
    expect(leaked).toBeNull();

    expect(tryParseMagicSystemResponse("not valid json")).toBeNull();
    for (const badInput of [
      "",
      "null",
      "[]",
      "{}",
      JSON.stringify({ title: "Only Title" }),
      JSON.stringify({ title: "T", content: "", lore: "GM" }),
      JSON.stringify({ title: "T", content: "Body", lore: "   " }),
    ]) {
      expect(tryParseMagicSystemResponse(badInput)).toBeNull();
    }

    const leakedResourceSecret = tryParseMagicSystemResponse(
      JSON.stringify({
        title: "Salt-Line Charter",
        content:
          "Every fourth crate came from a condemned cistern under the hospital.",
        lore: "GM notes.",
        resource: {
          title: "Brine",
          entityType: "invalid-type",
          gmSecret:
            "Every fourth crate came from a condemned cistern under the hospital.",
        },
      }),
    );
    expect(leakedResourceSecret).toBeNull();

    const sanitizedMeta = tryParseMagicSystemResponse(
      JSON.stringify({
        title: "Salt-Line Charter",
        content: "## Overview & Sensory Signature\nSafe player prose.",
        lore: "### At a Glance\nGM secret notes.",
        resource: {
          title: "Salt-Line Ledger",
          entityType: "unexpected-type",
          gmSecret:
            "Every fourth crate came from a condemned cistern under the hospital.",
        },
        labels: ["coastal", "magic-system", "coastal", "", "   "],
      }),
      { genre: "Classic Fantasy" },
    );
    expect(sanitizedMeta).not.toBeNull();
    expect(["item", "note"]).toContain(
      sanitizedMeta!.magicSystem!.resource.entityType,
    );
    expect(sanitizedMeta?.labels).toEqual([
      "magic-system",
      sanitizedMeta!.magicSystem!.rigidity,
      "coastal",
    ]);

    const safeFallback = parseMagicSystemResponse("not valid json", {
      genre: magicSystemConfig.genres[0],
    });
    expect(safeFallback.type).toBe("note");
    expect(safeFallback.magicSystem).toBeDefined();
  });

  it("registers cleanly in the campaign generator registry", () => {
    const def = getGenerator("magic-system");
    expect(def.entityType).toBe("note");
    const request = {
      generatorId: "magic-system" as const,
      options: { designApproach: "Hard (Explicit Rules & Limits)" },
      useAI: false,
      themeId: "workspace",
    };
    const out = def.generate(request);
    const draft = def.mapOutputToDraft(out, request);
    expect(draft.entityType).toBe("note");
    expect(draft.magicSystem?.title).toBe(out.title);
  });
});
