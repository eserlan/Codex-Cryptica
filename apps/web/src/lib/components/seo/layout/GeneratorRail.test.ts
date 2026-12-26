/** @vitest-environment jsdom */
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import GeneratorRail from "./GeneratorRail.svelte";

function renderRail(variant: "default" | "names") {
  render(GeneratorRail, {
    props: {
      generatedData: {
        type: "character",
        title: "Names",
        content: "",
        lore: "",
        labels: [],
        status: "draft",
      },
      lore: "### Culture\nDrawn from old trade-guild roots.",
      variant,
      provenance: undefined,
      onSelectEntity: vi.fn(),
    },
  });
  return screen.getByText(/old trade-guild roots/).closest(".seo-rail")!;
}

const ADVENTURE_CONTENT = [
  "## Initial Situation",
  "**Cold Open:** Salt spray.",
  "## Primary Objective & Pressure",
  "Seal the gate.",
  "## GM Briefing",
  "**Hidden Truth:** Pell lied.",
].join("\n");

const ADVENTURE_LORE = [
  "### Play Updates & Table Choices",
  "- **Lantern Gate**: Bribed the watchman.",
  "",
  "### Complications & Escalating Pressures",
  "- **Welded Bulkheads**: Pell seals the culvert.",
  "- **Rising Surge**: Stairs flood.",
  "",
  "### Rewards & Stakes",
  "- **Harbour Charter**: Free berth rights.",
  "",
  "### Possible Outcomes",
  "- **Vault Sealed**: Town saved.",
  "",
  "### Unrecognized GM Note",
  "Keep this open on every screen.",
].join("\n");

function stubViewport(mobile: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation(() => ({
      matches: mobile,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

describe("GeneratorRail", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("keeps names-page notes in one readable column", () => {
    expect(renderRail("names").className).not.toMatch(/columns-/);
  });

  it("leaves other generators' notes unchanged", () => {
    expect(renderRail("default").className).not.toMatch(/columns-|py-2/);
  });

  it("collapses #6420 adventure rail sections on mobile (< 1024px) with item counts while keeping unrecognized notes open", async () => {
    stubViewport(true);
    const { container } = render(GeneratorRail, {
      props: {
        generatedData: {
          type: "note",
          kind: "adventure",
          title: "The Drowned Quay",
          content: ADVENTURE_CONTENT,
          lore: ADVENTURE_LORE,
          labels: ["adventure"],
          status: "active",
        },
        lore: ADVENTURE_LORE,
        variant: "default",
        generatorType: "adventure-generator",
        provenance: undefined,
        onSelectEntity: vi.fn(),
      },
    });

    await waitFor(() =>
      expect(screen.getByTestId("adventure-rail-sections")).toBeTruthy(),
    );

    const comp = screen.getByTestId("adventure-collapsible-rail-complications");
    const btn = within(comp).getByRole("button", {
      name: /Complications & Escalating Pressures/i,
    });
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(
      within(comp).getByTestId("section-item-count").textContent?.trim(),
    ).toBe("2");
    expect(comp.textContent).not.toContain("Pell seals the culvert.");
    expect(container.textContent).toContain("Keep this open on every screen.");
  });

  it("starts #6420 adventure rail sections open on desktop (>= 1024px)", async () => {
    stubViewport(false);
    const { container } = render(GeneratorRail, {
      props: {
        generatedData: {
          type: "note",
          kind: "adventure",
          title: "The Drowned Quay",
          content: ADVENTURE_CONTENT,
          lore: ADVENTURE_LORE,
          labels: ["adventure"],
          status: "active",
        },
        lore: ADVENTURE_LORE,
        variant: "default",
        generatorType: "adventure-idea-generator",
        provenance: undefined,
        onSelectEntity: vi.fn(),
      },
    });

    await waitFor(() =>
      expect(screen.getByTestId("adventure-rail-sections")).toBeTruthy(),
    );

    const comp = screen.getByTestId("adventure-collapsible-rail-complications");
    const btn = within(comp).getByRole("button", {
      name: /Complications & Escalating Pressures/i,
    });
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(container.textContent).toContain("Pell seals the culvert.");
    expect(container.textContent).toContain("Free berth rights.");
  });

  it("leaves one-shot-adventure-generator and non-adventure rails untouched", async () => {
    stubViewport(true);
    const { container } = render(GeneratorRail, {
      props: {
        generatedData: {
          type: "note",
          kind: "adventure",
          title: "One-Shot",
          content: "## The Premise\nRecover the will.",
          lore: "### Possible Outcomes\n- **Victory**: Win.",
          labels: ["one-shot", "adventure"],
          status: "active",
        },
        lore: "### Possible Outcomes\n- **Victory**: Win.",
        variant: "default",
        generatorType: "one-shot-adventure-generator",
        provenance: undefined,
        onSelectEntity: vi.fn(),
      },
    });

    await Promise.resolve();
    expect(screen.queryByTestId("adventure-rail-sections")).toBeNull();
    expect(container.textContent).toContain("Win.");
  });
});
