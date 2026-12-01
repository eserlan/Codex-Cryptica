import { describe, expect, it } from "vitest";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { resolveEnvironmentArtwork } from "./environment-artwork";

const session = {
  vaultId: "v1",
  currentPlaceId: "p",
  places: [{ id: "p", name: "Temple", cues: ["temple", "ruins"] }],
};
const resolve = (
  situation: { text: string; sceneEvent?: string | null; cues?: string[] },
  enabled = true,
) =>
  resolveEnvironmentArtwork(
    { ...session, visibleState: { situation } },
    "v1",
    {},
    enabled,
    seedArtwork,
    "fantasy",
  );

describe("environment artwork selection", () => {
  it("shows only the actual scene, and marks a displaced atmosphere as unselected", () => {
    const result = resolve({
      text: "A ritual begins.",
      sceneEvent: "ritual",
      cues: ["night"],
    });
    expect(result?.selection).toMatchObject({
      kind: "catalogue",
      asset: { id: "scene-fantasy-ritual-01" },
    });
    expect(result?.scene?.selection).toBe(result?.selection);
    expect(result?.atmosphere).toMatchObject({
      selection: null,
      reason: "scene-priority",
    });
  });

  it("falls back via compatible atmosphere and then location, never inventing an event", () => {
    const atmospheric = resolve({
      text: "A celebration begins.",
      sceneEvent: "celebration",
      cues: ["fog", "night"],
    });
    expect(atmospheric?.selection).toMatchObject({
      kind: "catalogue",
      asset: { id: "atmo-neutral-night-01" },
    });
    expect(atmospheric?.scene?.candidate).toBeNull();
    expect(atmospheric?.scene?.selection).toBe(
      atmospheric?.atmosphere?.selection,
    );
    const ordinary = resolve({
      text: "You read the inscription.",
      sceneEvent: null,
      cues: [],
    });
    expect(ordinary?.scene).toBeUndefined();
    expect(ordinary?.selection).toMatchObject({
      kind: "catalogue",
      asset: { type: "location" },
    });
    expect(
      resolve({ text: "A ritual begins.", sceneEvent: "ritual" }, false)
        ?.selection,
    ).toBeNull();
  });

  it("does not resolve a different vault and preserves saved location artwork after a scene", () => {
    expect(
      resolveEnvironmentArtwork(
        session,
        "other",
        {},
        true,
        seedArtwork,
        "fantasy",
      ),
    ).toBeNull();
    const local = {
      ...session,
      places: [{ ...session.places[0]!, sourceRecordId: "entity" }],
    };
    const entities = { entity: { id: "entity", image: "private/temple.webp" } };
    const event = resolveEnvironmentArtwork(
      {
        ...local,
        visibleState: {
          situation: { text: "A ritual begins.", sceneEvent: "ritual" },
        },
      },
      "v1",
      entities,
      true,
      seedArtwork,
      "fantasy",
    );
    expect(event?.selection).toMatchObject({
      kind: "catalogue",
      asset: { type: "scene" },
    });
    const after = resolveEnvironmentArtwork(
      local,
      "v1",
      entities,
      true,
      seedArtwork,
      "fantasy",
    );
    expect(after?.selection).toMatchObject({
      kind: "vault",
      image: "private/temple.webp",
    });
  });
});

it("reports an unresolved atmosphere descriptor as a vocabulary gap even with a reviewed candidate", async () => {
  const { summarizeArtworkCues } = await import("./artwork-cue-summary");
  const summary = summarizeArtworkCues(
    {
      ...session,
      visibleState: {
        situation: {
          id: "s",
          source: "provisional",
          text: "Fog at night with a strange glow.",
          sceneEvent: null,
          cues: ["fog", "night", "eerie glow"],
        },
      },
    },
    "v1",
    {},
    true,
    "fantasy",
    seedArtwork,
  );
  expect(summary?.atmosphere).toMatchObject({
    unmappedCues: ["eerie glow"],
    match: "atmo-neutral-night-01",
    assessment: { outcome: "fallback", gap: "vocabulary-gap" },
  });
});

it("keeps valid long atmosphere descriptors in the vocabulary gap report", async () => {
  const { summarizeArtworkCues } = await import("./artwork-cue-summary");
  const descriptor = "strange shimmering supernatural glow";
  const summary = summarizeArtworkCues(
    {
      ...session,
      visibleState: {
        situation: {
          id: "s",
          source: "provisional",
          text: `A ${descriptor} fills the temple.`,
          sceneEvent: null,
          cues: [descriptor],
        },
      },
    },
    "v1",
    {},
    true,
    "fantasy",
    seedArtwork,
  );
  expect(descriptor.length).toBeGreaterThan(32);
  expect(descriptor.length).toBeLessThanOrEqual(40);
  expect(summary?.atmosphere?.unmappedCues).toContain(descriptor);
  expect(summary?.atmosphere?.hasUnreviewedCue).toBe(true);
});
