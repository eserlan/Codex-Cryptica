/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import { generateAdventureLocal } from "generator-engine";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import AdventureModuleActions from "./AdventureModuleActions.svelte";

describe("AdventureModuleActions", () => {
  it("exports a validated .v1.json file offline and shows Horizon helper note for Horizon drafts", async () => {
    const horizonOutput = generateAdventureLocal({
      genre: "Classic Fantasy",
      scale: "Short Arc (2-3 Sessions)",
      prepMode: "horizon",
    }) as GeneratorOutput;
    const onExportFile = vi.fn((compiled) => ({
      filename: `${compiled.package.id}.adventure.v1.json`,
    }));

    render(AdventureModuleActions, {
      props: {
        output: horizonOutput,
        slug: "adventure-generator",
        onExportFile,
      },
    });

    expect(screen.getByTestId("adventure-horizon-helper-note")).toBeTruthy();

    await fireEvent.click(screen.getByTestId("export-adventure-v1-json"));

    await waitFor(
      () => {
        expect(onExportFile).toHaveBeenCalledTimes(1);
      },
      { timeout: 5000 },
    );
    const compiled = onExportFile.mock.calls[0]![0];
    expect(compiled.package.formatVersion).toBe("adventure-json/v1");
    expect(await screen.findByRole("status")).toBeTruthy();
  });

  it("stages the compiled package and navigates on Save & Play Full Module", async () => {
    const fullOutput = generateAdventureLocal({
      genre: "Classic Fantasy",
      scale: "One-Shot (Single Session)",
      prepMode: "full",
    }) as GeneratorOutput;
    const onStagePending = vi.fn((_pkg: unknown, _slug: string) => ({
      ok: true as const,
    }));
    const onUnregisterServiceWorkers = vi.fn(async () => {});
    const onNavigate = vi.fn(async () => {});

    render(AdventureModuleActions, {
      props: {
        output: fullOutput,
        slug: "adventure-idea-generator",
        onStagePending,
        onUnregisterServiceWorkers,
        onNavigate,
      },
    });

    expect(screen.queryByTestId("adventure-horizon-helper-note")).toBeNull();

    await fireEvent.click(screen.getByTestId("save-play-full-module"));

    await waitFor(
      () => {
        expect(onStagePending).toHaveBeenCalledTimes(1);
        expect(onUnregisterServiceWorkers).toHaveBeenCalledTimes(1);
        expect(onNavigate).toHaveBeenCalledTimes(1);
      },
      { timeout: 5000 },
    );
    expect(onStagePending.mock.calls[0]![1]).toBe("adventure-idea-generator");
  });

  it("surfaces compile/staging failure without navigating", async () => {
    const invalidOutput = {
      title: "",
      type: "adventure",
      content: "",
      lore: "",
    } as unknown as GeneratorOutput;
    const onStagePending = vi.fn();
    const onNavigate = vi.fn();

    render(AdventureModuleActions, {
      props: {
        output: invalidOutput,
        slug: "adventure-generator",
        onStagePending,
        onNavigate,
      },
    });

    await fireEvent.click(screen.getByTestId("save-play-full-module"));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(onStagePending).not.toHaveBeenCalled();
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("removes exact owned staged payload when output changes during pre-navigation cleanup", async () => {
    const firstOutput = generateAdventureLocal({
      genre: "Classic Fantasy",
      scale: "One-Shot (Single Session)",
      prepMode: "full",
    }) as GeneratorOutput;
    const secondOutput = generateAdventureLocal({
      genre: "Cyberpunk",
      scale: "One-Shot (Single Session)",
      prepMode: "full",
    }) as GeneratorOutput;

    let releaseCleanup!: () => void;
    const cleanupPromise = new Promise<void>((resolve) => {
      releaseCleanup = resolve;
    });
    const onStagePending = vi.fn(
      (_pkg: unknown, _slug: string, _ownerToken?: string) => ({
        ok: true as const,
      }),
    );
    const onClearOwnedPending = vi.fn();
    const onNavigate = vi.fn(async () => {});

    const view = render(AdventureModuleActions, {
      props: {
        output: firstOutput,
        slug: "adventure-generator",
        onStagePending,
        onClearOwnedPending,
        onUnregisterServiceWorkers: () => cleanupPromise,
        onNavigate,
      },
    });

    await fireEvent.click(screen.getByTestId("save-play-full-module"));
    await waitFor(() => {
      expect(onStagePending).toHaveBeenCalledTimes(1);
    });
    const stagedToken = onStagePending.mock.calls[0]![2];
    expect(typeof stagedToken).toBe("string");

    await view.rerender({
      output: secondOutput,
      slug: "adventure-generator",
      onStagePending,
      onClearOwnedPending,
      onUnregisterServiceWorkers: () => cleanupPromise,
      onNavigate,
    });
    releaseCleanup();
    await new Promise((r) => setTimeout(r, 0));

    expect(onClearOwnedPending).toHaveBeenCalledWith(stagedToken);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("clears owned staged payload when navigation throws", async () => {
    const fullOutput = generateAdventureLocal({
      genre: "Classic Fantasy",
      scale: "One-Shot (Single Session)",
      prepMode: "full",
    }) as GeneratorOutput;
    const onStagePending = vi.fn(
      (_pkg: unknown, _slug: string, _ownerToken?: string) => ({
        ok: true as const,
      }),
    );
    const onClearOwnedPending = vi.fn();
    const onNavigate = vi.fn(async () => {
      throw new Error("Navigation failed");
    });

    render(AdventureModuleActions, {
      props: {
        output: fullOutput,
        slug: "adventure-generator",
        onStagePending,
        onClearOwnedPending,
        onUnregisterServiceWorkers: async () => {},
        onNavigate,
      },
    });

    await fireEvent.click(screen.getByTestId("save-play-full-module"));

    expect(await screen.findByRole("alert")).toBeTruthy();
    const stagedToken = onStagePending.mock.calls[0]![2];
    expect(onClearOwnedPending).toHaveBeenCalledWith(stagedToken);
  });

  it("stages the compiled package and navigates into solo play on Play this adventure while keeping export/full module actions", async () => {
    const fullOutput = generateAdventureLocal({
      genre: "Classic Fantasy",
      scale: "One-Shot (Single Session)",
      prepMode: "full",
    }) as GeneratorOutput;
    const onStagePending = vi.fn((_pkg: unknown, _slug: string) => ({
      ok: true as const,
    }));
    const onUnregisterServiceWorkers = vi.fn(async () => {});
    const onNavigateSolo = vi.fn(async () => {});

    render(AdventureModuleActions, {
      props: {
        output: fullOutput,
        slug: "adventure-generator",
        onStagePending,
        onUnregisterServiceWorkers,
        onNavigateSolo,
      },
    });

    expect(screen.getByTestId("export-adventure-v1-json")).toBeTruthy();
    expect(screen.getByTestId("save-play-full-module")).toBeTruthy();

    await fireEvent.click(screen.getByTestId("play-adventure-solo"));

    await waitFor(
      () => {
        expect(onStagePending).toHaveBeenCalledTimes(1);
        expect(onNavigateSolo).toHaveBeenCalledTimes(1);
      },
      { timeout: 5000 },
    );
  });
});
