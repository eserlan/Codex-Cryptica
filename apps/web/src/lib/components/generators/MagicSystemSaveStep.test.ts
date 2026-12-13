/** @vitest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import {
  buildMagicSystemSavePlan,
  generateMagicSystemLocal,
  type MagicSystemSavePlan,
} from "generator-engine/public-magic-system";
import MagicSystemSaveStep from "./MagicSystemSaveStep.svelte";

function makePlan(
  opts: {
    collisions?: boolean;
    source?: { entityId: string; entityType: string };
  } = {},
): MagicSystemSavePlan {
  const out = generateMagicSystemLocal(
    {
      genre: "Classic Fantasy",
      designApproach: "Hybrid (Structured Craft, Uncanny Edges)",
    },
    () => 0,
  );
  const doc = out.magicSystem!;
  const existingTitles = opts.collisions
    ? new Map([
        [doc.title.toLowerCase(), "ent-sys"],
        [doc.institution.title.toLowerCase(), "ent-inst"],
        [doc.resource.title.toLowerCase(), "ent-res"],
      ])
    : new Map<string, string>();
  return buildMagicSystemSavePlan(doc, {
    existingTitles,
    source: opts.source,
  });
}

function renderStep(
  plan: MagicSystemSavePlan,
  extra: Record<string, unknown> = {},
) {
  const onSave = vi.fn();
  const onCancel = vi.fn();
  render(MagicSystemSaveStep, {
    props: { plan, busy: false, onSave, onCancel, ...extra },
  });
  return { onSave, onCancel };
}

describe("MagicSystemSaveStep", () => {
  it("ticks institution and resource by default and emits updated toggles on Save", async () => {
    const plan = makePlan();
    const { onSave } = renderStep(plan);

    const instCheckbox = screen.getByRole("checkbox", {
      name: new RegExp(plan.institution.draft.title),
    }) as HTMLInputElement;
    const resCheckbox = screen.getByRole("checkbox", {
      name: new RegExp(plan.resource.draft.title),
    }) as HTMLInputElement;
    expect(instCheckbox.checked).toBe(true);
    expect(resCheckbox.checked).toBe(true);

    await fireEvent.click(instCheckbox);
    await fireEvent.click(
      screen.getByRole("button", { name: /^Save to Vault$/i }),
    );

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0]).toMatchObject({
      saveInstitution: false,
      saveResource: true,
    });
  });

  it("surfaces collision rename inputs and emits trimmed replacement titles", async () => {
    const plan = makePlan({ collisions: true });
    const { onSave } = renderStep(plan);

    expect(
      screen.getByText(/An entry with this name already exists/i),
    ).toBeTruthy();

    await fireEvent.input(
      screen.getByLabelText(new RegExp(`Rename ${plan.system.title}`)),
      { target: { value: "  Renamed System  " } },
    );
    await fireEvent.input(
      screen.getByLabelText(
        new RegExp(`Rename ${plan.institution.draft.title}`),
      ),
      { target: { value: "Renamed Order" } },
    );
    await fireEvent.input(
      screen.getByLabelText(new RegExp(`Rename ${plan.resource.draft.title}`)),
      { target: { value: "Renamed Focus" } },
    );
    await fireEvent.click(
      screen.getByRole("button", { name: /^Save to Vault$/i }),
    );

    expect(onSave.mock.calls[0][0].renames).toEqual({
      system: "Renamed System",
      institution: "Renamed Order",
      resource: "Renamed Focus",
    });
  });

  it("renders contextual source link controls, handles Back, and disables controls while busy", async () => {
    const plan = makePlan({
      source: { entityId: "src-loc", entityType: "location" },
    });
    const { onSave, onCancel } = renderStep(plan);

    const sourceSelect = screen.getByLabelText(
      /Relationship label/i,
    ) as HTMLSelectElement;
    const chosenAlt =
      sourceSelect.options[1]?.value ?? sourceSelect.options[0].value;
    await fireEvent.change(sourceSelect, { target: { value: chosenAlt } });
    await fireEvent.click(screen.getByRole("button", { name: /^Back$/i }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();

    await fireEvent.click(
      screen.getByRole("button", { name: /^Save to Vault$/i }),
    );
    expect(onSave.mock.calls[0][0].sourceLabel).toBe(chosenAlt);
  });

  it("disables Save and Back when busy", () => {
    const plan = makePlan();
    renderStep(plan, { busy: true });

    expect(
      (screen.getByRole("button", { name: /Saving/i }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: /^Back$/i }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
});
