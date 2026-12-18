/**
 * Typed Svelte context for Adventure Canvas node actions (#6026).
 *
 * `@xyflow/svelte`'s `<SvelteFlow>` instantiates `AdventureNode` without
 * forwarding custom workspace props, so `CanvasWorkspace` provides these
 * actions via context while `AdventureNode` retains optional prop fallbacks
 * for isolated component tests.
 */

import { getContext, setContext } from "svelte";
import type {
  AdventureNode,
  AdventureNodeData,
} from "generator-engine/adventure";

export interface AdventureCanvasActions {
  viewOrHydrateNode: (
    nodeId: string,
    nodeData: AdventureNodeData,
    options?: { openOnComplete?: boolean },
  ) => Promise<string | null>;
  isHydratingNode: (nodeId: string) => boolean;
  expandHorizonNode?: (node: AdventureNode) => Promise<boolean> | boolean;
  /** Current Canvas play-state brief used to pre-fill party choices (#6028). */
  getCanvasPlayBrief?: () => string;
}

const ADVENTURE_CANVAS_ACTIONS_KEY = Symbol("adventure-canvas-actions");

export function setAdventureCanvasActions(
  actions: AdventureCanvasActions,
): void {
  setContext(ADVENTURE_CANVAS_ACTIONS_KEY, actions);
}

export function getAdventureCanvasActions():
  | AdventureCanvasActions
  | undefined {
  return getContext<AdventureCanvasActions | undefined>(
    ADVENTURE_CANVAS_ACTIONS_KEY,
  );
}

export function computeAdventureScopeKey(
  vault: { readonly activeVaultId?: string | null; readonly isGuest?: boolean },
  getCanvas: () => { readonly id?: string } | undefined,
): string {
  return `${vault.activeVaultId ?? ""}:${vault.isGuest ? "guest" : "gm"}:${getCanvas()?.id ?? ""}`;
}
