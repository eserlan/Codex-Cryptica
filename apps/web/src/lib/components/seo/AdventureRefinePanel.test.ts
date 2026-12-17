/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import { generateAdventureLocal } from "generator-engine/public-adventure";
import { expandAdventureHorizonTarget } from "generator-engine/adventure";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import AdventureRefinePanel from "./AdventureRefinePanel.svelte";

function makeHorizonOutput(): GeneratorOutput {
  return generateAdventureLocal({
    genre: "Classic Fantasy",
    scale: "Short Arc (2-3 Sessions)",
    prepMode: "horizon",
  }) as GeneratorOutput;
}

describe("AdventureRefinePanel", () => {
  it("expands a single Horizon node locally and preserves lockedTruth", async () => {
    const output = makeHorizonOutput();
    const targetNode = output.adventureScenario!.graph.nodes.find(
      (n) => n.detailState === "horizon",
    )!;
    const onReplace = vi.fn();

    const view = render(AdventureRefinePanel, {
      props: { output, useAI: false, onReplace },
    });

    await fireEvent.click(
      screen.getByRole("button", { name: `Expand ${targetNode.title}` }),
    );

    await waitFor(() => expect(onReplace).toHaveBeenCalledTimes(1));
    const next = onReplace.mock.calls[0][0] as GeneratorOutput;
    await view.rerender({ output: next, useAI: false, onReplace });
    expect(
      screen.getByText(/Locked truth and earlier acts are unchanged/i),
    ).toBeTruthy();
    expect(next.adventureScenario!.lockedTruth).toEqual(
      output.adventureScenario!.lockedTruth,
    );
    expect(
      next.adventureScenario!.graph.nodes.find((n) => n.id === targetNode.id)
        ?.detailState,
    ).toBe("detailed");
  });

  it("expands an entire act with partyChoices via Prep Next Act", async () => {
    const output = makeHorizonOutput();
    const onReplace = vi.fn();

    render(AdventureRefinePanel, {
      props: { output, useAI: false, onReplace },
    });

    const choicesBox = screen.getByLabelText(/What happened so far/i);
    await fireEvent.input(choicesBox, {
      target: { value: "The cipher burned at the customs wharf." },
    });

    await fireEvent.click(
      screen.getByRole("button", { name: /Prep Next Act \(Act 2\)/i }),
    );

    await waitFor(() => expect(onReplace).toHaveBeenCalledTimes(1));
    const next = onReplace.mock.calls[0][0] as GeneratorOutput;
    const remainingAct2 = next.adventureScenario!.graph.nodes.filter(
      (n) => n.act === 2 && n.detailState === "horizon",
    );
    expect(remainingAct2).toHaveLength(0);
    expect(next.adventureScenario!.playUpdates.at(-1)?.summary).toContain(
      "cipher burned",
    );
  });

  it("falls back locally without loading engine when offline", async () => {
    const output = makeHorizonOutput();
    const targetNode = output.adventureScenario!.graph.nodes.find(
      (n) => n.detailState === "horizon",
    )!;
    const loadEngine = vi.fn();
    const onReplace = vi.fn();
    const originalOnline = navigator.onLine;
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: false,
    });
    window.dispatchEvent(new Event("offline"));

    try {
      render(AdventureRefinePanel, {
        props: {
          output,
          useAI: true,
          onReplace,
          loadEngine: loadEngine as never,
        },
      });
      await fireEvent.click(
        screen.getByRole("button", { name: `Expand ${targetNode.title}` }),
      );
      await waitFor(() => expect(onReplace).toHaveBeenCalledOnce());
      expect(loadEngine).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(navigator, "onLine", {
        configurable: true,
        value: originalOnline,
      });
      window.dispatchEvent(new Event(originalOnline ? "online" : "offline"));
    }
  });

  it("shows All acts detailed and copies the GM sheet through ClipboardService once zero Horizon nodes remain", async () => {
    let doc = makeHorizonOutput().adventureScenario!;
    for (const act of [2, 3] as const) {
      const res = await expandAdventureHorizonTarget(doc, { kind: "act", act });
      doc = res.document;
    }
    const base = makeHorizonOutput();
    const fullyDetailed: GeneratorOutput = {
      ...base,
      adventureScenario: doc,
    };
    const copyContent = vi
      .fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);

    render(AdventureRefinePanel, {
      props: {
        output: fullyDetailed,
        useAI: false,
        onReplace: vi.fn(),
        clipboardService: { copyContent },
      },
    });

    expect(screen.getByTestId("horizon-all-detailed").textContent).toContain(
      "All acts detailed",
    );
    await fireEvent.click(
      screen.getByRole("button", { name: /Copy GM sheet/i }),
    );
    await waitFor(() => expect(copyContent).toHaveBeenCalledTimes(1));
    expect(copyContent.mock.calls[0][0].markdown).toContain(doc.title);
    expect(screen.getByText(/GM cheat sheet copied/i)).toBeTruthy();

    await fireEvent.click(
      screen.getByRole("button", { name: /Copy GM sheet/i }),
    );
    await waitFor(() => expect(copyContent).toHaveBeenCalledTimes(2));
    expect(screen.getByText(/Couldn't copy/i)).toBeTruthy();
  });

  it("shows pre-request AI disclosure when AI is enabled and allows local expansion without loading engine", async () => {
    const output = makeHorizonOutput();
    const targetNode = output.adventureScenario!.graph.nodes.find(
      (n) => n.detailState === "horizon",
    )!;
    const loadEngine = vi.fn();
    const onReplace = vi.fn();

    render(AdventureRefinePanel, {
      props: {
        output,
        useAI: true,
        onReplace,
        loadEngine: loadEngine as never,
      },
    });

    expect(
      screen
        .getByTestId("horizon-ai-disclosure")
        .textContent?.replace(/\s+/g, " "),
    ).toMatch(/campaign canon.*party choices/i);

    await fireEvent.click(
      screen.getByRole("button", {
        name: `Expand ${targetNode.title} locally`,
      }),
    );
    await waitFor(() => expect(onReplace).toHaveBeenCalledTimes(1));
    expect(loadEngine).not.toHaveBeenCalled();

    await fireEvent.click(
      screen.getByRole("button", { name: /Prep Act 2 Locally/i }),
    );
    await waitFor(() => expect(onReplace).toHaveBeenCalledTimes(2));
    expect(loadEngine).not.toHaveBeenCalled();
  });

  it("drops late AI expansion results when output changes or during loadEngine, and aborts on unmount", async () => {
    const first = makeHorizonOutput();
    const second = makeHorizonOutput();
    const targetNode = first.adventureScenario!.graph.nodes.find(
      (n) => n.detailState === "horizon",
    )!;
    let finishExpand: (val: unknown) => void = () => {};
    let capturedSignal: AbortSignal | undefined;
    const expandAdventureHorizon = vi.fn(
      (_doc: unknown, _target: unknown, opts: { signal?: AbortSignal }) => {
        capturedSignal = opts.signal;
        return new Promise((resolve) => {
          finishExpand = resolve;
        });
      },
    );
    const loadEngine = vi.fn().mockResolvedValue({ expandAdventureHorizon });
    const onReplace = vi.fn();

    const { rerender, unmount } = render(AdventureRefinePanel, {
      props: {
        output: first,
        useAI: true,
        onReplace,
        loadEngine: loadEngine as never,
      },
    });

    const expandBtn = screen.getByRole("button", {
      name: `Expand ${targetNode.title}`,
    }) as HTMLButtonElement;
    await fireEvent.click(expandBtn);
    await waitFor(() =>
      expect(expandAdventureHorizon).toHaveBeenCalledTimes(1),
    );
    expect(capturedSignal?.aborted).toBe(false);
    expect(
      (
        screen.getByRole("button", {
          name: /Prep Next Act/i,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);

    // Replace output while AI call is still pending -> aborts in-flight and ignores late response
    await rerender({
      output: second,
      useAI: true,
      onReplace,
      loadEngine: loadEngine as never,
    });
    expect(capturedSignal?.aborted).toBe(true);
    finishExpand({
      document: structuredClone(first.adventureScenario),
      output: first,
      expandedNodeIds: [targetNode.id],
      warnings: [],
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(onReplace).not.toHaveBeenCalled();

    // Now test output change during loadEngine + unmount abort
    let finishLoad: (e: unknown) => void = () => {};
    const slowLoad = vi.fn(
      () => new Promise((resolve) => (finishLoad = resolve)),
    );
    const third = makeHorizonOutput();
    await rerender({
      output: second,
      useAI: true,
      onReplace,
      loadEngine: slowLoad as never,
    });
    const nextTarget = second.adventureScenario!.graph.nodes.find(
      (n) => n.detailState === "horizon",
    )!;
    await fireEvent.click(
      screen.getByRole("button", { name: `Expand ${nextTarget.title}` }),
    );
    await waitFor(() => expect(slowLoad).toHaveBeenCalledOnce());
    await rerender({
      output: third,
      useAI: true,
      onReplace,
      loadEngine: slowLoad as never,
    });
    finishLoad({ expandAdventureHorizon });
    await new Promise((r) => setTimeout(r, 10));
    expect(expandAdventureHorizon).toHaveBeenCalledTimes(1);

    unmount();
  });

  it("keeps Horizon climax expandable after all graph nodes expand and moves keyboard focus deterministically", async () => {
    let currentOutput = makeHorizonOutput();
    const horizonNodes = currentOutput.adventureScenario!.graph.nodes.filter(
      (n) => n.detailState === "horizon" && n.kind !== "outcome",
    );
    const pendingClimax = currentOutput.adventureScenario!.climaxSetPieces.find(
      (c) => c.detailState === "horizon",
    )!;
    expect(horizonNodes.length).toBeGreaterThanOrEqual(2);
    expect(pendingClimax).toBeTruthy();

    let view: ReturnType<typeof render> | null = null;
    const onReplace = vi.fn((next: GeneratorOutput) => {
      currentOutput = next;
      void view?.rerender({ output: currentOutput, useAI: false, onReplace });
    });

    view = render(AdventureRefinePanel, {
      props: { output: currentOutput, useAI: false, onReplace },
    });

    // Click first Horizon row -> focus must move deterministically to the next remaining expand button
    const secondItemBefore = currentOutput
      .adventureScenario!.graph.nodes.filter(
        (n) => n.detailState === "horizon" && n.kind !== "outcome",
      )
      .sort((a, b) => a.act - b.act)[1]!;
    await fireEvent.click(
      screen.getByRole("button", { name: `Expand ${horizonNodes[0]!.title}` }),
    );
    await waitFor(() => expect(onReplace).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(
        (document.activeElement as HTMLElement | null)?.getAttribute(
          "data-horizon-item-id",
        ),
      ).toBe(secondItemBefore.id),
    );

    // Finish expanding all remaining graph nodes -> climax must still remain expandable
    while (
      currentOutput.adventureScenario!.graph.nodes.some(
        (n) => n.detailState === "horizon" && n.kind !== "outcome",
      )
    ) {
      const nextNode = currentOutput.adventureScenario!.graph.nodes.find(
        (n) => n.detailState === "horizon" && n.kind !== "outcome",
      )!;
      const callsBefore = onReplace.mock.calls.length;
      await fireEvent.click(
        screen.getByRole("button", { name: `Expand ${nextNode.title}` }),
      );
      await waitFor(() =>
        expect(onReplace).toHaveBeenCalledTimes(callsBefore + 1),
      );
    }

    expect(screen.queryByTestId("horizon-all-detailed")).toBeNull();
    expect(
      screen.getByRole("button", { name: `Expand ${pendingClimax.title}` }),
    ).toBeTruthy();
    expect(
      screen.getByTestId("horizon-prep-act-primary").textContent,
    ).toContain(`Act ${pendingClimax.act}`);

    // Expand every remaining Horizon climax until All acts detailed appears & captures focus
    while (
      currentOutput.adventureScenario!.climaxSetPieces.some(
        (c) => c.detailState === "horizon",
      )
    ) {
      const nextClimax = currentOutput.adventureScenario!.climaxSetPieces.find(
        (c) => c.detailState === "horizon",
      )!;
      const callsBeforeClimax = onReplace.mock.calls.length;
      await fireEvent.click(
        screen.getByRole("button", { name: `Expand ${nextClimax.title}` }),
      );
      await waitFor(() =>
        expect(onReplace).toHaveBeenCalledTimes(callsBeforeClimax + 1),
      );
    }
    await waitFor(() =>
      expect(
        (document.activeElement as HTMLElement | null)?.getAttribute(
          "data-testid",
        ),
      ).toBe("horizon-all-detailed"),
    );
    expect(
      currentOutput.adventureScenario!.climaxSetPieces.every(
        (c) => c.detailState === "detailed",
      ),
    ).toBe(true);
  });

  it("moves focus to the next act button or next local expand button when using Act or Expand Locally", async () => {
    let currentOutput = makeHorizonOutput();
    let view: ReturnType<typeof render> | null = null;
    const onReplace = vi.fn((next: GeneratorOutput) => {
      currentOutput = next;
      void view?.rerender({ output: currentOutput, useAI: true, onReplace });
    });

    view = render(AdventureRefinePanel, {
      props: { output: currentOutput, useAI: true, onReplace },
    });

    const firstRow = currentOutput.adventureScenario!.graph.nodes.find(
      (n) => n.detailState === "horizon" && n.kind !== "outcome",
    )!;
    const secondRow = currentOutput
      .adventureScenario!.graph.nodes.filter(
        (n) => n.detailState === "horizon" && n.kind !== "outcome",
      )
      .sort((a, b) => a.act - b.act)[1]!;

    await fireEvent.click(
      screen.getByRole("button", { name: `Expand ${firstRow.title} locally` }),
    );
    await waitFor(() => expect(onReplace).toHaveBeenCalledTimes(1));
    await waitFor(() => {
      const focused = document.activeElement as HTMLElement | null;
      expect(focused?.getAttribute("data-horizon-item-id")).toBe(secondRow.id);
      expect(focused?.getAttribute("data-horizon-mode")).toBe("local");
    });

    await fireEvent.click(
      screen.getByRole("button", { name: /Prep Act 2 Locally/i }),
    );
    await waitFor(() => expect(onReplace).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(
        (document.activeElement as HTMLElement | null)?.getAttribute(
          "data-testid",
        ),
      ).toBe("horizon-prep-act-local"),
    );
  });
});
