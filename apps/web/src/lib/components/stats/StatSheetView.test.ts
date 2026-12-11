/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Entity } from "schema";

const {
  updateEntity,
  addResult,
  sendResolvedRollMessage,
  vaultState,
  templateState,
} = vi.hoisted(() => ({
  updateEntity: vi.fn(),
  addResult: vi.fn().mockResolvedValue(undefined),
  sendResolvedRollMessage: vi.fn(),
  vaultState: { isGuest: false },
  templateState: {
    categoryDefaults: {} as Record<string, string>,
    allTemplates: [
      {
        id: "builtin-dnd-npc",
        name: "D&D NPC",
        fields: [
          { id: "hp", label: "Hit Points", type: "counter", min: 0, max: 20 },
        ],
      },
    ],
  },
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    get isGuest() {
      return vaultState.isGuest;
    },
    updateEntity,
  },
}));

vi.mock("#lib/stores/stat-sheet-templates.svelte.js", () => ({
  statSheetTemplates: {
    get categoryDefaults() {
      return templateState.categoryDefaults;
    },
    get allTemplates() {
      return templateState.allTemplates;
    },
    cloneTemplateFields: (t: any) => t.fields.map((f: any) => ({ ...f })),
  },
}));

vi.mock("#lib/stores/dice-history.svelte.js", () => ({
  diceHistory: { addResult },
}));

vi.mock("#lib/stores/map-session.svelte.js", () => ({
  mapSession: {
    vttEnabled: true,
    sendResolvedRollMessage,
  },
}));

vi.mock("dice-engine", () => ({
  DiceParser: class {
    parse(formula: string) {
      if (formula.includes("invalid")) throw new Error("Invalid formula");
      return formula;
    }
  },
  diceParser: {
    parse: vi.fn((formula: string) => {
      if (formula.includes("invalid")) throw new Error("Invalid formula");
      return formula;
    }),
  },
  diceEngine: {
    execute: vi.fn(() => ({ total: 17, parts: [] })),
  },
}));

import StatSheetView from "./StatSheetView.svelte";

function buildEntity(overrides: Partial<Entity> = {}): Entity {
  return {
    id: "goblin-1",
    type: "npc",
    title: "Goblin",
    tags: [],
    labels: [],
    aliases: [],
    connections: [],
    content: "",
    statSheet: { fields: [] },
    ...overrides,
  } as Entity;
}

