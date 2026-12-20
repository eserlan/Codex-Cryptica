/** @vitest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import AdventureFormFields from "./AdventureFormFields.svelte";

describe("AdventureFormFields Horizon mode toggle", () => {
  it("shows the Prep Act I Only toggle for Short Arc and Campaign Arc and updates prepMode", async () => {
    const props = {
      theme: "Classic Fantasy",
      archetype: "Site Exploration",
      scale: "Short Arc (2-3 Sessions)",
      tone: "Grim & Tense",
      prepMode: "full" as const,
      seed: "",
      campaignContext: "",
    };
    const { rerender } = render(AdventureFormFields, { props });

    const toggle = screen.getByLabelText(
      /Prep Act I Only \(Expand Later\)/i,
    ) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(screen.getByText(/Acts II–III/i)).toBeTruthy();
    await fireEvent.click(toggle);
    expect(toggle.checked).toBe(true);

    await rerender({ ...props, scale: "Campaign Arc (4-6 Sessions)" });
    expect(
      screen.getByLabelText(/Prep Act I Only \(Expand Later\)/i),
    ).toBeTruthy();
    expect(screen.getByText(/Acts II–IV/i)).toBeTruthy();
  });

  it("keeps an older One-Shot adventure in full prep: no toggle, and prepMode is full again when the scale changes", async () => {
    render(AdventureFormFields, {
      props: {
        theme: "Classic Fantasy",
        archetype: "Site Exploration",
        scale: "One-Shot (Single Session)",
        tone: "Grim & Tense",
        prepMode: "horizon" as "full" | "horizon",
        seed: "",
        campaignContext: "",
      },
    });
    expect(
      screen.queryByLabelText(/Prep Act I Only \(Expand Later\)/i),
    ).toBeNull();

    // An older value shows as a custom entry, so pick the select by its id.
    const scaleSelect = document.getElementById(
      "adventure-scale-select",
    ) as HTMLSelectElement;
    await fireEvent.change(scaleSelect, {
      target: { value: "Short Arc (2-3 Sessions)" },
    });
    const restoredToggle = screen.getByLabelText(
      /Prep Act I Only \(Expand Later\)/i,
    ) as HTMLInputElement;
    expect(restoredToggle.checked).toBe(false);
  });
});

describe("AdventureFormFields scale picker", () => {
  it("offers no one-shot and points single sessions to the One-Shot Adventure Builder", () => {
    render(AdventureFormFields, {
      props: {
        theme: "Classic Fantasy",
        archetype: "Site Exploration",
        scale: "Short Arc (2-3 Sessions)",
        tone: "Grim & Tense",
        prepMode: "full" as const,
        seed: "",
        campaignContext: "",
      },
    });
    const options = Array.from(
      (screen.getByLabelText(/Adventure Scale/i) as HTMLSelectElement).options,
    ).map((o) => o.textContent ?? "");
    expect(options.some((o) => /one-shot|single session/i.test(o))).toBe(false);
    expect(options).toContain("Short Arc (2-3 Sessions)");
    const link = screen.getByRole("link", {
      name: /One-Shot Adventure Builder/i,
    });
    expect(link.getAttribute("href")).toBe(
      "/generators/one-shot-adventure-generator",
    );
  });
});
