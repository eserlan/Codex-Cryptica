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
});
