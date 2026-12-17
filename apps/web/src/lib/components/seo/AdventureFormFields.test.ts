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

  it("hides the toggle and forces prepMode back to full when One-Shot scale is active", async () => {
    const props: {
      theme: string;
      archetype: string;
      scale: string;
      tone: string;
      prepMode: "full" | "horizon";
      seed: string;
      campaignContext: string;
    } = {
      theme: "Classic Fantasy",
      archetype: "Site Exploration",
      scale: "Short Arc (2-3 Sessions)",
      tone: "Grim & Tense",
      prepMode: "horizon",
      seed: "",
      campaignContext: "",
    };
    render(AdventureFormFields, { props });

    const toggle = screen.getByLabelText(
      /Prep Act I Only \(Expand Later\)/i,
    ) as HTMLInputElement;
    expect(toggle.checked).toBe(true);

    const scaleSelect = screen.getByLabelText(
      /Adventure Scale/i,
    ) as HTMLSelectElement;
    await fireEvent.change(scaleSelect, {
      target: { value: "One-Shot (1 Session)" },
    });
    expect(
      screen.queryByLabelText(/Prep Act I Only \(Expand Later\)/i),
    ).toBeNull();

    await fireEvent.change(scaleSelect, {
      target: { value: "Short Arc (2-3 Sessions)" },
    });
    const restoredToggle = screen.getByLabelText(
      /Prep Act I Only \(Expand Later\)/i,
    ) as HTMLInputElement;
    expect(restoredToggle.checked).toBe(false);
  });
});
