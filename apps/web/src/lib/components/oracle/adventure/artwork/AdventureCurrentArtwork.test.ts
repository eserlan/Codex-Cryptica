import { render, screen, waitFor } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import { ArtworkPreferences } from "#lib/services/adventure/artwork/artwork-preferences.js";
import AdventureCurrentArtwork from "./AdventureCurrentArtwork.svelte";
import type { ArtworkAsset } from "@codex/adventure-artwork-engine";

const session = {
  vaultId: "v1",
  currentPlaceId: "p1",
  places: [{ id: "p1", name: "Forest", sourceRecordId: "e1" }],
};
const entities = { e1: { id: "e1", image: "images/forest.png" } };

describe("current adventure artwork", () => {
  it("renders a saved catalogue assignment through the validated display service", async () => {
    const asset = {
      id: "forest-art",
      type: "location",
      genres: ["neutral"],
      primaryCues: ["forest"],
      settingCues: [],
      moodCues: [],
      timeCues: [],
      excludes: [],
      review: { status: "approved" },
      alt: "A forest road",
      variants: { display: { sha256: "a".repeat(64) } },
      provenance: { attribution: "Artist" },
    } as unknown as ArtworkAsset;
    const local = {
      ...session,
      places: [{ id: "p1", name: "Forest" }],
      artwork: {
        version: 1,
        associations: [
          {
            subject: { kind: "place", id: "p1" },
            association: {
              version: 1,
              automatic: {
                assetId: asset.id,
                catalogueVersion: 1,
                assignedOnTurnId: "turn1",
              },
            },
          },
        ],
      },
    };
    const load = vi.fn(async () => ({
      url: "blob:catalogue",
      release: vi.fn(),
    }));
    render(AdventureCurrentArtwork, {
      props: {
        session: local,
        entities: {},
        activeVaultId: "v1",
        preferences: new ArtworkPreferences(null),
        resolve: vi.fn(),
        catalogue: [asset],
        display: { load },
      },
    });
    expect(
      (await screen.findByAltText("A forest road")).getAttribute("src"),
    ).toBe("blob:catalogue");
    expect(screen.queryByText(/AI illustration/)).toBeNull();
    expect(screen.queryByText("Artist")).toBeNull();
    expect(load).toHaveBeenCalledOnce();
  });
  it("shows the current linked Vault image and hides it when disabled", async () => {
    const preferences = new ArtworkPreferences(null);
    const resolve = vi.fn(async () => "blob:forest");
    render(AdventureCurrentArtwork, {
      props: { session, entities, activeVaultId: "v1", preferences, resolve },
    });
    expect(
      (await screen.findByAltText("Illustration of Forest")).getAttribute(
        "src",
      ),
    ).toBe("blob:forest");
    expect(screen.queryByText("Vault image")).toBeNull();
    preferences.setEnabled(false);
    await waitFor(() =>
      expect(screen.queryByAltText("Illustration of Forest")).toBeNull(),
    );
  });
  it("makes no image request for a different active Vault", async () => {
    const resolve = vi.fn();
    render(AdventureCurrentArtwork, {
      props: {
        session,
        entities,
        activeVaultId: "v2",
        preferences: new ArtworkPreferences(null),
        resolve,
      },
    });
    await Promise.resolve();
    expect(resolve).not.toHaveBeenCalled();
  });
});

describe("current scene and atmosphere artwork", () => {
  it("renders a committed event, follows changes and preserves the linked location", async () => {
    const { seedArtwork } =
      await import("@codex/adventure-artwork-engine/seed");
    const local = {
      ...session,
      id: "session",
      places: [{ id: "p1", name: "Temple", sourceRecordId: "e1" }],
    };
    const event = {
      ...local,
      visibleState: {
        situation: {
          text: "A ritual begins.",
          sceneEvent: "ritual",
          cues: ["night"],
        },
      },
    };
    const ritual = seedArtwork.find(
      (asset) => asset.id === "scene-fantasy-ritual-01",
    )!;
    const load = vi.fn(async () => ({ url: "blob:scene", release: vi.fn() }));
    const observe = vi.fn();
    const props = {
      session: event,
      entities,
      activeVaultId: "v1",
      preferences: new ArtworkPreferences(null),
      resolve: vi.fn(async () => "blob:forest"),
      catalogue: seedArtwork,
      display: { load },
      theme: "fantasy",
      onDisplayStatus: observe,
    };
    const view = render(AdventureCurrentArtwork, { props });
    const image = await screen.findByAltText(ritual.alt);
    expect(screen.getAllByRole("img")).toHaveLength(1);
    expect(load).toHaveBeenCalledWith(
      ritual,
      expect.any(AbortSignal),
      "preview",
    );
    image.dispatchEvent(new Event("load"));
    expect(observe).toHaveBeenCalledWith("session", {
      subjectKey: "scene:p1",
      match: ritual.id,
      status: "loaded",
    });
    await view.rerender({
      session: {
        ...local,
        visibleState: {
          situation: {
            text: "You leave the circle.",
            sceneEvent: null,
            cues: [],
          },
        },
      },
    });
    expect(await screen.findByAltText("Illustration of Temple")).toBeTruthy();
    expect(screen.queryByAltText(ritual.alt)).toBeNull();
  });

  it("records a failed atmosphere load without showing a broken image", async () => {
    const { seedArtwork } =
      await import("@codex/adventure-artwork-engine/seed");
    const observe = vi.fn();
    const local = {
      ...session,
      id: "session",
      visibleState: {
        situation: {
          text: "Fog rolls in.",
          sceneEvent: null,
          cues: ["fog", "night"],
        },
      },
    };
    render(AdventureCurrentArtwork, {
      props: {
        session: local,
        entities,
        activeVaultId: "v1",
        preferences: new ArtworkPreferences(null),
        resolve: vi.fn(),
        catalogue: seedArtwork,
        display: { load: vi.fn(async () => null) },
        theme: "fantasy",
        onDisplayStatus: observe,
      },
    });
    await waitFor(() =>
      expect(observe).toHaveBeenCalledWith("session", {
        subjectKey: "atmosphere:p1",
        match: "atmo-neutral-night-01",
        status: "failed",
      }),
    );
    expect(screen.queryByRole("img")).toBeNull();
  });
});
