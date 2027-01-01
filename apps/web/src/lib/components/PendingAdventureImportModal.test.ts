/** @vitest-environment jsdom */
import { tick } from "svelte";
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { generateOneShotLocal } from "generator-engine/public-one-shot";
import type { ExistingEntitySummary } from "@codex/adventure-engine/materialiser";
import { IncompleteMaterialisationRollbackError } from "#lib/services/adventure/adventure-graph-materialiser-types.js";
import type {
  OneShotMaterialiseOutcome,
  OneShotMaterialisePlanResult,
} from "#lib/services/generators/one-shot-materialise-types.js";
import {
  createPendingAdventureEnvelope,
  type PendingAdventureEnvelope,
} from "#lib/services/seo/pending-adventure-handoff.js";
import { buildPendingAdventurePlan } from "#lib/services/seo/pending-adventure-materialise.js";
import PendingAdventureImportModal from "./PendingAdventureImportModal.svelte";

function makeOneShotEnvelope(
  overrides: {
    packageId?: string;
    titleOverride?: string;
    withFallbackDraft?: boolean;
    mutate?: (
      adv: NonNullable<ReturnType<typeof generateOneShotLocal>["oneShot"]>,
    ) => void;
  } = {},
): {
  envelope: PendingAdventureEnvelope;
  adventure: NonNullable<ReturnType<typeof generateOneShotLocal>["oneShot"]>;
} {
  const adventure = generateOneShotLocal({ durationHours: 3 }).oneShot!;
  if (overrides.titleOverride) {
    adventure.title = overrides.titleOverride;
  }
  overrides.mutate?.(adventure);
  const envelope = createPendingAdventureEnvelope({
    packageId: overrides.packageId ?? "pending-adv-test-pkg",
    sourceGeneratorType: "one-shot-adventure-generator",
    adventureKind: "one-shot",
    data: adventure as unknown as Record<string, unknown>,
    ...(overrides.withFallbackDraft
      ? {
          fallbackDraft: {
            type: "note",
            kind: "adventure",
            title: adventure.title,
            content: "Fallback markdown note",
            labels: ["one-shot"],
            status: "active",
          },
        }
      : {}),
  });
  return { envelope, adventure };
}

function makeOutcome(
  overrides: Partial<OneShotMaterialiseOutcome> = {},
): OneShotMaterialiseOutcome {
  return {
    rootEntityId: "adv-root-1",
    rootTitle: "Grey Quay Mystery",
    adventureLabel: "adventure:grey-quay-mystery",
    packageId: "pending-adv-test-pkg",
    packageHash: "sha256-test",
    createdCount: 14,
    reusedCount: 1,
    edgesCreated: 27,
    edgesSkipped: 0,
    hiddenCount: 8,
    warnings: [
      {
        code: "REUSED_ENTITY_EDGE_SKIPPED",
        message: "Preserved secret edge: Secret Contact -> Docks.",
      },
    ],
    reusedEntityIds: ["npc-1"],
    createdEntityIds: ["adv-root-1"],
    ...overrides,
  };
}

