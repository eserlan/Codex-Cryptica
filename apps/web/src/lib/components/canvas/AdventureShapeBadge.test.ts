/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/svelte";
import AdventureShapeBadge from "./AdventureShapeBadge.svelte";

describe("AdventureShapeBadge (#6099)", () => {
  it("shows the shape name from a skeleton-backed canvas document", () => {
    render(AdventureShapeBadge, {
      props: {
        metadata: {
          kind: "adventure",
          shape: { id: "clue-web", label: "Clue web" },
        },
      },
    });
    expect(screen.getByTestId("adventure-shape-badge").textContent).toContain(
      "Shape: Clue web",
    );
  });

  it("renders nothing for older adventures without a shape", () => {
    const { container } = render(AdventureShapeBadge, {
      props: { metadata: { kind: "adventure" } },
    });
    expect(screen.queryByTestId("adventure-shape-badge")).toBeNull();
    expect(container.textContent?.trim()).toBe("");
  });

  it("ignores a malformed shape", () => {
    render(AdventureShapeBadge, {
      props: { metadata: { shape: { label: 5 } } },
    });
    expect(screen.queryByTestId("adventure-shape-badge")).toBeNull();
  });
});
