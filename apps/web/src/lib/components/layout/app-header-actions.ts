import { goto } from "$app/navigation";
import { resolve } from "$app/paths";
import { vault } from "#lib/stores/vault.svelte.js";
import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { guestVault } from "#lib/stores/guest-vault.svelte.js";

export const openFrontPage = () => {
  layoutUIStore.closeSidebar();
  modalUIStore.closeZenMode();
  vault.selectedEntityId = null;
  onboardingStore.toggleWelcomeScreen(true);
  onboardingStore.dismissedLandingPage = true;
  onboardingStore.restoreWorldPage();
};

/**
 * Where the header brand and the Utilities "Front page" row lead. A published
 * world's visitor stays in that world, on its own page.
 */
export const goToFrontPage = () => {
  if (sessionModeStore.isGuestMode && guestVault.publishId) {
    modalUIStore.closeZenMode();
    vault.selectedEntityId = null;
    onboardingStore.restoreWorldPage();
    void goto(
      resolve("/(app)/guest/[publishId]", { publishId: guestVault.publishId }),
    );
    return;
  }
  openFrontPage();
  void goto(resolve("/(app)"));
};
