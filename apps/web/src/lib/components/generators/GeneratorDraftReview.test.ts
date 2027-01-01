/** @vitest-environment jsdom */

import { tick } from "svelte";
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { businessGeneratorOutput } from "generator-engine/business-output";
import { generateBusinessLocal } from "generator-engine/business-local";
import { generateMagicSystemLocal } from "generator-engine/public-magic-system";
import { generateOneShotLocal } from "generator-engine/public-one-shot";
import type { ExistingEntitySummary } from "@codex/adventure-engine/materialiser";
import type { GeneratedDraft } from "generator-engine";
import type { OneShotAdventure } from "generator-engine/one-shot-types";
import { buildOneShotMaterialisePlan } from "#lib/services/generators/one-shot-materialise-save.js";
import GeneratorDraftReview from "./GeneratorDraftReview.svelte";
import OneShotDraftReview from "./OneShotDraftReview.svelte";

function dungeonDraft(overrides: Partial<GeneratedDraft> = {}): GeneratedDraft {
  return {
    title: "The Observatory of Weeping Veins",
    entityType: "location",
    summary: "A contested subterranean sanctuary.",
    content:
      "## History & Original Purpose\nScholars carved the sanctuary into mithril veins.\n\n## Key Sectors & Layout\n### The Gallery\nEchoing halls descend beneath the observatory.",
    lore: "### Dungeon Layout\nThe Observatory → The Gallery\n\n### Central Secret / Boss Mystery\nThe archmages remain within the mithril.",
    labels: ["dungeon", "location"],
    sourceGeneratorId: "dungeon",
    templateApplied: false,
    ...overrides,
  };
}

const categories = [{ id: "location", label: "Location" }] as never;

