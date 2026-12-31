import {
  explorerUIStore,
  type ExplorerUIStore,
} from "#lib/stores/ui/explorer-ui.svelte.js";

export interface LabelFilterViewContext {
  pathname: string;
  isPopout?: boolean;
  isExplorerOpen?: boolean;
  isExplorerWorkspace?: boolean;
}

export interface LabelFilterEventLike {
  ctrlKey?: boolean;
  metaKey?: boolean;
  stopPropagation?: () => void;
}

export function isLabelFilterActive(
  activeLabels: ReadonlySet<string> | undefined,
  label: string,
): boolean {
  return Boolean(activeLabels?.has(label));
}

export function getLabelFilterAriaLabel(
  label: string,
  active: boolean,
  activeCount = 1,
): string {
  if (active && activeCount === 1) {
    return `Clear filter for label #${label}`;
  }
  return `Filter by label #${label}`;
}

export function canFilterLabelsInCurrentView({
  pathname,
  isPopout = false,
  isExplorerOpen = false,
  isExplorerWorkspace = false,
}: LabelFilterViewContext): boolean {
  if (isPopout) return false;
  if (pathname === "/timeline" || pathname.startsWith("/timeline/")) {
    return false;
  }
  if (isExplorerWorkspace || isExplorerOpen) return true;
  if (
    pathname === "/" ||
    pathname === "" ||
    pathname === "/table" ||
    pathname.startsWith("/table/") ||
    pathname.startsWith("/guest/")
  ) {
    return true;
  }
  return false;
}

export function applyEntityLabelFilter(
  label: string,
  event?: LabelFilterEventLike,
  store: Pick<
    ExplorerUIStore,
    "labelFilters" | "toggleLabelFilter"
  > = explorerUIStore,
): { applied: boolean; active: boolean; label: string } {
  event?.stopPropagation?.();
  if (!label || !label.trim()) {
    return { applied: false, active: false, label: "" };
  }
  const isMulti = Boolean(event?.ctrlKey || event?.metaKey);
  store.toggleLabelFilter(label, isMulti);
  return {
    applied: true,
    active: store.labelFilters.has(label),
    label,
  };
}
