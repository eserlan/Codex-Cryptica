/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import type { Component, ComponentProps } from "svelte";
import GeneratorFormThemeHarness from "./test-fixtures/GeneratorFormThemeHarness.svelte";
import GeneratorPageFormFields from "./GeneratorPageFormFields.svelte";
import GeneratorCoreFormFields from "./GeneratorCoreFormFields.svelte";
import GeneratorSocialFormFields from "./GeneratorSocialFormFields.svelte";
import GeneratorIdentityFormFields from "./GeneratorIdentityFormFields.svelte";
import GeneratorStoryFormFields from "./GeneratorStoryFormFields.svelte";
import GeneratorWorldFormFields from "./GeneratorWorldFormFields.svelte";
import type {
  CuratedSelectionProvenance,
  GeneratorPageFormProps,
} from "./generator-page-form-props";
import { captureGenerator } from "./generator-artwork-subjects";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine";
import { createCharacterDefaults } from "./generator-page-character-defaults";
import { createSettingDefaults } from "./generator-page-setting-defaults";
import { createAdventureDefaults } from "./generator-page-adventure-defaults";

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

const groups = [
  {
    name: "core",
    component: GeneratorCoreFormFields,
    slug: "faction",
    state: "faction",
  },
  {
    name: "social",
    component: GeneratorSocialFormFields,
    slug: "rumour",
    state: "rumour",
  },
  {
    name: "identity",
    component: GeneratorIdentityFormFields,
    slug: "ship-generator",
    state: "ship",
  },
  {
    name: "story",
    component: GeneratorStoryFormFields,
    slug: "adventure-generator",
    state: "adventure",
  },
  {
    name: "world",
    component: GeneratorWorldFormFields,
    slug: "creature",
    state: "creature",
  },
] as const;

for (const { name, component, slug, state } of groups) {
  describe(`${name} form group`, () => {
    it("binds edited context and forwards Surprise Me", async () => {
      const props = createProps(slug);
      render<Component<GeneratorPageFormProps>>(component, { props });
      await fireEvent.input(
        screen.getByRole("textbox", { name: /(campaign|world) context/i }),
        {
          target: { value: "The old harbour" },
        },
      );
      expect(props[state].campaignContext).toBe("The old harbour");
      await fireEvent.click(
        screen.getByRole("button", { name: "Surprise Me" }),
      );
      expect(props.trigger).toHaveBeenCalledOnce();
    });

    it("renders nothing for a slug outside its responsibility", () => {
      const { container } = render<Component<GeneratorPageFormProps>>(
        component,
        {
          props: createProps("unknown"),
        },
      );
      expect(
        container.querySelector("input, select, textarea, button"),
      ).toBeNull();
    });
  });
}

