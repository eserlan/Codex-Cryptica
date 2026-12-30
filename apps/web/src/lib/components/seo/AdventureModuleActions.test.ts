/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import { generateAdventureLocal } from "generator-engine";
import { expandAdventureHorizonTarget } from "generator-engine/adventure";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import AdventureModuleActions from "./AdventureModuleActions.svelte";
import AdventureModuleActionsHost from "./test-fixtures/AdventureModuleActionsHost.svelte";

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

  it("expands all remaining acts sequentially locally via Expand all acts first", async () => {
    let currentOutput = generateAdventureLocal({
      genre: "Classic Fantasy",
      scale: "Short Arc (2-3 Sessions)",
      prepMode: "horizon",
    }) as GeneratorOutput;
    const replacements: GeneratorOutput[] = [];
    const viewRef: { current?: ReturnType<typeof render> } = {};
    const onReplace = vi.fn((next: GeneratorOutput) => {
      currentOutput = next;
      replacements.push(next);
      void viewRef.current?.rerender({
        output: currentOutput,
        slug: "adventure-generator",
        useAI: false,
        onReplace,
      });
    });

    viewRef.current = render(AdventureModuleActions, {
      props: {
        output: currentOutput,
        slug: "adventure-generator",
        useAI: false,
        onReplace,
      },
    });

    const expandBtn = screen.getByTestId("expand-all-acts-first");
    await fireEvent.click(expandBtn);

    await waitFor(
      () => {
        expect(screen.queryByTestId("expand-all-acts-first")).toBeNull();
      },
      { timeout: 8000 },
    );
    expect(replacements.length).toBeGreaterThanOrEqual(2);
    expect(
      currentOutput.adventureScenario?.graph.nodes.some(
        (n) => n.detailState === "horizon" && n.kind !== "outcome",
      ),
    ).toBe(false);
    expect(await screen.findByRole("status")).toBeTruthy();
  });

  it.each([false, true])(
    "expands every act when the parent keeps the output in deep $state (useAI: %s)",
    async (useAI) => {
      const onSeen = vi.fn();
      const loadEngine = (async () => ({
        expandAdventureHorizon: async (doc: any, target: any) =>
          expandAdventureHorizonTarget(doc, target, { useAI: false }),
      })) as any;
      render(AdventureModuleActionsHost, {
        props: {
          initial: generateAdventureLocal({
            genre: "Classic Fantasy",
            scale: "Short Arc (2-3 Sessions)",
            prepMode: "horizon",
          }) as GeneratorOutput,
          useAI,
          loadEngine,
          onSeen,
        },
      });

      await fireEvent.click(screen.getByTestId("expand-all-acts-first"));

      await waitFor(
        () =>
          expect(screen.getByRole("status").textContent).toContain(
            "All acts expanded",
          ),
        { timeout: 8000 },
      );
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.queryByTestId("expand-all-acts-first")).toBeNull();
      expect(onSeen.mock.calls.length).toBeGreaterThanOrEqual(2);
    },
  );

  it("preserves partial act expansion progress when a later act fails", async () => {
    let currentOutput = generateAdventureLocal({
      genre: "Classic Fantasy",
      scale: "Short Arc (2-3 Sessions)",
      prepMode: "horizon",
    }) as GeneratorOutput;
    const replacements: GeneratorOutput[] = [];
    const viewRef: { current?: ReturnType<typeof render> } = {};
    const onReplace = vi.fn((next: GeneratorOutput) => {
      currentOutput = next;
      replacements.push(next);
      void viewRef.current?.rerender({
        output: currentOutput,
        slug: "adventure-generator",
        useAI: true,
        onReplace,
        loadEngine,
      });
    });

    let calls = 0;
    const loadEngine = vi.fn(async () => ({
      expandAdventureHorizon: vi.fn(async (doc: any, target: any) => {
        calls += 1;
        if (calls >= 2) {
          throw new Error("Simulated Act 3 failure");
        }
        return expandAdventureHorizonTarget(doc, target, { useAI: false });
      }),
    })) as any;

    viewRef.current = render(AdventureModuleActions, {
      props: {
        output: currentOutput,
        slug: "adventure-generator",
        useAI: true,
        onReplace,
        loadEngine,
      },
    });

    await fireEvent.click(screen.getByTestId("expand-all-acts-first"));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Completed acts were kept");
    expect(replacements).toHaveLength(1);
    expect(screen.getByTestId("expand-all-acts-first")).toBeTruthy();
  });

  it("aborts and drops stale expansion results when output changes or component unmounts", async () => {
    const firstOutput = generateAdventureLocal({
      genre: "Classic Fantasy",
      scale: "Short Arc (2-3 Sessions)",
      prepMode: "horizon",
    }) as GeneratorOutput;
    const secondOutput = generateAdventureLocal({
      genre: "Cyberpunk",
      scale: "One-Shot (Single Session)",
      prepMode: "full",
    }) as GeneratorOutput;

    let capturedSignal: AbortSignal | undefined;
    let resolvePending!: (value: any) => void;
    const pendingExpand = new Promise((resolve) => {
      resolvePending = resolve;
    });
    const onReplace = vi.fn();
    const loadEngine = vi.fn(async () => ({
      expandAdventureHorizon: vi.fn(
        async (_doc: any, _target: any, opts: any) => {
          capturedSignal = opts?.signal;
          return pendingExpand;
        },
      ),
    })) as any;

    const view = render(AdventureModuleActions, {
      props: {
        output: firstOutput,
        slug: "adventure-generator",
        useAI: true,
        onReplace,
        loadEngine,
      },
    });

    await fireEvent.click(screen.getByTestId("expand-all-acts-first"));
    await waitFor(() => expect(capturedSignal).toBeDefined());
    expect(capturedSignal?.aborted).toBe(false);

    await view.rerender({
      output: secondOutput,
      slug: "adventure-generator",
      useAI: true,
      onReplace,
      loadEngine,
    });
    expect(capturedSignal?.aborted).toBe(true);

    resolvePending({
      document: firstOutput.adventureScenario,
      output: firstOutput,
      expandedNodeIds: [],
      warnings: [],
      aiFallback: false,
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(onReplace).not.toHaveBeenCalled();

    // Also verify unmount aborts active expansion
    let unmountSignal: AbortSignal | undefined;
    const view2 = render(AdventureModuleActions, {
      props: {
        output: firstOutput,
        slug: "adventure-generator",
        useAI: true,
        onReplace,
        loadEngine: (async () => ({
          expandAdventureHorizon: vi.fn((_d: any, _t: any, opts: any) => {
            unmountSignal = opts?.signal;
            return new Promise(() => {});
          }),
        })) as any,
      },
    });
    await fireEvent.click(screen.getByTestId("expand-all-acts-first"));
    await waitFor(() => expect(unmountSignal).toBeDefined());
    view2.unmount();
    expect(unmountSignal?.aborted).toBe(true);
  });
});