describe("GeneratorDraftReview", () => {
  it("renders the complete dungeon document and GM reference separately", () => {
    render(GeneratorDraftReview, {
      props: {
        draft: dungeonDraft(),
        categories,
        saving: false,
        onsave: vi.fn(),
        onback: vi.fn(),
      },
    });

    expect(screen.getByText("Summary")).toBeTruthy();
    expect(screen.getByText("Content")).toBeTruthy();
    expect(screen.getByText("GM Reference")).toBeTruthy();
    expect(screen.getByText("History & Original Purpose")).toBeTruthy();
    expect(
      screen.getByText("The archmages remain within the mithril."),
    ).toBeTruthy();
  });

  it("does not show an empty Content section for legacy drafts", () => {
    render(GeneratorDraftReview, {
      props: {
        draft: dungeonDraft({ content: undefined }),
        categories,
        saving: false,
        onsave: vi.fn(),
        onback: vi.fn(),
      },
    });

    expect(screen.queryByText("Content")).toBeNull();
    expect(screen.getByText("GM Reference")).toBeTruthy();
  });

  it("labels dungeon locations with the active theme term", () => {
    render(GeneratorDraftReview, {
      props: {
        draft: dungeonDraft(),
        categories,
        themeId: "pirate",
        saving: false,
        onsave: vi.fn(),
        onback: vi.fn(),
      },
    });

    expect(
      screen.getByRole("option", { name: "Location (Hideout)" }),
    ).toBeTruthy();
  });

  it("keeps the ordinary location label for non-dungeon drafts", () => {
    render(GeneratorDraftReview, {
      props: {
        draft: dungeonDraft({ sourceGeneratorId: "settlement" }),
        categories,
        themeId: "scifi",
        saving: false,
        onsave: vi.fn(),
        onback: vi.fn(),
      },
    });

    expect(screen.getByRole("option", { name: "Location" })).toBeTruthy();
    expect(
      screen.queryByRole("option", { name: "Location (Facility)" }),
    ).toBeNull();
  });

  it("shows the explicitly selected naming language in review", () => {
    render(GeneratorDraftReview, {
      props: {
        draft: dungeonDraft({
          sourceGeneratorId: "settlement",
          primaryLanguageId: "l1",
          primaryLanguageTitle: "Lemari",
        }),
        categories,
        saving: false,
        onsave: vi.fn(),
        onback: vi.fn(),
      },
    });

    expect(
      screen.getByTestId("primary-language-context").textContent,
    ).toContain("Naming language: Lemari");
  });

  it("shows and invokes the Plot Twist handoff action", async () => {
    const onGeneratePlotTwist = vi.fn();
    render(GeneratorDraftReview, {
      props: {
        draft: dungeonDraft({ labels: ["rpg-quest"] }),
        categories,
        saving: false,
        onsave: vi.fn(),
        onback: vi.fn(),
        onGeneratePlotTwist,
      },
    });

    const button = screen.getByTestId("generate-plot-twist-from-quest");
    expect(button.getAttribute("disabled")).toBeNull();
    await fireEvent.click(button);
    expect(onGeneratePlotTwist).toHaveBeenCalledOnce();
  });

  it("shows and invokes the Boss handoff action for delve drafts", async () => {
    const onGenerateBoss = vi.fn();
    render(GeneratorDraftReview, {
      props: {
        draft: dungeonDraft({ labels: ["dungeon", "delve"] }),
        categories,
        saving: false,
        onsave: vi.fn(),
        onback: vi.fn(),
        onGenerateBoss,
      },
    });

    const button = screen.getByTestId("generate-boss-from-dungeon");
    expect(button.getAttribute("disabled")).toBeNull();
    await fireEvent.click(button);
    expect(onGenerateBoss).toHaveBeenCalledOnce();
  });

  it("disables the Boss handoff while saving", () => {
    render(GeneratorDraftReview, {
      props: {
        draft: dungeonDraft({ labels: ["dungeon", "delve"] }),
        categories,
        saving: true,
        onsave: vi.fn(),
        onback: vi.fn(),
        onGenerateBoss: vi.fn(),
      },
    });

    expect(
      screen.getByTestId("generate-boss-from-dungeon").getAttribute("disabled"),
    ).not.toBeNull();
  });

  it("shows in-vault context provenance when present", () => {
    render(GeneratorDraftReview, {
      props: {
        draft: dungeonDraft({
          contextProvenance: [
            { id: "e1", title: "Silver Keep" },
            { id: "e2", title: "Lord Varis" },
          ],
        }),
        categories,
        saving: false,
        onsave: vi.fn(),
        onback: vi.fn(),
      },
    });

    const badge = screen.getByTestId("in-vault-provenance");
    expect(badge.textContent).toContain("Used context:");
    expect(badge.textContent).toContain("Silver Keep");
    expect(badge.textContent).toContain("Lord Varis");
  });

  it("omits in-vault context provenance when absent", () => {
    render(GeneratorDraftReview, {
      props: {
        draft: dungeonDraft({ contextProvenance: undefined }),
        categories,
        saving: false,
        onsave: vi.fn(),
        onback: vi.fn(),
      },
    });

    expect(screen.queryByTestId("in-vault-provenance")).toBeNull();
  });

  describe("spoiler shield (solo play)", () => {
    const adventure = () =>
      dungeonDraft({
        title: "The Drowned Bell",
        sourceGeneratorId: "adventure",
        summary: "A bell tolls under the harbour.",
        content: "The harbourmaster is the cultist.",
        lore: "The bell wakes the drowned at dawn.",
      });
    const props = (spoilerShield: boolean) => ({
      draft: adventure(),
      categories,
      saving: false,
      onsave: vi.fn(),
      onback: vi.fn(),
      spoilerShield,
    });

    it("keeps the plot hidden but shows the hook until revealed", async () => {
      render(GeneratorDraftReview, { props: props(true) });

      expect(screen.getByText("A bell tolls under the harbour.")).toBeTruthy();
      expect(screen.getByTestId("spoiler-shield")).toBeTruthy();
      expect(
        screen.queryByText("The harbourmaster is the cultist."),
      ).toBeNull();
      expect(screen.queryByText("GM Reference")).toBeNull();

      await fireEvent.click(screen.getByTestId("spoiler-reveal"));

      expect(
        screen.getByText("The harbourmaster is the cultist."),
      ).toBeTruthy();
      expect(screen.getByText("GM Reference")).toBeTruthy();
      expect(screen.queryByTestId("spoiler-shield")).toBeNull();
    });

    it("omits the provenance badge when all entries are hidden until revealed", async () => {
      render(GeneratorDraftReview, {
        props: {
          ...props(true),
          draft: {
            ...adventure(),
            contextProvenance: [
              { id: "hid-1", title: "Hidden Sanctum", visibility: "hidden" },
            ],
          },
        },
      });

      expect(screen.queryByTestId("in-vault-provenance")).toBeNull();
      expect(screen.queryByText("Hidden Sanctum")).toBeNull();

      await fireEvent.click(screen.getByTestId("spoiler-reveal"));
      expect(screen.getByTestId("in-vault-provenance").textContent).toContain(
        "Hidden Sanctum",
      );
    });

    it("omits a hidden primaryLanguageTitle while spoilerShield is active and shows it after revealing", async () => {
      render(GeneratorDraftReview, {
        props: {
          ...props(true),
          draft: {
            ...adventure(),
            primaryLanguageId: "lang-hidden",
            primaryLanguageTitle: "Cipher Tongue",
            primaryLanguageVisibility: "hidden" as const,
          },
        },
      });

      expect(screen.queryByTestId("primary-language-context")).toBeNull();
      expect(screen.queryByText("Cipher Tongue")).toBeNull();

      await fireEvent.click(screen.getByTestId("spoiler-reveal"));
      expect(
        screen.getByTestId("primary-language-context").textContent,
      ).toContain("Cipher Tongue");
    });

    it("keeps a visible primaryLanguageTitle shown while spoilerShield is active", () => {
      render(GeneratorDraftReview, {
        props: {
          ...props(true),
          draft: {
            ...adventure(),
            primaryLanguageId: "lang-vis",
            primaryLanguageTitle: "Lemari",
            primaryLanguageVisibility: "visible" as const,
          },
        },
      });

      expect(
        screen.getByTestId("primary-language-context").textContent,
      ).toContain("Lemari");
    });

    it("still saves the full draft while the plot is hidden", async () => {
      const onsave = vi.fn();
      render(GeneratorDraftReview, {
        props: { ...props(true), onsave },
      });

      await fireEvent.submit(
        screen.getByTestId("spoiler-shield").closest("form")!,
      );

      expect(onsave).toHaveBeenCalledOnce();
      expect(onsave.mock.calls[0][0].content).toBe(
        "The harbourmaster is the cultist.",
      );
    });

    it("shows everything when the shield is off", () => {
      render(GeneratorDraftReview, { props: props(false) });

      expect(
        screen.getByText("The harbourmaster is the cultist."),
      ).toBeTruthy();
    });
  });

  describe("Tales of the Valiant mechanics preview", () => {
    it("renders Game Mechanics section when mechanics bundle is present", () => {
      render(GeneratorDraftReview, {
        props: {
          draft: dungeonDraft({
            mechanics: {
              systemId: "tales-of-the-valiant",
              kind: "tov-quick-npc",
              isHomebrew: false,
              data: {
                cr: "1/2",
                ac: 13,
                hp: 18,
                hitDice: "3d8+3",
                speed: "30 ft.",
                attackName: "Shortsword",
                attackBonus: 3,
                attackFormula: "1d20+3",
                damageFormula: "1d6+1",
                damageType: "piercing",
                luck: 1,
                abilityScores: {
                  str: 10,
                  dex: 12,
                  con: 12,
                  int: 10,
                  wis: 10,
                  cha: 10,
                },
                keySaves: [],
                keySkills: [],
                notes: "",
                isHomebrew: false,
              },
            },
          }),
          categories,
          saving: false,
          onsave: vi.fn(),
          onback: vi.fn(),
        },
      });

      expect(screen.getByText("Game Mechanics")).toBeTruthy();
      expect(screen.getByTestId("generator-mechanics-preview")).toBeTruthy();
      expect(screen.getByText("Tales of the Valiant (BFRD)")).toBeTruthy();
      expect(screen.getByText("Quick NPC")).toBeTruthy();
      expect(screen.getByText("Shortsword")).toBeTruthy();
    });

    it("renders GM review badge when mechanics are flagged as homebrew", () => {
      render(GeneratorDraftReview, {
        props: {
          draft: dungeonDraft({
            mechanics: {
              systemId: "tales-of-the-valiant",
              kind: "tov-quick-npc",
              isHomebrew: true,
              data: {
                cr: "1",
                ac: 14,
                hp: 20,
                hitDice: "4d8",
                speed: "30 ft.",
                attackName: "Dagger",
                attackBonus: 4,
                attackFormula: "1d20+4",
                damageFormula: "1d4+2",
                damageType: "piercing",
                luck: 0,
                abilityScores: {
                  str: 10,
                  dex: 14,
                  con: 10,
                  int: 10,
                  wis: 10,
                  cha: 10,
                },
                keySaves: [],
                keySkills: [],
                notes: "",
                isHomebrew: true,
              },
            },
          }),
          categories,
          saving: false,
          onsave: vi.fn(),
          onback: vi.fn(),
        },
      });

      expect(screen.getByTestId("homebrew-gm-review-badge")).toBeTruthy();
      expect(screen.getByText("GM Review")).toBeTruthy();
    });

    it("renders published BFRD encounter Doom guidance without homebrew badges", () => {
      render(GeneratorDraftReview, {
        props: {
          draft: dungeonDraft({
            sourceGeneratorId: "encounter",
            mechanics: {
              systemId: "tales-of-the-valiant",
              kind: "tov-encounter",
              isHomebrew: false,
              data: {
                qualitativeDifficulty: "Moderate for 4 Level 3 characters",
                recommendedCrRange: "CR 1–2 minions with a CR 3 leader",
                suggestedCreatures: [
                  {
                    name: "Shadow Hound",
                    cr: "1",
                    count: 2,
                    role: "Skirmisher",
                    isHomebrew: false,
                  },
                ],
                tacticalAdvice: "Flank in low light.",
                doomNotes:
                  "Start the encounter with a CR-based GM Doom pool of 2 points. Spend Doom to give a creature advantage on an attack, give a PC disadvantage on a save, or once per encounter recharge or gain one additional use of a limited-use feature.",
                isHomebrew: false,
              },
            },
          }),
          categories,
          saving: false,
          onsave: vi.fn(),
          onback: vi.fn(),
        },
      });

      expect(
        screen.getByText("Encounter Doom Guidance (Optional BFRD Rule)"),
      ).toBeTruthy();
      expect(
        screen.queryByText("Doom Actions & Usage (Boss / High Threat)"),
      ).toBeNull();
      expect(screen.queryByTestId("encounter-doom-homebrew-badge")).toBeNull();
      expect(screen.queryByTestId("homebrew-gm-review-badge")).toBeNull();
    });

    it("renders Homebrew and GM Review badges when encounter Doom guidance includes custom creature spends", () => {
      render(GeneratorDraftReview, {
        props: {
          draft: dungeonDraft({
            sourceGeneratorId: "encounter",
            mechanics: {
              systemId: "tales-of-the-valiant",
              kind: "tov-encounter",
              isHomebrew: false,
              data: {
                qualitativeDifficulty: "Dangerous for 4 Level 3 characters",
                recommendedCrRange: "Single CR 4 boss",
                suggestedCreatures: [
                  {
                    name: "Gloom Caller",
                    cr: "4",
                    count: 1,
                    role: "Boss",
                    isHomebrew: false,
                  },
                ],
                tacticalAdvice: "Hold the altar.",
                doomNotes:
                  "[Homebrew] Spend 2 Doom to summon a Shadow Minion at initiative count 20.",
                isHomebrew: false,
              },
            },
          }),
          categories,
          saving: false,
          onsave: vi.fn(),
          onback: vi.fn(),
        },
      });

      expect(
        screen.getByText("Encounter Doom Guidance (Optional BFRD Rule)"),
      ).toBeTruthy();
      expect(screen.getByTestId("encounter-doom-homebrew-badge")).toBeTruthy();
      expect(screen.getByTestId("homebrew-gm-review-badge")).toBeTruthy();
    });
  });
});

