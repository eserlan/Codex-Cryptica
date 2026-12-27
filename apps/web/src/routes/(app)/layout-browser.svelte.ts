import { browser } from "$app/env";
import { page } from "$app/state";
import { onMount } from "svelte";
import { initFullscreenOnFirstInteraction } from "#lib/app/init/fullscreen-on-interaction.js";
import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";

export function initializeLayoutBrowser(
  getRouteContent: () => HTMLElement | undefined,
  getHeader: () => HTMLElement | undefined,
  isMapFullscreen: () => boolean,
  isAnyModalOpen: () => boolean,
  isHeaderFolded: () => boolean,
) {
  $effect(() => {
    // When navigating to a new route, if focus is on document.body, focus the
    // route content container so PageDown, Space, and arrow keys scroll it immediately.
    const _path = page.url.pathname;
    const routeContentEl = getRouteContent();
    if (browser && routeContentEl) {
      requestAnimationFrame(() => {
        const routeContentEl = getRouteContent();
        if (
          routeContentEl &&
          (!document.activeElement || document.activeElement === document.body)
        ) {
          routeContentEl.focus({ preventScroll: true });
        }
      });
    }
  });

  onMount(() => {
    if (!browser) return;
    if (!layoutUIStore.autoFullscreen) return;
    return initFullscreenOnFirstInteraction();
  });

  // `100dvh` (app.css's --app-viewport-height fallback) is supposed to track
  // the real visible viewport as mobile browser chrome (address bar, toolbar)
  // shows/hides, but its live-recalculation is inconsistently timed across
  // Android browsers — it can report a taller height than what's actually
  // visible right after the chrome expands, leaving a blank gap below the
  // app between it and the browser UI. VisualViewport is older, more
  // consistently supported, and reports the actual visible height directly,
  // so once mounted we override the CSS unit with a measured pixel value.
  onMount(() => {
    if (!browser || !window.visualViewport) return;

    const root = document.documentElement;
    const vv = window.visualViewport;

    let lastHeight: number | null = null;
    const setViewportHeight = () => {
      if (lastHeight === vv.height) return;
      lastHeight = vv.height;
      root.style.setProperty("--app-viewport-height", `${vv.height}px`);
    };

    setViewportHeight();
    vv.addEventListener("resize", setViewportHeight);
    vv.addEventListener("scroll", setViewportHeight);

    return () => {
      vv.removeEventListener("resize", setViewportHeight);
      vv.removeEventListener("scroll", setViewportHeight);
    };
  });

  // Header Height CSS Var
  $effect(() => {
    if (!browser) return;

    const headerEl = getHeader();
    if (isMapFullscreen() || !headerEl) {
      document.documentElement.style.setProperty("--header-height", "0px");
      return;
    }

    // Folded away on a phone: only the space under the status bar is left.
    if (isHeaderFolded()) {
      document.documentElement.style.setProperty(
        "--header-height",
        "env(safe-area-inset-top, 0px)",
      );
      return;
    }

    if (headerEl) {
      const updateHeight = () => {
        const headerEl = getHeader();
        if (!headerEl) return;
        const height = headerEl.getBoundingClientRect().height;
        document.documentElement.style.setProperty(
          "--header-height",
          `${height}px`,
        );
      };
      updateHeight();
      const observer = new ResizeObserver(updateHeight);
      observer.observe(headerEl);
      return () => observer.disconnect();
    }
  });

  // Deferred inert / aria-hidden state to prevent focus-hiding warnings
  let isBackgroundInert = $state(false);
  $effect(() => {
    if (isAnyModalOpen()) {
      const activeEl = document.activeElement as HTMLElement | null;
      if (
        activeEl &&
        activeEl instanceof HTMLElement &&
        activeEl !== document.body
      ) {
        activeEl.blur();
      }
      isBackgroundInert = true;
    } else {
      isBackgroundInert = false;
    }
  });

  return {
    get isBackgroundInert() {
      return isBackgroundInert;
    },
  };
}
