import { THEMES } from "schema";
import { browser } from "$app/env";
import { page } from "$app/state";
import { onDestroy } from "svelte";
import { helpStore } from "#lib/stores/help.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { themeStore } from "#lib/stores/theme.svelte.js";
import { demoService } from "#lib/services/demo.js";
import { getHelpArticleIdFromHash } from "#lib/components/help/help-direct-link.js";
import { HELP_ARTICLE_IDS } from "#lib/config/help-article-metadata.js";
import { VERSION } from "#lib/config/index.js";
import { shouldConsiderVaultThemePrompt as themePromptGate } from "#lib/app/onboarding/vault-theme-prompt-gate.js";
import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { vaultThemePromptStore } from "#lib/stores/ui/vault-theme-prompt.svelte.js";

export function initializeLayoutOnboarding(
  isPopup: () => boolean,
  isDocumentVisible: () => boolean,
) {
  let disposed = false;
  let versionMarkInFlight = false;
  if (browser) {
    const requestedTheme = page.url.searchParams.get("theme");
    if (requestedTheme && requestedTheme in THEMES) {
      themeStore.currentThemeId = requestedTheme;
    }

    // Strip funnel tracking params — defer so the CF beacon fires first
    const trackingParams = ["ref", "utm_source", "utm_medium", "utm_campaign"];
    if (trackingParams.some((p) => page.url.searchParams.has(p))) {
      const clean = new URL(page.url.href);
      trackingParams.forEach((p) => clean.searchParams.delete(p));
      requestIdleCallback(
        () => history.replaceState(history.state, "", clean.toString()),
        { timeout: 3000 },
      );
    }
  }

  let lastDemoQueryParam: string | null = null;
  // A user who answered the goal invitation never takes the tour, so the
  // prompt asks whether they are onboarded at all (spec 175, FR-003a).
  const shouldConsiderVaultThemePrompt = (activeVaultId: string) =>
    themePromptGate({
      isBrowser: browser,
      isInitialized: vault.isInitialized,
      isDocumentVisible: isDocumentVisible(),
      activeVaultId,
      isDemoMode: sessionModeStore.isDemoMode,
      isGuestMode: sessionModeStore.isGuestMode,
      isLandingVisible: onboardingStore.isLandingPageVisible,
      dismissedWorldPage: onboardingStore.dismissedWorldPage,
      showChangelog: onboardingStore.showChangelog,
      hasSeenTour: helpStore.hasSeen("initial-onboarding"),
      goalInvitationResolved: onboardingStore.goalInvitation !== null,
      firstRunGuidanceActive: onboardingStore.firstRunGuidanceActive,
      activeTour: !!helpStore.activeTour,
      anyModalOpen: modalUIStore.isAnyModalOpen,
    });

  $effect(() => {
    const activeVaultId = vault.activeVaultId;

    if (
      !browser ||
      !vault.isInitialized ||
      !activeVaultId ||
      sessionModeStore.isDemoMode ||
      sessionModeStore.isGuestMode
    ) {
      vaultThemePromptStore.stopTracking();
      return;
    }

    if (!isDocumentVisible()) {
      vaultThemePromptStore.pauseTracking();
      return;
    }

    vaultThemePromptStore.startTracking(activeVaultId);
  });

  // Help Hash Navigation
  let helpHashTimer: ReturnType<typeof setTimeout> | undefined;

  $effect(() => {
    if (!helpStore.isInitialized || isPopup()) return;
    const articleId = getHelpArticleIdFromHash(page.url.hash);
    if (!articleId || !HELP_ARTICLE_IDS.has(articleId)) return;
    let active = true;
    helpHashTimer = setTimeout(() => {
      helpHashTimer = undefined;
      if (active) helpStore.openHelpToArticle(articleId);
    }, 100);
    return () => {
      active = false;
      if (helpHashTimer) {
        clearTimeout(helpHashTimer);
        helpHashTimer = undefined;
      }
    };
  });

  // Demo Logic
  $effect(() => {
    const demoTheme = page.url.searchParams.get("demo");
    if (!demoTheme || demoTheme === lastDemoQueryParam) return;
    lastDemoQueryParam = demoTheme;
    if (!sessionModeStore.wasConverted) {
      demoService.startDemo(demoTheme);
    }
  });

  // First-time user: silently record the latest release as seen so brand-new
  // users never get a changelog popup on their very first launch.
  $effect(() => {
    if (
      browser &&
      vault.isInitialized &&
      !sessionModeStore.isDemoMode &&
      !onboardingStore.isLandingPageVisible &&
      !onboardingStore.lastSeenVersion &&
      !versionMarkInFlight
    ) {
      versionMarkInFlight = true;
      void import("#lib/content/changelog/releases.json")
        .then((mod) => {
          if (
            disposed ||
            !vault.isInitialized ||
            sessionModeStore.isDemoMode ||
            onboardingStore.isLandingPageVisible ||
            onboardingStore.lastSeenVersion
          ) {
            return;
          }
          onboardingStore.markVersionAsSeen(
            mod.default?.[0]?.version ?? VERSION,
          );
        })
        .catch((error) => {
          console.warn(
            "[Onboarding] Failed to load changelog releases, falling back to app version",
            error,
          );
          if (
            disposed ||
            !vault.isInitialized ||
            sessionModeStore.isDemoMode ||
            onboardingStore.isLandingPageVisible ||
            onboardingStore.lastSeenVersion
          ) {
            return;
          }
          onboardingStore.markVersionAsSeen(VERSION);
        })
        .finally(() => {
          versionMarkInFlight = false;
        });
    }
  });

  // Theme discovery should happen after the user has some real time in the
  // vault, not immediately after creation or a single first edit.
  $effect(() => {
    const activeVaultId = vault.activeVaultId;
    const entityCount = vault.allEntities.length;

    if (
      !activeVaultId ||
      !shouldConsiderVaultThemePrompt(activeVaultId) ||
      !vaultThemePromptStore.shouldAutoPrompt(activeVaultId, entityCount)
    ) {
      return;
    }

    void themeStore.hasSavedThemeForVault(activeVaultId).then((hasTheme) => {
      if (
        !hasTheme &&
        vault.activeVaultId === activeVaultId &&
        shouldConsiderVaultThemePrompt(activeVaultId) &&
        vaultThemePromptStore.shouldAutoPrompt(
          activeVaultId,
          vault.allEntities.length,
        )
      ) {
        modalUIStore.openVaultThemePrompt(activeVaultId);
      }
    });
  });

  onDestroy(() => {
    disposed = true;
    vaultThemePromptStore.stopTracking();
  });
}
