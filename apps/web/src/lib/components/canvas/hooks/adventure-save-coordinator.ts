/**
 * One owner for Adventure node saves on a canvas workspace (#6180). Drawer
 * edits and play-state changes share one pending-save record per node: the
 * newest save's revision and the last data a save confirmed. Only the newest
 * failed save undoes, back to that confirmed data, and results that arrive
 * after the workspace closed or switched canvas never undo anything.
 */

import { isSameValue } from "./adventure-canvas-persistence";

export type NodeData = Record<string, unknown>;

export interface SaveTicket {
  readonly key: string;
  readonly scope: string;
  readonly rev: number;
  readonly generation: number;
  readonly applied: NodeData;
}

export class AdventureSaveCoordinator {
  private generation = 0;
  private readonly pending = new Map<
    string,
    { rev: number; baseline: NodeData }
  >();

  /** `getScope` names the open Vault and canvas; node ids repeat across canvases. */
  constructor(private readonly getScope: () => string) {}

  /** Starts a tracked save. `previous` is the node's data before this edit. */
  begin(nodeId: string, previous: NodeData, applied: NodeData): SaveTicket {
    const scope = this.getScope();
    const key = `${scope}\u0000${nodeId}`;
    const open = this.pending.get(key);
    const rev = (open?.rev ?? 0) + 1;
    this.pending.set(key, { rev, baseline: open?.baseline ?? previous });
    return { key, scope, rev, generation: this.generation, applied };
  }

  /**
   * Settles a save. Returns the confirmed data to undo to, or null when there
   * is nothing to undo: it saved, a newer save owns the node, or the
   * workspace it started in is gone.
   */
  settle(ticket: SaveTicket, saved: boolean): NodeData | null {
    if (ticket.generation !== this.generation) return null;
    const current = this.pending.get(ticket.key);
    if (current?.rev !== ticket.rev) {
      // Saves are queued per canvas, so this data is now on disk.
      if (saved && current) current.baseline = ticket.applied;
      return null;
    }
    this.pending.delete(ticket.key);
    if (saved || this.getScope() !== ticket.scope) return null;
    return current.baseline;
  }

  /** Drops every pending save; their late results never undo (teardown, reopen). */
  invalidate(): void {
    this.generation += 1;
    this.pending.clear();
  }
}

/**
 * Field-level undo: each field the failed save changed goes back to its
 * confirmed value, unless something newer has since replaced it. Returns the
 * undone data, or null when nothing changed.
 */
export function undoFields(
  live: NodeData,
  baseline: NodeData,
  applied: NodeData,
): NodeData | null {
  const next = { ...live };
  let changed = false;
  for (const key of new Set([
    ...Object.keys(baseline),
    ...Object.keys(applied),
  ])) {
    if (isSameValue(baseline[key], applied[key])) continue;
    if (!isSameValue(live[key], applied[key])) continue;
    if (baseline[key] === undefined) delete next[key];
    else next[key] = baseline[key];
    changed = true;
  }
  return changed ? next : null;
}
