import { render, screen, fireEvent } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { tick } from "svelte";
import { getThemeLoadingMessages } from "generator-engine";
import CampaignGenerationProgress from "./CampaignGenerationProgress.svelte";

afterEach(() => vi.useRealTimers());
describe("generation progress", () => {
  it("shows the streamed preview, phase and cancellation action", async () => {
    const oncancel = vi.fn();
    render(CampaignGenerationProgress, {
      themeId: "fantasy",
      currentPhase: "Reviewing",
      streamedFields: {
        title: "Harbour",
        summary: "A port",
        lore: "The secret",
      },
      oncancel,
    });
    expect(screen.getByText("Reviewing")).toBeTruthy();
    expect(screen.getByText("Harbour")).toBeTruthy();
    expect(screen.getByText("A port")).toBeTruthy();
    expect(screen.getByText("The secret")).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(oncancel).toHaveBeenCalledOnce();
  });
  it("shields plot text and omits an empty preview", async () => {
    const { rerender } = render(CampaignGenerationProgress, {
      themeId: "fantasy",
      currentPhase: null,
      streamedFields: { lore: "The secret" },
      spoilerShield: true,
      oncancel: vi.fn(),
    });
    expect(screen.queryByText("The secret")).toBeNull();
    await rerender({ streamedFields: {} });
    expect(screen.queryByTestId("generator-stream-preview")).toBeNull();
  });
  it("rotates messages every 4.2 seconds and clears the interval on unmount", async () => {
    vi.useFakeTimers();
    const messages = getThemeLoadingMessages("fantasy");
    const { unmount } = render(CampaignGenerationProgress, {
      themeId: "fantasy",
      currentPhase: null,
      streamedFields: {},
      oncancel: vi.fn(),
    });
    await tick();
    expect(screen.getByText(messages[0])).toBeTruthy();
    await vi.advanceTimersByTimeAsync(4200);
    await tick();
    expect(screen.getByText(messages[1])).toBeTruthy();
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("renders GenerationProgressList when progressSteps has items and preserves Cancel and spoilerShield", async () => {
    const oncancel = vi.fn();
    render(CampaignGenerationProgress, {
      themeId: "fantasy",
      currentPhase: "Writing the scenes (2 of 4)",
      progressSteps: [
        { id: "core", label: "Premise, villain and stakes", status: "done" },
        {
          id: "scenes",
          label: "Writing the scenes",
          status: "active",
          detail: "2 of 4",
        },
      ],
      streamedFields: { lore: "GM_SECRET" },
      spoilerShield: true,
      oncancel,
    });

    const list = screen.getByTestId("generation-progress");
    expect(list).toBeTruthy();
    expect(screen.getByText("Premise, villain and stakes")).toBeTruthy();
    expect(screen.getByText(/Writing the scenes/)).toBeTruthy();
    expect(screen.getByText(/2 of 4/)).toBeTruthy();
    expect(screen.queryByText("GM_SECRET")).toBeNull();

    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(oncancel).toHaveBeenCalledOnce();
  });

  it("keeps the spinner and phase label when progressSteps is empty", () => {
    render(CampaignGenerationProgress, {
      themeId: "fantasy",
      currentPhase: "Checking details",
      progressSteps: [],
      streamedFields: {},
      oncancel: vi.fn(),
    });

    expect(screen.queryByTestId("generation-progress")).toBeNull();
    expect(screen.getByText("Checking details")).toBeTruthy();
  });

  it("renders GenerationProgressList with chrome tokens instead of workspace theme tokens", () => {
    render(CampaignGenerationProgress, {
      themeId: "fantasy",
      currentPhase: null,
      progressSteps: [
        { id: "core", label: "Core", status: "done" },
        { id: "scenes", label: "Scenes", status: "active", detail: "1 of 3" },
        { id: "npcs", label: "NPCs", status: "pending" },
        { id: "clues", label: "Clues", status: "fallback" },
        { id: "ending", label: "Ending", status: "skipped" },
      ],
      streamedFields: {},
      oncancel: vi.fn(),
    });

    const list = screen.getByTestId("generation-progress");
    const html = list.outerHTML;
    expect(html).toContain("text-chrome-text");
    expect(html).toContain("text-chrome-accent");
    expect(html).toContain("text-chrome-muted");
    expect(html).not.toMatch(/\btext-theme-(?:text|primary|muted|warning)\b/);
  });
});
