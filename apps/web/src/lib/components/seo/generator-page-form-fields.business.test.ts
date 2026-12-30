/** @vitest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import GeneratorPageFormFields from "./GeneratorPageFormFields.svelte";
import UrbanFantasyFactionFormFields from "./UrbanFantasyFactionFormFields.svelte";
import { urbanFantasyFactionConfig } from "#lib/services/seo/generator-config.js";

function renderFor(slug: string) {
  const business = {
    genre: "Classic Fantasy",
    businessType: "Blacksmith",
    scale: "small",
    legitimacy: "legitimate",
    wealth: "modest",
    tone: "grounded",
    location: "",
    clientele: "",
    campaignContext: "",
    playersOwn: false,
  };
  render(GeneratorPageFormFields, {
    props: {
      slug,
      business,
      trigger: () => {},
      activeTheme: "Classic Fantasy",
    } as never,
  });
}

describe("GeneratorPageFormFields business slug", () => {
  it("renders the business selectors and Surprise Me on /generators/business", async () => {
    renderFor("business");
    expect(
      await screen.findByRole("combobox", { name: /Business type/i }),
    ).toBeTruthy();
    expect(screen.getByLabelText(/Scale/i)).toBeTruthy();
    expect(
      screen.getByRole("checkbox", { name: /Players own this business/i }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: /Surprise Me/i })).toBeTruthy();
  });

  it("does not render the business form on another generator's page", async () => {
    renderFor("point-crawl");
    await vi.dynamicImportSettled();
    expect(
      screen.queryByRole("checkbox", { name: /Players own this business/i }),
    ).toBeNull();
  });
});

describe("UrbanFantasyFactionFormFields", () => {
  it("exposes the urban fantasy mode, faction type, scope and moral posture choices", () => {
    render(UrbanFantasyFactionFormFields, {
      props: {
        mode: urbanFantasyFactionConfig.modes[0],
        factionType: urbanFantasyFactionConfig.types[0],
        scope: urbanFantasyFactionConfig.scopes[0],
        moralPosture: urbanFantasyFactionConfig.moralPostures[0],
        campaignContext: "",
        isBusy: false,
      },
    });

    expect(
      screen.getByRole("combobox", { name: "Urban fantasy mode" }),
    ).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Faction type" })).toBeTruthy();
    expect(
      screen.getByRole("combobox", { name: "Operating scope" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("combobox", { name: "Moral posture" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("option", { name: "Corporate occult" }),
    ).toBeTruthy();
    expect(screen.getByRole("option", { name: "Mage Cabal" })).toBeTruthy();
    expect(
      screen.getByRole("option", { name: "Transit Network" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("option", { name: "Street-level survivors" }),
    ).toBeTruthy();

    expect(
      screen.getByText("Urban fantasy mode").classList.contains("text-xs"),
    ).toBe(true);
    expect(
      screen
        .getByText("Urban fantasy mode")
        .classList.contains("text-theme-text"),
    ).toBe(true);
    expect(
      screen
        .getByText(/Add a city, neighbourhood/)
        .classList.contains("text-xs"),
    ).toBe(true);
    const campaignContext = screen.getByRole("textbox", {
      name: "Add campaign context",
    }) as HTMLTextAreaElement;
    expect(campaignContext.name).toBe("");
    expect(campaignContext.className).toContain(
      "focus-visible:outline-theme-text",
    );
    expect(
      (
        screen.getByRole("combobox", {
          name: "Urban fantasy mode",
        }) as HTMLSelectElement
      ).className,
    ).toContain("focus-visible:outline-theme-text");
    const surpriseButton = screen.getByRole("button", { name: "Surprise Me" });
    expect(surpriseButton.classList.contains("text-xs")).toBe(true);
    expect(
      surpriseButton.classList.contains("enabled:hover:text-theme-on-primary"),
    ).toBe(true);
    expect(
      surpriseButton.classList.contains("disabled:cursor-not-allowed"),
    ).toBe(true);
    // Matches the sibling forms: no opacity fade, so the disabled label keeps its contrast.
    expect(surpriseButton.classList.contains("disabled:opacity-50")).toBe(
      false,
    );
  });

  it("resets custom selections to presets when Surprise Me runs", async () => {
    const onSurprise = vi.fn();
    render(UrbanFantasyFactionFormFields, {
      props: {
        mode: urbanFantasyFactionConfig.modes[0],
        factionType: urbanFantasyFactionConfig.types[0],
        scope: urbanFantasyFactionConfig.scopes[0],
        moralPosture: urbanFantasyFactionConfig.moralPostures[0],
        campaignContext: "",
        isBusy: false,
        onSurprise,
      },
    });

    for (const label of [
      "Urban fantasy mode",
      "Faction type",
      "Operating scope",
      "Moral posture",
    ]) {
      await fireEvent.change(screen.getByRole("combobox", { name: label }), {
        target: { value: "__custom__" },
      });
      await fireEvent.input(
        screen.getByRole("textbox", { name: `${label} (Own option)` }),
        { target: { value: `Custom ${label}` } },
      );
    }

    await fireEvent.click(screen.getByRole("button", { name: "Surprise Me" }));

    const presets = [
      urbanFantasyFactionConfig.modes,
      urbanFantasyFactionConfig.types,
      urbanFantasyFactionConfig.scopes,
      urbanFantasyFactionConfig.moralPostures,
    ];
    const labels = [
      "Urban fantasy mode",
      "Faction type",
      "Operating scope",
      "Moral posture",
    ];
    for (const [index, label] of labels.entries()) {
      const select = screen.getByRole("combobox", {
        name: label,
      }) as HTMLSelectElement;
      expect(presets[index]).toContain(select.value);
      expect(
        screen.queryByRole("textbox", { name: `${label} (Own option)` }),
      ).toBeNull();
    }
    expect(onSurprise).toHaveBeenCalledOnce();
  });

  it("keeps custom selections unchanged while generation is busy", async () => {
    const onSurprise = vi.fn();
    render(UrbanFantasyFactionFormFields, {
      props: {
        mode: urbanFantasyFactionConfig.modes[0],
        factionType: urbanFantasyFactionConfig.types[0],
        scope: urbanFantasyFactionConfig.scopes[0],
        moralPosture: urbanFantasyFactionConfig.moralPostures[0],
        campaignContext: "",
        isBusy: true,
        onSurprise,
      },
    });

    await fireEvent.change(
      screen.getByRole("combobox", { name: "Urban fantasy mode" }),
      { target: { value: "__custom__" } },
    );
    const customInput = screen.getByRole("textbox", {
      name: "Urban fantasy mode (Own option)",
    }) as HTMLInputElement;
    await fireEvent.input(customInput, {
      target: { value: "Custom mode" },
    });

    const surpriseButton = screen.getByRole("button", {
      name: "Surprise Me",
    }) as HTMLButtonElement;
    expect(surpriseButton.disabled).toBe(true);
    expect(
      surpriseButton.classList.contains("disabled:cursor-not-allowed"),
    ).toBe(true);
    // Matches the sibling forms: no opacity fade, so the disabled label keeps its contrast.
    expect(surpriseButton.classList.contains("disabled:opacity-50")).toBe(
      false,
    );
    await fireEvent.click(surpriseButton);

    expect(
      (
        screen.getByRole("combobox", {
          name: "Urban fantasy mode",
        }) as HTMLSelectElement
      ).value,
    ).toBe("__custom__");
    expect(customInput.value).toBe("Custom mode");
    expect(onSurprise).not.toHaveBeenCalled();
  });
});
