<script lang="ts">
  import { navigationHistoryStore } from "#lib/stores/navigation/NavigationHistoryStore.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { browser } from "$app/env";
  import { beforeNavigate } from "$app/navigation";
  import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
  import { isLiveSessionGuest } from "./live-session";
  import { leaveLiveSession } from "./leave-session";

  $effect(() => {
    const id = layoutUIStore.isEntityExplorerWorkspace
      ? layoutUIStore.focusedEntityId
      : modalUIStore.showZenMode
        ? modalUIStore.zenModeEntityId
        : vault?.selectedEntityId;

    if (id) {
      navigationHistoryStore.push(id);
    }
  });

  const isValidEntity = (id: string) => !!vault?.entities?.[id];

  function applyNewEntity(newId: string) {
    if (layoutUIStore.isEntityExplorerWorkspace) {
      layoutUIStore.openEntityExplorerWorkspace(newId);
    } else if (modalUIStore.showZenMode) {
      modalUIStore.openZenMode(newId, modalUIStore.zenModeActiveTab);
    } else {
      vault.selectedEntityId = newId;
    }
  }

  export function tryNavigate(direction: "back" | "forward") {
    const newId =
      direction === "back"
        ? navigationHistoryStore.back(isValidEntity)
        : navigationHistoryStore.forward(isValidEntity);

    if (newId) {
      applyNewEntity(newId);
    } else if (isLiveSessionGuest()) {
      if (direction === "back") {
        void leaveLiveSession();
      }
    } else {
      if (browser) {
        if (direction === "back") {
          window.history.back();
        } else {
          window.history.forward();
        }
      }
    }
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    if (e.shiftKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      if (typeof document === "undefined") return;

      const activeElement = document.activeElement;
      const isInput =
        activeElement &&
        (activeElement.tagName === "INPUT" ||
          activeElement.tagName === "TEXTAREA" ||
          (activeElement as HTMLElement).isContentEditable);
      if (isInput) return;

      if (modalUIStore?.isAnyModalOpen && !modalUIStore?.showZenMode) {
        return;
      }

      if (
        layoutUIStore.isEntityExplorerWorkspace &&
        !layoutUIStore.focusedEntityId
      ) {
        return;
      }

      e.preventDefault();

      if (e.key === "ArrowLeft") {
        tryNavigate("back");
      } else {
        tryNavigate("forward");
      }
    }
  }

  const ENTITY_ROUTE = /\/vault\/[^/]+\/entity\/[^/]+$/;

  function trackOriginPath(fromUrl: URL | null | undefined) {
    if (fromUrl && !ENTITY_ROUTE.test(fromUrl.pathname)) {
      modalUIStore.lastAppPath = `${fromUrl.pathname}${fromUrl.search || ""}`;
    }
  }

  function handleHistoryPop(delta: number, cancel: () => void): boolean {
    if (delta === 0) return false;

    const newId =
      delta < 0
        ? navigationHistoryStore.back(isValidEntity)
        : navigationHistoryStore.forward(isValidEntity);

    if (newId) {
      cancel();
      applyNewEntity(newId);
      return true;
    }

    return false;
  }

  beforeNavigate((navigation) => {
    if (navigation.shallow && navigation.type === "goto") return;

    trackOriginPath(navigation.from?.url);

    if (navigation.type === "popstate") {
      const handled =
        navigation.delta !== undefined &&
        handleHistoryPop(navigation.delta, () => navigation.cancel());
      if (!handled && isLiveSessionGuest()) {
        navigation.cancel();
        void leaveLiveSession();
      }
    }
  });
</script>

<svelte:window onkeydown={handleKeydown} />
