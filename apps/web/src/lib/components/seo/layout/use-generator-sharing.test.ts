/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from "vitest";

const prepareCurrentOutputShareMock = vi.hoisted(() => vi.fn());
const prepareSessionEntityShareMock = vi.hoisted(() => vi.fn());

vi.mock("#lib/services/sharing/GeneratorShareService.js", () => ({
  generatorShareService: {
    create: vi.fn(),
    revoke: vi.fn(),
  },
}));
vi.mock("#lib/components/seo/generator-page-sharing.js", () => ({
  createGeneratorPageSharing: () => ({
    prepareCurrentOutputShare: prepareCurrentOutputShareMock,
    prepareSessionEntityShare: prepareSessionEntityShareMock,
  }),
}));

import { useGeneratorSharing } from "./use-generator-sharing.svelte";

describe("useGeneratorSharing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("forwards character type and visualCues from current output to page sharing", async () => {
    prepareCurrentOutputShareMock.mockResolvedValue({
      url: "https://codexcryptica.com/share/npc-mara-123456",
      title: "Mara",
      text: "Desc",
      cleanup: vi.fn(),
    });
    const sharing = useGeneratorSharing({
      getGeneratorType: () => "bbeg-generator",
      getTheme: () => "fantasy",
      getWorldTheme: () => "workspace",
      getCanonicalPath: () => "/generators/bbeg-generator",
      getOgImage: () =>
        "https://assets.codexcryptica.com/screenshots/generator-bbeg.jpg",
      getGeneratedData: () => ({
        type: "character",
        title: "Mara",
        summary: "A cunning villain.",
        content: "Body",
        lore: "Secret",
        labels: ["bbeg"],
        visualCues: ["female", "ranger"],
        visualCueGroups: { primary: ["ranger"] },
        status: "draft",
      }),
      getGeneratedCues: () => ["human"],
      getDocumentLayout: () => ({ content: "Body", lore: "Secret" }) as never,
    });

    await sharing.prepareCurrentOutputShare();

    expect(prepareCurrentOutputShareMock).toHaveBeenCalledWith(
      {
        title: "Mara",
        summary: "A cunning villain.",
        labels: ["bbeg"],
        visualCues: ["female", "ranger"],
        visualCueGroups: { primary: ["ranger"] },
        curatedCues: ["human"],
        content: "Body",
        lore: "Secret",
        type: "character",
      },
      undefined,
    );

    await sharing.prepareCurrentOutputShare({ isPublic: true });
    expect(prepareCurrentOutputShareMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: "Mara" }),
      { isPublic: true },
    );
  });

  it("keeps type undefined for non-character generators so route slugs resolve location artwork", async () => {
    prepareCurrentOutputShareMock.mockResolvedValue({
      url: "https://codexcryptica.com/share/tavern-inn-123456",
      title: "Green Lion",
      text: "Desc",
      cleanup: vi.fn(),
    });
    const sharing = useGeneratorSharing({
      getGeneratorType: () => "tavern",
      getTheme: () => "fantasy",
      getWorldTheme: () => "workspace",
      getCanonicalPath: () => "/generators/tavern",
      getOgImage: () =>
        "https://assets.codexcryptica.com/screenshots/generator-tavern.jpg",
      getGeneratedData: () => ({
        type: "location",
        title: "Green Lion",
        summary: "",
        content: "A quiet inn.",
        lore: "",
        labels: ["tavern"],
        visualCues: ["hearth-lit"],
        status: "draft",
      }),
      getDocumentLayout: () => ({ content: "A quiet inn.", lore: "" }) as never,
    });

    await sharing.prepareCurrentOutputShare();

    expect(prepareCurrentOutputShareMock).toHaveBeenCalledWith(
      expect.objectContaining({
        visualCues: ["hearth-lit"],
        type: undefined,
      }),
      undefined,
    );
  });

  it("throws when there is no generated result to share", () => {
    const sharing = useGeneratorSharing({
      getGeneratorType: () => "npc",
      getTheme: () => "fantasy",
      getWorldTheme: () => "workspace",
      getCanonicalPath: () => "/generators/npc",
      getOgImage: () =>
        "https://assets.codexcryptica.com/screenshots/generator-npc.jpg",
      getGeneratedData: () => null,
      getDocumentLayout: () => ({ content: "", lore: "" }) as never,
    });

    expect(() => sharing.prepareCurrentOutputShare()).toThrow(
      "There is no generated result to share.",
    );
  });

  it("lazily projects and attaches adventureTopology for adventure outputs and omits it for non-adventure outputs", async () => {
    prepareCurrentOutputShareMock.mockResolvedValue({
      url: "https://codexcryptica.com/share/adventure-sunken-belfry-123456",
      title: "The Sunken Belfry",
      text: "Desc",
      cleanup: vi.fn(),
    });
    const sharing = useGeneratorSharing({
      getGeneratorType: () => "adventure-generator",
      getTheme: () => "fantasy",
      getWorldTheme: () => "workspace",
      getCanonicalPath: () => "/generators/adventure-generator",
      getOgImage: () =>
        "https://assets.codexcryptica.com/screenshots/generator-adventure.jpg",
      getGeneratedData: () => ({
        type: "note",
        title: "The Sunken Belfry",
        summary: "Save the harbour.",
        content: "Body",
        lore: "Secret",
        labels: ["adventure"],
        status: "draft",
        adventureScenario: {
          version: 1,
          prepMode: "horizon",
          themeId: "fantasy",
          genre: "Classic Fantasy",
          archetype: "Investigation & Mystery",
          scale: "One-Shot",
          tone: "Heroic & High Stakes",
          title: "The Sunken Belfry",
          summary: "Save the harbour.",
          throughline: "Break the ward.",
          lockedTruth: {
            coldOpen: "Water rises.",
            initialSituation: "GM_CANARY_SITUATION",
            primaryObjective: "Reach Tide Vault.",
            hiddenTruth: "GM_CANARY_TRUTH",
            villainMotive: "GM_CANARY_MOTIVE",
            midpointTurn: "GM_CANARY_MIDPOINT",
            clockSpec: {
              mode: "time",
              unit: "hours",
              length: 8,
              fastestRouteCost: 4,
              midpointCost: 2,
              hasTravelTimes: true,
            },
            routeSummary: {
              hasTravelTimes: true,
              unit: "hours",
              entries: [
                {
                  from: "Ash Pier",
                  to: "Tide Vault",
                  twoWay: false,
                  cost: 4,
                  unit: "hours",
                  status: "locked",
                  gatedBy: "Brass Tide-Key",
                },
              ],
            },
            assets: [],
          },
          locations: [
            {
              id: "loc-0",
              name: "Ash Pier",
              act: 1,
              tier: "entry",
              detailState: "detailed",
              isEntry: true,
              connectsTo: ["Tide Vault"],
              description: "Pier",
            },
            {
              id: "loc-1",
              name: "Tide Vault",
              act: 3,
              tier: "crucible",
              detailState: "detailed",
              isCrucible: true,
              gatedBy: "Brass Tide-Key",
              connectsTo: ["Ash Pier"],
              description: "Vault",
            },
          ],
          npcs: [],
          threats: [],
          discoveries: [
            {
              id: "clue-0",
              title: "Tide Ledger",
              act: 1,
              detailState: "detailed",
              text: "GM_CANARY_CLUE_PROSE",
              foundAt: ["Ash Pier"],
              opens: "Tide Vault",
              involves: [],
            },
          ],
          escalationBeats: [],
          climaxSetPieces: [],
          complications: [],
          rewards: [],
          outcomes: [],
          hooks: [],
          graph: {
            nodes: [
              {
                id: "loc-0",
                kind: "location",
                title: "Ash Pier",
                act: 1,
                tier: "entry",
                detailState: "detailed",
                isEntry: true,
              },
              {
                id: "loc-1",
                kind: "location",
                title: "Tide Vault",
                act: 3,
                tier: "crucible",
                detailState: "detailed",
                isCrucible: true,
                gatedBy: "Brass Tide-Key",
              },
            ],
            edges: [
              {
                from: "loc-0",
                to: "loc-1",
                type: "leads_to",
                cost: 4,
                unit: "hours",
                routeStatus: "locked",
              },
            ],
          },
          playUpdates: [],
        },
      }),
      getDocumentLayout: () => ({ content: "Body", lore: "Secret" }) as never,
    });

    await sharing.prepareCurrentOutputShare();

    expect(prepareCurrentOutputShareMock).toHaveBeenCalledTimes(1);
    const [doc] = prepareCurrentOutputShareMock.mock.calls[0]!;
    expect(doc.adventureTopology).toBeDefined();
    expect(doc.adventureTopology.nodes).toHaveLength(2);
    expect(doc.adventureTopology.clock).toEqual({
      mode: "time",
      unit: "hours",
      length: 8,
      fastestRouteCost: 4,
      hasTravelTimes: true,
    });
    expect(JSON.stringify(doc.adventureTopology)).not.toContain(
      "GM_CANARY_TRUTH",
    );
  });
});
