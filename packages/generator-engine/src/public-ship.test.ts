import { describe, it, expect } from "vitest";
import {
  generateShipLocal,
  buildShipPrompt,
  parseShipResponse,
  shipConfig,
} from "./public-ship";

const seededRng = (seed: number) => {
  let s = seed;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
};

describe("generateShipLocal", () => {
  it("returns a valid PublicGeneratorOutput shape", () => {
    const result = generateShipLocal({}, seededRng(42));
    expect(result).toMatchObject({
      type: "location",
      title: expect.any(String),
      summary: expect.any(String),
      content: expect.any(String),
      lore: expect.any(String),
      labels: expect.arrayContaining(["rpg-ship"]),
      status: "active",
    });
  });

  it("uses provided options", () => {
    const result = generateShipLocal(
      {
        genre: "Space Opera",
        role: "Flagship",
        scale: "Capital ship (500–2,000 crew)",
        condition: "Pristine — fresh from the shipyard",
      },
      seededRng(1),
    );
    expect(result.lore).toContain("Flagship");
    expect(result.content).toBeTruthy();
  });

  it("gives Pirate ships a captain and crew culture", () => {
    const result = generateShipLocal(
      { genre: "Pirate / Age of Sail" },
      seededRng(11),
    );

    expect(result.content).toContain("## Captain, Officers & Crew");
    expect(result.content).toContain("### Officer Roster");
    expect(result.lore).toContain("**Captain / Commander**:");
    expect(result.lore).toContain("**Captain Brief**:");
    expect(result.lore).toContain("**Named Officers**:");
    expect(result.lore).toContain("**Officer Briefs**:");
    expect(result.lore).toContain("**Crew Culture**:");
  });

  it("supports crew-scale Space Western ships without franchise vessel names", () => {
    const result = generateShipLocal(
      {
        genre: "Space Western",
        role: "Patched Light Freighter",
        scale: "Small Runner / Courier (2–6 crew)",
      },
      seededRng(11),
    );

    expect(result.lore).toContain("Patched Light Freighter");
    expect(shipConfig.rolesByGenre["Space Western"]).toContain(
      "Patched Light Freighter",
    );
    expect(shipConfig.nameWordsByGenre["Space Western"]).not.toEqual(
      expect.arrayContaining([
        "Enterprise",
        "Millennium",
        "Tantive",
        "Home One",
      ]),
    );
  });

  it("generates non-empty content sections", () => {
    const result = generateShipLocal({}, seededRng(99));
    expect(result.content).toContain("## Core Concept");
    expect(result.content).toContain("## First Look");
    expect(result.content).toContain("## History");
  });

  it("generates non-empty lore sections", () => {
    const result = generateShipLocal({}, seededRng(7));
    expect(result.lore).toContain("### Ship Profile");
    expect(result.lore).toContain("### Key Zones");
    expect(result.lore).toContain("### Complication");
    expect(result.lore).toContain("### Secret");
    expect(result.lore).toContain("### Adventure Hooks");
  });

  it("covers all supported genres without throwing", () => {
    for (const genre of shipConfig.genres) {
      expect(() => generateShipLocal({ genre }, seededRng(123))).not.toThrow();
    }
  });

  it("keeps historical vessel scales grounded by genre", () => {
    const pirate = generateShipLocal(
      { genre: "Pirate / Age of Sail" },
      seededRng(123),
    );
    const sciFi = generateShipLocal({ genre: "Sci-Fi" }, seededRng(123));

    expect(pirate.lore).not.toContain("10,000+");
    expect(sciFi.lore).toBeTruthy();
    expect(shipConfig.scalesByGenre["Sci-Fi"]).toContain(
      "Station-class vessel (10,000+ inhabitants)",
    );
    expect(shipConfig.scalesByGenre["Pirate / Age of Sail"]).not.toContain(
      "Station-class vessel (10,000+ inhabitants)",
    );
  });

  it("produces different results for different seeds", () => {
    const a = generateShipLocal({}, seededRng(1));
    const b = generateShipLocal({}, seededRng(500));
    // At minimum title or summary should differ
    expect(a.title !== b.title || a.summary !== b.summary).toBe(true);
  });

  it("avoids double 'The The', mid-word hook truncation, and sci-fi bleed in Dark Fantasy", () => {
    for (let seed = 1; seed <= 25; seed += 1) {
      const result = generateShipLocal(
        { genre: "Dark Fantasy" },
        seededRng(seed),
      );
      expect(result.content).not.toContain("The The ");
      expect(result.content).not.toContain("commands a ");
      expect(result.content).not.toContain("keeps the drive alive");
      expect(result.lore).not.toContain("Airlock");
      expect(result.lore).not.toContain("…");
    }
  });
});