describe("StatSheetView", () => {
  beforeEach(() => {
    updateEntity.mockClear();
    addResult.mockClear();
    sendResolvedRollMessage.mockClear();
    templateState.categoryDefaults = {};
  });

  it("renders an empty state when there are no fields", () => {
    render(StatSheetView, { entity: buildEntity() });
    expect(screen.getByTestId("stat-sheet-empty")).toBeTruthy();
  });

  it("does not show an apply-default button when the category has no default configured", () => {
    render(StatSheetView, { entity: buildEntity() });
    expect(screen.queryByTestId("stat-sheet-apply-default")).toBeNull();
  });

  it("offers to apply the category's configured default template from the empty state", async () => {
    templateState.categoryDefaults = { npc: "builtin-dnd-npc" };
    const entity = buildEntity();
    render(StatSheetView, { entity });

    const button = screen.getByTestId("stat-sheet-apply-default");
    expect(button.textContent).toContain("D&D NPC");

    await fireEvent.click(button);

    expect(updateEntity).toHaveBeenCalledWith("goblin-1", {
      statSheet: {
        templateId: "builtin-dnd-npc",
        fields: [
          { id: "hp", label: "Hit Points", type: "counter", min: 0, max: 20 },
        ],
      },
    });
  });

  it("does not show an apply-default button in guest/read-only mode even when a default is configured", () => {
    templateState.categoryDefaults = { npc: "builtin-dnd-npc" };
    vaultState.isGuest = true;
    try {
      render(StatSheetView, { entity: buildEntity() });
      expect(screen.queryByTestId("stat-sheet-apply-default")).toBeNull();
    } finally {
      vaultState.isGuest = false;
    }
  });

  it("increments a counter field and persists the updated value", async () => {
    const entity = buildEntity({
      statSheet: {
        fields: [
          {
            id: "hp",
            label: "Hit Points",
            type: "counter",
            value: 10,
            max: 20,
          },
        ],
      },
    });
    render(StatSheetView, { entity });

    await fireEvent.click(screen.getByLabelText("Increase Hit Points"));

    expect(updateEntity).toHaveBeenCalledWith("goblin-1", {
      statSheet: {
        templateId: null,
        fields: [
          {
            id: "hp",
            label: "Hit Points",
            type: "counter",
            value: 11,
            max: 20,
          },
        ],
      },
    });
  });

  it("clamps a counter decrement at its min bound", async () => {
    const entity = buildEntity({
      statSheet: {
        fields: [
          { id: "hp", label: "Hit Points", type: "counter", value: 0, min: 0 },
        ],
      },
    });
    render(StatSheetView, { entity });

    await fireEvent.click(screen.getByLabelText("Decrease Hit Points"));

    expect(updateEntity).toHaveBeenCalledWith(
      "goblin-1",
      expect.objectContaining({
        statSheet: expect.objectContaining({
          fields: [expect.objectContaining({ value: 0 })],
        }),
      }),
    );
  });

  it("persists text field edits", async () => {
    const entity = buildEntity({
      statSheet: {
        fields: [
          { id: "conditions", label: "Conditions", type: "text", value: "" },
        ],
      },
    });
    render(StatSheetView, { entity });

    await fireEvent.input(screen.getByDisplayValue(""), {
      target: { value: "Prone" },
    });

    expect(updateEntity).toHaveBeenCalledWith("goblin-1", {
      statSheet: {
        templateId: null,
        fields: [
          {
            id: "conditions",
            label: "Conditions",
            type: "text",
            value: "Prone",
          },
        ],
      },
    });
  });

  it("names every value input after its field for screen readers", () => {
    const entity = buildEntity({
      statSheet: {
        fields: [
          { id: "lineage", label: "Lineage", type: "text", value: "Human" },
          { id: "ac", label: "Armor Class", type: "number", value: 16 },
          { id: "talents", label: "Talents", type: "longtext", value: "" },
        ],
      },
    });
    render(StatSheetView, { entity });

    expect(
      (screen.getByRole("textbox", { name: "Lineage" }) as HTMLInputElement)
        .value,
    ).toBe("Human");
    expect(
      (
        screen.getByRole("spinbutton", {
          name: "Armor Class",
        }) as HTMLInputElement
      ).value,
    ).toBe("16");
    expect(screen.getByRole("textbox", { name: "Talents" }).tagName).toBe(
      "TEXTAREA",
    );
  });

  it("rolls a dice field and broadcasts the result to the VTT session", async () => {
    const entity = buildEntity({
      statSheet: {
        fields: [
          { id: "atk", label: "Attack", type: "dice", formula: "1d20+5" },
        ],
      },
    });
    render(StatSheetView, { entity });

    await fireEvent.click(screen.getByLabelText("Roll Attack"));

    expect(addResult).toHaveBeenCalled();
    expect(sendResolvedRollMessage).toHaveBeenCalledWith(
      "Attack: 1d20+5",
      expect.objectContaining({ total: 17 }),
    );
    // Roll results are shown only in VTT chat, not inline on the stat sheet.
    expect(screen.queryByTestId("stat-sheet-dice-result")).toBeNull();
  });

  it("shows no inline error for an invalid dice formula (result goes to chat only)", async () => {
    const entity = buildEntity({
      statSheet: {
        fields: [
          { id: "atk", label: "Attack", type: "dice", formula: "invalid+d" },
        ],
      },
    });
    render(StatSheetView, { entity });

    await fireEvent.click(screen.getByLabelText("Roll Attack"));

    // No inline result element — error is swallowed silently (formula errors reach chat if VTT is active).
    expect(screen.queryByTestId("stat-sheet-dice-result")).toBeNull();
  });

  it("collapses and expands fields under a heading section", async () => {
    const entity = buildEntity({
      statSheet: {
        fields: [
          { id: "sec", label: "Combat", type: "heading", collapsed: false },
          { id: "hp", label: "Hit Points", type: "counter", value: 10 },
        ],
      },
    });
    render(StatSheetView, { entity });

    expect(screen.getByTestId("stat-sheet-counter")).toBeTruthy();

    await fireEvent.click(screen.getByTestId("stat-sheet-heading"));

    expect(updateEntity).toHaveBeenCalledWith("goblin-1", {
      statSheet: {
        templateId: null,
        fields: [
          { id: "sec", label: "Combat", type: "heading", collapsed: true },
          { id: "hp", label: "Hit Points", type: "counter", value: 10 },
        ],
      },
    });
  });

  it("hides fields under an already-collapsed heading", () => {
    const entity = buildEntity({
      statSheet: {
        fields: [
          { id: "sec", label: "Combat", type: "heading", collapsed: true },
          { id: "hp", label: "Hit Points", type: "counter", value: 10 },
        ],
      },
    });
    render(StatSheetView, { entity });

    expect(screen.queryByTestId("stat-sheet-counter")).toBeNull();
  });

  it("disables controls and hides the layout editor link in guest/read-only mode", async () => {
    vaultState.isGuest = true;
    try {
      const entity = buildEntity({
        statSheet: {
          fields: [
            { id: "hp", label: "Hit Points", type: "counter", value: 10 },
          ],
        },
      });
      render(StatSheetView, { entity });

      expect(
        (screen.getByLabelText("Increase Hit Points") as HTMLButtonElement)
          .disabled,
      ).toBe(true);
      expect(screen.queryByTestId("stat-sheet-edit-layout")).toBeNull();
    } finally {
      vaultState.isGuest = false;
    }
  });

  it("self-heals duplicate field ids (e.g. from appending two built-in templates that both used the same id) by regenerating and persisting unique ids", async () => {
    const entity = buildEntity({
      statSheet: {
        fields: [
          { id: "hp", label: "Hit Points", type: "counter", value: 10 },
          { id: "ac", label: "Armor Class", type: "number", value: 15 },
          { id: "hp", label: "Hit Points", type: "counter", value: 24 },
        ],
      },
    });

    const deterministicIdGenerator = { uuid: () => "healed-id-123" };
    render(StatSheetView, { entity, idGenerator: deterministicIdGenerator });

    await vi.waitFor(() => expect(updateEntity).toHaveBeenCalled());

    const [, payload] = updateEntity.mock.calls[0];
    const ids = payload.statSheet.fields.map((f: { id: string }) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    // The first occurrence keeps its original id; only the later duplicate
    // is reassigned, so existing per-field state isn't churned unnecessarily.
    expect(payload.statSheet.fields[0].id).toBe("hp");
    expect(payload.statSheet.fields[2].id).not.toBe("hp");
  });

  it("uses the injected idGenerator to regenerate duplicate field ids", async () => {
    const idGenerator = { uuid: vi.fn().mockReturnValue("fixed-id") };
    const entity = buildEntity({
      statSheet: {
        fields: [
          { id: "hp", label: "Hit Points", type: "counter", value: 10 },
          { id: "hp", label: "Hit Points", type: "counter", value: 24 },
        ],
      },
    });

    render(StatSheetView, { entity, idGenerator });

    await vi.waitFor(() => expect(updateEntity).toHaveBeenCalled());

    expect(idGenerator.uuid).toHaveBeenCalled();
    const [, payload] = updateEntity.mock.calls[0];
    expect(payload.statSheet.fields[1].id).toBe("field-fixed-id");
  });

  it("toggles a counter field's favorite flag and persists it", async () => {
    const entity = buildEntity({
      statSheet: {
        fields: [{ id: "hp", label: "Hit Points", type: "counter", value: 10 }],
      },
    });
    render(StatSheetView, { entity });

    await fireEvent.click(
      screen.getByLabelText("Pin Hit Points to token quick stats"),
    );

    expect(updateEntity).toHaveBeenCalledWith("goblin-1", {
      statSheet: {
        templateId: null,
        fields: [
          {
            id: "hp",
            label: "Hit Points",
            type: "counter",
            value: 10,
            favorite: true,
          },
        ],
      },
    });
  });

  it("toggles a dice field's favorite flag and persists it", async () => {
    const entity = buildEntity({
      statSheet: {
        fields: [
          { id: "atk", label: "Attack", type: "dice", formula: "1d20+5" },
        ],
      },
    });
    render(StatSheetView, { entity });

    await fireEvent.click(
      screen.getByLabelText("Pin Attack to token quick stats"),
    );

    expect(updateEntity).toHaveBeenCalledWith("goblin-1", {
      statSheet: {
        templateId: null,
        fields: [
          {
            id: "atk",
            label: "Attack",
            type: "dice",
            formula: "1d20+5",
            favorite: true,
          },
        ],
      },
    });
  });

  it("sets a counter field as the token health bar", async () => {
    const entity = buildEntity({
      statSheet: {
        fields: [{ id: "hp", label: "Hit Points", type: "counter", value: 10 }],
      },
    });
    render(StatSheetView, { entity });

    await fireEvent.click(
      screen.getByLabelText("Show Hit Points as the token health bar"),
    );

    expect(updateEntity).toHaveBeenCalledWith("goblin-1", {
      statSheet: {
        templateId: null,
        fields: [
          {
            id: "hp",
            label: "Hit Points",
            type: "counter",
            value: 10,
            barField: true,
          },
        ],
      },
    });
  });

  it("only allows one counter field to be the bar field at a time", async () => {
    const entity = buildEntity({
      statSheet: {
        fields: [
          {
            id: "hp",
            label: "Hit Points",
            type: "counter",
            value: 10,
            barField: true,
          },
          { id: "mp", label: "Magic Points", type: "counter", value: 5 },
        ],
      },
    });
    render(StatSheetView, { entity });

    await fireEvent.click(
      screen.getByLabelText("Show Magic Points as the token health bar"),
    );

    expect(updateEntity).toHaveBeenCalledWith("goblin-1", {
      statSheet: {
        templateId: null,
        fields: [
          {
            id: "hp",
            label: "Hit Points",
            type: "counter",
            value: 10,
            barField: false,
          },
          {
            id: "mp",
            label: "Magic Points",
            type: "counter",
            value: 5,
            barField: true,
          },
        ],
      },
    });
  });

  it("clears the bar field when toggling it off", async () => {
    const entity = buildEntity({
      statSheet: {
        fields: [
          {
            id: "hp",
            label: "Hit Points",
            type: "counter",
            value: 10,
            barField: true,
          },
        ],
      },
    });
    render(StatSheetView, { entity });

    await fireEvent.click(
      screen.getByLabelText("Stop showing Hit Points as the token health bar"),
    );

    expect(updateEntity).toHaveBeenCalledWith("goblin-1", {
      statSheet: {
        templateId: null,
        fields: [
          {
            id: "hp",
            label: "Hit Points",
            type: "counter",
            value: 10,
            barField: false,
          },
        ],
      },
    });
  });

  it("does not add a bar toggle to non-counter fields", () => {
    const entity = buildEntity({
      statSheet: {
        fields: [
          { id: "atk", label: "Attack", type: "dice", formula: "1d20+5" },
        ],
      },
    });
    render(StatSheetView, { entity });

    expect(
      screen.queryByLabelText("Show Attack as the token health bar"),
    ).toBeNull();
  });

  it("hides the bar toggle in guest/read-only mode", () => {
    vaultState.isGuest = true;
    try {
      const entity = buildEntity({
        statSheet: {
          fields: [
            { id: "hp", label: "Hit Points", type: "counter", value: 10 },
          ],
        },
      });
      render(StatSheetView, { entity });
      expect(screen.queryByTestId("stat-sheet-bar-toggle")).toBeNull();
    } finally {
      vaultState.isGuest = false;
    }
  });

  it("hides the favorite toggle in guest/read-only mode", () => {
    vaultState.isGuest = true;
    try {
      const entity = buildEntity({
        statSheet: {
          fields: [
            { id: "hp", label: "Hit Points", type: "counter", value: 10 },
          ],
        },
      });
      render(StatSheetView, { entity });
      expect(screen.queryByTestId("stat-sheet-favorite-toggle")).toBeNull();
    } finally {
      vaultState.isGuest = false;
    }
  });

  it("does not attempt to self-heal duplicate ids in guest/read-only mode", () => {
    vaultState.isGuest = true;
    try {
      const entity = buildEntity({
        statSheet: {
          fields: [
            { id: "hp", label: "Hit Points", type: "counter", value: 10 },
            { id: "hp", label: "Hit Points", type: "counter", value: 24 },
          ],
        },
      });
      render(StatSheetView, { entity });
      expect(updateEntity).not.toHaveBeenCalled();
    } finally {
      vaultState.isGuest = false;
    }
  });

  describe("dice-pool fields", () => {
    it("renders stepper, die selector, count, and roll button", () => {
      const entity = buildEntity({
        statSheet: {
          fields: [
            {
              id: "pool-prowl",
              label: "Prowl",
              type: "dice-pool",
              value: 3,
              formula: "d6",
              min: 0,
              max: 10,
            },
          ],
        },
      });
      render(StatSheetView, { entity });

      expect(screen.getByTestId("stat-sheet-dice-pool")).toBeTruthy();
      expect(
        screen.getByTestId("stat-sheet-dice-pool-count").textContent?.trim(),
      ).toBe("3");
      expect(screen.getByTestId("stat-sheet-dice-pool-decrease")).toBeTruthy();
      expect(screen.getByTestId("stat-sheet-dice-pool-increase")).toBeTruthy();
      expect(
        screen.getByTestId("stat-sheet-dice-pool-die-select"),
      ).toBeTruthy();
      expect(screen.getByTestId("stat-sheet-dice-pool-roll")).toBeTruthy();
    });

    it("adjusts pool count with stepper and persists to entity", async () => {
      const entity = buildEntity({
        statSheet: {
          fields: [
            {
              id: "pool-prowl",
              label: "Prowl",
              type: "dice-pool",
              value: 3,
              formula: "d6",
            },
          ],
        },
      });
      render(StatSheetView, { entity });

      await fireEvent.click(
        screen.getByTestId("stat-sheet-dice-pool-increase"),
      );
      expect(updateEntity).toHaveBeenCalledWith(
        "goblin-1",
        expect.objectContaining({
          statSheet: expect.objectContaining({
            fields: [expect.objectContaining({ id: "pool-prowl", value: 4 })],
          }),
        }),
      );
    });

    it("updates die type when selecting a different die", async () => {
      const entity = buildEntity({
        statSheet: {
          fields: [
            {
              id: "pool-prowl",
              label: "Prowl",
              type: "dice-pool",
              value: 3,
              formula: "d6",
            },
          ],
        },
      });
      render(StatSheetView, { entity });

      const select = screen.getByTestId("stat-sheet-dice-pool-die-select");
      await fireEvent.change(select, { target: { value: "d8" } });

      expect(updateEntity).toHaveBeenCalledWith(
        "goblin-1",
        expect.objectContaining({
          statSheet: expect.objectContaining({
            fields: [
              expect.objectContaining({ id: "pool-prowl", formula: "d8" }),
            ],
          }),
        }),
      );
    });

    it("renders non-editable die badge when allowDieChange is false", () => {
      const entity = buildEntity({
        statSheet: {
          fields: [
            {
              id: "pool-prowl",
              label: "Prowl",
              type: "dice-pool",
              value: 3,
              formula: "d6",
              allowDieChange: false,
            },
          ],
        },
      });
      render(StatSheetView, { entity });

      expect(
        screen.queryByTestId("stat-sheet-dice-pool-die-select"),
      ).toBeNull();
      expect(
        screen
          .getByTestId("stat-sheet-dice-pool-die-badge")
          .textContent?.trim(),
      ).toBe("d6");
    });

    it("disables roll button when pool count is 0", () => {
      const entity = buildEntity({
        statSheet: {
          fields: [
            {
              id: "pool-prowl",
              label: "Prowl",
              type: "dice-pool",
              value: 0,
              formula: "d6",
            },
          ],
        },
      });
      render(StatSheetView, { entity });

      const rollBtn = screen.getByTestId(
        "stat-sheet-dice-pool-roll",
      ) as HTMLButtonElement;
      expect(rollBtn.disabled).toBe(true);
      expect(rollBtn.getAttribute("aria-label")).toContain("pool count is 0");
      expect(rollBtn.getAttribute("title")).toBe(
        "Dice pool count must be greater than zero to roll",
      );
    });

    it("rolls active dice pool, displaying sum result and breakdown disclosure", async () => {
      const entity = buildEntity({
        statSheet: {
          fields: [
            {
              id: "pool-prowl",
              label: "Prowl",
              type: "dice-pool",
              value: 3,
              formula: "d6",
            },
          ],
        },
      });
      render(StatSheetView, { entity });

      const rollBtn = screen.getByTestId("stat-sheet-dice-pool-roll");
      await fireEvent.click(rollBtn);

      expect(sendResolvedRollMessage).toHaveBeenCalledWith(
        "Prowl: 3d6",
        expect.anything(),
      );
      expect(
        screen.getByTestId("stat-sheet-dice-pool-result-text"),
      ).toBeTruthy();
    });
  });
  describe("species effective values", () => {
    const strField = {
      id: "str_score",
      label: "STR",
      type: "number" as const,
      value: 12,
    };
    const dexField = {
      id: "dex_score",
      label: "DEX",
      type: "number" as const,
      value: 8,
    };
    const selection = {
      kind: "species" as const,
      sourceId: "k",
      sourceTitle: "Kethari",
      appliedAt: 1,
      traits: [
        {
          id: "t",
          name: "Brute",
          description: "",
          adjustments: [{ target: "str_score", amount: 2 }],
        },
      ],
    };

    it("keeps the base in the input and shows the effective value with its source", () => {
      render(StatSheetView, {
        entity: buildEntity({
          type: "character",
          statSheet: { fields: [strField, dexField] },
          traitSelections: [selection],
        }),
      });
      const input = screen.getByLabelText("STR") as HTMLInputElement;
      expect(input.value).toBe("12");
      const notes = screen.getAllByTestId("effective-value-note");
      expect(notes).toHaveLength(1);
      expect(notes[0].textContent).toContain("Effective 14");
      expect(notes[0].textContent).toContain("Kethari: Brute +2");
    });

    it("shows no note without a species", () => {
      render(StatSheetView, {
        entity: buildEntity({
          type: "character",
          statSheet: { fields: [strField] },
        }),
      });
      expect(screen.queryByTestId("effective-value-note")).toBeNull();
    });
  });

  describe("ESSER sheets (#5839)", () => {
    const esserCharacterFields = () => [
      { id: "agility", label: "Agility", type: "number", value: 2 },
      {
        id: "skills",
        label: "Skills",
        type: "item-table",
        columns: [
          { id: "skill", label: "Skill", type: "text" },
          { id: "tier", label: "Tier bonus", type: "number" },
          { id: "attribute", label: "Usual attribute", type: "text" },
        ],
        rows: [{ skill: "Stealth", tier: 3, attribute: "Agility" }],
        linkVaultItems: false,
      },
      {
        id: "strikes",
        label: "Strikes taken",
        type: "counter",
        value: 1,
        min: 0,
        max: 3,
      },
    ];

    const esserEntity = () =>
      buildEntity({
        type: "character",
        statSheet: {
          templateId: "builtin-esser-character",
          fields: esserCharacterFields(),
        },
      } as Partial<Entity>);

    const lastStrikes = () =>
      updateEntity.mock.calls
        .at(-1)?.[1]
        .statSheet.fields.find((f: { id: string }) => f.id === "strikes")
        ?.value;

    beforeEach(() => {
      vaultState.isGuest = false;
    });

    it("shows the check panel and strikes control only on ESSER sheets", () => {
      const { unmount } = render(StatSheetView, { entity: esserEntity() });
      expect(screen.getByTestId("stat-sheet-esser-check")).toBeTruthy();
      expect(screen.getByTestId("stat-sheet-esser-strikes")).toBeTruthy();
      unmount();

      render(StatSheetView, {
        entity: buildEntity({
          statSheet: {
            templateId: "builtin-dnd-npc",
            fields: esserCharacterFields(),
          },
        } as Partial<Entity>),
      });
      expect(screen.queryByTestId("stat-sheet-esser-check")).toBeNull();
      expect(screen.queryByTestId("stat-sheet-esser-strikes")).toBeNull();
      expect(screen.queryByTestId("stat-sheet-esser-skill-roll")).toBeNull();
    });

    it("saves a strike taken with the strikes control", async () => {
      render(StatSheetView, { entity: esserEntity() });
      await fireEvent.click(screen.getByLabelText("Take 1 Strike"));
      expect(lastStrikes()).toBe(2);
    });

    it("pre-fills the check panel from a skill row's roll icon", async () => {
      render(StatSheetView, { entity: esserEntity() });
      await fireEvent.click(screen.getByTestId("stat-sheet-esser-skill-roll"));
      const skill = screen.getByTestId(
        "stat-sheet-esser-check-skill",
      ) as HTMLSelectElement;
      expect(skill.value).toBe("0");
      expect(
        screen.getByTestId("stat-sheet-esser-check-roll").textContent,
      ).toContain("Stealth + Agility (+5)");
    });

    it("applies a risked strike from a lost opposed check", async () => {
      render(StatSheetView, { entity: esserEntity() });
      await fireEvent.click(
        screen.getByTestId("stat-sheet-esser-check-mode-opposed"),
      );
      await fireEvent.input(
        screen.getByTestId("stat-sheet-esser-check-typed"),
        {
          target: { value: "1" },
        },
      );
      await fireEvent.click(
        screen.getByTestId("stat-sheet-esser-check-opponent-total-mode"),
      );
      await fireEvent.input(
        screen.getByTestId("stat-sheet-esser-check-opponent-total"),
        { target: { value: "20" } },
      );
      await fireEvent.click(screen.getByTestId("stat-sheet-esser-check-roll"));
      const apply = await screen.findByTestId(
        "stat-sheet-esser-check-apply-strike",
      );
      await fireEvent.click(apply);
      expect(lastStrikes()).toBe(2);
      expect(addResult).not.toHaveBeenCalled();
    });

    it("lets guests roll but not change strikes", async () => {
      vaultState.isGuest = true;
      render(StatSheetView, { entity: esserEntity() });
      expect(screen.queryByLabelText("Take 1 Strike")).toBeNull();
      await fireEvent.click(
        screen.getByTestId("stat-sheet-esser-check-mode-opposed"),
      );
      await fireEvent.input(
        screen.getByTestId("stat-sheet-esser-check-typed"),
        {
          target: { value: "1" },
        },
      );
      await fireEvent.input(
        screen.getByTestId("stat-sheet-esser-check-opponent-typed"),
        { target: { value: "20" } },
      );
      await fireEvent.click(screen.getByTestId("stat-sheet-esser-check-roll"));
      await screen.findByTestId("stat-sheet-esser-check-result");
      expect(
        screen.getByTestId("stat-sheet-esser-check-outcome").textContent,
      ).toBe("Turned");
      expect(
        screen.queryByTestId("stat-sheet-esser-check-apply-strike"),
      ).toBeNull();
      expect(updateEntity).not.toHaveBeenCalled();
    });
  });
});
