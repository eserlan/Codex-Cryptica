/**
 * One-Shot Adventure Builder (#6808) — post-save completion actions &
 * spoiler-safe warning formatting.
 */

import type { MaterialisationWarning } from "@codex/adventure-engine/materialiser";
import { openSavedEntityInEditor } from "#lib/services/generators/generator-save-handoff.js";
import {
  explorerUIStore,
  type ExplorerUIStore,
} from "#lib/stores/ui/explorer-ui.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import {
  layoutUIStore,
  type LayoutUIStore,
} from "#lib/stores/ui/layout-ui.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";

export interface OpenMaterialisedRootDeps {
  openSavedEntityInEditor?: typeof openSavedEntityInEditor;
  layoutUIStore?: Pick<LayoutUIStore, "mainViewMode" | "isMobile">;
  vault?: { selectedEntityId: string | null };
  /** True on routes that render no entity panel, such as /adventure. */
  useEntityModal?: boolean;
  openEntityModal?: (id: string) => void;
}

export interface FilterByAdventureLabelDeps {
  explorerUIStore?: Pick<ExplorerUIStore, "showOnlyLabel">;
  layoutUIStore?: Pick<LayoutUIStore, "leftSidebarOpen" | "activeSidebarTool">;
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
    isFocusMode:
      !deps.useEntityModal &&
      (layout.mainViewMode === "focus" || layout.isMobile),
    selectEntity: (id) => {
      if (deps.useEntityModal) {
        const openModal =
          deps.openEntityModal ?? ((e) => modalUIStore.openZenMode(e));
        openModal(id);
        return;
      }
      vaultStore.selectedEntityId = id;
    },
  });
}

/**
 * Open the Explorer sidebar filtered strictly to `adventureLabel`, clearing any
 * search or type filter that would hide part of the saved graph.
 */
export function filterByMaterialisedAdventureLabel(
  adventureLabel: string,
  deps: FilterByAdventureLabelDeps = {},
): void {
  const label = adventureLabel.trim();
  if (!label) return;

  const explorer = deps.explorerUIStore ?? explorerUIStore;
  const layout = deps.layoutUIStore ?? layoutUIStore;
  explorer.showOnlyLabel(label);
  layout.leftSidebarOpen = true;
  layout.activeSidebarTool = "explorer";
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
