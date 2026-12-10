/** @vitest-environment jsdom */

import { render, fireEvent, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import MagicSystemFormFields from "./MagicSystemFormFields.svelte";

describe("MagicSystemFormFields", () => {
  it("keeps genre fixed and avoids calling onGenreChange on Surprise Me", async () => {
    const onSurprise = vi.fn();
    const onGenreChange = vi.fn();

    render(MagicSystemFormFields, {
      props: {
        genre: "Cyberpunk / Corporate",
        designApproach: "Hybrid (Structured Craft, Uncanny Edges)",
        tone: "Grounded & Institutional",
        source: "Let System Choose (Match Design & Genre)",
        capabilities: "Let System Choose (Match Design & Genre)",
        limitsAndCosts: "Let System Choose (Match Design & Genre)",
        failureBehaviour: "Let System Choose (Match Design & Genre)",
        learningProgression: "Let System Choose (Match Design & Genre)",
        worldImpact: "Institutions, Law & Licensing",
        campaignContext: "",
        onGenreChange,
        onSurprise,
      },
    });

    const genreSelect = screen.getByLabelText(
      /Choose a vibe/i,
    ) as HTMLSelectElement;
    expect(genreSelect.value).toBe("Cyberpunk / Corporate");

    await fireEvent.click(screen.getByRole("button", { name: /Surprise Me/i }));

    expect(onSurprise).toHaveBeenCalledTimes(1);
    expect(onGenreChange).not.toHaveBeenCalled();
    expect(genreSelect.value).toBe("Cyberpunk / Corporate");
  });

  it("auto-selects optional limits when toggling from Hybrid to Soft and restores auto when returning", async () => {
    render(MagicSystemFormFields, {
      props: {
        genre: "Classic Fantasy",
        designApproach: "Hybrid (Structured Craft, Uncanny Edges)",
        tone: "Mythic & Wondrous",
        source: "Let System Choose (Match Design & Genre)",
        capabilities: "Let System Choose (Match Design & Genre)",
        limitsAndCosts: "Let System Choose (Match Design & Genre)",
        failureBehaviour: "Let System Choose (Match Design & Genre)",
        learningProgression: "Let System Choose (Match Design & Genre)",
        worldImpact: "Institutions, Law & Licensing",
        campaignContext: "",
      },
    });

    const designSelect = screen.getByLabelText(
      /System Design/i,
    ) as HTMLSelectElement;
    const limitsSelect = screen.getByLabelText(
      /Limits & Costs/i,
    ) as HTMLSelectElement;
    expect(limitsSelect.value).toBe("Let System Choose (Match Design & Genre)");

    await fireEvent.change(designSelect, {
      target: { value: "Soft (Mysterious, Atmospheric & Unbounded)" },
    });
    expect(limitsSelect.value).toBe(
      "Optional / Unquantified (Mystery & Wonder)",
    );

    await fireEvent.change(designSelect, {
      target: { value: "Hard (Explicit Rules & Limits)" },
    });
    expect(limitsSelect.value).toBe("Let System Choose (Match Design & Genre)");
  });

  it("explains optional limits and costs when Soft design is chosen", async () => {
    render(MagicSystemFormFields, {
      props: {
        genre: "Classic Fantasy",
        designApproach: "Soft (Mysterious, Atmospheric & Unbounded)",
        tone: "Mythic & Wondrous",
        source: "Let System Choose (Match Design & Genre)",
        capabilities: "Let System Choose (Match Design & Genre)",
        limitsAndCosts: "",
        failureBehaviour: "Let System Choose (Match Design & Genre)",
        learningProgression: "Let System Choose (Match Design & Genre)",
        worldImpact: "Institutions, Law & Licensing",
        campaignContext: "",
      },
    });

    expect(
      screen.getByText(
        /Soft designs leave explicit costs and hard caps optional/i,
      ),
    ).toBeTruthy();
  });
});
