import { browser } from "$app/env";
import { resolve } from "$app/paths";
import { page } from "$app/state";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";

export function initializeLayoutMap() {
  let mapSession = $state<any>(null);
  let VTTSharedImageLightbox = $state<any>(null);
  $effect(() => {
    if (!browser) return;

    if (
      page.url.pathname.startsWith(resolve(`map`)) ||
      sessionModeStore.isGuestMode
    ) {
      import("#lib/stores/map-session.svelte.js")
        .then((m) => {
          mapSession = m.mapSession;
        })
        .catch((err) => {
          console.error("Failed to lazy-load map-session store", err);
        });
      import("#lib/components/vtt/VTTSharedImageLightbox.svelte")
        .then((m) => {
          VTTSharedImageLightbox = m.default;
        })
        .catch((err) => {
          console.error("Failed to lazy-load VTTSharedImageLightbox", err);
        });
    }
  });

  return {
    get session() {
      return mapSession;
    },
    get Lightbox() {
      return VTTSharedImageLightbox;
    },
  };
}
