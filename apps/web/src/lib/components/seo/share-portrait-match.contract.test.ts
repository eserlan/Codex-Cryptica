import { describe, expect, it, vi } from "vitest";
import { resolveLibraryArt } from "#lib/services/library-artwork";
import { createGeneratorPageSharing } from "./generator-page-sharing";
import { resultArtworkCues } from "./result-artwork-cues";

const PLAIN = "npc-test-plain-rogue";
const HALF_ORC = "npc-test-half-orc-rogue";

vi.mock(
  "#lib/services/adventure/artwork/artwork-catalogue-loader",
  async () => {
    const { seedArtwork } =
      await import("@codex/adventure-artwork-engine/seed");
    const rogue = seedArtwork.find(
      ({ type, primaryCues }) =>
        type === "npc" && primaryCues.includes("rogue"),
    )!;
    const halfOrc = {
      ...rogue,
      id: "npc-test-half-orc-rogue",
      primaryCues: ["half-orc", "rogue", "young-adult"],
      demographicCues: ["female"],
      featureCues: ["lockpicks", "tusks"],
      timeCues: ["lanternlit"],
    };
    // Like the live catalogue's plain rogue: no ancestry, age or gender.
    const plain = {
      ...rogue,
      id: "npc-test-plain-rogue",
      primaryCues: ["rogue"],
      demographicCues: [],
    };
    return {
      artworkCatalogueLoader: {
        resolve: async () => ({
          source: "seed" as const,
          assets: [...seedArtwork, plain, halfOrc],
        }),
      },
    };
  },
);

const groups = {
  primary: ["rogue"],
  demographics: ["female", "young-adult"],
  features: ["hooded", "dark-clothes", "lockpicks", "prayer-cord"],
  setting: ["chapel", "inn"],
  mood: ["weary-steely", "leaning-on-shrine-rail"],
  time: ["dusk", "lanternlit"],
};
const nino = {
  type: "character",
  title: "Nino Beridze",
  content: "A former acolyte.",
  labels: ["rogue", "acolyte"],
  visualCues: Object.values(groups).flat(),
  visualCueGroups: groups,
  curatedCues: ["rogue", "human"],
};

function setup() {
  const createShare = vi.fn().mockResolvedValue({
    url: "https://codexcryptica.com/share/s",
    share: { shareId: "s", metadata: {} },
    managementToken: "t",
  });
  const sharing = createGeneratorPageSharing({
    createShare,
    revokeShare: vi.fn(),
    onShareCreated: vi.fn(),
    getGeneratorType: () => "dnd-npc",
    getTheme: () => "Classic Fantasy",
    getWorldTheme: () => "workspace",
    getCanonicalPath: () => "/generators/dnd-npc",
    getOgImage: () => "https://assets.codexcryptica.com/screenshots/x.jpg",
  });
  const sharedMetadata = () => createShare.mock.lastCall![0].metadata;
  return { sharing, sharedMetadata };
}

/** The portrait LibraryPicture shows on the result page. */
async function resultPagePortrait(source: typeof nino) {
  const { asset } = await resolveLibraryArt(
    { type: "character", title: source.title, ...resultArtworkCues(source) },
    "Classic Fantasy",
    "illustrations-first",
  );
  return asset?.id;
}

describe("shared portrait matches the result page (#6373)", () => {
  it("shares a human as a human, from the page and from the session list", async () => {
    const { sharing, sharedMetadata } = setup();
    expect(await resultPagePortrait(nino)).toBe(PLAIN);

    await sharing.prepareCurrentOutputShare(nino);
    expect(sharedMetadata().illustrationId).toBe(PLAIN);

    await sharing.prepareSessionEntityShare({
      ...nino,
      id: "e",
      status: "draft",
      reuseEnabled: true,
      pinned: false,
      createdOrder: 1,
    });
    expect(sharedMetadata().illustrationId).toBe(PLAIN);
    // The cues only choose the picture; they are not published.
    expect(JSON.stringify(sharedMetadata())).not.toContain("shrine-rail");
  });

  it("still shares a half-orc as a half-orc", async () => {
    const { sharing, sharedMetadata } = setup();
    const halfOrc = { ...nino, curatedCues: ["rogue", "half-orc"] };
    await sharing.prepareCurrentOutputShare(halfOrc);
    expect(sharedMetadata().illustrationId).toBe(HALF_ORC);
    expect(await resultPagePortrait(halfOrc)).toBe(HALF_ORC);
  });

  it("would pick the half-orc if the form's ancestry were dropped", async () => {
    expect(await resultPagePortrait({ ...nino, curatedCues: [] })).toBe(
      HALF_ORC,
    );
  });

  it("ignores cue groups on results that are not characters", () => {
    expect(
      resultArtworkCues({
        type: "location",
        labels: ["inn"],
        visualCues: ["inn", "dusk"],
        visualCueGroups: groups,
      }),
    ).toEqual({ labels: ["inn", "dusk"] });
  });
});
