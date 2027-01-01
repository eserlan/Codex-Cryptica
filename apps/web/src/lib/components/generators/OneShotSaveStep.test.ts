/** @vitest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import { generateOneShotLocal } from "generator-engine/public-one-shot";
import type { ExistingEntitySummary } from "@codex/adventure-engine/materialiser";
import { buildOneShotMaterialisePlan } from "#lib/services/generators/one-shot-materialise-save.js";
import type {
  OneShotMaterialisePlanResult,
  OneShotParentCandidate,
} from "#lib/services/generators/one-shot-materialise-types.js";
import OneShotSaveStep from "./OneShotSaveStep.svelte";

async function makePlan(options?: {
  titleOverride?: string;
  existingEntities?: ExistingEntitySummary[];
  confirmedReuse?: Record<string, string>;
  packageId?: string;
  parentId?: string | null;
  gmOnly?: boolean;
  withSource?: boolean;
}): Promise<{
  adventureTitle: string;
  planResult: OneShotMaterialisePlanResult;
}> {
  const adventure = generateOneShotLocal({ durationHours: 3 }).oneShot!;
  if (options?.titleOverride) {
    adventure.title = options.titleOverride;
  }
  const planResult = await buildOneShotMaterialisePlan(adventure, {
    existingEntities: options?.existingEntities ?? [],
    source: options?.withSource
      ? { entityId: "src-1", entityType: "location" }
      : undefined,
    choices: {
      packageId: options?.packageId ?? "one-shot-test-pkg",
      parentId: options?.parentId,
      gmOnly: options?.gmOnly ?? true,
      confirmedReuse: options?.confirmedReuse,
    },
  });
  return { adventureTitle: adventure.title, planResult };
}

describe("OneShotSaveStep", () => {
  it("renders materialisation preview counts, adventure label, gmOnly default, and emits choices on Save without writing on Cancel", async () => {
    const { adventureTitle, planResult } = await makePlan();
    if (!planResult.ok) throw new Error("expected ok plan");
    const onSave = vi.fn();
    const onCancel = vi.fn();

    render(OneShotSaveStep, {
      props: {
        adventureTitle,
        planResult,
        busy: false,
        onSave,
        onCancel,
      },
    });

    const gmOnlyToggle = screen.getByTestId(
      "one-shot-gm-only-toggle",
    ) as HTMLInputElement;
    expect(gmOnlyToggle.checked).toBe(true);
    expect(
      screen.getByText(
        /GM Briefing & Cheat Sheet and Endings always stay hidden/i,
      ),
    ).toBeTruthy();

    expect(
      screen.getByTestId("one-shot-adventure-label").textContent,
    ).toContain(planResult.plan.adventureLabel);

    const summary = screen.getByTestId("one-shot-preview-summary");
    expect(summary.textContent).toContain("New entries");
    expect(summary.textContent).toContain(
      String(planResult.plan.summary.createdCount),
    );
    expect(summary.textContent).toContain(
      String(planResult.plan.summary.edgeCount),
    );

    await fireEvent.click(screen.getByRole("button", { name: /^Cancel$/i }));
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onSave).not.toHaveBeenCalled();

    await fireEvent.click(gmOnlyToggle);
    await fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));
    expect(onSave).toHaveBeenCalledOnce();
    expect(onSave.mock.calls[0]![0]).toMatchObject({
      noteTitle: adventureTitle,
      gmOnly: false,
      parentId: null,
      confirmedReuse: {},
    });
  });

  it("supports parent selection defaulting to contextual source and switching to Vault root", async () => {
    const parents: OneShotParentCandidate[] = [
      {
        id: "arc-1",
        title: "Northern Arc",
        type: "note",
        visibility: "visible",
      },
      {
        id: "src-1",
        title: "Grey Quay",
        type: "location",
        visibility: "visible",
      },
    ];
    const { adventureTitle, planResult } = await makePlan({
      existingEntities: [
        { id: "src-1", title: "Grey Quay", type: "location" },
        { id: "arc-1", title: "Northern Arc", type: "note" },
      ],
      withSource: true,
    });
    const onSave = vi.fn();

    render(OneShotSaveStep, {
      props: {
        adventureTitle,
        planResult,
        parentCandidates: parents,
        source: { entityId: "src-1", entityType: "location" },
        busy: false,
        onSave,
        onCancel: vi.fn(),
      },
    });

    const parentSelect = screen.getByTestId(
      "one-shot-parent-select",
    ) as HTMLSelectElement;
    expect(parentSelect.value).toBe("src-1");

    await fireEvent.change(parentSelect, { target: { value: "arc-1" } });
    await fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));
    expect(onSave.mock.calls[0]![0].parentId).toBe("arc-1");

    await fireEvent.change(parentSelect, { target: { value: "" } });
    await fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));
    expect(onSave.mock.calls[1]![0].parentId).toBeNull();
  });

  it("renders reuse-provenance read-only and ambiguous-title / ambiguous-duplicate selectors sorted by entityId", async () => {
    const adventure = generateOneShotLocal({ durationHours: 3 }).oneShot!;
    const npc0 = adventure.npcs[0]!;
    const npc1 = adventure.npcs[1]!;
    const npc2 = adventure.npcs[2] ?? adventure.npcs[0]!;
    const provNpc = adventure.npcs[2] ? npc2 : adventure.npcs[1]!;

    const existingEntities: ExistingEntitySummary[] = [
      {
        id: "prov-npc",
        title: provNpc.name,
        type: "character",
        adventureSource: {
          packageId: "one-shot-test-pkg",
          packageHash: "any",
          sourceId: provNpc.id,
        },
      },
      {
        id: "npc-single",
        title: npc0.name,
        type: "character",
      },
      {
        id: "npc-dup-b",
        title: npc1.name,
        type: "character",
      },
      {
        id: "npc-dup-a",
        title: npc1.name,
        type: "character",
      },
    ];

    const planResult = await buildOneShotMaterialisePlan(adventure, {
      existingEntities,
      choices: { packageId: "one-shot-test-pkg" },
    });
    if (!planResult.ok) throw new Error("expected ok plan");

    const onSave = vi.fn();
    render(OneShotSaveStep, {
      props: {
        adventureTitle: adventure.title,
        planResult,
        busy: false,
        onSave,
        onCancel: vi.fn(),
      },
    });

    const provSection = screen.getByTestId("one-shot-reuse-provenance");
    expect(provSection.textContent).toContain(provNpc.name);
    expect(provSection.textContent).toContain("Reusing existing");

    const dupSelect = screen.getByLabelText(
      `Match action for ${npc1.name}`,
    ) as HTMLSelectElement;
    expect(dupSelect.value).toBe("");
    const optionValues = Array.from(dupSelect.options).map((o) => o.value);
    expect(optionValues).toEqual(["", "npc-dup-a", "npc-dup-b"]);

    await fireEvent.change(
      screen.getByLabelText(`Match action for ${npc0.name}`),
      { target: { value: "npc-single" } },
    );
    await fireEvent.change(dupSelect, { target: { value: "npc-dup-b" } });
    await fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));

    expect(onSave.mock.calls[0]![0].confirmedReuse).toEqual({
      [npc0.id]: "npc-single",
      [npc1.id]: "npc-dup-b",
    });
  });

  it("shows root collision warning and emits trimmed replacement title", async () => {
    const { adventureTitle, planResult } = await makePlan({
      titleOverride: "Colliding Adventure",
      existingEntities: [
        { id: "note-1", title: "Colliding Adventure", type: "note" },
      ],
    });
    const onSave = vi.fn();

    render(OneShotSaveStep, {
      props: {
        adventureTitle,
        planResult,
        busy: false,
        onSave,
        onCancel: vi.fn(),
      },
    });

    expect(screen.getByTestId("note-collision-warning")).toBeTruthy();
    await fireEvent.input(screen.getByLabelText("Rename Colliding Adventure"), {
      target: { value: "  Renamed Adventure  " },
    });
    await fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));

    expect(onSave.mock.calls[0]![0].noteTitle).toBe("Renamed Adventure");
  });

  it("keeps the rename field open while it is cleared and retyped", async () => {
    const { adventureTitle, planResult } = await makePlan({
      titleOverride: "Colliding Adventure",
      existingEntities: [
        { id: "note-1", title: "Colliding Adventure", type: "note" },
      ],
    });
    const { planResult: clearPlan } = await makePlan({
      titleOverride: "Colliding Adventure",
    });
    const props = {
      adventureTitle,
      busy: false,
      onSave: vi.fn(),
      onCancel: vi.fn(),
    };
    const { rerender } = render(OneShotSaveStep, {
      props: { ...props, planResult },
    });
    const rename = screen.getByLabelText("Rename Colliding Adventure");
    await fireEvent.input(rename, { target: { value: "New" } });
    await rerender({ ...props, planResult: clearPlan });
    await fireEvent.input(rename, { target: { value: "" } });
    expect(screen.getByLabelText("Rename Colliding Adventure")).toBe(rename);

    await rerender({
      ...props,
      adventureTitle: "Another Title",
      planResult: clearPlan,
    });
    expect(screen.queryByLabelText(/^Rename /)).toBeNull();
  });

  it("offers reuse only for world entries and tells same-named entries apart", async () => {
    const adventure = generateOneShotLocal({ durationHours: 3 }).oneShot!;
    const npc = adventure.npcs[0]!;
    const scene = adventure.scenes[0]!;
    const twins = ["dock-a", "dock-b"].map((id) => ({
      id,
      title: "Old Dock",
      type: "location",
      visibility: "visible" as const,
    }));
    const planResult = await buildOneShotMaterialisePlan(adventure, {
      existingEntities: [
        ...twins,
        { id: "npc-a", title: npc.name, type: "character" },
        { id: "npc-b", title: npc.name, type: "character" },
        { id: "scene-note", title: scene.title, type: "note" },
      ],
      choices: { packageId: "one-shot-test-pkg" },
    });
    if (!planResult.ok) throw new Error("expected ok plan");
    expect(
      planResult.plan.matchDecisions.some(
        (d) => d.role === "scene" && d.status === "ambiguous-title",
      ),
    ).toBe(true);

    render(OneShotSaveStep, {
      props: {
        adventureTitle: adventure.title,
        planResult,
        parentCandidates: twins,
        busy: false,
        onSave: vi.fn(),
        onCancel: vi.fn(),
      },
    });
    expect(
      screen.queryByLabelText(`Match action for ${scene.title}`),
    ).toBeNull();
    const texts = (el: HTMLElement) =>
      Array.from((el as HTMLSelectElement).options).map((o) =>
        o.textContent!.trim(),
      );
    const npcOptions = texts(
      screen.getByLabelText(`Match action for ${npc.name}`),
    );
    expect(npcOptions.some((t) => t.includes("npc-a"))).toBe(true);
    expect(npcOptions.some((t) => t.includes("npc-b"))).toBe(true);
    const parents = texts(screen.getByTestId("one-shot-parent-select"));
    expect(parents).toContain("Old Dock (location) · dock-a");
    expect(parents).toContain("Old Dock (location) · dock-b");
  });

  it("displays role=alert validation errors and disables Save, and masks hidden parents/warnings/details when spoilerShielded", async () => {
    const invalidAdventure = generateOneShotLocal({
      durationHours: 3,
    }).oneShot!;
    invalidAdventure.scenes[0] = {
      ...invalidAdventure.scenes[0]!,
      kind: "middle",
    };
    const invalidPlan = await buildOneShotMaterialisePlan(invalidAdventure, {
      existingEntities: [],
      choices: { packageId: "pkg-invalid" },
    });
    expect(invalidPlan.ok).toBe(false);

    const parents: OneShotParentCandidate[] = [
      {
        id: "vis-1",
        title: "Public Tavern",
        type: "location",
        visibility: "visible",
      },
      {
        id: "hid-1",
        title: "HIDDEN_LAIR_SECRET",
        type: "location",
        visibility: "hidden",
      },
    ];

    const { rerender } = render(OneShotSaveStep, {
      props: {
        adventureTitle: invalidAdventure.title,
        planResult: invalidPlan,
        parentCandidates: parents,
        source: { entityId: "hid-1", entityType: "location" },
        busy: false,
        spoilerShielded: true,
        onSave: vi.fn(),
        onCancel: vi.fn(),
      },
    });

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Reveal the full adventure");
    expect(
      (screen.getByRole("button", { name: /^Save$/i }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(screen.queryByText(/HIDDEN_LAIR_SECRET/)).toBeNull();
    expect(screen.getByText(/Public Tavern/)).toBeTruthy();
    expect(
      (screen.getByTestId("one-shot-parent-select") as HTMLSelectElement).value,
    ).toBe("");

    // Unshielded renders actual validation error messages
    await rerender({
      adventureTitle: invalidAdventure.title,
      planResult: invalidPlan,
      parentCandidates: parents,
      source: { entityId: "hid-1", entityType: "location" },
      busy: false,
      spoilerShielded: false,
      onSave: vi.fn(),
      onCancel: vi.fn(),
    });
    expect(screen.getByRole("alert").textContent).toMatch(/opening/i);
  });

  it("disables controls while busy", async () => {
    const { adventureTitle, planResult } = await makePlan();
    render(OneShotSaveStep, {
      props: {
        adventureTitle,
        planResult,
        busy: true,
        onSave: vi.fn(),
        onCancel: vi.fn(),
      },
    });

    expect(
      (screen.getByRole("button", { name: /Saving/i }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: /^Cancel$/i }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("bounds rendered parent options, supports case-insensitive search and Show more, and keeps selected parent visible", async () => {
    const manyParents: OneShotParentCandidate[] = Array.from(
      { length: 120 },
      (_, idx) => ({
        id: `p-${idx}`,
        title:
          idx === 95
            ? "Zircon Citadel"
            : `Region ${String(idx).padStart(3, "0")}`,
        type: "location",
        visibility: "visible",
      }),
    );
    const { adventureTitle, planResult } = await makePlan({
      existingEntities: manyParents.map((p) => ({
        id: p.id,
        title: p.title,
        type: p.type,
      })),
      parentId: "p-95",
    });

    const onSave = vi.fn();
    render(OneShotSaveStep, {
      props: {
        adventureTitle,
        planResult,
        parentCandidates: manyParents,
        choices: {
          noteTitle: adventureTitle,
          gmOnly: true,
          parentId: "p-95",
          confirmedReuse: {},
        },
        busy: false,
        onSave,
        onCancel: vi.fn(),
      },
    });

    const parentSelect = screen.getByTestId(
      "one-shot-parent-select",
    ) as HTMLSelectElement;
    // Bounded initial render: <= 50 options, while preserving Vault root + out-of-slice p-95
    expect(parentSelect.options.length).toBeLessThanOrEqual(50);
    expect(parentSelect.value).toBe("p-95");
    expect(Array.from(parentSelect.options).some((o) => o.value === "")).toBe(
      true,
    );
    expect(
      Array.from(parentSelect.options).some((o) => o.value === "p-95"),
    ).toBe(true);

    // Search finds a candidate beyond the initial slice (case-insensitive)
    const filterInput = screen.getByPlaceholderText(
      /Filter parent entries/i,
    ) as HTMLInputElement;
    await fireEvent.input(filterInput, { target: { value: "region 110" } });
    expect(
      Array.from(parentSelect.options).some((o) => o.value === "p-110"),
    ).toBe(true);
    // Selected p-95 stays preserved in the select even while filtered to another match
    expect(parentSelect.value).toBe("p-95");
    expect(
      Array.from(parentSelect.options).some((o) => o.value === "p-95"),
    ).toBe(true);

    // Clear search -> back to initial bounded slice; "Show more" expands slice
    await fireEvent.input(filterInput, { target: { value: "" } });
    const countBeforeShowMore = parentSelect.options.length;
    expect(countBeforeShowMore).toBeLessThanOrEqual(50);

    await fireEvent.click(screen.getByRole("button", { name: /Show more/i }));
    expect(parentSelect.options.length).toBeGreaterThan(countBeforeShowMore);

    // Negative search shows empty state without dropping Vault root or selected p-95
    await fireEvent.input(filterInput, {
      target: { value: "no-such-vault-entry" },
    });
    expect(screen.getByTestId("one-shot-parent-empty")).toBeTruthy();
    expect(Array.from(parentSelect.options).map((o) => o.value)).toEqual([
      "",
      "p-95",
    ]);
  });
});
