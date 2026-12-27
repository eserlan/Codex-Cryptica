/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GeneratorPageFormProps } from "./generator-page-form-props";
import type { FormComponent } from "./generator-page-form-loader";
import { createCharacterDefaults } from "./generator-page-character-defaults";
import { createSettingDefaults } from "./generator-page-setting-defaults";
import { createAdventureDefaults } from "./generator-page-adventure-defaults";

const { getCachedFormComponent, hasFormLoader, loadFormComponent } = vi.hoisted(
  () => ({
    getCachedFormComponent: vi.fn<() => FormComponent | null>(() => null),
    hasFormLoader: vi.fn<(slug: string) => boolean>(() => true),
    loadFormComponent: vi.fn<(slug: string) => Promise<FormComponent>>(),
  }),
);

vi.mock("./generator-page-form-loader", () => ({
  getCachedFormComponent,
  hasFormLoader,
  loadFormComponent,
}));

import GeneratorPageFormFields from "./GeneratorPageFormFields.svelte";

function createProps(slug: string): GeneratorPageFormProps {
  return {
    ...createCharacterDefaults(slug, { npcContext: "", factionContext: "" }),
    ...createSettingDefaults(null),
    ...createAdventureDefaults({ questPremise: "" }),
    slug,
    activeTheme: "Classic Fantasy",
    isBusy: false,
    trigger: vi.fn(),
    onPersonalityGenreChange: vi.fn(),
    onBusinessGenreChange: vi.fn(),
    onMagicSystemGenreChange: vi.fn(),
    onRumourGenreChange: vi.fn(),
    onPuzzleGenreChange: vi.fn(),
    onShipGenreChange: vi.fn(),
    onWorldGenreChange: vi.fn(),
    onStarSystemGenreChange: vi.fn(),
    onAlienRaceGenreChange: vi.fn(),
    onCreatureGenreChange: vi.fn(),
  };
}

describe("GeneratorPageFormFields async states and cancellation", () => {
  beforeEach(() => {
    getCachedFormComponent.mockReset().mockReturnValue(null);
    hasFormLoader.mockReset().mockReturnValue(true);
    loadFormComponent.mockReset();
  });

  it("shows a loading status, handles load failure with an inline retry alert, and recovers on retry", async () => {
    let rejectFirst!: (err: Error) => void;
    loadFormComponent
      .mockImplementationOnce(
        () =>
          new Promise<FormComponent>((_, reject) => {
            rejectFirst = reject;
          }),
      )
      .mockImplementationOnce(
        async () => (await import("./FactionFormFields.svelte")).default,
      );

    render(GeneratorPageFormFields, { props: createProps("faction") });

    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Loading generator options");

    rejectFirst(new Error("network offline"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Generator options could not load.");

    await fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(
      await screen.findByRole(
        "combobox",
        { name: "Choose a vibe" },
        { timeout: 5000 },
      ),
    ).toBeTruthy();
    expect(loadFormComponent).toHaveBeenCalledTimes(2);
  });

  it("discards stale out-of-order form resolutions on rapid slug switching", async () => {
    let resolveSettlement!: (c: FormComponent) => void;
    let resolveQuest!: (c: FormComponent) => void;

    loadFormComponent.mockImplementation((targetSlug: string) => {
      if (targetSlug === "settlement") {
        return new Promise<FormComponent>((resolve) => {
          resolveSettlement = resolve;
        });
      }
      if (targetSlug === "quest") {
        return new Promise<FormComponent>((resolve) => {
          resolveQuest = resolve;
        });
      }
      return Promise.reject(new Error(`Unexpected slug: ${targetSlug}`));
    });

    const view = render(GeneratorPageFormFields, {
      props: createProps("settlement"),
    });
    await view.rerender(createProps("quest"));

    const [settlementComp, questComp] = await Promise.all([
      import("./SettlementFormFields.svelte").then((m) => m.default),
      import("./QuestFormFields.svelte").then((m) => m.default),
    ]);

    // Resolve the newer request first, then resolve the stale earlier one.
    resolveQuest(questComp);
    expect(await screen.findByRole("combobox", { name: "Scope" })).toBeTruthy();

    resolveSettlement(settlementComp);
    await waitFor(() => {
      expect(
        screen.queryByRole("combobox", { name: "Primary function" }),
      ).toBeNull();
    });
    expect(screen.getByRole("combobox", { name: "Scope" })).toBeTruthy();
  });
});
