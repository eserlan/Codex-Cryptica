/**
 * One-Shot Adventure Builder (#6808) — post-save completion actions &
 * spoiler-safe warning formatting.
 */

import type { MaterialisationWarning } from "@codex/adventure-engine/materialiser";
import {
  applyEntityLabelFilter,
  isLabelFilterActive,
} from "#lib/components/labels/label-filter-action.js";
import { openSavedEntityInEditor } from "#lib/services/generators/generator-save-handoff.js";
import {
  explorerUIStore,
  type ExplorerUIStore,
} from "#lib/stores/ui/explorer-ui.svelte.js";
import {
  layoutUIStore,
  type LayoutUIStore,
} from "#lib/stores/ui/layout-ui.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";

export interface OpenMaterialisedRootDeps {
  openSavedEntityInEditor?: typeof openSavedEntityInEditor;
  layoutUIStore?: Pick<LayoutUIStore, "mainViewMode" | "isMobile">;
  vault?: { selectedEntityId: string | null };
}

export interface FilterByAdventureLabelDeps {
  explorerUIStore?: Pick<ExplorerUIStore, "labelFilters" | "toggleLabelFilter">;
  layoutUIStore?: Pick<LayoutUIStore, "leftSidebarOpen" | "activeSidebarTool">;
  applyLabelFilter?: typeof applyEntityLabelFilter;
}

/**
 * Open the materialised adventure root note in the active editor surface
 * using the canonical generator save handoff.
 */
export function openMaterialisedAdventureRoot(
  rootEntityId: string,
  rootTitle: string,
  deps: OpenMaterialisedRootDeps = {},
): void {
  const openSaved = deps.openSavedEntityInEditor ?? openSavedEntityInEditor;
  const layout = deps.layoutUIStore ?? layoutUIStore;
  const vaultStore = deps.vault ?? vault;
  openSaved(rootEntityId, rootTitle, {
    isFocusMode: layout.mainViewMode === "focus" || layout.isMobile,
    selectEntity: (id) => {
      vaultStore.selectedEntityId = id;
    },
  });
}

/**
 * Ensure the Explorer sidebar is open and filtered strictly to `adventureLabel`,
 * avoiding both the single-label toggle-off trap and the sidebar tool toggle-off trap.
 */
export function filterByMaterialisedAdventureLabel(
  adventureLabel: string,
  deps: FilterByAdventureLabelDeps = {},
): { applied: boolean; active: boolean; label: string } {
  const label = adventureLabel.trim();
  if (!label) return { applied: false, active: false, label: "" };

  const explorer = deps.explorerUIStore ?? explorerUIStore;
  const layout = deps.layoutUIStore ?? layoutUIStore;
  const applyFilter = deps.applyLabelFilter ?? applyEntityLabelFilter;

  const alreadySoleActive =
    isLabelFilterActive(explorer.labelFilters, label) &&
    explorer.labelFilters.size === 1;
  let applied = alreadySoleActive;
  if (!alreadySoleActive) {
    applied = applyFilter(label, undefined, explorer).applied;
  }

  if (applied) {
    layout.leftSidebarOpen = true;
    layout.activeSidebarTool = "explorer";
  }

  return {
    applied,
    active: isLabelFilterActive(explorer.labelFilters, label),
    label,
  };
}

/**
 * Return a warning string safe for display under `spoilerShielded`, masking any
 * entity/location/ending names embedded in materialiser warning messages.
 */
export function formatMaterialisationWarning(
  warning: MaterialisationWarning,
  spoilerShielded: boolean,
): string {
  if (!spoilerShielded) return warning.message;
  if (warning.code === "REUSED_ENTITY_EDGE_SKIPPED") {
    return "A connection on a reused entry was recorded in GM-only notes (details hidden under spoiler shield).";
  }
  if (warning.code === "UNKNOWN_FIELD_PRESERVED") {
    return "An extra field was preserved in GM-only lore (details hidden under spoiler shield).";
  }
  return "An import note was recorded in GM-only lore (details hidden under spoiler shield).";
}
