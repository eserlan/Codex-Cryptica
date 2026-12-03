/** @vitest-environment jsdom */

import { render } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";

import TourOverlay from "./TourOverlay.svelte";
import { helpStore } from "#lib/stores/help.svelte.js";

// jsdom has no Web Animations API, which Svelte's transitions drive.
vi.mock("svelte/transition", async (importOriginal) => ({
  ...(await importOriginal<typeof import("svelte/transition")>()),
  fade: () => ({ duration: 0 }),
}));

const target = (testId: string, displayed: boolean) => {
  const el = document.createElement("button");
  el.dataset.testid = testId;
  el.checkVisibility = () => displayed;
  el.scrollIntoView = vi.fn();
  document.body.append(el);
  return el;
};

describe("TourOverlay targets (#5458)", () => {
  afterEach(() => {
    helpStore.activeTour = null;
    document.body.innerHTML = "";
  });

  const start = () => {
    helpStore.activeTour = {
      id: "t",
      currentStepIndex: 0,
      steps: [
        {
          id: "graph",
          targetSelector: '[data-testid="rail"], [data-testid="phone"]',
          title: "Graph",
          content: "Content",
          position: "right",
        },
      ],
    };
    render(TourOverlay);
  };

  it("spotlights the displayed one of a desktop and a phone target", async () => {
    const rail = target("rail", false);
    const phone = target("phone", true);

    start();

    await vi.waitFor(() => expect(phone.scrollIntoView).toHaveBeenCalled());
    expect(rail.scrollIntoView).not.toHaveBeenCalled();
  });

  it("falls back to the first match when none reports as displayed", async () => {
    const rail = target("rail", false);

    start();

    await vi.waitFor(() => expect(rail.scrollIntoView).toHaveBeenCalled());
  });
});
