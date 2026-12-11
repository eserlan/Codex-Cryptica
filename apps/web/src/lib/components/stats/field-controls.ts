import type { Component } from "svelte";
import type { StatSheetField } from "schema";
import {
  isEsserStrikesField,
  isTovDoomField,
  isTovLuckField,
} from "@codex/stat-sheet-engine";
import TovLuckControl from "./TovLuckControl.svelte";
import TovDoomControl from "./TovDoomControl.svelte";
import EsserStrikesControl from "./esser/EsserStrikesControl.svelte";

/**
 * Field-to-control lookup (#5839). A game system's special counters (ToV
 * Luck and Doom, ESSER Strikes) render through their own control on the
 * sheet and on the VTT token. Matching is by sheet template and field, so a
 * sheet keeps its controls whatever system the vault uses.
 */

export interface SheetFieldControlProps {
  field: StatSheetField;
  readOnly?: boolean;
  onChange: (value: number) => void;
  testIdPrefix?: string;
}

export type SheetControlSurface = "stat-sheet" | "token" | "presentation";

interface SheetFieldControlEntry {
  /** Test id suffix; the surface is prefixed, e.g. "token-tov-luck". */
  id: string;
  matches: (
    templateId: string | null | undefined,
    field: Pick<StatSheetField, "id" | "type">,
  ) => boolean;
  component: Component<SheetFieldControlProps>;
  /** Always shown in token quick stats, pinned or not. */
  pinOnToken: boolean;
}

const SHEET_FIELD_CONTROLS: readonly SheetFieldControlEntry[] = [
  {
    id: "tov-luck",
    matches: isTovLuckField,
    component: TovLuckControl,
    pinOnToken: true,
  },
  {
    id: "tov-doom",
    matches: isTovDoomField,
    component: TovDoomControl,
    pinOnToken: true,
  },
  {
    id: "esser-strikes",
    matches: isEsserStrikesField,
    component: EsserStrikesControl,
    pinOnToken: true,
  },
];

export interface ResolvedSheetFieldControl {
  component: Component<SheetFieldControlProps>;
  testIdPrefix: string;
  pinOnToken: boolean;
}

export function resolveSheetFieldControl(
  templateId: string | null | undefined,
  field: Pick<StatSheetField, "id" | "type">,
  surface: SheetControlSurface,
): ResolvedSheetFieldControl | null {
  const entry = SHEET_FIELD_CONTROLS.find((c) => c.matches(templateId, field));
  if (!entry) return null;
  return {
    component: entry.component,
    testIdPrefix: `${surface}-${entry.id}`,
    pinOnToken: entry.pinOnToken,
  };
}

/** Every field's special control (or null), keyed by field id. */
export function resolveSheetFieldControls(
  templateId: string | null | undefined,
  fields: readonly StatSheetField[],
  surface: SheetControlSurface,
): Map<string, ResolvedSheetFieldControl | null> {
  return new Map(
    fields.map((f) => [f.id, resolveSheetFieldControl(templateId, f, surface)]),
  );
}
