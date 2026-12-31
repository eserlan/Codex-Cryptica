/** @vitest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import { generateOneShotLocal } from "generator-engine/public-one-shot";
import {
  buildOneShotSavePlan,
  type OneShotExistingEntityRef,
  type OneShotSavePlan,
} from "generator-engine/one-shot-save";
import OneShotSaveStep from "./OneShotSaveStep.svelte";

function makePlan(options?: {
  noteCollision?: boolean;
  matchFirstNpc?: boolean;
  matchFirstLocation?: boolean;
  mentionFaction?: boolean;
  withSource?: boolean;
}): OneShotSavePlan {
  const adventure = generateOneShotLocal({ durationHours: 3 }).oneShot!;
  const existingEntities: OneShotExistingEntityRef[] = [];

  if (options?.noteCollision) {
    existingEntities.push({
      id: "note-existing",
      title: adventure.title,
      type: "note",
    });
  }
  if (options?.matchFirstNpc) {
    existingEntities.push({
      id: "npc-existing",
      title: adventure.npcs[0].name,
      type: "character",
    });
  }
  if (options?.matchFirstLocation) {
    existingEntities.push({
      id: "loc-existing",
      title: adventure.scenes[0].location,
      type: "location",
    });
  }
  if (options?.mentionFaction) {
    adventure.briefing.hook = `${adventure.briefing.hook} The Lantern Guild watches the docks.`;
    existingEntities.push({
      id: "fac-existing",
      title: "Lantern Guild",
      type: "faction",
    });
  }

  return buildOneShotSavePlan(adventure, {
    existingEntities,
    source: options?.withSource
      ? { entityId: "src-1", entityType: "location" }
      : undefined,
  });
}

describe("OneShotSaveStep", () => {
  it("defaults GM-only to true, unmatched entities to un-ticked, and cancel emits zero saves", async () => {
    const plan = makePlan();
    const onSave = vi.fn();
    const onCancel = vi.fn();

    render(OneShotSaveStep, {
      props: { plan, busy: false, onSave, onCancel },
    });

    const gmOnlyToggle = screen.getByTestId(
      "one-shot-gm-only-toggle",
    ) as HTMLInputElement;
    expect(gmOnlyToggle.checked).toBe(true);

    const firstNpcCreate = plan.npcs.find((item) => item.kind === "create")!;
    if (firstNpcCreate.kind !== "create")
      throw new Error("expected create item");
    const npcBox = screen.getByRole("checkbox", {
      name: new RegExp(`Create ${firstNpcCreate.draft.title}`),
    }) as HTMLInputElement;
    expect(npcBox.checked).toBe(false);

    await fireEvent.click(screen.getByRole("button", { name: /^Cancel$/i }));
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onSave).not.toHaveBeenCalled();

    await fireEvent.click(gmOnlyToggle);
    await fireEvent.click(npcBox);
    await fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));

    expect(onSave).toHaveBeenCalledOnce();
    expect(onSave.mock.calls[0][0]).toMatchObject({
      noteTitle: plan.note.title,
      gmOnly: false,
      createTicks: expect.objectContaining({
        [firstNpcCreate.itemId]: true,
      }),
    });
  });

  it("shows note collision warning and emits trimmed replacement title", async () => {
    const plan = makePlan({ noteCollision: true });
    const onSave = vi.fn();

    render(OneShotSaveStep, {
      props: { plan, busy: false, onSave, onCancel: vi.fn() },
    });

    expect(screen.getByTestId("note-collision-warning")).toBeTruthy();
    await fireEvent.input(
      screen.getByLabelText(new RegExp(`Rename ${plan.note.title}`)),
      { target: { value: "  Renamed Vault One-Shot  " } },
    );
    await fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));

    expect(onSave.mock.calls[0][0].noteTitle).toBe("Renamed Vault One-Shot");
  });

  it("defaults matched NPCs and locations to Link existing and allows switching to Create new (rename) or Skip", async () => {
    const plan = makePlan({
      matchFirstNpc: true,
      matchFirstLocation: true,
      mentionFaction: true,
      withSource: true,
    });
    const onSave = vi.fn();

    render(OneShotSaveStep, {
      props: { plan, busy: false, onSave, onCancel: vi.fn() },
    });

    const matchedNpc = plan.npcs.find((n) => n.kind === "match")!;
    const matchedLoc = plan.locations.find((l) => l.kind === "match")!;
    if (matchedNpc.kind !== "match" || matchedLoc.kind !== "match") {
      throw new Error("expected matched items");
    }

    const npcAction = screen.getByLabelText(
      `Action for ${matchedNpc.entityTitle}`,
    ) as HTMLSelectElement;
    const locAction = screen.getByLabelText(
      `Action for ${matchedLoc.entityTitle}`,
    ) as HTMLSelectElement;
    expect(npcAction.value).toBe("link");
    expect(locAction.value).toBe("link");

    await fireEvent.change(npcAction, { target: { value: "create" } });
    const renameNpc = screen.getByLabelText(
      `New name for ${matchedNpc.createDraft!.title}`,
    ) as HTMLInputElement;
    await fireEvent.input(renameNpc, { target: { value: "Twin NPC" } });
    await fireEvent.change(locAction, { target: { value: "skip" } });

    const mentionBox = screen.getByRole("checkbox", {
      name: /Link Lantern Guild/i,
    }) as HTMLInputElement;
    expect(mentionBox.checked).toBe(true);
    await fireEvent.click(mentionBox);

    const sourceSelect = screen.getByLabelText(
      /Link label/i,
    ) as HTMLSelectElement;
    await fireEvent.change(sourceSelect, { target: { value: "set in" } });

    await fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));

    expect(onSave.mock.calls[0][0]).toMatchObject({
      matchActions: expect.objectContaining({
        [matchedNpc.itemId]: "create",
        [matchedLoc.itemId]: "skip",
        [plan.mentions[0].itemId]: "skip",
      }),
      renames: expect.objectContaining({
        [matchedNpc.itemId]: "Twin NPC",
      }),
      sourceTicked: true,
      sourceLabel: "set in",
    });
  });

  it("disables controls while busy", () => {
    const plan = makePlan();
    render(OneShotSaveStep, {
      props: { plan, busy: true, onSave: vi.fn(), onCancel: vi.fn() },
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

  it("paginates mention rows to 20 initially and reveals the rest on Show more (Finding 7)", async () => {
    const basePlan = makePlan();
    const mentions = Array.from({ length: 30 }, (_, index) => ({
      kind: "match" as const,
      itemId: `mention-${index}`,
      entityId: `ent-${index}`,
      entityTitle: `Mentioned Guild ${index + 1}`,
      entityType: "faction",
      relationLabel: "related",
      action: "link" as const,
    }));
    const plan: OneShotSavePlan = { ...basePlan, mentions };

    render(OneShotSaveStep, {
      props: { plan, busy: false, onSave: vi.fn(), onCancel: vi.fn() },
    });

    expect(
      screen.getAllByRole("checkbox", { name: /Link Mentioned Guild/i }),
    ).toHaveLength(20);
    expect(screen.queryByText(/Mentioned Guild 21/)).toBeNull();

    const showMore = screen.getByRole("button", {
      name: /Show more \(10 remaining\)/i,
    });
    await fireEvent.click(showMore);

    expect(
      screen.getAllByRole("checkbox", { name: /Link Mentioned Guild/i }),
    ).toHaveLength(30);
    expect(screen.getByText(/Mentioned Guild 30/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Show more/i })).toBeNull();
  });

  it("hides NPC, location, mention, and matched names when spoilerShielded while keeping title, GM-only, source link, and Save/Cancel", async () => {
    const plan = makePlan({
      matchFirstNpc: true,
      matchFirstLocation: true,
      mentionFaction: true,
      withSource: true,
    });
    const onSave = vi.fn();
    const matchedNpc = plan.npcs.find((n) => n.kind === "match")!;
    const unmatchedNpc = plan.npcs.find((n) => n.kind === "create")!;
    const matchedLoc = plan.locations.find((l) => l.kind === "match")!;
    if (
      matchedNpc.kind !== "match" ||
      unmatchedNpc.kind !== "create" ||
      matchedLoc.kind !== "match"
    ) {
      throw new Error("expected matched and create items");
    }

    render(OneShotSaveStep, {
      props: {
        plan,
        busy: false,
        spoilerShielded: true,
        onSave,
        onCancel: vi.fn(),
      },
    });

    expect(screen.getByTestId("one-shot-save-spoiler-note")).toBeTruthy();
    expect(screen.getByText(plan.note.title)).toBeTruthy();
    expect(
      (screen.getByTestId("one-shot-gm-only-toggle") as HTMLInputElement)
        .checked,
    ).toBe(true);
    expect(
      screen.getByRole("checkbox", {
        name: /Link to the entity you opened this from/i,
      }),
    ).toBeTruthy();
    expect(screen.queryByText(matchedNpc.entityTitle)).toBeNull();
    expect(screen.queryByText(unmatchedNpc.draft.title)).toBeNull();
    expect(screen.queryByText(matchedLoc.entityTitle)).toBeNull();
    expect(screen.queryByText(/Lantern Guild/)).toBeNull();

    await fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));
    expect(onSave).toHaveBeenCalledOnce();
    expect(onSave.mock.calls[0][0]).toMatchObject({
      noteTitle: plan.note.title,
      gmOnly: true,
      sourceTicked: true,
      createTicks: expect.objectContaining({
        [unmatchedNpc.itemId]: false,
      }),
    });
  });

  it("blocks Save with role=alert until a matched entity switched to create-new has a distinct non-blank name", async () => {
    const adventure = generateOneShotLocal({ durationHours: 3 }).oneShot!;
    const matchedNpcSource = adventure.npcs[0]!;
    const plan = buildOneShotSavePlan(adventure, {
      existingEntities: [
        {
          id: "npc-existing",
          title: matchedNpcSource.name,
          type: "character",
          aliases: ["The Quiet Ferryman"],
        },
      ],
    });
    const matchedNpc = plan.npcs.find((n) => n.kind === "match")!;
    if (matchedNpc.kind !== "match") throw new Error("expected matched NPC");
    const onSave = vi.fn();

    render(OneShotSaveStep, {
      props: { plan, busy: false, onSave, onCancel: vi.fn() },
    });

    const saveButton = screen.getByRole("button", {
      name: /^Save$/i,
    }) as HTMLButtonElement;
    expect(saveButton.disabled).toBe(false);

    await fireEvent.change(
      screen.getByLabelText(`Action for ${matchedNpc.entityTitle}`),
      { target: { value: "create" } },
    );

    const renameInput = screen.getByLabelText(
      `New name for ${matchedNpc.createDraft!.title}`,
    ) as HTMLInputElement;
    expect(saveButton.disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toMatch(/Enter a new name/i);

    await fireEvent.input(renameInput, {
      target: { value: `  ${matchedNpc.entityTitle.toUpperCase()}  ` },
    });
    expect(saveButton.disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toMatch(/different from/i);

    await fireEvent.input(renameInput, {
      target: { value: "  the quiet ferryman " },
    });
    expect(saveButton.disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toMatch(/aliases/i);

    await fireEvent.input(renameInput, { target: { value: "Twin Ferryman" } });
    expect(saveButton.disabled).toBe(false);
    expect(screen.queryByRole("alert")).toBeNull();

    await fireEvent.click(saveButton);
    expect(onSave).toHaveBeenCalledOnce();
    expect(onSave.mock.calls[0][0].renames).toEqual({
      [matchedNpc.itemId]: "Twin Ferryman",
    });
  });

  it("clears stale noteRename when note collision disappears and emits the edited plan.note.title", async () => {
    const collidingPlan = makePlan({ noteCollision: true });
    const onSave = vi.fn();

    const { rerender } = render(OneShotSaveStep, {
      props: {
        plan: collidingPlan,
        busy: false,
        onSave,
        onCancel: vi.fn(),
      },
    });

    await fireEvent.input(
      screen.getByLabelText(new RegExp(`Rename ${collidingPlan.note.title}`)),
      { target: { value: "Stale Collision Rename" } },
    );

    const updatedPlan: OneShotSavePlan = {
      ...collidingPlan,
      note: {
        ...collidingPlan.note,
        title: "Fresh Edited Adventure Title",
        collision: undefined,
      },
    };
    await rerender({
      plan: updatedPlan,
      busy: false,
      onSave,
      onCancel: vi.fn(),
    });

    expect(screen.queryByTestId("note-collision-warning")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));

    expect(onSave).toHaveBeenCalledOnce();
    expect(onSave.mock.calls[0][0].noteTitle).toBe(
      "Fresh Edited Adventure Title",
    );

    // If a new collision occurs later, the rename input starts empty again.
    const nextCollidingPlan: OneShotSavePlan = {
      ...updatedPlan,
      note: {
        ...updatedPlan.note,
        title: "Another Colliding Title",
        collision: "note-other",
      },
    };
    await rerender({
      plan: nextCollidingPlan,
      busy: false,
      onSave,
      onCancel: vi.fn(),
    });
    const nextRenameInput = screen.getByLabelText(
      /Rename Another Colliding Title/,
    ) as HTMLInputElement;
    expect(nextRenameInput.value).toBe("");
  });

  it("prunes overrides and renames when a matched location B is replaced by C", async () => {
    const baseAdventure = generateOneShotLocal({ durationHours: 3 }).oneShot!;
    const adventureB = {
      ...baseAdventure,
      scenes: baseAdventure.scenes.map((scene, index) =>
        index === 1 ? { ...scene, location: "Location B" } : scene,
      ),
    };
    const adventureC = {
      ...baseAdventure,
      scenes: baseAdventure.scenes.map((scene, index) =>
        index === 1 ? { ...scene, location: "Location C" } : scene,
      ),
    };
    const existingEntities: OneShotExistingEntityRef[] = [
      { id: "loc-b-existing", title: "Location B", type: "location" },
      { id: "loc-c-existing", title: "Location C", type: "location" },
    ];
    const planB = buildOneShotSavePlan(adventureB, { existingEntities });
    const planC = buildOneShotSavePlan(adventureC, { existingEntities });
    const locB = planB.locations.find(
      (item) => item.kind === "match" && item.entityTitle === "Location B",
    );
    const locC = planC.locations.find(
      (item) => item.kind === "match" && item.entityTitle === "Location C",
    );
    if (locB?.kind !== "match" || locC?.kind !== "match") {
      throw new Error("expected matched locations B and C");
    }

    const onSave = vi.fn();
    const { rerender } = render(OneShotSaveStep, {
      props: { plan: planB, busy: false, onSave, onCancel: vi.fn() },
    });

    await fireEvent.change(screen.getByLabelText("Action for Location B"), {
      target: { value: "create" },
    });
    await fireEvent.input(screen.getByLabelText("New name for Location B"), {
      target: { value: "Location B Twin" },
    });

    await rerender({ plan: planC, busy: false, onSave, onCancel: vi.fn() });

    const locCAction = screen.getByLabelText(
      "Action for Location C",
    ) as HTMLSelectElement;
    expect(locCAction.value).toBe("link");
    expect(screen.queryByLabelText("New name for Location C")).toBeNull();

    await fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));
    expect(onSave).toHaveBeenCalledOnce();
    expect(onSave.mock.calls[0][0].matchActions).toEqual(
      expect.objectContaining({ [locC.itemId]: "link" }),
    );
    expect(onSave.mock.calls[0][0].matchActions).not.toHaveProperty(
      locB.itemId,
    );
    expect(onSave.mock.calls[0][0].renames).toEqual({});
  });
});
