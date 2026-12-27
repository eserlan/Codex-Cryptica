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
  <div class="window">
    <div class="content" {@attach chrome?.bar}>
      {@render children()}
    </div>
  </div>
</div>

<style>
  .phone-top-bar,
  .window,
  .content {
    display: contents;
  }

  @media (max-width: 767.98px) {
    .phone-top-bar {
      /* Must stay under SETTLE_MS in phone-chrome.svelte.ts. */
      --fold-time: 260ms;
      --fold-ease: cubic-bezier(0.3, 0.7, 0.2, 1);
      display: grid;
      flex-shrink: 0;
      grid-template-rows: 1fr;
      grid-template-columns: minmax(0, 1fr);
      /* Hangs the bar from the moving edge, so it leaves over the top instead
         of being cut off from below. */
      align-content: end;
      /* Overflow opens again only at the end, so menus can reach outside. */
      transition:
        grid-template-rows var(--fold-time) var(--fold-ease),
        padding-top var(--fold-time) var(--fold-ease),
        overflow 0s var(--fold-time) allow-discrete;
    }

    .window {
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
      min-height: 0;
    }

    /* Fades rather than moves: a transform would trap the fixed sheets some
       bars open. */
    .content {
      display: block;
      flex-shrink: 0;
      transition: opacity var(--fold-time) ease-out;
    }

    .folded {
      grid-template-rows: 0fr;
      overflow: hidden;
      transition-delay: 0s;
    }

    .folded > .window > .content {
      opacity: 0;
    }

    .folded.screen-top {
      padding-top: env(safe-area-inset-top, 0px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .phone-top-bar,
    .content {
      transition: none;
    }
  }
</style>
