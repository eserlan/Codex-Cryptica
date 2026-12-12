/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/svelte";
import GeneratorSubmitControls from "./GeneratorSubmitControls.svelte";

const base = {
  isBusy: false,
  isOnline: true,
  aiModeRequired: false,
  showSubmitButton: true,
  generatedSingular: "Kingdom",
};

describe("GeneratorSubmitControls preparation state (#5862)", () => {
  it("keeps the normal label and shows one status while the generator prepares", () => {
    render(GeneratorSubmitControls, {
      props: { ...base, generationReady: false },
    });
    const button = screen.getByRole("button", { name: "Generate Kingdom" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByText(/ready/i)).toHaveLength(1);
    expect(screen.getByRole("status").textContent).toContain(
      "Getting the generator ready…",
    );
    expect(screen.queryByText(/Preparing/)).toBeNull();
  });

  it("is enabled with no status once ready", () => {
    render(GeneratorSubmitControls, { props: base });
    expect(
      (
        screen.getByRole("button", {
          name: "Generate Kingdom",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows the failure alert and retry instead of the status", async () => {
    const retry = vi.fn();
    render(GeneratorSubmitControls, {
      props: {
        ...base,
        generationReady: false,
        generationSetupError: true,
        onRetryGenerationSetup: retry,
      },
    });
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    await fireEvent.click(screen.getByText("Reload page to retry"));
    expect(retry).toHaveBeenCalledOnce();
  });
});
