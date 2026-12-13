import type { EntityAction } from "./entity-actions.svelte.js";

export interface EntityActionFitOptions {
  /** Width of one icon button, More included. */
  slotPx?: number;
  /** Space between two buttons. */
  gapPx?: number;
}

const SLOT_PX = 44;
const GAP_PX = 4;

/** Width at which every action that can be on the bar is on it. */
export function fullEntityBarWidth(
  actions: readonly Pick<EntityAction, "barPriority">[],
): number {
  const onBar = actions.filter((a) => a.barPriority !== undefined).length;
  const slots = onBar + (onBar < actions.length ? 1 : 0);
  return Math.max(0, slots * (SLOT_PX + GAP_PX) - GAP_PX);
}

/**
 * Splits actions between the icon bar and the More menu for a given width.
 * The bar takes actions by ascending `barPriority` (ties by list order) and
 * stops when it is full; actions without a priority always go to More. More
 * takes a slot only when something goes into it. Both lists keep list order.
 * Below one slot, everything goes to the menu.
 */
export function fitEntityActions<T extends Pick<EntityAction, "barPriority">>(
  actions: readonly T[],
  availablePx: number,
  { slotPx = SLOT_PX, gapPx = GAP_PX }: EntityActionFitOptions = {},
): { bar: T[]; menu: T[] } {
  const slots = Math.max(
    0,
    Math.floor((availablePx + gapPx) / (slotPx + gapPx)),
  );
  // The sort is stable, so equal priorities stay in list order.
  const candidates = actions
    .filter((a) => a.barPriority !== undefined)
    .sort((a, b) => a.barPriority! - b.barPriority!);
  const allFit =
    candidates.length === actions.length && actions.length <= slots;
  const onBar = new Set(
    allFit ? candidates : candidates.slice(0, Math.max(0, slots - 1)),
  );
  return {
    bar: actions.filter((a) => onBar.has(a)),
    menu: actions.filter((a) => !onBar.has(a)),
  };
}
