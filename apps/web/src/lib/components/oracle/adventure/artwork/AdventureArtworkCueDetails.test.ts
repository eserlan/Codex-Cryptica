import { render, screen } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import AdventureArtworkCueDetails from "./AdventureArtworkCueDetails.svelte";

describe("AdventureArtworkCueDetails", () => {
  it("renders a closed disclosure with genre, place and NPC lines", () => {
    render(AdventureArtworkCueDetails, {
      props: {
        summary: {
          genre: "fantasy",
          place: {
            name: "Mill",
            cues: ["village", "river"],
            match: "loc-1",
          },
          npcs: [{ name: "Brea", cues: ["baker"], match: null }],
        },
      },
    });
    const details = screen.getByTestId(
      "adventure-artwork-cue-indicator",
    ) as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(screen.getByText("Artwork matching details")).toBeTruthy();
    expect(details.textContent).toContain("Genre: fantasy");
    expect(details.textContent).toContain(
      "Place (Mill): village, river — loc-1",
    );
    expect(details.textContent).toContain(
      "NPC (Brea): baker — no matching image",
    );
  });

  it("shows none for an empty tag list", () => {
    render(AdventureArtworkCueDetails, {
      props: {
        summary: {
          genre: "fantasy",
          place: { name: "Mill", cues: [], match: "loc-1" },
          npcs: [],
        },
      },
    });
    expect(
      screen.getByTestId("adventure-artwork-cue-indicator").textContent,
    ).toContain("Place (Mill): none — loc-1");
  });

  it("renders nothing without a summary", () => {
    render(AdventureArtworkCueDetails, { props: { summary: null } });
    expect(screen.queryByTestId("adventure-artwork-cue-indicator")).toBeNull();
  });
});

it("distinguishes effective artwork and operational abstention from a candidate", () => {
  render(AdventureArtworkCueDetails, {
    props: {
      summary: {
        genre: "fantasy",
        place: {
          name: "Mill",
          cues: ["forest"],
          match: null,
          candidateId: "loc-1",
          reason: "dismissed",
        },
        npcs: [
          {
            name: "Morgan",
            subjectKey: "person:one",
            cues: ["scholar"],
            match: "vault:custom",
            reason: "vault-image",
            candidateId: "npc-1",
          },
          {
            name: "Morgan",
            subjectKey: "person:two",
            cues: ["smith"],
            match: null,
            reason: "missing-source",
          },
        ],
      },
    },
  });
  const details = screen.getByTestId("adventure-artwork-cue-indicator");
  expect(details.textContent).toContain(
    "artwork dismissed (catalogue candidate: loc-1)",
  );
  expect(details.textContent).toContain(
    "Vault image (catalogue candidate: npc-1)",
  );
  expect(details.textContent).toContain("source record unavailable");
  expect(details.textContent).not.toContain("no matching image");
});

it.each([
  ["loading", "catalogue loading"],
  ["failed", "catalogue unavailable"],
] as const)(
  "labels a %s catalogue instead of claiming a miss",
  (catalogueStatus, label) => {
    render(AdventureArtworkCueDetails, {
      props: {
        summary: {
          genre: "fantasy",
          catalogueStatus,
          place: {
            name: "Forest",
            cues: ["forest"],
            match: null,
            reason: "no-match",
          },
          npcs: [],
        },
      },
    });
    const details = screen.getByTestId("adventure-artwork-cue-indicator");
    expect(details.textContent).toContain(label);
    expect(details.textContent).not.toContain("no matching image");
  },
);

it.each([
  ["loading", "catalogue loading"],
  ["ready", "catalogue ready"],
  ["failed", "catalogue unavailable"],
  ["disabled", "catalogue disabled"],
] as const)(
  "shows %s catalogue status when only scene cues are available",
  (catalogueStatus, label) => {
    render(AdventureArtworkCueDetails, {
      props: {
        summary: {
          genre: "fantasy",
          catalogueStatus,
          place: null,
          npcs: [],
          scene: {
            cues: ["forest"],
            unmappedCues: [],
            match: null,
            reason: "no-match",
          },
        },
      },
    });
    const details = screen.getByTestId("adventure-artwork-cue-indicator");
    expect(details.textContent).toContain(`Catalogue: ${label}`);
    expect(details.textContent).toContain("Scene:");
  },
);

it("shows detected creatures separately from NPCs without pretending catalogue artwork exists", () => {
  render(AdventureArtworkCueDetails, {
    props: {
      summary: {
        genre: "fantasy",
        catalogueStatus: "ready",
        place: null,
        npcs: [],
        monsters: [
          {
            name: "A giant spider",
            cues: ["spider", "giant"],
            unmappedCues: [],
            match: null,
            reason: "no-match",
          },
        ],
      },
    },
  });
  const detail = screen.getByTestId("adventure-artwork-cue-indicator");
  expect(detail.textContent).toContain(
    "Creature (A giant spider): spider, giant — no matching image",
  );
  expect(detail.textContent).not.toContain("NPC (A giant spider)");
});

it("shows quality separately from source and display for every subject", () => {
  const assessment = {
    outcome: "fallback" as const,
    gap: "catalogue-gap" as const,
    candidateQuality: "none" as const,
    selectionSource: "catalogue" as const,
    selectedAssetType: "location" as const,
    displayStatus: "failed" as const,
    reason: "cross-type" as const,
    coverage: null,
  };
  render(AdventureArtworkCueDetails, {
    props: {
      summary: {
        genre: "fantasy",
        place: null,
        scene: {
          cues: ["forest"],
          unmappedCues: [],
          match: "loc-forest",
          assessment,
        },
        atmosphere: {
          cues: ["fog"],
          unmappedCues: [],
          match: null,
          assessment: {
            ...assessment,
            outcome: "catalogue-gap",
            selectionSource: "none",
            selectedAssetType: null,
            displayStatus: "not-observed",
            reason: "no-match",
          },
        },
        npcs: [],
        monsters: [
          {
            name: "Strange creature",
            cues: ["creature"],
            unmappedCues: ["unknown shape"],
            match: null,
            assessment: {
              ...assessment,
              outcome: "vocabulary-gap",
              gap: "vocabulary-gap",
              selectionSource: "none",
              selectedAssetType: null,
              displayStatus: "not-observed",
              reason: "unreviewed-vocabulary",
            },
          },
        ],
      },
    },
  });
  const text = screen.getByTestId(
    "adventure-artwork-cue-indicator",
  ).textContent;
  expect(text).toContain(
    "Scene: forest — Fallback image · location image · image could not load",
  );
  expect(text).toContain("no suitable subject image");
  expect(text).toContain("Atmosphere: fog — No suitable catalogue image");
  expect(text).toContain(
    "Creature (Strange creature): creature — Unrecognised visual details",
  );
});
