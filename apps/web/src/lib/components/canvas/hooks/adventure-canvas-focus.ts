/**
 * Deterministic Post-Expansion Canvas Focus Restoration (Phase 2).
 */

export function focusCanvasNodeOrWorkspace(
  workspaceEl: HTMLElement | null | undefined,
  nodeId: string,
): HTMLElement | null {
  const root =
    workspaceEl ??
    (typeof document !== "undefined"
      ? (document.querySelector<HTMLElement>("[data-canvas-workspace-root]") ??
        document.body)
      : null);
  if (!root || !root.isConnected) return null;

  const escaped = nodeId.replace(/["\\]/g, "\\$&");
  const nodeEl = root.querySelector<HTMLElement>(
    `.svelte-flow__node[data-id="${escaped}"], [data-id="${escaped}"]`,
  );
  const innerFocusable = nodeEl?.querySelector<HTMLElement>(
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  );
  const workspaceFallback =
    workspaceEl && workspaceEl.isConnected
      ? workspaceEl
      : root.matches("[data-canvas-workspace-root]")
        ? root
        : root.querySelector<HTMLElement>("[data-canvas-workspace-root]");
  const candidate =
    nodeEl && (nodeEl.tabIndex >= 0 || nodeEl.hasAttribute("tabindex"))
      ? nodeEl
      : (innerFocusable ?? workspaceFallback);
  if (!candidate) return null;
  candidate.focus();
  return candidate;
}
