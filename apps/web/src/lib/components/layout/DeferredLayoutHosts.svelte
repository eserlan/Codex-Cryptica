<script lang="ts">
  import { browser } from "$app/env";
  import { page } from "$app/state";
  import { onMount } from "svelte";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import { loadGuestSessionBootstrapOrdered } from "./deferred-layout-hosts.js";

  let {
    includeOnboarding = true,
  }: {
    includeOnboarding?: boolean;
  } = $props();

  let OnboardingHostComponent = $state<any>(null);
  let GuestSessionBootstrapComponent = $state<any>(null);
  let guestBootstrapLoading = false;

  const needsGuestSessionBootstrap = $derived(
    browser &&
      (!!page.url.searchParams.get("shareId") || sessionModeStore.isGuestMode),
  );

  onMount(() => {
    if (!browser || !includeOnboarding) return;
    void import("#lib/components/onboarding/OnboardingHost.svelte")
      .then((m) => {
        OnboardingHostComponent = m.default;
      })
      .catch((error) => {
        console.warn("[Onboarding] Failed to load OnboardingHost", error);
      });
  });

  $effect(() => {
    if (!needsGuestSessionBootstrap) return;
    if (GuestSessionBootstrapComponent || guestBootstrapLoading) return;
    guestBootstrapLoading = true;
    void loadGuestSessionBootstrapOrdered(
      () => import("#lib/cloud-bridge/p2p/guest-bootstrap.js"),
      () => import("#lib/components/vtt/GuestSessionBootstrap.svelte"),
    )
      .then((component) => {
        GuestSessionBootstrapComponent = component;
      })
      .catch((error) => {
        guestBootstrapLoading = false;
        console.warn(
          "[GuestMode] Failed to load guest session bootstrap",
          error,
        );
      });
  });
</script>

{#if includeOnboarding && OnboardingHostComponent}
  <OnboardingHostComponent />
{/if}

{#if GuestSessionBootstrapComponent}
  <GuestSessionBootstrapComponent />
{/if}
