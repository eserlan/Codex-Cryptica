<script lang="ts">
  import "../../app.css";
  import "virtual:codex-app-icons.css";
  import { onMount } from "svelte";
  import { browser } from "$app/env";
  import { themeStore } from "#lib/stores/theme.svelte.js";
  import NotificationToast from "#lib/components/layout/NotificationToast.svelte";

  let { children } = $props();

  onMount(() => {
    if (browser) {
      void themeStore.init();
    }
  });
</script>

<svelte:head>
  <meta name="robots" content="noindex" />
</svelte:head>

<a
  href="#solo-adventure-main"
  class="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-theme-primary focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-theme-on-primary focus:outline-2 focus:outline-offset-2 focus:outline-theme-text"
>
  Skip to content
</a>

<div
  class="flex min-h-[100dvh] flex-col bg-theme-bg font-body text-theme-text"
  data-testid="solo-adventure-layout"
>
  <NotificationToast />
  {@render children()}
</div>
