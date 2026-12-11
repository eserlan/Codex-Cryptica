/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import type { FieldReferenceNode } from "@codex/stat-sheet-engine";
import type { StatSheetField } from "schema";
import type { PresentationRenderContext } from "../types";

vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: { confirm: vi.fn(async () => true), notify: vi.fn() },
}));

import SystemFieldReference from "./SystemFieldReference.svelte";

const ref = (fieldId: string, displayMode?: string): FieldReferenceNode =>
  ({ type: "field-reference", fieldId, displayMode }) as FieldReferenceNode;

const strikes: StatSheetField = {
  id: "strikes",
  label: "Strikes taken",
  type: "counter",
  value: 1,
  min: 0,
  max: 3,
};

const skills: StatSheetField = {
  id: "skills",
  label: "Skills",
  type: "item-table",
  columns: [
    { id: "skill", label: "Skill", type: "text" },
    { id: "tier", label: "Tier bonus", type: "number" },
  ],
  rows: [
    { skill: "Stealth", tier: 3 },
    { skill: "Lore", tier: 1 },
  ],
  linkVaultItems: false,
} as StatSheetField;

function makeContext(
  overrides: Partial<PresentationRenderContext> = {},
): PresentationRenderContext {
  return {
    fields: [strikes, skills],
    readOnly: false,
    mode: "view",
    templateId: "builtin-esser-character",
    sectionKeys: new Map(),
    isSectionCollapsed: () => false,
    onToggleSection: vi.fn(),
    onUpdateFieldValue: vi.fn(),
    onUpdateField: vi.fn(),
    onAdjustCounter: vi.fn(),
    ...overrides,
  };
}

const renderRef = (props: {
  node: FieldReferenceNode;
  context: PresentationRenderContext;
}) => render(SystemFieldReference, { props });

describe("SystemFieldReference (#5848)", () => {
  it("renders ESSER Strikes as the Strikes control and saves a strike", async () => {
    const context = makeContext();
    renderRef({ node: ref("strikes", "plain"), context });
    expect(screen.getByTestId("presentation-esser-strikes")).toBeTruthy();
    expect(screen.queryByTestId("presentation-field-counter")).toBeNull();
    await fireEvent.click(screen.getByLabelText("Take 1 Strike"));
    expect(context.onUpdateFieldValue).toHaveBeenCalledWith("strikes", 2);
  });

  it.each([
    ["guest", { readOnly: true }],
    ["editor preview", { mode: "preview" as const }],
  ])("shows the Strikes control read-only for a %s", (_case, overrides) => {
    renderRef({
      node: ref("strikes"),
      context: makeContext(overrides),
    });
    expect(screen.getByTestId("presentation-esser-strikes")).toBeTruthy();
    expect(screen.queryByLabelText("Take 1 Strike")).toBeNull();
  });

  it("renders ToV Luck with its ToV control", () => {
    renderRef({
      node: ref("luck", "counter"),
      context: makeContext({
        templateId: "builtin-tov-character",
        fields: [
          { id: "luck", label: "Luck", type: "counter", value: 2, max: 5 },
        ],
      }),
    });
    expect(screen.getByTestId("presentation-tov-luck")).toBeTruthy();
  });

  it("leaves the same counter as a plain counter on other sheets", () => {
    renderRef({
      node: ref("strikes", "counter"),
      context: makeContext({ templateId: "builtin-dnd-npc" }),
    });
    expect(screen.queryByTestId("presentation-esser-strikes")).toBeNull();
    expect(screen.getByTestId("presentation-field-counter")).toBeTruthy();
  });

  it("leaves it plain when the context has no sheet template", () => {
    renderRef({
      node: ref("strikes", "counter"),
      context: makeContext({ templateId: undefined }),
    });
    expect(screen.getByTestId("presentation-field-counter")).toBeTruthy();
  });

  it("adds a roll icon to each skill row that reports the row", async () => {
    const onRoll = vi.fn();
    renderRef({
      node: ref("skills"),
      context: makeContext({
        skillRowAction: {
          isSkillsField: (f) => f.id === "skills",
          onRoll,
        },
      }),
    });
    const icons = screen.getAllByTestId("presentation-esser-skill-roll");
    expect(icons).toHaveLength(2);
    expect(icons[1].getAttribute("aria-label")).toContain("Lore");
    // Icon-only, so sighted users get the same name as a tooltip.
    expect(icons[1].getAttribute("title")).toBe(
      icons[1].getAttribute("aria-label"),
    );
    await fireEvent.click(icons[1]);
    expect(onRoll).toHaveBeenCalledWith(1);
  });

  it("has no roll icons without a skill action, or in preview", () => {
    const { unmount } = renderRef({
      node: ref("skills"),
      context: makeContext(),
    });
    expect(screen.queryByTestId("presentation-esser-skill-roll")).toBeNull();
    unmount();
    renderRef({
      node: ref("skills"),
      context: makeContext({
        mode: "preview",
        skillRowAction: { isSkillsField: () => true, onRoll: vi.fn() },
      }),
    });
    expect(screen.queryByTestId("presentation-esser-skill-roll")).toBeNull();
  });

  it("falls through to the normal node, including a missing field", () => {
    renderRef({
      node: ref("nope"),
      context: makeContext(),
    });
    expect(screen.getByText(/nope/)).toBeTruthy();
  });
});