describe("buildShipPrompt", () => {
  it("returns systemInstruction, userMessage, and resolved", () => {
    const result = buildShipPrompt({}, "", seededRng(1));
    expect(result).toMatchObject({
      systemInstruction: expect.any(String),
      userMessage: expect.any(String),
      resolved: expect.objectContaining({
        name: expect.any(String),
        genre: expect.any(String),
        role: expect.any(String),
      }),
    });
  });

  it("includes campaignContext in userMessage when provided", () => {
    const result = buildShipPrompt(
      { campaignContext: "near the Vega Rift" },
      "",
      seededRng(1),
    );
    expect(result.userMessage).toContain("Vega Rift");
  });

  it("respects provided options", () => {
    const result = buildShipPrompt(
      { genre: "Cyberpunk", role: "Ghost Ship" },
      "",
      seededRng(1),
    );
    expect(result.userMessage).toContain("Cyberpunk");
    expect(result.userMessage).toContain("Ghost Ship");
  });

  it("asks for Pirate captain and crew details", () => {
    const result = buildShipPrompt(
      { genre: "Pirate / Age of Sail" },
      "",
      seededRng(3),
    );

    expect(result.userMessage).toContain("- Captain / Commander:");
    expect(result.userMessage).toContain("- Captain Brief:");
    expect(result.userMessage).toContain("- Named Officers:");
    expect(result.userMessage).toContain("- Officer Briefs:");
    expect(result.userMessage).toContain("- Crew Culture:");
    expect(result.userMessage).toContain("### Captain, Officers & Crew");
  });

  it("includes command structure for non-Pirate ships", () => {
    const result = generateShipLocal({ genre: "Sci-Fi" }, seededRng(8));

    expect(result.content).toContain("## Captain, Officers & Crew");
    expect(result.content).toContain("### Officer Roster");
    expect(result.lore).toContain("**Named Officers**:");
  });

  it("keeps each selected officer paired with its responsibility brief", () => {
    const result = buildShipPrompt(
      { genre: "Pirate / Age of Sail" },
      "",
      seededRng(17),
    );

    expect(result.resolved.officerNames).toHaveLength(3);
    expect(result.resolved.officerDetails).toHaveLength(3);
    for (const detail of result.resolved.officerDetails) {
      expect(result.userMessage).toContain(detail);
    }
  });
});

describe("parseShipResponse", () => {
  it("parses a valid AI response", () => {
    const resolved = buildShipPrompt({}, "", seededRng(1)).resolved;
    const aiText = JSON.stringify({
      title: "The Ember Pact",
      summary: "A freighter that has survived by asking no questions.",
      content:
        "## Core Concept\nSomething.\n\n## First Look\nSomething.\n\n## History\nSomething.",
      lore: "### Ship Profile\n- **Class**: Freighter",
      labels: ["rpg-ship", "imported-draft"],
    });
    const result = parseShipResponse(aiText, resolved);
    expect(result.title).toBe("The Ember Pact");
    expect(result.type).toBe("location");
    expect(result.status).toBe("active");
  });

  it("strips markdown fences from AI response", () => {
    const resolved = buildShipPrompt({}, "", seededRng(1)).resolved;
    const aiText =
      "```json\n" +
      JSON.stringify({
        title: "ISS Horizon",
        content: "x",
        lore: "y",
        labels: [],
      }) +
      "\n```";
    const result = parseShipResponse(aiText, resolved);
    expect(result.title).toBe("ISS Horizon");
  });

  it("falls back to resolved name when title is absent", () => {
    const { resolved } = buildShipPrompt({ genre: "Sci-Fi" }, "", seededRng(1));
    const result = parseShipResponse(
      JSON.stringify({ content: "x", lore: "y" }),
      resolved,
    );
    expect(result.title).toBe(resolved.name);
  });

  it("asks for and validates bounded visualCues on AI responses while omitting locally", () => {
    const prompt = buildShipPrompt({ genre: "Sci-Fi" }, "", seededRng(1));
    expect(prompt.userMessage).toContain('"visualCues"');
    const parsed = parseShipResponse(
      JSON.stringify({
        title: "ISS Horizon",
        content: "x",
        lore: "y",
        visualCues: [" Starship ", "orbital", "starship", "123invalid"],
      }),
      prompt.resolved,
    );
    expect(parsed.visualCues).toEqual(["starship", "orbital"]);
    expect(
      generateShipLocal({ genre: "Sci-Fi" }, seededRng(1)),
    ).not.toHaveProperty("visualCues");
  });
});
