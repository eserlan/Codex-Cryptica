<script lang="ts">
  import { building, browser } from "$app/env";
  import { page } from "$app/state";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
  import { onboardingFunnel } from "#lib/app/onboarding/onboarding-funnel.js";
  import WelcomeScreen from "./WelcomeScreen.svelte";
  import RootMetadata from "./RootMetadata.svelte";
  import PendingImportFlow from "./PendingImportFlow.svelte";
  import AppWorkspace from "./AppWorkspace.svelte";
  import { PageComponents } from "./page-components.svelte.js";
  const components = new PageComponents();
  let isPickerOpen = $state(false);
  // Check if we're in guest/share mode - guard for prerendering
  const shareId = $derived(
    building ? null : page.url.searchParams.get("shareId"),
  );
  const isGuestMode = $derived(!!shareId);

  $effect(() => {
    const prefetchTimer = setTimeout(
      () => components.loadHeavyComponents(),
      1000,
    );
    return () => clearTimeout(prefetchTimer);
  });
  const isShowingAppSurface = $derived(
    !onboardingStore.isLandingPageVisible ||
      (!building && page.url.searchParams.has("demo")) ||
      isGuestMode,
  );

  $effect(() => {
    const isSkippingLanding =
      browser && (!onboardingStore.isLandingPageVisible || isGuestMode);
    const isVaultReady = vault.isInitialized || isGuestMode;
    if ((isSkippingLanding || isVaultReady) && components.needsLoading) {
      components.loadHeavyComponents();
    }
  });
</script>

<RootMetadata {isGuestMode} />
<PendingImportFlow
  onPickerOpenChange={(open) => (isPickerOpen = open)}
  onWelcomeShown={() => {
    if (!isGuestMode && onboardingStore.isLandingPageVisible) {
      onboardingFunnel.track("welcome_shown");
    }
  }}
/>
<div
  class="flex h-full min-h-0 bg-chrome-bg text-chrome-text overflow-hidden relative"
  data-testid="app-route-shell"
>
  <AppWorkspace
    {components}
    {isGuestMode}
    {isShowingAppSurface}
    {isPickerOpen}
  />
  <WelcomeScreen
    visible={!isGuestMode &&
      onboardingStore.isLandingPageVisible &&
      (building || !page.url.searchParams.has("demo"))}
  />
</div>
