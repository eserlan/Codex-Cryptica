import { describe, expect, it } from "vitest";
import { routeGeneratorLore } from "./generator-lore-layout";
import { findGeneratorLayoutRule } from "./generator-document-layout-rules";

function route(lore: string, label: string, seen = new Set<string>()) {
  const { documentSections, lore: routedLore } = routeGeneratorLore(
    lore,
    seen,
    findGeneratorLayoutRule([label]),
  );
  return { documentSections, lore: routedLore };
}

describe("generator lore routing", () => {
  it("promotes narrative sections and lifts only configured labelled bullets", () => {
    expect(
      route(
        "### At a Glance\n- **Role**: Guide\n- **Secret**: Heir\n- **Immediate Hook**: Help\n\n### History\nA long journey.",
        "npc-generator",
      ),
    ).toEqual({
      documentSections: [
        "### History\nA long journey.",
        "### Secrets & Hooks\n- **Secret**: Heir\n- **Immediate Hook**: Help",
      ],
      lore: "### At a Glance\n- **Role**: Guide",
    });
  });

  it("keeps unrecognised sections private for strict rules", () => {
    expect(
      route(
        "### Clues\nA mural.\n\n### Invented\nA secret.",
        "puzzle-generator",
      ),
    ).toEqual({
      documentSections: ["### Clues\nA mural."],
      lore: "### Invented\nA secret.",
    });
    expect(route("### Ship Profile\nA freighter.", "rpg-ship")).toEqual({
      documentSections: [],
      lore: "### Ship Profile\nA freighter.",
    });
  });

  it("deduplicates unknown generators without promoting their lore", () => {
    expect(
      route(
        "### History\nRepeat.\n\n### Other\nFirst.\n\n### OTHER\nRepeat.",
        "unknown",
        new Set(["history"]),
      ),
    ).toEqual({ documentSections: [], lore: "### Other\nFirst." });
  });

  it("preserves headingless lore exactly and drops empty sections", () => {
    expect(route("  Plain notes  ", "npc-generator")).toEqual({
      documentSections: [],
      lore: "  Plain notes  ",
    });
    expect(route("### Empty", "npc-generator")).toEqual({
      documentSections: [],
      lore: "",
    });
    expect(route("", "unknown")).toEqual({ documentSections: [], lore: "" });
  });

  it("does not lift unlabelled, indented or unconfigured bullets", () => {
    const lore =
      "### At a Glance\n- Secret without bold\n  - **Secret**: Nested\n- **Other**: Value";
    expect(route(lore, "npc-generator")).toEqual({
      documentSections: [],
      lore,
    });
  });
});

describe("lore routing assembly contract", () => {
  it("requests document trimming only after structured rule routing", () => {
    const rule = findGeneratorLayoutRule(["npc-generator"]);
    expect(routeGeneratorLore("### Empty", new Set(), rule).trimContent).toBe(
      true,
    );
    expect(routeGeneratorLore("Plain lore", new Set(), rule).trimContent).toBe(
      false,
    );
    expect(
      routeGeneratorLore("### Empty", new Set(), undefined).trimContent,
    ).toBe(false);
  });
});
