<script lang="ts">
  import type { Snippet } from "svelte";
  import type { SoloPlayerView } from "#lib/components/solo/solo-player-types.js";
  import "./adventure-focus-scrollbar.css";
  import AdventureArtworkLightbox from "./artwork/AdventureArtworkLightbox.svelte";
  import { bodyPortal } from "./adventure-phone-surface.js";
  import type { AdventurePlayLayout } from "./adventure-play-layout.svelte.js";

  type Common = {
    layout: AdventurePlayLayout;
    header: Snippet;
    story: Snippet;
    composer: Snippet;
    overlays?: Snippet;
  };
  /** The full AI GM screen: its panels may use the whole session. */
  type GmShell = Common & {
    spoilerShield: "gm";
    labelledBy: string;
    sidebar?: Snippet;
    onkeydown: (event: KeyboardEvent) => void;
  };
  /**
   * A player-only screen: the sidebar is handed the sanitised player view and
   * is not shown until one exists, so it never needs the session itself.
   */
  type StrictShell = Common & {
    spoilerShield: "strict";
    label: string;
    playerView: SoloPlayerView | null;
    sidebar?: Snippet<[view: SoloPlayerView]>;
  };

  let props: GmShell | StrictShell = $props();

  const layout = $derived(props.layout);
  const viewport = $derived(layout.viewport);
  const story = $derived(layout.story);
</script>

{#snippet lightbox()}
  <!-- Portaled to <body> so the fixed lightbox always covers the viewport and
       never depends on the surface (a size container) as an ancestor. -->
  <div class="contents" use:bodyPortal={true}>
    <AdventureArtworkLightbox controller={layout.lightbox} />
  </div>
{/snippet}

<!-- No viewport breakpoints for side-by-side layout: the surface is often
     hosted in the app's own narrow sidebar, where a viewport breakpoint still
     fires. The scene sidebar uses a container query on the surface's width. -->
{#if props.spoilerShield === "gm"}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <section
    bind:this={viewport.element}
    use:bodyPortal={viewport.phone}
    class="@container fixed inset-0 z-[100] flex h-[100dvh] min-h-0 w-full flex-col overflow-hidden bg-theme-bg sm:relative sm:inset-auto sm:z-auto sm:h-auto sm:min-h-[65vh] sm:flex-1"
    style={viewport.keyboardStyle}
    role={viewport.phone ? "dialog" : undefined}
    aria-modal={viewport.phone ? "true" : undefined}
    aria-labelledby={props.labelledBy}
    data-testid="adventure-play-surface"
    data-spoiler-shield="gm"
    onkeydown={props.onkeydown}
  >
    {@render props.header()}
    <div class="flex min-h-0 flex-1 flex-col @4xl:flex-row">
      {@render props.sidebar?.()}
      <div
        class="flex min-h-0 min-w-0 flex-1 flex-col"
        data-testid="adventure-play-column"
      >
        <main
          class="adventure-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary sm:p-4 @4xl:p-6"
          tabindex="-1"
          bind:this={story.element}
          onscroll={story.handleScroll}
          data-testid="adventure-play-viewport"
        >
          <div class="mx-auto max-w-3xl space-y-4">
            {@render props.story()}
          </div>
        </main>
        {@render props.composer()}
      </div>
    </div>
    {@render lightbox()}
    {@render props.overlays?.()}
  </section>
{:else}
  <div
    bind:this={viewport.element}
    class="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden bg-theme-bg"
    style={viewport.keyboardStyle}
    role="region"
    aria-label={props.label}
    data-testid="solo-session-view"
    data-spoiler-shield="strict"
  >
    {@render props.header()}
    <div class="@container flex min-h-0 min-w-0 flex-1 flex-col">
      <div class="flex min-h-0 min-w-0 flex-1 flex-col @4xl:flex-row">
        {#if props.playerView}
          {@render props.sidebar?.(props.playerView)}
        {/if}
        <div class="flex min-h-0 min-w-0 flex-1 flex-col">
          <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
          <div
            bind:this={story.element}
            onscroll={story.handleScroll}
            tabindex="0"
            role="region"
            class="adventure-scrollbar min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-3 py-4 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-theme-primary sm:px-4 sm:py-6"
            aria-live="polite"
            aria-label="Adventure transcript"
            data-testid="solo-session-transcript"
          >
            <div class="mx-auto max-w-3xl space-y-5">
              {@render props.story()}
            </div>
          </div>
          {@render props.composer()}
        </div>
      </div>
    </div>
    {@render lightbox()}
    {@render props.overlays?.()}
  </div>
{/if}
