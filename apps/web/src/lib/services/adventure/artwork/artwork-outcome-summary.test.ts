import { describe, expect, it } from "vitest";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { summarizeArtworkCues } from "./artwork-cue-summary";
import { contextualArtworkSummary } from "./artwork-cue-assessment";
import type { ArtworkAsset } from "@codex/adventure-artwork-engine";

const place = (cues: string[], name = "Site") => ({
  vaultId: "v",
  currentPlaceId: "p",
  places: [{ id: "p", name, cues }],
});
const summary = (
  session: Parameters<typeof summarizeArtworkCues>[0],
  assets: readonly ArtworkAsset[] = seedArtwork,
) => summarizeArtworkCues(session, "v", {}, true, "fantasy", assets)!;

describe("artwork quality in the visible diagnostic projection", () => {
  it("does not confuse an orc wizard or an unknown workshop with an exact match", () => {
    const result = summary({
      ...place(["town", "workshop", "interior"], "Workshop"),
      visibleState: {
        activeCharacters: [
          {
            id: "orc",
            text: "Borel, an orc wizard",
            source: "provisional",
            cues: ["orc", "wizard"],
          },
        ],
      },
    });
    expect(result.npcs[0]?.assessment?.outcome).toBe("catalogue-gap");
    expect(result.place?.assessment?.outcome).toBe("vocabulary-gap");
  });
  it("distinguishes a town hall catalogue gap from an unrelated workshop candidate", () => {
    const result = summary(place(["town-hall", "town", "interior"]));
    expect(result.place?.assessment?.outcome).toBe("catalogue-gap");
  });
  it("classifies a fallback as a fallback, not a suitable scene", () => {
    const session = {
      ...place(["forest"]),
      visibleState: {
        situation: {
          id: "s",
          text: "You establish a camp in the forest",
          sceneEvent: "camp",
          source: "provisional" as const,
        },
      },
    };
    const withoutScenes = seedArtwork.filter(
      (asset) => asset.type !== "scene" && asset.type !== "atmosphere",
    );
    const result = summary(session, withoutScenes);
    expect(result.scene?.assessment).toMatchObject({
      outcome: "fallback",
      selectedAssetType: "location",
      displayStatus: "not-observed",
    });
    const failed = contextualArtworkSummary(result, "ready", [
      {
        subjectKey: result.place!.subjectKey!,
        match: result.place!.match!,
        status: "failed",
      },
    ]);
    expect(failed.place?.assessment?.displayStatus).toBe("failed");
    expect(failed.scene?.assessment?.displayStatus).toBe("not-observed");
    expect(
      contextualArtworkSummary(result, "loading", []).place?.assessment
        ?.outcome,
    ).toBe("unavailable");
  });
  it("classifies a reviewed suitable scene as exact without claiming it is displayed", () => {
    const result = summary({
      ...place(["forest", "wilderness", "exterior"]),
      visibleState: {
        situation: {
          id: "s",
          text: "A forest campsite",
          source: "provisional",
          sceneEvent: "camp",
          cues: ["hopeful", "night"],
        },
      },
    });
    expect(result.scene?.assessment).toMatchObject({
      outcome: "exact",
      selectedAssetType: "scene",
      displayStatus: "not-observed",
    });
  });
});
