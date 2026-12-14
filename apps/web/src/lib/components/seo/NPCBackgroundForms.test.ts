/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import {
  HUMAN_ONLY_NPC_THEMES,
  npcConfig,
  npcThemeConfig,
} from "#lib/services/seo/generator-config.js";
import NPCFormHarness from "./test-fixtures/NPCFormHarness.svelte";

describe("RPGNPCFormFields background & theme-aware ancestry", () => {
  it("shows Random / Any on ancestry and background for multi-species themes and hides ancestry on all human-only themes", async () => {
    render(NPCFormHarness, {
      props: {
        variant: "rpg",
        theme: "Classic Fantasy",
        ancestry: "",
        background: "",
        role: "Guard",
        alignment: "common_good",
      },
    });

    const ancestrySelect = screen.getByLabelText(
      "Choose their ancestry",
    ) as HTMLSelectElement;
    expect(ancestrySelect.options[0].value).toBe("");
    expect(ancestrySelect.options[0].textContent).toBe("Random / Any");
    expect(screen.getByRole("option", { name: "Elf" })).toBeTruthy();

    const bgSelect = screen.getByLabelText(
      "Choose their background",
    ) as HTMLSelectElement;
    expect(bgSelect.value).toBe("");
    expect(bgSelect.options[0].textContent).toBe("Random / Any");
    expect(screen.getByRole("option", { name: "Acolyte" })).toBeTruthy();

    const themeSelect = screen.getByLabelText("Choose a vibe");
    for (const humanTheme of HUMAN_ONLY_NPC_THEMES) {
      await fireEvent.change(themeSelect, { target: { value: humanTheme } });
      await waitFor(() => {
        expect(screen.queryByLabelText("Choose their ancestry")).toBeNull();
      });
      const themedBgSelect = screen.getByLabelText(
        "Choose their background",
      ) as HTMLSelectElement;
      expect(themedBgSelect.options[0].textContent).toBe("Random / Any");
      const firstBg = npcThemeConfig.backgrounds[humanTheme][0];
      expect(screen.getByRole("option", { name: firstBg })).toBeTruthy();
    }
  });

  it("resets stale known ancestry and background to Random / Any on theme switch while preserving custom background", async () => {
    render(NPCFormHarness, {
      props: {
        variant: "rpg",
        theme: "Classic Fantasy",
        ancestry: "Elf",
        background: "Acolyte",
        role: "Guard",
        alignment: "common_good",
      },
    });

    const themeSelect = screen.getByLabelText("Choose a vibe");

    // Switch to multi-species Sci-Fi: known Elf and Acolyte reset to "" (Random / Any).
    await fireEvent.change(themeSelect, {
      target: { value: "Sci-Fi / Space Opera" },
    });
    await waitFor(() => {
      expect(
        (screen.getByLabelText("Choose their ancestry") as HTMLSelectElement)
          .value,
      ).toBe("");
    });
    expect(
      (screen.getByLabelText("Choose their background") as HTMLSelectElement)
        .value,
    ).toBe("");

    // Author a custom background, then switch to human-only Modern Conspiracy:
    // ancestry is hidden and reset to "", while custom background is preserved.
    await fireEvent.change(screen.getByLabelText("Choose their ancestry"), {
      target: { value: "Android" },
    });
    await fireEvent.change(screen.getByLabelText("Choose their background"), {
      target: { value: "__custom__" },
    });
    await fireEvent.input(
      screen.getByLabelText("Choose their background (Own option)"),
      { target: { value: "Deep-Space Stowaway" } },
    );

    await fireEvent.change(themeSelect, {
      target: { value: "Modern Conspiracy" },
    });
    await waitFor(() => {
      expect(screen.queryByLabelText("Choose their ancestry")).toBeNull();
    });
    expect(screen.getByTestId("state-ancestry").textContent).toBe("");
    expect(screen.getByTestId("state-background").textContent).toBe(
      "Deep-Space Stowaway",
    );
    expect(
      (
        screen.getByLabelText(
          "Choose their background (Own option)",
        ) as HTMLInputElement
      ).value,
    ).toBe("Deep-Space Stowaway");

    // Switching back to Classic Fantasy keeps ancestry cleared to "" and custom background intact.
    await fireEvent.change(themeSelect, {
      target: { value: "Classic Fantasy" },
    });
    await waitFor(() => {
      expect(
        (screen.getByLabelText("Choose their ancestry") as HTMLSelectElement)
          .value,
      ).toBe("");
    });
    expect(screen.getByTestId("state-background").textContent).toBe(
      "Deep-Space Stowaway",
    );
  });

  it("randomises background on Surprise Me and leaves ancestry empty on human-only themes", async () => {
    const onSurprise = vi.fn();
    render(NPCFormHarness, {
      props: {
        variant: "rpg",
        theme: "Pirate",
        ancestry: "Elf",
        background: "",
        role: "",
        alignment: "",
        onSurprise,
      },
    });

    await fireEvent.click(screen.getByRole("button", { name: "Surprise Me" }));
    expect(onSurprise).toHaveBeenCalledTimes(1);
    const bgSelect = screen.getByLabelText(
      "Choose their background",
    ) as HTMLSelectElement;
    expect(npcThemeConfig.backgrounds.Pirate).toContain(bgSelect.value);
    expect(screen.queryByLabelText("Choose their ancestry")).toBeNull();
    expect(screen.getByTestId("state-ancestry").textContent).toBe("");

    await fireEvent.change(screen.getByLabelText("Choose a vibe"), {
      target: { value: "Classic Fantasy" },
    });
    await waitFor(() => {
      expect(screen.getByLabelText("Choose their ancestry")).toBeTruthy();
    });
    expect(
      (screen.getByLabelText("Choose their ancestry") as HTMLSelectElement)
        .value,
    ).toBe("");

    await fireEvent.click(screen.getByRole("button", { name: "Surprise Me" }));
    expect(npcThemeConfig.ancestries["Classic Fantasy"]).toContain(
      (screen.getByLabelText("Choose their ancestry") as HTMLSelectElement)
        .value,
    );
  });
});

describe("NPCFormFields (D&D NPC) background control", () => {
  it("defaults background to Random / Any, lists D&D 2024 backgrounds, supports Own option, and randomises on Surprise Me", async () => {
    const onSurprise = vi.fn();
    render(NPCFormHarness, {
      props: {
        variant: "dnd",
        race: npcConfig.races[0],
        background: "",
        role: npcConfig.roles[0],
        alignment: npcConfig.alignments[0],
        onSurprise,
      },
    });

    const bgSelect = screen.getByLabelText(
      "Choose their background",
    ) as HTMLSelectElement;
    expect(bgSelect.value).toBe("");
    expect(bgSelect.options[0].textContent).toBe("Random / Any");
    for (const coreBg of npcConfig.backgrounds) {
      expect(screen.getByRole("option", { name: coreBg })).toBeTruthy();
    }

    await fireEvent.change(bgSelect, { target: { value: "__custom__" } });
    const customInput = screen.getByLabelText(
      "Choose their background (Own option)",
    ) as HTMLInputElement;
    await fireEvent.input(customInput, {
      target: { value: "Disgraced Cartographer" },
    });
    expect(customInput.value).toBe("Disgraced Cartographer");

    await fireEvent.click(screen.getByRole("button", { name: "Surprise Me" }));
    expect(onSurprise).toHaveBeenCalledOnce();
    expect(npcConfig.backgrounds).toContain(bgSelect.value);
    expect(npcConfig.backgrounds).toContain(
      screen.getByTestId("state-background").textContent,
    );
  });
});