describe("GeneratorDraftReview business drafts", () => {
  async function businessDraft() {
    const doc = generateBusinessLocal({
      genre: "Classic Fantasy",
      businessType: "Blacksmith",
      scale: "established",
    });
    const out = businessGeneratorOutput(doc);
    return {
      doc,
      draft: dungeonDraft({
        title: out.title,
        content: out.content,
        lore: "",
        labels: out.labels,
        sourceGeneratorId: "business",
        business: doc,
      }),
    };
  }

  it("shows the refine panel and the save step, and hides the generic submit", async () => {
    const { draft } = await businessDraft();
    render(GeneratorDraftReview, {
      props: {
        draft,
        categories,
        saving: false,
        onsave: vi.fn(),
        onback: vi.fn(),
      },
    });
    expect(screen.getByTestId("business-review")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Save$/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Open in Editor/ })).toBeNull();
  });

  it("saves the business with its save choices", async () => {
    const { draft } = await businessDraft();
    const onsave = vi.fn();
    render(GeneratorDraftReview, {
      props: { draft, categories, saving: false, onsave, onback: vi.fn() },
    });
    await fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));
    expect(onsave).toHaveBeenCalledTimes(1);
    expect(onsave.mock.calls[0][2].businessChoices).toMatchObject({
      sourceTicked: false,
    });
  });

  it("uses the business name as the title to save, even after the name changed", async () => {
    const { doc, draft } = await businessDraft();
    const renamed = {
      ...doc,
      identity: { ...doc.identity, name: "The Renamed Anvil" },
    };
    const onsave = vi.fn();
    render(GeneratorDraftReview, {
      props: {
        draft: { ...draft, business: renamed },
        categories,
        saving: false,
        onsave,
        onback: vi.fn(),
      },
    });
    await fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));
    expect(onsave.mock.calls[0][0].title).toBe("The Renamed Anvil");
  });
});

