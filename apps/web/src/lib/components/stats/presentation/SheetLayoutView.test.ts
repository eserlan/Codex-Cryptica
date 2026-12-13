/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ESSER_CHARACTER_TEMPLATE,
  getEsserPresentationTemplates,
  parseTemplate,
  validateAst,
} from "@codex/stat-sheet-engine";
import type { StatSheetField } from "schema";
import type { PresentationRenderContext } from "./types";

vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: { confirm: vi.fn(async () => true), notify: vi.fn() },
}));
// The check panel's default service reaches app stores; the panel tests
// cover the service, so stub it here.
vi.mock("#lib/services/esser/esser-check-service.default.js", () => ({
  esserCheckService: {
    run: vi.fn(async () => ({
      ok: true,
      mode: "opposed",
      actorRoll: { value: 1, typed: true },
      opponentRoll: null,
      actorTotal: 6,
      opponentTotal: 20,
      margin: -14,
      band: "turned",
      label: "Turned",
      summary: "The opponent wins.",
      strikeRisk: true,
      mayInflictStrike: false,
    })),
  },
}));

import SheetLayoutView from "./SheetLayoutView.svelte";

function esserFields(): StatSheetField[] {
  const fields = structuredClone(
    ESSER_CHARACTER_TEMPLATE.fields,
  ) as StatSheetField[];
  return fields.map((f) => {
    if (f.id === "agility") return { ...f, value: 2 };
    if (f.id === "strikes") return { ...f, value: 1 };
    if (f.id === "skills") {
      return {
        ...f,
        rows: [{ skill: "Stealth", tier: 3, attribute: "Agility" }],
      };
    }
    return f;
  });
}

const sheetLayout = () => {
  const [layout] = getEsserPresentationTemplates("builtin-esser-character");
  const parsed = parseTemplate(layout.source, 1);
  if (!parsed.ok) throw new Error("layout did not parse");
  return validateAst(parsed.ast, ESSER_CHARACTER_TEMPLATE);
};

let context: PresentationRenderContext;

function makeContext(
  overrides: Partial<PresentationRenderContext> = {},
): PresentationRenderContext {
  return {
    fields: esserFields(),
    readOnly: false,
    mode: "view",
    sectionKeys: new Map(),
    isSectionCollapsed: () => false,
    onToggleSection: vi.fn(),
    onUpdateFieldValue: vi.fn(),
    onUpdateField: vi.fn(),
    onAdjustCounter: vi.fn(),
    ...overrides,
  };
}

const show = (
  templateId: string | null,
  ctx: PresentationRenderContext = context,
) =>
  render(SheetLayoutView, {
    props: {
      nodes: sheetLayout(),
      context: ctx,
      entity: {
        title: "Vex",
        statSheet: templateId ? { templateId, fields: ctx.fields } : undefined,
      },
    },
  });

describe("SheetLayoutView (#5848)", () => {
  beforeEach(() => {
    context = makeContext();
  });

  it("shows the check panel, Strikes control and skill roll icons on an ESSER layout", () => {
    show("builtin-esser-character");
    expect(screen.getByTestId("presentation-esser-check")).toBeTruthy();
    expect(screen.getByTestId("presentation-esser-strikes")).toBeTruthy();
    expect(screen.getAllByTestId("presentation-esser-skill-roll")).toHaveLength(
      1,
    );
    expect(screen.queryByTestId("presentation-missing-field")).toBeNull();
  });

  it("pre-fills the panel from a skill row's roll icon", async () => {
    show("builtin-esser-character");
    await fireEvent.click(screen.getByTestId("presentation-esser-skill-roll"));
    expect(
      (
        screen.getByTestId(
          "presentation-esser-check-skill",
        ) as HTMLSelectElement
      ).value,
    ).toBe("0");
    expect(
      screen.getByTestId("presentation-esser-check-roll").textContent,
    ).toContain("Stealth + Agility (+5)");
  });

  it("applies a risked strike to the sheet", async () => {
    show("builtin-esser-character");
    await fireEvent.click(screen.getByTestId("presentation-esser-check-roll"));
    await fireEvent.click(
      await screen.findByTestId("presentation-esser-check-apply-strike"),
    );
    expect(context.onUpdateFieldValue).toHaveBeenCalledWith("strikes", 2);
  });

  it("lets guests roll but not change Strikes", async () => {
    show("builtin-esser-character", makeContext({ readOnly: true }));
    expect(screen.queryByLabelText("Take 1 Strike")).toBeNull();
    await fireEvent.click(screen.getByTestId("presentation-esser-check-roll"));
    await screen.findByTestId("presentation-esser-check-result");
    expect(
      screen.queryByTestId("presentation-esser-check-apply-strike"),
    ).toBeNull();
  });

  it("adds nothing to another system's sheet", () => {
    show("builtin-dnd-npc");
    expect(screen.queryByTestId("presentation-esser-check")).toBeNull();
    expect(screen.queryByTestId("presentation-esser-strikes")).toBeNull();
    expect(screen.queryByTestId("presentation-esser-skill-roll")).toBeNull();
    expect(
      screen.getAllByTestId("presentation-renderer").length,
    ).toBeGreaterThan(0);
  });
});
