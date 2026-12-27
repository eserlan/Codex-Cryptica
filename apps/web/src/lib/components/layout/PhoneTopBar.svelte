<script lang="ts">
  import type { Snippet } from "svelte";
  import { usePhoneChrome } from "#lib/stores/ui/phone-chrome.svelte.js";

  let {
    screenTop = false,
    class: className = "",
    children,
  }: {
    /** This bar touches the top of the screen, so its space under the status
     *  bar and camera stays covered when it folds. */
    screenTop?: boolean;
    class?: string;
    children: Snippet;
  } = $props();

  const chrome = usePhoneChrome();
  const folded = $derived(chrome?.hidden ?? false);
</script>

<!-- A bar that folds away while a phone view scrolls. From md up it is not
     there at all: the wrapper lays its children out as if they had no parent. -->
<div
  class="phone-top-bar {className}"
  class:folded
  class:screen-top={screenTop}
  data-folded={folded}
  data-testid="phone-top-bar"
  onfocusin={() => chrome?.show()}
>
  <div class="phone-top-bar-content" {@attach chrome?.bar}>
    {@render children()}
  </div>
</div>

<style>
  .phone-top-bar,
  .phone-top-bar-content {
    display: contents;
  }

  @media (max-width: 767.98px) {
    .phone-top-bar {
      display: grid;
      flex-shrink: 0;
      grid-template-rows: 1fr;
      grid-template-columns: minmax(0, 1fr);
      transition:
        grid-template-rows 200ms ease-out,
        padding-top 200ms ease-out;
    }

    .phone-top-bar-content {
      display: block;
      min-height: 0;
    }

    .folded {
      grid-template-rows: 0fr;
    }

    .folded > .phone-top-bar-content {
      overflow: hidden;
    }

    .folded.screen-top {
      padding-top: env(safe-area-inset-top, 0px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .phone-top-bar {
      transition: none;
    }
  }
</style>
