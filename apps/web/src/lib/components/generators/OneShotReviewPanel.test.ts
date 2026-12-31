/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import { generateOneShotLocal } from "generator-engine/public-one-shot";
import type { OneShotAdventure } from "generator-engine/one-shot-types";
import OneShotReviewPanel from "./OneShotReviewPanel.svelte";

function makeAdventure(): OneShotAdventure {
  return generateOneShotLocal({ durationHours: 3 }).oneShot!;
}

describe("OneShotReviewPanel", () => {
  it("renders editable fields, separates GM-only central truth, and propagates edits", async () => {
    const adventure = makeAdventure();
    const onUpdateAdventure = vi.fn();

    render(OneShotReviewPanel, {
      props: {
        adventure,
        onUpdateAdventure,
      },
    });

    const gmTruthSection = screen.getByTestId("one-shot-gm-truth");
    expect(gmTruthSection.textContent).toContain("GM-only");
    expect(
      (screen.getByLabelText("Central truth") as HTMLTextAreaElement).value,
    ).toBe(adventure.briefing.secret);

    await fireEvent.input(screen.getByLabelText("Title"), {
      target: { value: "Edited One-Shot Title" },
    });
    expect(onUpdateAdventure).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Edited One-Shot Title" }),
    );

    await fireEvent.input(screen.getByLabelText("Central truth"), {
      target: { value: "Edited GM-only secret" },
    });
    expect(onUpdateAdventure).toHaveBeenLastCalledWith(
      expect.objectContaining({
        briefing: expect.objectContaining({
          secret: "Edited GM-only secret",
        }),
      }),
    );
  });

  it("shows live validateOneShot minute-budget warning when scene minutes drift", async () => {
    const adventure = makeAdventure();
    let current = adventure;
    const { rerender } = render(OneShotReviewPanel, {
      props: {
        adventure: current,
        onUpdateAdventure: (next: OneShotAdventure) => {
          current = next;
        },
      },
    });

    expect(screen.queryByTestId("one-shot-validation-warnings")).toBeNull();

    const firstMinutesInput = screen.getAllByLabelText(
      "Minutes",
    )[0] as HTMLInputElement;
    await fireEvent.input(firstMinutesInput, { target: { value: "120" } });
    await rerender({
      adventure: current,
      onUpdateAdventure: (next: OneShotAdventure) => {
        current = next;
      },
    });

    const warnings = screen.getByTestId("one-shot-validation-warnings");
    expect(warnings.textContent).toContain("Scene times");
  });

  it("renders truthful AI fallback and partial/review-skipped notices and allows dismissing", async () => {
    const adventure = makeAdventure();
    render(OneShotReviewPanel, {
      props: {
        adventure,
        meta: {
          aiPartialFallback: ["scenes"],
          aiReviewSkipped: true,
        },
        onUpdateAdventure: vi.fn(),
      },
    });

    const notice = screen.getByTestId("ai-fallback-notice");
    expect(notice.textContent).toContain(
      "Some parts were written from templates",
    );
    expect(notice.textContent).toContain(
      "Generated, but the AI review didn't finish",
    );

    await fireEvent.click(screen.getByLabelText("Dismiss notice"));
    expect(screen.queryByTestId("ai-fallback-notice")).toBeNull();
  });

  it("copies GM sheet and handles clipboard failure cleanly", async () => {
    const adventure = makeAdventure();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(OneShotReviewPanel, {
      props: { adventure, onUpdateAdventure: vi.fn() },
    });

    await fireEvent.click(
      screen.getByRole("button", { name: /copy gm sheet/i }),
    );
    await waitFor(() =>
      expect(screen.getByText(/GM cheat sheet copied\./i)).toBeTruthy(),
    );
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining(adventure.briefing.secret),
    );

    writeText.mockRejectedValueOnce(new Error("denied"));
    await fireEvent.click(
      screen.getByRole("button", { name: /copy gm sheet/i }),
    );
    await waitFor(() =>
      expect(screen.getByText(/Couldn't copy/i)).toBeTruthy(),
    );
  });

  it("refines a scene via refineService with requestVaultId, guards stale/aborted runs, and aborts on unmount", async () => {
    const adventure = makeAdventure();
    const scene = adventure.scenes[1];
    const updated = {
      ...adventure,
      scenes: adventure.scenes.map((s, idx) =>
        idx === 1 ? { ...s, situation: "Revised scene situation." } : s,
      ),
    };
    const refinePart = vi.fn(async () => ({
      adventure: updated,
      warnings: [],
      aiFallback: false,
    }));
    const onUpdateAdventure = vi.fn();

    render(OneShotReviewPanel, {
      props: {
        adventure,
        useAI: true,
        requestVaultId: "vault-42",
        refineService: { refinePart },
        onUpdateAdventure,
      },
    });

    await fireEvent.click(
      screen.getByRole("button", { name: `Revise scene ${scene.title}` }),
    );
    const reviseInput = screen.getByLabelText(
      `How to revise scene ${scene.title}`,
    );
    await fireEvent.input(reviseInput, {
      target: { value: "raise the tension" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    await waitFor(() =>
      expect(onUpdateAdventure).toHaveBeenCalledWith(updated),
    );
    expect(refinePart).toHaveBeenCalledWith(
      expect.objectContaining({ title: adventure.title }),
      { kind: "scene", id: scene.id },
      expect.objectContaining({
        useAI: true,
        instruction: "raise the tension",
        requestVaultId: "vault-42",
        signal: expect.any(AbortSignal),
      }),
    );

    // Unmount aborts an in-flight request
    let capturedSignal: AbortSignal | undefined;
    const pendingRefine = vi.fn(
      (
        _adv: OneShotAdventure,
        _target: unknown,
        opts: { signal?: AbortSignal },
      ) => {
        capturedSignal = opts.signal;
        return new Promise<never>(() => {});
      },
    );
    const { unmount } = render(OneShotReviewPanel, {
      props: {
        adventure,
        useAI: true,
        requestVaultId: "vault-42",
        refineService: { refinePart: pendingRefine },
        onUpdateAdventure: vi.fn(),
      },
    });

    await fireEvent.click(
      screen.getAllByRole("button", {
        name: `Regenerate scene ${scene.title}`,
      })[1],
    );
    await waitFor(() => expect(capturedSignal).toBeInstanceOf(AbortSignal));
    expect(capturedSignal?.aborted).toBe(false);
    unmount();
    expect(capturedSignal?.aborted).toBe(true);
  });

  it("hides central truth, scenes, NPCs, and refine controls behind spoilerShield until revealed", async () => {
    const adventure = makeAdventure();
    const spoilerRevealed = false;
    render(OneShotReviewPanel, {
      props: {
        adventure,
        spoilerShield: true,
        spoilerRevealed,
        onUpdateAdventure: vi.fn(),
      },
    });

    expect(screen.getByTestId("spoiler-shield")).toBeTruthy();
    expect(screen.getByText(adventure.briefing.premise)).toBeTruthy();
    expect(screen.queryByTestId("one-shot-gm-truth")).toBeNull();
    expect(screen.queryByTestId("one-shot-refine-panel")).toBeNull();

    await fireEvent.click(screen.getByTestId("spoiler-reveal"));
    expect(screen.queryByTestId("spoiler-shield")).toBeNull();
    expect(screen.getByTestId("one-shot-gm-truth")).toBeTruthy();
    expect(screen.getByTestId("one-shot-refine-panel")).toBeTruthy();
  });

  it("aborts in-flight refinement when saving starts and ignores late resolution (Finding 1)", async () => {
    const adventure = makeAdventure();
    const scene = adventure.scenes[1];
    let resolveDeferred!: (value: {
      adventure: OneShotAdventure;
      warnings: string[];
      aiFallback: boolean;
    }) => void;
    let capturedSignal: AbortSignal | undefined;
    const refinePart = vi.fn(
      (
        _adv: OneShotAdventure,
        _target: unknown,
        opts: { signal?: AbortSignal },
      ) => {
        capturedSignal = opts.signal;
        return new Promise<{
          adventure: OneShotAdventure;
          warnings: string[];
          aiFallback: boolean;
        }>((resolve) => {
          resolveDeferred = resolve;
        });
      },
    );
    const onUpdateAdventure = vi.fn();

    const { rerender } = render(OneShotReviewPanel, {
      props: {
        adventure,
        saving: false,
        refineService: { refinePart },
        onUpdateAdventure,
      },
    });

    await fireEvent.click(
      screen.getByRole("button", { name: `Regenerate scene ${scene.title}` }),
    );
    await waitFor(() => expect(capturedSignal).toBeInstanceOf(AbortSignal));
    expect(capturedSignal?.aborted).toBe(false);

    await rerender({
      adventure,
      saving: true,
      refineService: { refinePart },
      onUpdateAdventure,
    });
    expect(capturedSignal?.aborted).toBe(true);

    resolveDeferred({
      adventure: {
        ...adventure,
        title: "Stale Late Refine Overwrite",
      },
      warnings: [],
      aiFallback: false,
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(onUpdateAdventure).not.toHaveBeenCalled();
  });

  it("clears busyId and preserves user edit when edited while refinement is pending (Finding 4)", async () => {
    const adventure = makeAdventure();
    const scene = adventure.scenes[1];
    let resolveDeferred!: (value: {
      adventure: OneShotAdventure;
      warnings: string[];
      aiFallback: boolean;
    }) => void;
    const refinePart = vi.fn(
      () =>
        new Promise<{
          adventure: OneShotAdventure;
          warnings: string[];
          aiFallback: boolean;
        }>((resolve) => {
          resolveDeferred = resolve;
        }),
    );

    let current = adventure;
    const onUpdateAdventure = vi.fn((next: OneShotAdventure) => {
      current = next;
    });

    const { rerender } = render(OneShotReviewPanel, {
      props: {
        adventure: current,
        refineService: { refinePart },
        onUpdateAdventure,
      },
    });

    const regenBtn = screen.getByRole("button", {
      name: `Regenerate scene ${scene.title}`,
    }) as HTMLButtonElement;
    await fireEvent.click(regenBtn);
    await waitFor(() => expect(regenBtn.disabled).toBe(true));

    await fireEvent.input(screen.getByLabelText("Title"), {
      target: { value: "User Edited While Pending" },
    });
    await rerender({
      adventure: current,
      refineService: { refinePart },
      onUpdateAdventure,
    });
    expect(current.title).toBe("User Edited While Pending");

    resolveDeferred({
      adventure: {
        ...adventure,
        title: "Stale Refined Title",
      },
      warnings: [],
      aiFallback: false,
    });

    await waitFor(() => expect(regenBtn.disabled).toBe(false));
    expect(current.title).toBe("User Edited While Pending");
    expect(onUpdateAdventure).toHaveBeenCalledTimes(1);
  });

  it("hides Revise controls and makes 0 gateway calls when discoveryPolicyStore.aiDisabled is true (Finding 5)", async () => {
    const { discoveryPolicyStore } =
      await import("#lib/stores/ui/discovery-policy.svelte.js");
    const { OneShotRefineService } =
      await import("#lib/services/generators/one-shot-refine.js");

    const adventure = makeAdventure();
    const scene = adventure.scenes[1];
    const complete = vi.fn();
    const service = new OneShotRefineService({
      gateway: { complete },
      getAIPolicy: () => ({
        isEnabled: !discoveryPolicyStore.aiDisabled,
        isAvailable: true,
      }),
      getActiveVaultId: () => "vault-1",
    });
    const onUpdateAdventure = vi.fn();

    discoveryPolicyStore.aiDisabled = true;
    try {
      render(OneShotReviewPanel, {
        props: {
          adventure,
          useAI: true,
          requestVaultId: "vault-1",
          refineService: service,
          onUpdateAdventure,
        },
      });

      expect(screen.queryByRole("button", { name: /^Revise /i })).toBeNull();

      await fireEvent.click(
        screen.getByRole("button", { name: `Regenerate scene ${scene.title}` }),
      );
      await waitFor(() => expect(onUpdateAdventure).toHaveBeenCalledOnce());
      expect(complete).not.toHaveBeenCalled();
    } finally {
      discoveryPolicyStore.aiDisabled = false;
    }
  });
});
