/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";

const { svgToPngBlob, blobToDataUrl } = vi.hoisted(() => ({
  svgToPngBlob: vi.fn(async () => new Blob(["png"], { type: "image/png" })),
  blobToDataUrl: vi.fn(async () => "data:image/png;base64,AAAA"),
}));

vi.mock("#lib/utils/svg-export.js", () => ({
  svgToPngBlob,
  blobToDataUrl,
}));

import GeneratorDiagrams from "./GeneratorDiagrams.svelte";

function adventureOutput(
  overrides: Partial<GeneratorOutput> = {},
): GeneratorOutput {
  return {
    type: "note",
    kind: "adventure",
    title: "The Sunken Belfry",
    content: "## Initial Situation\nWater rises.",
    lore: "",
    labels: ["adventure"],
    status: "active",
    adventureGraph: {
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
        },
      ],
      edges: [
        {
          from: "loc-0",
          to: "loc-1",
          type: "leads_to",
          cost: 2,
          unit: "hours",
        },
      ],
    },
    ...overrides,
  };
}

describe("GeneratorDiagrams (#6421)", () => {
  beforeEach(() => {
    svgToPngBlob.mockReset();
    svgToPngBlob.mockResolvedValue(new Blob(["png"], { type: "image/png" }));
    blobToDataUrl.mockReset();
    blobToDataUrl.mockResolvedValue("data:image/png;base64,AAAA");
  });

  it("mounts AdventureScenarioMap for adventure topology and exports PNG data URL", async () => {
    const { component } = render(GeneratorDiagrams, {
      props: {
        generatedData: adventureOutput(),
        onCopy: vi.fn(),
      },
    });

    expect(screen.getByTestId("adventure-scenario-map")).toBeTruthy();
    const url = await component.exportDataUrl();
    expect(url).toBe("data:image/png;base64,AAAA");
    expect(svgToPngBlob).toHaveBeenCalledTimes(1);
  });

  it("returns undefined from exportDataUrl when no diagram is mounted", async () => {
    const { component } = render(GeneratorDiagrams, {
      props: {
        generatedData: {
          type: "faction",
          title: "Iron Guild",
          content: "Prose",
          lore: "",
          labels: ["faction"],
          status: "active",
        },
        onCopy: vi.fn(),
      },
    });

    expect(screen.queryByTestId("adventure-scenario-map")).toBeNull();
    expect(await component.exportDataUrl()).toBeUndefined();
  });
});