describe("generator form composition", () => {
  it("retains the shared public prop contract", () => {
    expectTypeOf<
      ComponentProps<typeof GeneratorPageFormFields>
    >().toEqualTypeOf<GeneratorPageFormProps>();
  });

  it.each([
    "npc",
    "settlement",
    "magic-item",
    "item",
    "minor-magic-item",
    "artifact-generator",
    "magic-system",
    "faction",
    "faction-roster",
    "quest",
    "holiday",
    "tome",
    "personality",
    "rumour",
    "encounter",
    "puzzle",
    "council-vote",
    "heist",
    "secret-society",
    "kingdom",
    "nation",
    "social-hub",
    "tavern",
    "vampire-clan",
    "nomad-clan",
    "dark-fantasy-faction",
    "urban-fantasy-faction",
    "names",
    "fantasy-names",
    "dnd-npc",
    "pantheon-generator",
    "god-generator",
    "ship-generator",
    "language-generator",
    "news-sheet-generator",
    "dungeon-generator",
    "adventure-generator",
    "adventure-idea-generator",
    "one-shot-adventure-generator",
    "point-crawl",
    "business",
    "plot-twist-generator",
    "bbeg-generator",
    "comic-book-event-generator",
    "origin-generator",
    "villain-scheme-generator",
    "mystery-investigation",
    "world",
    "star-system",
    "constellation",
    "alien-race",
    "creature",
  ])("renders controls for %s", async (slug) => {
    const { container } = render(GeneratorPageFormFields, {
      props: createProps(slug),
    });
    await waitFor(() =>
      expect(container.querySelector("select, input, textarea")).toBeTruthy(),
    );
  });

  it.each([
    ["tome", "tome"],
    ["magic-system", "magicSystem"],
    ["point-crawl", "pointCrawl"],
    ["business", "business"],
  ] as const)(
    "renders nothing when optional %s state is missing",
    async (slug, key) => {
      const props = createProps(slug);
      props[key] = undefined;
      const { container } = render(GeneratorPageFormFields, { props });
      await vi.dynamicImportSettled();
      expect(
        container.querySelector("input, select, textarea, button"),
      ).toBeNull();
    },
  );

  it("renders nothing for an unknown slug", async () => {
    const { container } = render(GeneratorPageFormFields, {
      props: createProps("unknown"),
    });
    await vi.dynamicImportSettled();
    expect(
      container.querySelector("input, select, textarea, button"),
    ).toBeNull();
  });

  it.each([
    [
      "magic-system",
      "magicSystem",
      "onMagicSystemGenreChange",
      "Choose a vibe",
    ],
    ["personality", "personality", "onPersonalityGenreChange", "Choose a vibe"],
    ["rumour", "rumour", "onRumourGenreChange", "Genre"],
    ["puzzle", "puzzle", "onPuzzleGenreChange", "Genre"],
    ["business", "business", "onBusinessGenreChange", "Genre / Setting"],
    ["ship-generator", "ship", "onShipGenreChange", "Genre"],
    ["world", "world", "onWorldGenreChange", "Genre / Tone"],
    ["star-system", "starSystem", "onStarSystemGenreChange", "Genre"],
    ["alien-race", "alienRace", "onAlienRaceGenreChange", "Genre"],
    ["creature", "creature", "onCreatureGenreChange", "Genre / Theme"],
  ] as const)(
    "forwards %s genre edits to its state and callback only",
    async (slug, state, callback, label) => {
      const props = createProps(slug);
      render(GeneratorPageFormFields, { props });
      const select = (await screen.findByRole("combobox", {
        name: label,
      })) as HTMLSelectElement;
      const nextGenre = Array.from(select.options).find(
        (option) => option.value !== select.value && option.value !== "custom",
      )!.value;
      await fireEvent.change(select, { target: { value: nextGenre } });
      expect(props[state]!.genre).toBe(nextGenre);
      expect(props[callback]).toHaveBeenCalledExactlyOnceWith(nextGenre);
      for (const key of Object.keys(
        props,
      ) as (keyof GeneratorPageFormProps)[]) {
        if (/^on[A-Z]/.test(key) && key !== callback) {
          expect(props[key]).not.toHaveBeenCalled();
        }
      }
    },
  );

  it.each([
    "faction",
    "encounter",
    "names",
    "adventure-generator",
    "constellation",
  ])("binds the %s theme back to the caller", async (slug) => {
    render(GeneratorFormThemeHarness, {
      props: { formProps: createProps(slug) },
    });
    await fireEvent.change(
      await screen.findByRole("combobox", {
        name: slug === "constellation" ? "Genre" : "Choose a vibe",
      }),
      {
        target: { value: "Cyberpunk / Corporate" },
      },
    );
    expect(screen.getByLabelText("Active theme").textContent).toBe(
      "Cyberpunk / Corporate",
    );
  });

  it("preserves the fixed fantasy theme and resets name-form disclosure on route changes", async () => {
    const formProps = createProps("names");
    const view = render(GeneratorPageFormFields, { props: formProps });
    expect(
      await screen.findByRole("combobox", { name: "Choose a vibe" }),
    ).toBeTruthy();
    await view.rerender({ ...formProps, slug: "fantasy-names" });
    expect(
      screen.queryByRole("combobox", { name: "Choose a vibe" }),
    ).toBeNull();
    const cultures = Array.from(
      (
        (await screen.findByRole("combobox", {
          name: "Culture / Style",
        })) as HTMLSelectElement
      ).options,
    ).map((option) => option.value);
    expect(cultures).toContain("High Elf");
    expect(cultures).not.toContain("Sailor's Nickname");
    const details = view.container.querySelector("details")!;
    details.open = true;
    await view.rerender({ ...formProps, slug: "names" });
    await view.rerender({ ...formProps, slug: "fantasy-names" });
    expect(view.container.querySelector("details")!.open).toBe(false);
  });

  it("keeps Surprise Me disabled while the social form is busy", async () => {
    const props = createProps("urban-fantasy-faction");
    props.isBusy = true;
    render(GeneratorPageFormFields, { props });
    const button = (await screen.findByRole("button", {
      name: "Surprise Me",
    })) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    await fireEvent.click(button);
    expect(props.trigger).not.toHaveBeenCalled();
  });

  it("reports custom vs built-in provenance for npc selections even when custom text matches a built-in role", async () => {
    const props = createProps("npc");
    props.activeTheme = "Cyberpunk / Corporate";
    props.npc.theme = "Cyberpunk / Corporate";
    const curatedSelections: CuratedSelectionProvenance = {
      npc: { role: false, ancestry: false },
    };
    props.onCustomSelectionChange = (group, field, isCustom) => {
      if (group === "npc" && (field === "role" || field === "ancestry")) {
        curatedSelections.npc = {
          ...curatedSelections.npc,
          [field]: !isCustom,
        };
      }
    };
    render(GeneratorFormThemeHarness, { props: { formProps: props } });

    const roleSelect = (await screen.findByLabelText(
      "Choose their role",
    )) as HTMLSelectElement;
    await fireEvent.change(roleSelect, { target: { value: "Netrunner" } });
    expect(curatedSelections.npc?.role).toBe(true);
    expect(screen.getByLabelText("NPC role").textContent).toBe("Netrunner");

    const output = {
      title: "Zero",
      summary: "Runner.",
      lore: "",
      content: "Zero enters the grid.",
      labels: [],
      visualCues: ["hooded"],
    } as unknown as GeneratorOutput;
    const projectCurated = captureGenerator(
      "npc",
      {
        ...props,
        npc: { ...props.npc, role: "Netrunner" },
        curatedSelections,
      } as never,
      "Cyberpunk / Corporate",
    )!;
    expect(projectCurated(output)?.subjects[0]?.cues).toContain("netrunner");

    await fireEvent.change(roleSelect, { target: { value: "__custom__" } });
    const customInput = screen.getByLabelText(
      "Choose their role (Own option)",
    ) as HTMLInputElement;
    await fireEvent.input(customInput, { target: { value: "Netrunner" } });
    expect(curatedSelections.npc?.role).toBe(false);

    const projectCustom = captureGenerator(
      "npc",
      {
        ...props,
        npc: { ...props.npc, role: "Netrunner" },
        curatedSelections,
      } as never,
      "Cyberpunk / Corporate",
    )!;
    expect(projectCustom(output)?.subjects[0]?.cues).toEqual([
      "human",
      "hooded",
    ]);
    expect(
      projectCustom({
        ...output,
        visualCues: ["netrunner", "hooded"],
      } as GeneratorOutput)?.subjects[0]?.cues,
    ).toEqual(["human", "netrunner", "hooded"]);
  });
});