describe("GeneratorDraftReview magic-system drafts", () => {
  it("renders MagicSystemSaveStep, hides generic submit, and invokes onsave with choices", async () => {
    const out = generateMagicSystemLocal({
      genre: "Classic Fantasy",
      designApproach: "Hybrid (Structured Craft, Uncanny Edges)",
    });
    const draft = dungeonDraft({
      title: out.title,
      entityType: "note",
      summary: out.summary ?? "",
      content: out.content,
      lore: out.lore ?? "",
      labels: out.labels,
      sourceGeneratorId: "magic-system",
      magicSystem: out.magicSystem,
    });
    const onsave = vi.fn();
    render(GeneratorDraftReview, {
      props: {
        draft,
        categories: [{ id: "note", label: "Note" }] as never,
        saving: false,
        onsave,
        onback: vi.fn(),
        magicSystemSource: { entityId: "src-1", entityType: "note" },
        showRelationshipToggle: true,
      },
    });

    expect(
      screen.getByRole("heading", {
        name: /Save linked entries to your vault/i,
      }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Open in Editor/ })).toBeNull();
    expect(screen.queryByText("Link to source entity")).toBeNull();

    await fireEvent.click(
      screen.getByRole("button", { name: /^Save to Vault$/ }),
    );
    expect(onsave).toHaveBeenCalledTimes(1);
    expect(onsave.mock.calls[0][2].magicSystemChoices).toMatchObject({
      saveInstitution: true,
      saveResource: true,
      sourceTicked: true,
    });
  });
});