describe("PendingAdventureImportModal", () => {
  beforeAll(() => {
    if (!Element.prototype.animate) {
      Element.prototype.animate = vi.fn().mockReturnValue({
        finished: Promise.resolve(),
        cancel: vi.fn(),
      }) as any;
    }
  });

  it("renders target vault, live preview counts, gmOnly default + secrecy notice, and emits choices on Import adventure", async () => {
    const { envelope, adventure } = makeOneShotEnvelope();
    const onImport = vi.fn();

    render(PendingAdventureImportModal, {
      props: {
        envelope,
        vaults: [{ id: "v1", name: "Main Campaign" }],
        activeVaultId: "v1",
        activeVaultName: "Main Campaign",
        existingSummaries: [],
        onSwitchVault: vi.fn(),
        onImport,
        onKeepForLater: vi.fn(),
        onDiscard: vi.fn(),
        onCloseCompleted: vi.fn(),
      },
    });

    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(
      screen.getByTestId("pending-adventure-target-vault").textContent,
    ).toContain("Main Campaign");
    expect(
      (
        screen.getByTestId(
          "pending-adventure-gm-only-toggle",
        ) as HTMLInputElement
      ).checked,
    ).toBe(true);
    expect(
      screen.getByText(
        /GM Briefing & Cheat Sheet and Endings always stay hidden from players/i,
      ),
    ).toBeTruthy();

    await waitFor(() =>
      expect(screen.getByTestId("one-shot-preview-summary")).toBeTruthy(),
    );
    expect(
      screen.getByTestId("one-shot-adventure-label").textContent?.trim(),
    ).toMatch(/^adventure:/);

    await fireEvent.click(
      screen.getByRole("button", { name: /^Import adventure$/i }),
    );
    await waitFor(() => expect(onImport).toHaveBeenCalledOnce());
    expect(onImport.mock.calls[0]![0]).toMatchObject({
      noteTitle: adventure.title,
      gmOnly: true,
      parentId: null,
      confirmedReuse: {},
      requestVaultId: "v1",
    });
  });

  it("supports multi-vault switching, clears vault-specific choices, preserves noteTitle/gmOnly, and handles switch failure", async () => {
    const { envelope, adventure } = makeOneShotEnvelope({
      titleOverride: "Shared Title",
    });
    const npc0 = adventure.npcs[0]!;
    const v1Summaries: ExistingEntitySummary[] = [
      { id: "v1-parent", title: "Alpha Region", type: "location" },
      { id: "v1-npc", title: npc0.name, type: "character" },
      { id: "v1-root", title: "Shared Title", type: "note" },
    ];
    const v2Summaries: ExistingEntitySummary[] = [
      { id: "v2-parent", title: "Beta Citadel", type: "location" },
    ];

    const onChoicesChange = vi.fn();
    const onImport = vi.fn();
    let resolveSwitch!: () => void;
    const onSwitchVault = vi.fn(
      (id: string) =>
        new Promise<void>((resolve, reject) => {
          if (id === "v3") {
            reject(new Error("Vault Beta is locked."));
            return;
          }
          resolveSwitch = resolve;
        }),
    );

    const { rerender } = render(PendingAdventureImportModal, {
      props: {
        envelope,
        vaults: [
          { id: "v1", name: "Vault Alpha" },
          { id: "v2", name: "Vault Beta" },
          { id: "v3", name: "Vault Gamma" },
        ],
        activeVaultId: "v1",
        activeVaultName: "Vault Alpha",
        existingSummaries: v1Summaries,
        onSwitchVault,
        onChoicesChange,
        onImport,
        onKeepForLater: vi.fn(),
        onDiscard: vi.fn(),
        onCloseCompleted: vi.fn(),
      },
    });

    await waitFor(() =>
      expect(
        screen.getByLabelText(`Match action for ${npc0.name}`),
      ).toBeTruthy(),
    );

    // Choose v1 parent, reuse, rename, and toggle gmOnly off
    await fireEvent.change(screen.getByTestId("one-shot-parent-select"), {
      target: { value: "v1-parent" },
    });
    await fireEvent.change(
      screen.getByLabelText(`Match action for ${npc0.name}`),
      { target: { value: "v1-npc" } },
    );
    await fireEvent.input(screen.getByLabelText("Rename Shared Title"), {
      target: { value: "Custom Adventure Name" },
    });
    await fireEvent.click(
      screen.getByTestId("pending-adventure-gm-only-toggle"),
    );

    // Switch to v2 -> clears parentId and confirmedReuse while preserving noteTitle & gmOnly
    const vaultSelect = screen.getByTestId(
      "pending-adventure-vault-select",
    ) as HTMLSelectElement;
    await fireEvent.change(vaultSelect, { target: { value: "v2" } });
    expect(onSwitchVault).toHaveBeenCalledWith("v2");
    expect(onChoicesChange).toHaveBeenLastCalledWith({
      noteTitle: "Custom Adventure Name",
      gmOnly: false,
      parentId: null,
      confirmedReuse: {},
      targetVaultId: "v2",
    });

    resolveSwitch();
    await rerender({
      envelope,
      vaults: [
        { id: "v1", name: "Vault Alpha" },
        { id: "v2", name: "Vault Beta" },
        { id: "v3", name: "Vault Gamma" },
      ],
      activeVaultId: "v2",
      activeVaultName: "Vault Beta",
      existingSummaries: v2Summaries,
      onSwitchVault,
      onChoicesChange,
      onImport,
      onKeepForLater: vi.fn(),
      onDiscard: vi.fn(),
      onCloseCompleted: vi.fn(),
    });

    await waitFor(() =>
      expect(
        screen
          .getByTestId("one-shot-parent-select")
          .textContent?.includes("Beta Citadel"),
      ).toBe(true),
    );
    expect(
      (screen.getByTestId("one-shot-parent-select") as HTMLSelectElement).value,
    ).toBe("");
    expect(
      (screen.getByLabelText("Rename Shared Title") as HTMLInputElement).value,
    ).toBe("Custom Adventure Name");
    expect(
      (
        screen.getByTestId(
          "pending-adventure-gm-only-toggle",
        ) as HTMLInputElement
      ).checked,
    ).toBe(false);

    // Failed switch surfaces role="alert" without crashing
    await fireEvent.change(vaultSelect, { target: { value: "v3" } });
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        "Vault Beta is locked.",
      ),
    );
  });

  it("renders read-only provenance reuse and interactive ambiguous-title Create new / Reuse existing selectors", async () => {
    const { envelope, adventure } = makeOneShotEnvelope({
      packageId: "pkg-reuse-1",
    });
    const npc0 = adventure.npcs[0]!;
    const npc1 = adventure.npcs[1]!;

    const existingSummaries: ExistingEntitySummary[] = [
      {
        id: "prov-npc-0",
        title: npc0.name,
        type: "character",
        adventureSource: {
          packageId: "pkg-reuse-1",
          packageHash: "any-hash",
          sourceId: npc0.id,
        },
      },
      { id: "cand-1", title: npc1.name, type: "character" },
      { id: "cand-2", title: npc1.name, type: "character" },
    ];
    const onImport = vi.fn();

    render(PendingAdventureImportModal, {
      props: {
        envelope,
        vaults: [{ id: "v1", name: "Vault" }],
        activeVaultId: "v1",
        activeVaultName: "Vault",
        existingSummaries,
        onSwitchVault: vi.fn(),
        onImport,
        onKeepForLater: vi.fn(),
        onDiscard: vi.fn(),
        onCloseCompleted: vi.fn(),
      },
    });

    const prov = await screen.findByTestId("one-shot-reuse-provenance");
    expect(prov.textContent).toContain(npc0.name);
    expect(prov.textContent).toContain("Reusing existing");

    const select = screen.getByLabelText(
      `Match action for ${npc1.name}`,
    ) as HTMLSelectElement;
    expect(select.value).toBe("");

    await fireEvent.change(select, { target: { value: "cand-2" } });
    await waitFor(() =>
      expect(
        screen.getByTestId("one-shot-preview-summary").textContent,
      ).toMatch(/Reused\s+2/),
    );

    await fireEvent.change(select, { target: { value: "" } });
    await waitFor(() =>
      expect(
        screen.getByTestId("one-shot-preview-summary").textContent,
      ).toMatch(/Reused\s+1/),
    );

    await fireEvent.change(select, { target: { value: "cand-1" } });
    await waitFor(() =>
      expect(
        screen.getByTestId("one-shot-preview-summary").textContent,
      ).toMatch(/Reused\s+2/),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: /^Import adventure$/i }),
    );
    await waitFor(() => expect(onImport).toHaveBeenCalledOnce());
    expect(onImport.mock.calls[0]![0].confirmedReuse).toEqual({
      [npc1.id]: "cand-1",
    });
  });

  it("enforces spoiler shield across parents, reuse controls, validation errors, and rollback alerts", async () => {
    const { envelope, adventure } = makeOneShotEnvelope({
      withFallbackDraft: true,
      mutate: (adv) => {
        adv.scenes[0] = { ...adv.scenes[0]!, kind: "middle" };
      },
    });
    const existingSummaries: ExistingEntitySummary[] = [
      {
        id: "vis-p",
        title: "Open Haven",
        type: "location",
        visibility: "visible",
      },
      {
        id: "hid-p",
        title: "SECRET_CULT_SANCTUM",
        type: "location",
        visibility: "hidden",
      },
      {
        id: "npc-match",
        title: adventure.npcs[0]!.name,
        type: "character",
        visibility: "visible",
      },
    ];
    const onFallbackSave = vi.fn();

    const { rerender } = render(PendingAdventureImportModal, {
      props: {
        envelope,
        vaults: [{ id: "v1", name: "Vault" }],
        activeVaultId: "v1",
        activeVaultName: "Vault",
        existingSummaries,
        initialChoices: { parentId: "hid-p" },
        initialSpoilerShielded: true,
        saveError:
          "Could not finish importing and rollback was incomplete: 2 created entries and 1 reused-entry label update may remain in the original vault.",
        onSwitchVault: vi.fn(),
        onImport: vi.fn(),
        onFallbackSave,
        onKeepForLater: vi.fn(),
        onDiscard: vi.fn(),
        onCloseCompleted: vi.fn(),
      },
    });

    await waitFor(() =>
      expect(screen.getByTestId("one-shot-plan-errors")).toBeTruthy(),
    );
    expect(screen.queryByText(/SECRET_CULT_SANCTUM/)).toBeNull();
    expect(screen.getByText(/Open Haven/)).toBeTruthy();
    expect(
      (screen.getByTestId("one-shot-parent-select") as HTMLSelectElement).value,
    ).toBe("");
    expect(screen.getByTestId("pending-adventure-spoiler-note")).toBeTruthy();
    expect(screen.queryByTestId("one-shot-reuse-confirmations")).toBeNull();
    expect(screen.getByTestId("one-shot-plan-errors").textContent).toContain(
      "Reveal the full adventure",
    );
    expect(
      screen.getByTestId("pending-adventure-save-error").textContent,
    ).toContain("rollback was incomplete: 2 created entries");
    expect(
      (
        screen.getByRole("button", {
          name: /^Import adventure$/i,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);

    // Optional fallback draft save button appears only when fallbackDraft exists and plan failed
    await fireEvent.click(
      screen.getByRole("button", { name: /Save as single note/i }),
    );
    expect(onFallbackSave).toHaveBeenCalledOnce();

    // Unshielding reveals the specific validation error
    await fireEvent.click(
      screen.getByTestId("pending-adventure-spoiler-shield-toggle"),
    );
    await waitFor(() =>
      expect(screen.getByTestId("one-shot-plan-errors").textContent).toMatch(
        /opening/i,
      ),
    );
    await rerender({
      envelope,
      vaults: [{ id: "v1", name: "Vault" }],
      activeVaultId: "v1",
      activeVaultName: "Vault",
      existingSummaries,
      initialSpoilerShielded: false,
      saveError: new IncompleteMaterialisationRollbackError({
        message: "incomplete",
        expectedVaultId: "v1",
        remainingCreatedIds: ["a"],
        unrevertedLabelEntityIds: [],
      }).message,
      onSwitchVault: vi.fn(),
      onImport: vi.fn(),
      onFallbackSave,
      onKeepForLater: vi.fn(),
      onDiscard: vi.fn(),
      onCloseCompleted: vi.fn(),
    });
  });

  it("ignores stale debounced preview responses when choices change rapidly", async () => {
    vi.useFakeTimers();
    try {
      const { envelope } = makeOneShotEnvelope();
      const summaries: ExistingEntitySummary[] = Array.from(
        { length: 205 },
        (_, i) => ({ id: `e-${i}`, title: `Entry ${i}`, type: "note" }),
      );
      const pending: Array<{
        title: string;
        resolve: (res: OneShotMaterialisePlanResult) => void;
      }> = [];
      let calls = 0;
      const planSpy = vi.fn(
        (
          env: PendingAdventureEnvelope,
          opts: Parameters<typeof buildPendingAdventurePlan>[1],
        ) => {
          calls += 1;
          if (calls === 1) return buildPendingAdventurePlan(env, opts);
          return new Promise<OneShotMaterialisePlanResult>((resolve) => {
            pending.push({
              title: opts.choices?.noteTitle ?? "default",
              resolve,
            });
          });
        },
      );

      render(PendingAdventureImportModal, {
        props: {
          envelope,
          vaults: [{ id: "v1", name: "Vault" }],
          activeVaultId: "v1",
          activeVaultName: "Vault",
          existingSummaries: summaries,
          initialChoices: { noteTitle: "Initial Collision" },
          planBuilder: planSpy as unknown as typeof buildPendingAdventurePlan,
          onSwitchVault: vi.fn(),
          onImport: vi.fn(),
          onKeepForLater: vi.fn(),
          onDiscard: vi.fn(),
          onCloseCompleted: vi.fn(),
        },
      });

      await vi.advanceTimersByTimeAsync(10);
      await tick();
      expect(planSpy).toHaveBeenCalledTimes(1);

      const renameInput = screen.getByLabelText(
        `Rename ${(envelope.data as { title: string }).title}`,
      );
      await fireEvent.input(renameInput, { target: { value: "Stale Edit" } });
      await vi.advanceTimersByTimeAsync(200);
      expect(planSpy).toHaveBeenCalledTimes(2);

      await fireEvent.input(renameInput, { target: { value: "Fresh Final" } });
      await vi.advanceTimersByTimeAsync(200);
      expect(planSpy).toHaveBeenCalledTimes(3);

      const freshPlan = await buildPendingAdventurePlan(envelope, {
        existingEntities: summaries,
        choices: { noteTitle: "Fresh Final" },
      });
      const stalePlan = await buildPendingAdventurePlan(envelope, {
        existingEntities: summaries,
        choices: { noteTitle: "Stale Edit" },
      });

      pending[1]!.resolve(freshPlan);
      await vi.advanceTimersByTimeAsync(10);
      await tick();
      expect(
        screen.getByTestId("one-shot-adventure-label").textContent,
      ).toContain("adventure:fresh-final");

      pending[0]!.resolve(stalePlan);
      await vi.advanceTimersByTimeAsync(10);
      await tick();
      expect(
        screen.getByTestId("one-shot-adventure-label").textContent,
      ).toContain("adventure:fresh-final");
    } finally {
      vi.useRealTimers();
    }
  });

  it("handles Keep for later, Escape, Discard, and post-save OneShotSaveCompletion actions", async () => {
    const { envelope } = makeOneShotEnvelope();
    const onKeepForLater = vi.fn();
    const onDiscard = vi.fn();
    const onOpenRoot = vi.fn();
    const onFilterByLabel = vi.fn();
    const onCloseCompleted = vi.fn();

    const props = {
      envelope,
      vaults: [{ id: "v1", name: "Main Vault" }],
      activeVaultId: "v1",
      activeVaultName: "Main Vault",
      existingSummaries: [] as ExistingEntitySummary[],
      onSwitchVault: vi.fn(),
      onImport: vi.fn(),
      onKeepForLater,
      onDiscard,
      onOpenRoot,
      onFilterByLabel,
      onCloseCompleted,
    };

    const { rerender } = render(PendingAdventureImportModal, { props });

    // Without fallbackDraft, "Save as single note" must not render
    expect(
      screen.queryByRole("button", { name: /Save as single note/i }),
    ).toBeNull();

    await fireEvent.click(
      screen.getByRole("button", { name: /Keep for later/i }),
    );
    expect(onKeepForLater).toHaveBeenCalledTimes(1);

    await fireEvent.keyDown(window, { key: "Escape" });
    expect(onKeepForLater).toHaveBeenCalledTimes(2);

    await fireEvent.click(screen.getByRole("button", { name: /^Discard$/i }));
    expect(onDiscard).toHaveBeenCalledTimes(1);

    const outcome = makeOutcome();
    await rerender({
      ...props,
      initialSpoilerShielded: true,
      completionOutcome: outcome,
    });

    expect(screen.getByTestId("one-shot-save-completion")).toBeTruthy();
    await fireEvent.click(
      screen.getByRole("button", { name: /Open adventure root/i }),
    );
    expect(onOpenRoot).toHaveBeenCalledWith(outcome);
    expect(onCloseCompleted).toHaveBeenCalledTimes(1);

    await fireEvent.click(
      screen.getByRole("button", { name: /Filter by adventure label/i }),
    );
    expect(onFilterByLabel).toHaveBeenCalledWith(outcome);
    expect(onCloseCompleted).toHaveBeenCalledTimes(2);

    await fireEvent.click(screen.getByRole("button", { name: /^Close$/i }));
    expect(onCloseCompleted).toHaveBeenCalledTimes(3);
  });

  it("paginates and filters ambiguous reuse decisions, keeps selected reuse visible, caps candidate options, and uses solid Discard border", async () => {
    const { envelope, adventure } = makeOneShotEnvelope({
      packageId: "pkg-reuse-bounds",
      mutate: (adv) => {
        const templateNpc = adv.npcs[0]!;
        const needed = Math.max(0, 45 - adv.npcs.length);
        const extra = Array.from({ length: needed }, (_, idx) => {
          const totalIdx = adv.npcs.length + idx;
          return {
            ...templateNpc,
            id: `extra-npc-${totalIdx}`,
            name:
              totalIdx === 40
                ? "Pinned Quartermaster"
                : `Guild Agent ${String(totalIdx).padStart(2, "0")}`,
          };
        });
        adv.npcs = [...adv.npcs, ...extra];
      },
    });
    const npc0 = adventure.npcs[0]!;
    const npc1 = adventure.npcs[1]!;
    const npc40 = adventure.npcs[40]!;
    const existingSummaries: ExistingEntitySummary[] = [
      ...adventure.npcs.map((n, idx) => ({
        id: `existing-${idx}`,
        title: n.name,
        type: "character",
      })),
      // 30 extra duplicate candidates for npc1 (unconfirmed) + 1 selected out-of-slice candidate on npc0
      ...Array.from({ length: 30 }, (_, i) => ({
        id: `cand-npc1-${String(i).padStart(2, "0")}`,
        title: npc1.name,
        type: "character",
      })),
      {
        id: "z-selected-late-cand",
        title: npc0.name,
        type: "character",
      },
    ];
    const onImport = vi.fn();

    render(PendingAdventureImportModal, {
      props: {
        envelope,
        vaults: [{ id: "v1", name: "Main Vault" }],
        activeVaultId: "v1",
        activeVaultName: "Main Vault",
        existingSummaries,
        initialChoices: {
          confirmedReuse: {
            [npc0.id]: "z-selected-late-cand",
            [npc40.id]: "existing-40",
          },
        },
        onSwitchVault: vi.fn(),
        onImport,
        onKeepForLater: vi.fn(),
        onDiscard: vi.fn(),
        onCloseCompleted: vi.fn(),
      },
    });

    const reuseFieldset = await screen.findByTestId(
      "one-shot-reuse-confirmations",
    );
    const initialSelects = reuseFieldset.querySelectorAll("select");
    expect(initialSelects.length).toBeLessThanOrEqual(20);
    expect(
      screen.getByTestId("one-shot-reuse-pagination").textContent,
    ).toContain("Showing 20 of 45");

    // Selected reuse decision at index 40 and out-of-slice candidate on npc0 remain visible
    const pinnedSelect = screen.getByLabelText(
      `Match action for ${npc40.name}`,
    ) as HTMLSelectElement;
    expect(pinnedSelect.value).toBe("existing-40");

    const npc0Select = screen.getByLabelText(
      `Match action for ${npc0.name}`,
    ) as HTMLSelectElement;
    expect(npc0Select.options[0]?.value).toBe("");
    expect(npc0Select.value).toBe("z-selected-late-cand");
    expect(
      Array.from(npc0Select.options).some(
        (o) => o.value === "z-selected-late-cand",
      ),
    ).toBe(true);

    // "Show more" expands the visible list
    const reuseShowMore = screen
      .getByTestId("one-shot-reuse-pagination")
      .querySelector("button")!;
    await fireEvent.click(reuseShowMore);
    expect(reuseFieldset.querySelectorAll("select").length).toBeGreaterThan(20);

    // Filtering narrows the list while keeping selected reuse decisions visible
    const filterInput = screen.getByTestId(
      "one-shot-reuse-filter",
    ) as HTMLInputElement;
    await fireEvent.input(filterInput, { target: { value: "guild agent 42" } });
    expect(
      screen.getByLabelText("Match action for Guild Agent 42"),
    ).toBeTruthy();
    expect(
      screen.getByLabelText(`Match action for ${npc40.name}`),
    ).toBeTruthy();
    expect(
      screen.queryByLabelText("Match action for Guild Agent 01"),
    ).toBeNull();

    // Clear outer row filter so npc1's row is visible for per-row candidate reachability checks
    await fireEvent.input(filterInput, { target: { value: "" } });
    const npc1Select = screen.getByLabelText(
      `Match action for ${npc1.name}`,
    ) as HTMLSelectElement;
    // "Create new" + initial 25 candidate options = 26 total options (bounded DOM)
    expect(npc1Select.options.length).toBe(26);
    expect(Array.from(npc1Select.options).map((o) => o.value)).not.toContain(
      "cand-npc1-28",
    );

    // Per-row "More candidates" reveals candidates past index 25
    const moreCandidatesBtn = screen
      .getByTestId(`one-shot-reuse-candidate-pagination-${npc1.id}`)
      .querySelector("button")!;
    expect(moreCandidatesBtn.textContent?.trim()).toBe("More candidates");
    await fireEvent.click(moreCandidatesBtn);
    expect(
      Array.from(npc1Select.options).some((o) => o.value === "cand-npc1-29"),
    ).toBe(true);

    // Per-row candidate filter reaches and selects candidate index 28
    const candFilter = screen.getByTestId(
      `one-shot-reuse-candidate-filter-${npc1.id}`,
    ) as HTMLInputElement;
    await fireEvent.input(candFilter, { target: { value: "cand-npc1-28" } });
    expect(
      Array.from(npc1Select.options).some((o) => o.value === "cand-npc1-28"),
    ).toBe(true);
    await fireEvent.change(npc1Select, { target: { value: "cand-npc1-28" } });
    expect(npc1Select.value).toBe("cand-npc1-28");
    await waitFor(() =>
      expect(
        screen.getByTestId("one-shot-preview-summary").textContent,
      ).toMatch(/Reused\s+3/),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: /^Import adventure$/i }),
    );
    await waitFor(() => expect(onImport).toHaveBeenCalledOnce());
    expect(onImport.mock.calls[0]![0].confirmedReuse[npc1.id]).toBe(
      "cand-npc1-28",
    );

    // Discard button uses solid border-chrome-danger for AA contrast
    const discardBtn = screen.getByRole("button", { name: /^Discard$/i });
    expect(discardBtn.className).toContain("border-chrome-danger");
    expect(discardBtn.className).not.toContain("border-chrome-danger/60");

    // None of the modal controls use disabled:opacity-50 or disabled:opacity-60
    const modal = screen.getByTestId("pending-adventure-import-modal");
    for (const el of modal.querySelectorAll("button, input, select")) {
      expect(el.className).not.toMatch(/disabled:opacity-(?:50|60)/);
    }
  });
});
