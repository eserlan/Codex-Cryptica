import { describe, it, expect, vi } from "vitest";
import { collectRelatedEntityIds, filterVisibleIds } from "./polity-recall";
import { DefaultContextRetrievalService } from "./context-retrieval.service";

describe("polity-recall helpers (#5546)", () => {
  const baseVault: any = {
    id: "v1",
    isGuest: false,
    entities: {
      pagen: {
        id: "pagen",
        title: "Pagen",
        categoryId: "location",
        content: "A northern kingdom.",
        connections: [
          { target: "king-kasen", type: "ruled_by", label: "ruled by" },
          {
            target: "top-leadership-of-pagen",
            type: "related",
            label: "leadership",
          },
        ],
      },
      "king-kasen": {
        id: "king-kasen",
        title: "King Kasen",
        categoryId: "character",
        content: "Historical king of Pagen in year 510.",
        connections: [],
      },
      "pagen-royal-reigns": {
        id: "pagen-royal-reigns",
        title: "Pagen Royal Reigns",
        categoryId: "note",
        content: "In year 640, Queen Maren held the throne of Pagen.",
        connections: [{ target: "pagen", type: "about", label: "about" }],
      },
      "top-leadership-of-pagen": {
        id: "top-leadership-of-pagen",
        title: "Top Leadership of Pagen",
        categoryId: "note",
        content: "Current crown council of Pagen.",
        connections: [],
      },
      "secret-cabal": {
        id: "secret-cabal",
        title: "Secret Cabal of Pagen",
        categoryId: "faction",
        labels: ["hidden"],
        visibility: "hidden",
        content: "GM-only shadow rulers.",
        connections: [{ target: "pagen", type: "controls" }],
      },
    },
    inboundConnections: {
      pagen: [
        {
          sourceId: "pagen-royal-reigns",
          connection: { target: "pagen", type: "about", label: "about" },
        },
        {
          sourceId: "secret-cabal",
          connection: { target: "pagen", type: "controls" },
        },
      ],
    },
    selectedEntityId: null,
  };

  it("collects both outbound and inbound connected entities for an anchor", () => {
    const related = collectRelatedEntityIds(["pagen"], baseVault);
    expect(related).toContain("king-kasen");
    expect(related).toContain("top-leadership-of-pagen");
    expect(related).toContain("pagen-royal-reigns");
    expect(related).not.toContain("pagen");
  });

  it("enforces Guest Fog-of-War on filterVisibleIds and collectRelatedEntityIds", () => {
    const guestVault = {
      ...baseVault,
      isGuest: true,
      defaultVisibility: "visible",
    };

    expect(
      filterVisibleIds(["pagen", "secret-cabal", "missing"], guestVault),
    ).toEqual(["pagen"]);

    const related = collectRelatedEntityIds(["pagen"], guestVault);
    expect(related).toContain("pagen-royal-reigns");
    expect(related).not.toContain("secret-cabal");
  });

  it("broadens narrow polity/title queries in DefaultContextRetrievalService", async () => {
    const search = vi.fn(async (q: string) =>
      q.startsWith("art style") ? [] : [{ id: "king-kasen", score: 0.9 }],
    );
    const service = new DefaultContextRetrievalService({ search } as any);

    const result = await service.retrieveContext(
      "Who is the king of Pagen?",
      new Set(),
      baseVault,
    );

    expect(result.sourceIds).toContain("pagen");
    expect(result.sourceIds).toContain("king-kasen");
    expect(result.sourceIds).toContain("pagen-royal-reigns");
    expect(result.sourceIds).toContain("top-leadership-of-pagen");
    expect(result.content).toContain("Queen Maren");
  });

  it("prioritises focusEntityIds over unrelated search hits when no new subject is named", async () => {
    const search = vi.fn(async (q: string) =>
      q.startsWith("art style") ? [] : [{ id: "king-kasen", score: 0.95 }],
    );
    const service = new DefaultContextRetrievalService({ search } as any);

    const result = await service.retrieveContext(
      "Who would be the king in year 640?",
      new Set(),
      baseVault,
      "king-kasen",
      false,
      { focusEntityIds: ["pagen"] },
    );

    expect(result.primaryEntityId).toBe("pagen");
    expect(result.sourceIds).toContain("pagen-royal-reigns");
  });

  it("respects MAX_CHARS budget without crashing or dropping primary entity", async () => {
    const huge = "Archive text. ".repeat(1000);
    const tightVault = {
      ...baseVault,
      entities: {
        ...baseVault.entities,
        "top-leadership-of-pagen": {
          ...baseVault.entities["top-leadership-of-pagen"],
          content: huge,
        },
        "pagen-royal-reigns": {
          ...baseVault.entities["pagen-royal-reigns"],
          content: huge,
        },
      },
    };
    const search = vi.fn(async () => []);
    const service = new DefaultContextRetrievalService({ search } as any);

    const result = await service.retrieveContext(
      "Who is the king of Pagen?",
      new Set(),
      tightVault,
    );

    expect(result.primaryEntityId).toBe("pagen");
    expect(result.sourceIds).toContain("pagen");
    expect(result.content.length).toBeLessThanOrEqual(10500);
  });
});
