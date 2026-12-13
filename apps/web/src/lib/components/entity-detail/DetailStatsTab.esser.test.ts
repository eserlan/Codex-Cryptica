/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import type { Entity, StatSheetField } from "schema";
import {
  ESSER_CHARACTER_TEMPLATE,
  ESSER_NPC_TEMPLATE,
  getBuiltInPresentationTemplates,
} from "@codex/stat-sheet-engine";

const { updateEntity } = vi.hoisted(() => ({ updateEntity: vi.fn() }));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: { isGuest: false, updateEntity, entities: {}, allEntities: [] },
}));
vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: { confirm: vi.fn(async () => true), notify: vi.fn() },
}));
vi.mock("#lib/stores/stat-sheet-templates.svelte.js", () => ({
  statSheetTemplates: {
    allTemplates: [ESSER_CHARACTER_TEMPLATE, ESSER_NPC_TEMPLATE],
    availableTemplates: [ESSER_CHARACTER_TEMPLATE, ESSER_NPC_TEMPLATE],
    getDefaultPresentationTemplateId: () => null,
  },
}));
// The real built-ins, so this pins what the picker offers ESSER sheets.
vi.mock("#lib/stores/presentation-templates.svelte.js", () => ({
  presentationTemplates: {
    availableTemplatesForSchema: (schemaId: string) =>
      getBuiltInPresentationTemplates(schemaId),
  },
}));

import DetailStatsTab from "./DetailStatsTab.svelte";

function esser(presentationTemplateId?: string): Entity {
  const fields = (
    structuredClone(ESSER_CHARACTER_TEMPLATE.fields) as StatSheetField[]
  ).map((f) => (f.id === "strikes" ? { ...f, value: 1 } : f));
  return {
    id: "vex",
    type: "character",
    title: "Vex",
    tags: [],
    labels: [],
    aliases: [],
    connections: [],
    content: "",
    statSheet: {
      templateId: ESSER_CHARACTER_TEMPLATE.id,
      fields,
      presentationTemplateId: presentationTemplateId ?? null,
    },
  } as unknown as Entity;
}

const savedStrikes = () =>
  updateEntity.mock.calls
    .at(-1)?.[1]
    .statSheet.fields.find((f: { id: string }) => f.id === "strikes")?.value;

describe("an ESSER sheet on the Stats tab (#5848)", () => {
  it("opens in the default view when no layout is chosen", () => {
    render(DetailStatsTab, { entity: esser() });
    expect(screen.getByTestId("stat-sheet-view")).toBeTruthy();
    expect(screen.getByTestId("stat-sheet-esser-check")).toBeTruthy();
    expect(screen.queryByTestId("presentation-renderer")).toBeNull();
  });

  it("keeps the check panel and Strikes control in the ESSER layout", async () => {
    const [sheet] = getBuiltInPresentationTemplates(
      ESSER_CHARACTER_TEMPLATE.id,
    );
    render(DetailStatsTab, { entity: esser(sheet.id) });
    expect(screen.queryByTestId("stat-sheet-view")).toBeNull();
    expect(screen.getByTestId("presentation-esser-check")).toBeTruthy();
    expect(screen.queryByTestId("presentation-missing-field")).toBeNull();
    await fireEvent.click(screen.getByLabelText("Take 1 Strike"));
    expect(savedStrikes()).toBe(2);
  });

  it("falls back to the default view for a dropped generic layout", () => {
    render(DetailStatsTab, {
      entity: esser(
        `builtin-presentation-standard-form-${ESSER_CHARACTER_TEMPLATE.id}`,
      ),
    });
    expect(screen.getByTestId("stat-sheet-view")).toBeTruthy();
    expect(screen.getByTestId("stat-sheet-esser-check")).toBeTruthy();
  });
});
