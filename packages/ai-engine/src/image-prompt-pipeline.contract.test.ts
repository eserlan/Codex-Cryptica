// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OracleGenerator } from "@codex/oracle-engine";
import * as capabilityGuard from "./capability-guard";
import { DefaultContextRetrievalService } from "./context-retrieval.service";
import { DefaultImageGenerationService } from "./image-generation.service";

describe("vault image prompt pipeline contract", () => {
  let generateContent: ReturnType<typeof vi.fn>;
  let contextRetrieval: DefaultContextRetrievalService;
  let imageGeneration: DefaultImageGenerationService;
  let oracleGenerator: OracleGenerator;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(capabilityGuard, "isAIEnabled").mockReturnValue(true);
    generateContent = vi.fn();
    const mockAiClientManager = {
      getModel: vi.fn().mockResolvedValue({ generateContent }),
    };
    const mockSearch = { search: vi.fn().mockResolvedValue([]) };
    contextRetrieval = new DefaultContextRetrievalService(mockSearch as any);
    imageGeneration = new DefaultImageGenerationService(
      mockAiClientManager as any,
    );
    oracleGenerator = new OracleGenerator();
  });

  it("wires buildEntityImageContext -> authorImagePrompt -> prepareEntityVisualizationPrompt for Matilda despite 10k-char active tavern", async () => {
    generateContent.mockResolvedValueOnce({
      response: {
        text: () =>
          JSON.stringify({
            prompt:
              "A woman coach driver in her thirties with dark curls under a battered broad-brimmed hat, dressed in a patched waterproof coat, leaning forward with one hand on leather harness straps and an assessing glance toward harnessed horses outside a weathered timber stable, full-length shot with headroom, 85mm lens, muted overcast daylight.",
            anchors: [
              "dark curls",
              "battered broad-brimmed hat",
              "patched waterproof coat",
              "assessing glance toward harnessed horses",
            ],
            stature: "mundane",
            resolvedStyle:
              "grounded period editorial illustration in muted overcast slate, leather brown, and damp timber tones",
          }),
      },
    });

    const vault: any = {
      id: "v1",
      selectedEntityId: "ent-copper",
      isGuest: false,
      defaultVisibility: "visible",
      inboundConnections: {},
      entities: {
        "ent-copper": {
          id: "ent-copper",
          type: "location",
          title: "The Crooked Copper",
          labels: [],
          aliases: [],
          connections: [],
          content: "A bustling riverside tavern with brass taps. ".repeat(260), // >10k chars
          status: "active",
        },
        "ent-matilda": {
          id: "ent-matilda",
          type: "character",
          title: "Matilda Pencarrow",
          labels: [],
          aliases: [],
          connections: [{ target: "ent-copper", type: "stables_at" }],
          content:
            "A practical coach driver in her thirties. She keeps dark curls tucked beneath a battered broad-brimmed hat, wears a patched waterproof coat, and greets riders with an assessing glance toward the horses and harness.",
          status: "active",
        },
      },
    };

    const prepared = await oracleGenerator.prepareEntityVisualizationPrompt(
      "ent-matilda",
      {
        modelName: "gemini-3-flash-preview",
        effectiveApiKey: "key",
        vault,
        chatHistory: { messages: [] },
        uiStore: { activeThemeId: "workspace" },
        contextRetrieval,
        imageGeneration,
      },
    );

    expect(generateContent).toHaveBeenCalledTimes(1);
    const sentPrompt =
      generateContent.mock.calls[0][0].contents[0].parts[0].text;
    expect(sentPrompt).toContain("battered broad-brimmed hat");
    expect(sentPrompt).toContain("patched waterproof coat");

    expect(prepared.prompt).toContain("dark curls");
    expect(prepared.prompt).toContain("battered broad-brimmed hat");
    expect(prepared.prompt).toContain("patched waterproof coat");
    expect(prepared.prompt).toContain("horses");
    expect(prepared.prompt).not.toContain("Matilda");
    expect(prepared.prompt).not.toContain("Pencarrow");
    expect(prepared.prompt).not.toContain("no further physical features");
    expect(prepared.metadata.enrichmentMode).toBe("llm-authored");
    expect(prepared.metadata.themeResolutionSource).toBe("context-inferred");
    expect(prepared.metadata.visualAnchors).toContain(
      "patched waterproof coat",
    );
  });

  it("keeps a harmless AI prompt that shares ordinary words with GM notes and linked titles", async () => {
    const prompt =
      "A broad-shouldered woman in her fifties with iron-grey hair pinned under a linen cap stands behind the counter of a coaching inn, one hand on a ring of keys, warm lantern light from the window, full-length shot with headroom.";
    generateContent.mockResolvedValueOnce({
      response: {
        text: () =>
          JSON.stringify({
            prompt,
            anchors: ["iron-grey hair", "linen cap", "ring of keys"],
            stature: "mundane",
          }),
      },
    });
    const entity = (id: string, title: string, extra: object) => ({
      id,
      title,
      type: "character",
      labels: [],
      aliases: [],
      connections: [],
      status: "active",
      ...extra,
    });
    const vault: any = {
      id: "v3",
      selectedEntityId: null,
      isGuest: false,
      defaultVisibility: "visible",
      inboundConnections: {},
      entities: {
        "ent-agatha": entity("ent-agatha", "Agatha Whitcombe", {
          content:
            "An innkeeper in her fifties, iron-grey hair under a linen cap, a ring of keys at her belt.",
          lore: "She lets the woman in the brown shawl leave by the window with a lantern.",
          connections: [
            { target: "ent-inn", type: "located_at" },
            { target: "ent-guild", type: "knows" },
          ],
        }),
        "ent-inn": entity("ent-inn", "The Last Grind Coaching House", {
          type: "location",
          content: "A busy inn.",
        }),
        "ent-guild": entity("ent-guild", "Iron Merchants", {
          type: "faction",
          content: "Traders.",
        }),
      },
    };

    const prepared = await oracleGenerator.prepareEntityVisualizationPrompt(
      "ent-agatha",
      {
        modelName: "gemini-3-flash-preview",
        effectiveApiKey: "key",
        vault,
        chatHistory: { messages: [] },
        uiStore: { activeThemeId: "workspace" },
        contextRetrieval,
        imageGeneration,
      },
    );

    expect(generateContent).toHaveBeenCalledTimes(1);
    expect(prepared.metadata.enrichmentMode).toBe("llm-authored");
    expect(prepared.prompt).toBe(prompt);

    const sent = generateContent.mock.calls[0][0].contents[0].parts[0].text;
    const [publicPart, gmPart] = sent.split("GM BACKGROUND");
    expect(publicPart).not.toContain("brown shawl");
    expect(gmPart).toContain("brown shawl");
  });

  it("handles unlabelled draft MCP entity with lazy hydration and rejects/repairs GM-secret leaks", async () => {
    const leakyResponse = JSON.stringify({
      prompt:
        "A pale courier in a waxed canvas cloak with brass goggles, carrying the stolen Obsidian Ledger for the Secret Cabal in a wet dockside alley, full-length shot with headroom, 85mm lens.",
      anchors: ["waxed canvas cloak", "brass goggles"],
      stature: "mundane",
    });
    const cleanResponse = JSON.stringify({
      prompt:
        "A pale courier in a waxed canvas cloak with brass goggles strapped around a high collar, gripping a buckled courier satchel beside wet timber dock pilings, full-length shot with headroom, 85mm lens, fog-filtered lantern light.",
      anchors: [
        "waxed canvas cloak",
        "brass goggles",
        "buckled courier satchel",
      ],
      stature: "mundane",
      resolvedStyle: "gritty maritime ink-and-wash illustration",
    });

    generateContent
      .mockResolvedValueOnce({ response: { text: () => leakyResponse } })
      .mockResolvedValueOnce({ response: { text: () => cleanResponse } });

    const vault: any = {
      id: "v2",
      selectedEntityId: null,
      isGuest: true,
      defaultVisibility: "visible",
      inboundConnections: {},
      loadEntityContent: vi.fn(async (id: string) => {
        if (id === "ent-draft") {
          return {
            content:
              "Courier waiting by the pier.\n\n## Appearance\nPale figure in a waxed canvas cloak with brass goggles and a buckled courier satchel.\n\n## Secrets\nSmuggling the Obsidian Ledger for the Secret Cabal.",
            lore: "Secret Cabal operative.",
          };
        }
        return {};
      }),
      entities: {
        "ent-draft": {
          id: "ent-draft",
          type: "character",
          title: "Jorin Vance",
          labels: [],
          aliases: [],
          connections: [],
          content: "",
          artDirection: "GM-private style should be ignored in guest mode",
          status: "draft",
        },
      },
    };

    const prepared = await oracleGenerator.prepareEntityVisualizationPrompt(
      "ent-draft",
      {
        modelName: "gemini-3-flash-preview",
        effectiveApiKey: "key",
        vault,
        chatHistory: { messages: [] },
        uiStore: { activeThemeId: "workspace" },
        contextRetrieval,
        imageGeneration,
      },
    );

    expect(generateContent).toHaveBeenCalledTimes(2);
    const repairPrompt =
      generateContent.mock.calls[1][0].contents[0].parts[0].text;
    expect(repairPrompt).not.toContain("Obsidian Ledger");
    expect(repairPrompt).not.toContain("Secret Cabal");

    expect(prepared.prompt).toContain("brass goggles");
    expect(prepared.prompt).not.toContain("Obsidian Ledger");
    expect(prepared.prompt).not.toContain("Secret Cabal");
    expect(prepared.prompt).not.toContain("GM-private style");
    expect(prepared.metadata.enrichmentMode).toBe("llm-authored");
  });
});