describe("GeneratorDraftReview one-shot drafts", () => {
  // The first load of the planner is slow; do it outside the tests' waits.
  beforeAll(async () => {
    await import("@codex/adventure-engine/materialiser");
  });

  it("disables Save while refinement is pending and prevents late refinement from overwriting draft once saving starts (Finding 1)", async () => {
    const out = generateOneShotLocal({ durationHours: 3 });
    const oneShot = out.oneShot!;
    const scene = oneShot.scenes[1];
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

    const draft = dungeonDraft({
      title: out.title,
      entityType: "note",
      summary: out.summary ?? "",
      content: out.content,
      lore: out.lore ?? "",
      labels: out.labels,
      sourceGeneratorId: "one-shot",
      oneShot,
    });

    const { rerender } = render(GeneratorDraftReview, {
      props: {
        draft,
        categories: [{ id: "note", label: "Note" }] as never,
        saving: false,
        oneShotRefineService: { refinePart },
        onsave: vi.fn(),
        onback: vi.fn(),
      },
    });

    const saveButton = screen.getByRole("button", {
      name: /^Save$/i,
    }) as HTMLButtonElement;
    await waitFor(() => expect(saveButton.disabled).toBe(false));

    await fireEvent.click(
      screen.getByRole("button", { name: `Regenerate scene ${scene.title}` }),
    );
    await waitFor(() => expect(capturedSignal).toBeInstanceOf(AbortSignal));
    expect(saveButton.disabled).toBe(true);

    await rerender({
      draft,
      categories: [{ id: "note", label: "Note" }] as never,
      saving: true,
      oneShotRefineService: { refinePart },
      onsave: vi.fn(),
      onback: vi.fn(),
    });
    expect(capturedSignal?.aborted).toBe(true);

    resolveDeferred({
      adventure: {
        ...oneShot,
        title: "Overwritten By Late Refine",
      },
      warnings: [],
      aiFallback: false,
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(draft.oneShot?.title).toBe(oneShot.title);
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe(
      oneShot.title,
    );
  });

  it("debounces buildOneShotMaterialisePlan on edits when existingSummaries exceeds 200 (Finding 7)", async () => {
    vi.useFakeTimers();
    try {
      const adventure = generateOneShotLocal({ durationHours: 3 }).oneShot!;
      const existingSummaries: ExistingEntitySummary[] = Array.from(
        { length: 205 },
        (_, i) => ({
          id: `e-${i}`,
          title: `Vault Entry ${i}`,
          type: "note",
        }),
      );
      const planSpy = vi.fn(buildOneShotMaterialisePlan);
      let current = adventure;

      const { rerender } = render(OneShotDraftReview, {
        props: {
          adventure: current,
          saving: false,
          packageId: "one-shot-debounce",
          existingSummaries,
          planBuilder: planSpy,
          onUpdateAdventure: (next: OneShotAdventure) => {
            current = next;
          },
          onSave: vi.fn(),
          onCancel: vi.fn(),
        },
      });

      for (let i = 0; i < 8; i += 1) await Promise.resolve();
      expect(planSpy).toHaveBeenCalledTimes(1);

      for (const nextTitle of ["First Key", "First Keys", "First Keystone"]) {
        await fireEvent.input(screen.getByLabelText("Title"), {
          target: { value: nextTitle },
        });
        await rerender({
          adventure: current,
          saving: false,
          packageId: "one-shot-debounce",
          existingSummaries,
          planBuilder: planSpy,
          onUpdateAdventure: (next: OneShotAdventure) => {
            current = next;
          },
          onSave: vi.fn(),
          onCancel: vi.fn(),
        });
      }

      expect(planSpy).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(200);
      expect(planSpy).toHaveBeenCalledTimes(2);
      expect(planSpy.mock.calls[1]?.[0].title).toBe("First Keystone");
    } finally {
      vi.useRealTimers();
    }
  });

  it("resets stale collision noteTitle to edited title when editing a colliding title during debounce and saving before it fires", async () => {
    vi.useFakeTimers();
    try {
      const base = generateOneShotLocal({ durationHours: 3 }).oneShot!;
      const collidingAdventure: OneShotAdventure = {
        ...base,
        title: "Vault Entry 0",
      };
      const existingSummaries: ExistingEntitySummary[] = Array.from(
        { length: 205 },
        (_, i) => ({
          id: `e-${i}`,
          title: `Vault Entry ${i}`,
          type: "note",
        }),
      );
      const planSpy = vi.fn(buildOneShotMaterialisePlan);
      const onSave = vi.fn();
      let current = collidingAdventure;

      const { rerender } = render(OneShotDraftReview, {
        props: {
          adventure: current,
          saving: false,
          packageId: "one-shot-collision",
          existingSummaries,
          planBuilder: planSpy,
          onUpdateAdventure: (next: OneShotAdventure) => {
            current = next;
          },
          onSave,
          onCancel: vi.fn(),
        },
      });

      await planSpy.mock.results[0]?.value;
      await tick();
      expect(screen.getByTestId("note-collision-warning")).toBeTruthy();
      await fireEvent.input(screen.getByLabelText("Rename Vault Entry 0"), {
        target: { value: "Stale Collision Rename" },
      });

      await fireEvent.input(screen.getByLabelText("Title"), {
        target: { value: "Fresh Unique Title" },
      });
      await rerender({
        adventure: current,
        saving: false,
        packageId: "one-shot-collision",
        existingSummaries,
        planBuilder: planSpy,
        onUpdateAdventure: (next: OneShotAdventure) => {
          current = next;
        },
        onSave,
        onCancel: vi.fn(),
      });

      // Debounce has not fired yet; click Save immediately.
      expect(planSpy).toHaveBeenCalledTimes(1);
      await fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));
      await planSpy.mock.results[1]?.value;
      await Promise.resolve();
      await Promise.resolve();
      await tick();

      expect(onSave).toHaveBeenCalledOnce();
      expect(onSave.mock.calls[0][0].noteTitle).toBe("Fresh Unique Title");
    } finally {
      vi.useRealTimers();
    }
  });

  it("hides OneShotSaveStep NPC, location, and reuse rows under spoilerShield until revealed", async () => {
    const out = generateOneShotLocal({ durationHours: 3 });
    const oneShot = out.oneShot!;
    const npcName = oneShot.npcs[0]!.name;
    const locName = oneShot.scenes[0]!.location;
    const draft = dungeonDraft({
      title: out.title,
      entityType: "note",
      summary: out.summary ?? "",
      content: out.content,
      lore: out.lore ?? "",
      labels: out.labels,
      sourceGeneratorId: "one-shot",
      oneShot,
    });
    const onsave = vi.fn();

    render(GeneratorDraftReview, {
      props: {
        draft,
        categories: [{ id: "note", label: "Note" }] as never,
        saving: false,
        spoilerShield: true,
        oneShotPackageId: "one-shot-shield-pkg",
        oneShotExistingSummaries: [
          {
            id: "npc-1",
            title: npcName,
            type: "character",
            visibility: "hidden",
          },
          {
            id: "loc-1",
            title: locName,
            type: "location",
            visibility: "hidden",
          },
        ],
        onsave,
        onback: vi.fn(),
      },
    });

    const saveStep = screen.getByTestId("one-shot-save-step");
    expect(screen.getByTestId("spoiler-shield")).toBeTruthy();
    expect(screen.getByTestId("one-shot-save-spoiler-note")).toBeTruthy();
    expect(saveStep.textContent).not.toContain(npcName);
    expect(saveStep.textContent).not.toContain(locName);

    const saveBtn = screen.getByRole("button", {
      name: /^Save$/i,
    }) as HTMLButtonElement;
    await waitFor(() => expect(saveBtn.disabled).toBe(false));
    await fireEvent.click(saveBtn);
    await waitFor(() => expect(onsave).toHaveBeenCalledOnce());
    expect(onsave.mock.calls[0][2].oneShotChoices).toMatchObject({
      gmOnly: true,
    });

    await fireEvent.click(screen.getByTestId("spoiler-reveal"));
    expect(screen.queryByTestId("one-shot-save-spoiler-note")).toBeNull();
    expect(saveStep.textContent).toContain(npcName);
    expect(saveStep.textContent).toContain(locName);
  });
});
