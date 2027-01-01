/** @vitest-environment jsdom */
import { tick } from "svelte";
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import { generateOneShotLocal } from "generator-engine/public-one-shot";
import type { OneShotAdventure } from "generator-engine/one-shot-types";
import type { ExistingEntitySummary } from "@codex/adventure-engine/materialiser";
import { buildOneShotMaterialisePlan } from "#lib/services/generators/one-shot-materialise-save.js";
import type { OneShotMaterialisePlanResult } from "#lib/services/generators/one-shot-materialise-types.js";
import OneShotDraftReview from "./OneShotDraftReview.svelte";

async function settleAsyncPlan() {
  await vi.advanceTimersByTimeAsync(10);
  await tick();
}

describe("OneShotDraftReview", () => {
  it("debounces async planning when existingSummaries > 200 and discards stale responses via request token", async () => {
    await import("@codex/adventure-engine/materialiser");
    vi.useFakeTimers();
    try {
      const adventure = generateOneShotLocal({ durationHours: 3 }).oneShot!;
      const summaries: ExistingEntitySummary[] = Array.from(
        { length: 205 },
        (_, i) => ({ id: `e-${i}`, title: `Vault Entry ${i}`, type: "note" }),
      );

      const pendingResolvers: Array<{
        title: string;
        resolve: (res: OneShotMaterialisePlanResult) => void;
      }> = [];
      let callIdx = 0;
      const planSpy = vi.fn(
        (
          adv: OneShotAdventure,
          opts: Parameters<typeof buildOneShotMaterialisePlan>[1],
        ) => {
          callIdx += 1;
          if (callIdx === 1) {
            return buildOneShotMaterialisePlan(adv, opts);
          }
          return new Promise<OneShotMaterialisePlanResult>((resolve) => {
            pendingResolvers.push({ title: adv.title, resolve });
          });
        },
      );

      let current = adventure;
      const { rerender } = render(OneShotDraftReview, {
        props: {
          adventure: current,
          saving: false,
          packageId: "one-shot-debounce-pkg",
          existingSummaries: summaries,
          planBuilder: planSpy as unknown as typeof buildOneShotMaterialisePlan,
          onUpdateAdventure: (next: OneShotAdventure) => {
            current = next;
          },
          onSave: vi.fn(),
          onCancel: vi.fn(),
        },
      });

      await settleAsyncPlan();
      expect(planSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("one-shot-preview-summary")).toBeTruthy();

      // Edit title -> debounced 200ms
      await fireEvent.input(screen.getByLabelText("Title"), {
        target: { value: "First Stale Edit" },
      });
      await rerender({
        adventure: current,
        saving: false,
        packageId: "one-shot-debounce-pkg",
        existingSummaries: summaries,
        planBuilder: planSpy as unknown as typeof buildOneShotMaterialisePlan,
        onUpdateAdventure: (next: OneShotAdventure) => {
          current = next;
        },
        onSave: vi.fn(),
        onCancel: vi.fn(),
      });
      expect(planSpy).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(200);
      expect(planSpy).toHaveBeenCalledTimes(2);

      // Newer edit supersedes the still-pending request 2
      const pendingAtEdit = pendingResolvers[0]!;
      await fireEvent.input(screen.getByLabelText("Title"), {
        target: { value: "Final Fresh Title" },
      });
      await rerender({
        adventure: current,
        saving: false,
        packageId: "one-shot-debounce-pkg",
        existingSummaries: summaries,
        planBuilder: planSpy as unknown as typeof buildOneShotMaterialisePlan,
        onUpdateAdventure: (next: OneShotAdventure) => {
          current = next;
        },
        onSave: vi.fn(),
        onCancel: vi.fn(),
      });
      // An answer that lands before the debounce fires is already out of date.
      pendingAtEdit.resolve(
        await buildOneShotMaterialisePlan(
          { ...adventure, title: "First Stale Edit" },
          { existingEntities: summaries, choices: {} },
        ),
      );
      await settleAsyncPlan();
      expect(screen.queryByText(/adventure:first-stale-edit/)).toBeNull();
      await vi.advanceTimersByTimeAsync(200);
      expect(planSpy).toHaveBeenCalledTimes(3);
      expect(pendingResolvers).toHaveLength(2);

      const latestReal = await buildOneShotMaterialisePlan(current, {
        existingEntities: summaries,
        choices: { packageId: "one-shot-debounce-pkg" },
      });
      const staleReal = await buildOneShotMaterialisePlan(
        { ...adventure, title: "First Stale Edit" },
        {
          existingEntities: summaries,
          choices: { packageId: "one-shot-debounce-pkg" },
        },
      );

      // Resolve newest first, then resolve stale older request second
      pendingResolvers[1]!.resolve(latestReal);
      await settleAsyncPlan();
      expect(
        screen.getByTestId("one-shot-adventure-label").textContent,
      ).toContain("adventure:final-fresh-title");

      pendingResolvers[0]!.resolve(staleReal);
      await settleAsyncPlan();
      // Stale response MUST NOT overwrite latest preview label
      expect(
        screen.getByTestId("one-shot-adventure-label").textContent,
      ).toContain("adventure:final-fresh-title");
    } finally {
      vi.useRealTimers();
    }
  });

  it("updates preview counts live when confirmedReuse and parentId change, and prunes stale confirmedReuse targets", async () => {
    const adventure = generateOneShotLocal({ durationHours: 3 }).oneShot!;
    const npc0 = adventure.npcs[0]!;
    const existingSummaries: ExistingEntitySummary[] = [
      { id: "npc-existing", title: npc0.name, type: "character" },
      { id: "arc-1", title: "Campaign Arc", type: "note" },
    ];
    const onSave = vi.fn();

    const { rerender } = render(OneShotDraftReview, {
      props: {
        adventure,
        saving: false,
        packageId: "one-shot-live-pkg",
        existingSummaries,
        onUpdateAdventure: vi.fn(),
        onSave,
        onCancel: vi.fn(),
      },
    });

    await waitFor(() =>
      expect(screen.getByTestId("one-shot-preview-summary")).toBeTruthy(),
    );
    const baseSummary = screen.getByTestId(
      "one-shot-preview-summary",
    ).textContent!;
    expect(baseSummary).toMatch(/Reused\s+0/);

    // Confirm reuse -> live recount bumps Reused from 0 to 1
    await fireEvent.change(
      screen.getByLabelText(`Match action for ${npc0.name}`),
      { target: { value: "npc-existing" } },
    );
    await waitFor(() =>
      expect(
        screen.getByTestId("one-shot-preview-summary").textContent,
      ).toMatch(/Reused\s+1/),
    );

    // Select parent -> emitted on Save
    await fireEvent.change(screen.getByTestId("one-shot-parent-select"), {
      target: { value: "arc-1" },
    });

    // Remove npc-existing from vault summaries -> stale confirmedReuse is pruned cleanly
    await rerender({
      adventure,
      saving: false,
      packageId: "one-shot-live-pkg",
      existingSummaries: [{ id: "arc-1", title: "Campaign Arc", type: "note" }],
      onUpdateAdventure: vi.fn(),
      onSave,
      onCancel: vi.fn(),
    });

    await waitFor(() =>
      expect(
        screen.getByTestId("one-shot-preview-summary").textContent,
      ).toMatch(/Reused\s+0/),
    );

    await fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    expect(onSave.mock.calls[0]![0]).toMatchObject({
      parentId: "arc-1",
      packageId: "one-shot-live-pkg",
      confirmedReuse: {},
    });
  });

  it("drops a reuse choice when the character it was confirmed for is renamed", async () => {
    const adventure = generateOneShotLocal({ durationHours: 3 }).oneShot!;
    const npc0 = adventure.npcs[0]!;
    const onSave = vi.fn();
    const props = {
      saving: false,
      packageId: "one-shot-rename-pkg",
      existingSummaries: [
        { id: "npc-existing", title: npc0.name, type: "character" },
      ] as ExistingEntitySummary[],
      onUpdateAdventure: vi.fn(),
      onSave,
      onCancel: vi.fn(),
    };
    const { rerender } = render(OneShotDraftReview, {
      props: { ...props, adventure },
    });
    await fireEvent.change(
      await screen.findByLabelText(`Match action for ${npc0.name}`),
      { target: { value: "npc-existing" } },
    );
    const reused = (n: number) =>
      waitFor(() =>
        expect(
          screen.getByTestId("one-shot-preview-summary").textContent,
        ).toMatch(new RegExp(`Reused\\s+${n}`)),
      );
    await reused(1);

    // An unrelated edit keeps the choice.
    await rerender({ ...props, adventure: { ...adventure, hook: "New hook" } });
    await reused(1);

    await rerender({
      ...props,
      adventure: {
        ...adventure,
        npcs: adventure.npcs.map((n, i) =>
          i === 0 ? { ...n, name: "Someone Else Entirely" } : n,
        ),
      },
    });
    await reused(0);
    await fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    expect(onSave.mock.calls[0]![0].confirmedReuse).toEqual({});
  });

  it("does not plan while saving and plans once more when saving ends", async () => {
    const adventure = generateOneShotLocal({ durationHours: 3 }).oneShot!;
    const planBuilder = vi.fn(buildOneShotMaterialisePlan);
    const props = {
      adventure,
      packageId: "one-shot-saving-pkg",
      planBuilder,
      onUpdateAdventure: vi.fn(),
      onSave: vi.fn(),
      onCancel: vi.fn(),
    };
    const summaries = (n: number): ExistingEntitySummary[] =>
      Array.from({ length: n }, (_, i) => ({
        id: `e-${i}`,
        title: `Entry ${i}`,
        type: "note",
      }));
    const { rerender } = render(OneShotDraftReview, {
      props: { ...props, saving: false, existingSummaries: summaries(1) },
    });
    await screen.findByTestId("one-shot-preview-summary");
    const before = planBuilder.mock.calls.length;
    for (const n of [2, 3, 4]) {
      await rerender({
        ...props,
        saving: true,
        existingSummaries: summaries(n),
      });
    }
    expect(planBuilder).toHaveBeenCalledTimes(before);
    await rerender({
      ...props,
      saving: false,
      existingSummaries: summaries(4),
    });
    expect(planBuilder).toHaveBeenCalledTimes(before + 1);
  });

  it("hides reuse list and hidden parents when spoilerShield is active until revealed", async () => {
    const adventure = generateOneShotLocal({ durationHours: 3 }).oneShot!;
    const npcName = adventure.npcs[0]!.name;
    const existingSummaries: ExistingEntitySummary[] = [
      {
        id: "npc-1",
        title: npcName,
        type: "character",
        visibility: "hidden",
      },
      {
        id: "hid-parent",
        title: "Secret Cult Vault",
        type: "location",
        visibility: "hidden",
      },
      {
        id: "vis-parent",
        title: "Harbour District",
        type: "location",
        visibility: "visible",
      },
    ];

    render(OneShotDraftReview, {
      props: {
        adventure,
        saving: false,
        packageId: "one-shot-shield-pkg",
        spoilerShield: true,
        existingSummaries,
        onUpdateAdventure: vi.fn(),
        onSave: vi.fn(),
        onCancel: vi.fn(),
      },
    });

    await waitFor(() =>
      expect(screen.getByTestId("one-shot-preview-summary")).toBeTruthy(),
    );
    const saveStep = screen.getByTestId("one-shot-save-step");
    expect(saveStep.textContent).not.toContain(npcName);
    expect(saveStep.textContent).not.toContain("Secret Cult Vault");
    expect(saveStep.textContent).toContain("Harbour District");
    expect(screen.queryByTestId("one-shot-reuse-confirmations")).toBeNull();

    await fireEvent.click(screen.getByTestId("spoiler-reveal"));
    await waitFor(() =>
      expect(screen.getByTestId("one-shot-reuse-confirmations")).toBeTruthy(),
    );
    expect(saveStep.textContent).toContain(npcName);
    expect(saveStep.textContent).toContain("Secret Cult Vault");
  });
});
