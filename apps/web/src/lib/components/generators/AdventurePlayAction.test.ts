/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import AdventurePlayAction from "./AdventurePlayAction.svelte";
import type { GeneratedDraft } from "generator-engine";

const sampleDraft: GeneratedDraft = {
  title: "The Sunken Bastion",
  summary: "A forgotten keep in the mire.",
  entityType: "note",
  sourceGeneratorId: "adventure",
  labels: ["adventure"],
  templateApplied: false,
  content: [
    "## Initial Situation",
    "A drowned watchtower surfaces after the solstice deluge.",
    "## Primary Objective & Pressure",
    "Secure the waterlogged ledger before the marsh goblins burn it.",
    "## Key Locations",
    "- The Drowned Cellar",
    "- The Bell Tower",
    "## Important NPCs & Factions",
    "- Mire-Reeve Corvo",
    "## Threats & Antagonists",
    "- Marsh stalkers and rising black water.",
    "## Clues, Secrets & Discoveries",
    "- The vault key is concealed in the bell clapper.",
  ].join("\n\n"),
  lore: [
    "### Complications & Escalating Pressures",
    "- The floodwaters rise every three turns.",
    "### Rewards & Stakes",
    "- The lost royal grant.",
    "### Possible Outcomes",
    "- The keep collapses permanently.",
    "### Adventure Hooks",
    "- The reeve offers a bounty.",
  ].join("\n\n"),
};

describe("AdventurePlayAction", () => {
  it("renders player-safe preview and triggers onplay with selected adventure", async () => {
    const onplay = vi.fn(async () => {});
    render(AdventurePlayAction, {
      draft: sampleDraft,
      onplay,
    });

    expect(screen.getByTestId("adventure-play-action")).toBeTruthy();
    expect(screen.getByText("The Sunken Bastion")).toBeTruthy();
    expect(screen.getByText(/A drowned watchtower surfaces/)).toBeTruthy();
    expect(screen.getByText(/Secure the waterlogged ledger/)).toBeTruthy();
    expect(screen.getByText("2 starting locations")).toBeTruthy();

    const button = screen.getByTestId("play-generated-adventure");
    expect(button).toBeTruthy();
    expect(button.getAttribute("disabled")).toBeNull();

    await fireEvent.click(button);
    expect(onplay).toHaveBeenCalledTimes(1);
    expect(onplay).toHaveBeenCalledWith(
      expect.objectContaining({
        playerVisible: expect.objectContaining({
          title: "The Sunken Bastion",
          openingSituation: expect.stringContaining("drowned watchtower"),
          primaryObjective: expect.stringContaining("waterlogged ledger"),
        }),
        gmOnly: expect.objectContaining({
          truth: expect.stringContaining("Threats:"),
        }),
      }),
    );
  });

  it("disables play buttons while keeping Export .v1.json enabled when AI is disabled", () => {
    render(AdventurePlayAction, {
      draft: sampleDraft,
      aiDisabled: true,
      onplay: vi.fn(),
      onplayfullmodule: vi.fn(),
    });

    expect(screen.getByTestId("adventure-play-ai-disabled")).toBeTruthy();
    const button = screen.getByTestId("play-generated-adventure");
    expect(button.getAttribute("disabled")).not.toBeNull();
    const fullButton = screen.getByTestId("save-play-full-module");
    expect(fullButton.getAttribute("disabled")).not.toBeNull();
    const exportButton = screen.getByTestId("export-adventure-v1-json");
    expect(exportButton.getAttribute("disabled")).toBeNull();
    const locationCount = screen.getByText("2 starting locations");
    expect(locationCount.className).toContain("text-xs");
    expect(locationCount.className).not.toContain("text-micro");
  });

  it("handles malformed draft gracefully", () => {
    const malformedDraft: GeneratedDraft = {
      ...sampleDraft,
      content: "No headings here",
    };

    render(AdventurePlayAction, {
      draft: malformedDraft,
      onplay: vi.fn(),
    });

    expect(
      screen.getByText(/This adventure could not be formatted for play/i),
    ).toBeTruthy();
    expect(screen.queryByTestId("play-generated-adventure")).toBeNull();
  });

  it("exports .v1.json even in Guest mode while hiding Vault-only play buttons", async () => {
    const onexportjson = vi.fn(async () => ({
      filename: "the-sunken-bastion.adventure.v1.json",
    }));
    render(AdventurePlayAction, {
      draft: sampleDraft,
      isGuest: true,
      onplay: vi.fn(),
      onexportjson,
    });

    expect(screen.getByTestId("adventure-play-guest-note")).toBeTruthy();
    expect(screen.queryByTestId("play-generated-adventure")).toBeNull();
    expect(screen.queryByTestId("save-play-full-module")).toBeNull();

    await fireEvent.click(screen.getByTestId("export-adventure-v1-json"));
    expect(onexportjson).toHaveBeenCalledWith(sampleDraft);
    expect(await screen.findByRole("status")).toBeTruthy();
  });

  it("triggers onplayfullmodule and surfaces failure alerts cleanly", async () => {
    const onplayfullmodule = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("Vault save unavailable"));
    render(AdventurePlayAction, {
      draft: sampleDraft,
      onplay: vi.fn(),
      onplayfullmodule,
    });

    const fullButton = screen.getByTestId("save-play-full-module");
    expect(fullButton.className).toContain("border-chrome-accent");
    expect(screen.getByTestId("play-generated-adventure").className).toContain(
      "border-chrome-muted",
    );
    expect(screen.getByTestId("export-adventure-v1-json").className).toContain(
      "border-chrome-muted",
    );

    await fireEvent.click(fullButton);
    expect(onplayfullmodule).toHaveBeenCalledWith(sampleDraft);

    await fireEvent.click(fullButton);
    const alert = await screen.findByRole("alert");
    expect(alert).toBeTruthy();
    expect(alert.className).toContain("text-chrome-danger");
  });
});
