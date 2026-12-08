import type { Core } from "cytoscape";
import type { GraphViewDependencies } from "./graph-view-types";
import type { GraphViewController } from "./graph-view-controller.svelte";
import type { notificationStore } from "#lib/stores/ui/notification.svelte.js";

export interface GraphDeleteShortcutDependencies {
  cy?: Core;
  selectedId: string | null;
  isGuest: boolean;
  confirm: (params: {
    title: string;
    message: string;
    confirmLabel: string;
    isDangerous: boolean;
  }) => Promise<boolean>;
  deleteEntity: (id: string) => Promise<unknown>;
  clearSelectedId: () => void;
}

const isEditableTarget = (target: EventTarget | null) => {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable ||
    target.contentEditable === "true"
  );
};

export interface GraphActionShortcutDependencies {
  isGuest: boolean;
  selectedCount: number;
  isConnecting: boolean;
  toggleTimeline: () => void;
  applyTimelineLayout: () => void;
  toggleConnectMode: () => void;
  toggleSelectionConnector: () => void;
  toggleLabels: () => void;
  toggleImages: () => void;
  requestFit: () => void;
  toggleCommunities: () => void;
}

export function handleGraphActionShortcut(
  event: KeyboardEvent,
  deps: GraphActionShortcutDependencies,
): boolean {
  if (!event.key) return false;
  if (isEditableTarget(document.activeElement)) return false;

  const target = document.activeElement;
  if (
    target instanceof HTMLElement &&
    target.closest(
      "dialog, [role='dialog'], [role='tabpanel'], aside, [aria-modal='true']",
    )
  ) {
    return false;
  }

  const key = event.key.toLowerCase();
  const isPlainKey = !event.ctrlKey && !event.metaKey && !event.altKey;

  if (event.key === "Escape" && deps.isConnecting) {
    deps.toggleConnectMode();
    return true;
  }

  if (!isPlainKey) return false;

  const plainActions: Record<string, () => void> = {
    t: () => {
      deps.toggleTimeline();
      deps.applyTimelineLayout();
    },
    c: () => {
      if (deps.isGuest) return;
      if (deps.selectedCount === 2) deps.toggleSelectionConnector();
      else deps.toggleConnectMode();
    },
    l: () => deps.toggleLabels(),
    i: () => deps.toggleImages(),
    f: () => deps.requestFit(),
    g: () => deps.toggleCommunities(),
  };

  const action = plainActions[key];
  if (!action) return false;
  action();
  return true;
}

export async function handleGraphDeleteShortcut(
  event: KeyboardEvent,
  deps: GraphDeleteShortcutDependencies,
) {
  if (!event.key || (event.key !== "Delete" && event.key !== "Backspace"))
    return false;
  if (isEditableTarget(document.activeElement)) return false;

  // Prevent accidental deletes when keyboard focus is within a sidebar, modal, or overlay.
  // This ensures 'Backspace' used for navigation or UI interaction doesn't delete graph nodes.
  // We still allow 'Delete' so users can explicitly delete open entities using their keyboard.
  const active = document.activeElement;
  if (active instanceof HTMLElement) {
    const inSidebar = active.closest(
      "aside, dialog, [role='dialog'], [role='complementary'], section[aria-label='Entity Explorer workspace']",
    );
    if (inSidebar && event.key === "Backspace") {
      return false;
    }
  }

  if (deps.isGuest) return false;

  const selectedNodes = deps.cy?.$("node:selected") ?? [];
  const selectedIds = selectedNodes.map((node: any) => node.id());
  const ids = [
    ...new Set(
      selectedIds.length > 0
        ? selectedIds
        : deps.selectedId
          ? [deps.selectedId]
          : [],
    ),
  ];

  if (ids.length === 0) return false;

  event.preventDefault();
  event.stopPropagation();

  const message =
    ids.length > 1
      ? `Are you sure you want to delete ${ids.length} selected nodes and all their connections? This cannot be undone.`
      : "Are you sure you want to delete this node and all its connections? This cannot be undone.";

  const confirmed = await deps.confirm({
    title: "Confirm Delete",
    message,
    confirmLabel: "Delete",
    isDangerous: true,
  });

  if (!confirmed) return true;

  for (const id of ids) {
    await deps.deleteEntity(id);
  }

  deps.clearSelectedId();
  deps.cy?.elements().unselect();
  return true;
}

/** Supplies live view state to the shared shortcut handlers for each key press. */
export function createGraphKeyboardHandler(
  controller: Pick<
    GraphViewController,
    "cy" | "selectedId" | "selectedCount" | "applyCurrentLayout"
  >,
  deps: Pick<
    GraphViewDependencies,
    "graph" | "vault" | "modalUIStore" | "connectionModeStore"
  > & {
    notificationStore: typeof notificationStore;
  },
) {
  return async (e: KeyboardEvent) => {
    if (!e.key) return;
    if (deps.modalUIStore.isAnyModalOpen) return;

    const handledDelete = await handleGraphDeleteShortcut(e, {
      cy: controller.cy,
      selectedId: controller.selectedId,
      isGuest: deps.vault.isGuest,
      confirm: (params) => deps.notificationStore.confirm(params),
      deleteEntity: (id) => deps.vault.deleteEntity(id),
      clearSelectedId: () => {
        controller.selectedId = null;
      },
    });

    if (handledDelete) return;

    handleGraphActionShortcut(e, {
      isGuest: deps.vault.isGuest,
      selectedCount: controller.selectedCount,
      isConnecting: deps.connectionModeStore.isConnecting,
      toggleTimeline: () => deps.graph.toggleTimeline(),
      applyTimelineLayout: () => {
        controller.applyCurrentLayout({
          reason: "Keyboard Shortcut (T)",
          isForced: true,
        });
      },
      toggleConnectMode: () => deps.connectionModeStore.toggleConnectMode(),
      toggleSelectionConnector: () => {
        deps.connectionModeStore.showSelectionConnector =
          !deps.connectionModeStore.showSelectionConnector;
      },
      toggleLabels: () => deps.graph.toggleLabels(),
      toggleImages: () => deps.graph.toggleImages(),
      requestFit: () => deps.graph.requestFit(),
      toggleCommunities: () => deps.graph.toggleCommunities(),
    });
  };
}
