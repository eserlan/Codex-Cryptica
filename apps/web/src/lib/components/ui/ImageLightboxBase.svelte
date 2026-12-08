<script lang="ts">
  import type { Snippet } from "svelte";
  import { fade } from "svelte/transition";
  import { quintOut } from "svelte/easing";
  import { focusTrap } from "#lib/actions/focusTrap.js";
  import type { LightboxOriginRect } from "#lib/stores/ui/lightbox.svelte.js";

  let {
    show = $bindable(false),
    imageUrl,
    title = "",
    originRect = null,
    extraActions,
  }: {
    show: boolean;
    imageUrl: string;
    title?: string;
    originRect?: LightboxOriginRect | null;
    extraActions?: Snippet;
  } = $props();

  function zoomFrom(_node: HTMLElement) {
    const origin = originRect;
    if (!origin) {
      // Fallback: scale up from center with fade
      return {
        duration: 350,
        easing: quintOut,
        css: (t: number) => {
          const scale = 0.9 + 0.1 * t;
          return `transform: scale(${scale}); opacity: ${t};`;
        },
      };
    }

    // Capture precise rendered bounding box of the full-screen image
    const rect = _node.getBoundingClientRect();
    const finalWidth = rect.width || 800;
    const finalHeight = rect.height || 600;

    // Center of the clicked element (origin rect)
    const originCenterX = origin.x + origin.width / 2;
    const originCenterY = origin.y + origin.height / 2;

    // Center of the final rendered full-screen image
    const finalCenterX =
      (rect.left ??
        (typeof window !== "undefined" ? window.innerWidth / 2 : 960)) +
      finalWidth / 2;
    const finalCenterY =
      (rect.top ??
        (typeof window !== "undefined" ? window.innerHeight / 2 : 540)) +
      finalHeight / 2;

    // Translation required to match click origin center
    const startX = originCenterX - finalCenterX;
    const startY = originCenterY - finalCenterY;

    // Mathematically exact starting scale relative to the final rendered image size
    const startScale = Math.min(Math.max(origin.width / finalWidth, 0.05), 1.0);

    return {
      duration: 600,
      easing: quintOut,
      css: (t: number) => {
        const scale = startScale + (1 - startScale) * t;
        const x = startX * (1 - t);
        const y = startY * (1 - t);
        return `transform: translate3d(${x}px, ${y}px, 0) scale(${scale}); opacity: ${t};`;
      },
    };
  }

  let isLoaded = $state(false);
  let loadedUrl = $state("");

  $effect(() => {
    if (show && imageUrl) {
      if (loadedUrl !== imageUrl) {
        isLoaded = false;
        loadedUrl = "";
      }
      if (typeof window !== "undefined" && import.meta.env.MODE === "test") {
        loadedUrl = imageUrl;
        isLoaded = true;
      } else {
        const img = new Image();
        img.src = imageUrl;
        img.onload = () => {
          loadedUrl = imageUrl;
          isLoaded = true;
        };
      }
    } else if (!show) {
      // Reset loading states after exit transitions complete (600ms) to ensure next opening morphs dynamically
      const timer = setTimeout(() => {
        isLoaded = false;
        loadedUrl = "";
      }, 650);
      return () => clearTimeout(timer);
    }
  });

  function openInStandaloneWindow(event: MouseEvent) {
    event.stopPropagation();
    if (!imageUrl || typeof window === "undefined") return;
    window.open(imageUrl, "_blank", "noopener,noreferrer");
  }

  const handleKeydown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      show = false;
    }
  };
</script>

{#if show}
  <div
    use:focusTrap
    role="dialog"
    aria-modal="true"
    aria-label="Image View"
    tabindex="-1"
    class="fixed inset-0 bg-black/95 z-[200] flex items-center justify-center p-4 w-full h-full outline-none pointer-events-none"
    onkeydown={handleKeydown}
    transition:fade={{ duration: 500 }}
  >
    <div
      class="pointer-events-auto absolute top-4 right-4 z-10 flex items-center gap-2"
    >
      <!-- Pop out button -->
      <button
        class="text-white/70 hover:text-white p-2 rounded-full hover:bg-white/10 transition focus-visible:ring-2 focus-visible:ring-white outline-none disabled:opacity-40 disabled:cursor-not-allowed"
        onclick={openInStandaloneWindow}
        aria-label="Open image in standalone window"
        title="Open image in standalone window"
        disabled={!imageUrl}
        type="button"
      >
        <span aria-hidden="true" class="icon-[lucide--external-link] w-6 h-6"
        ></span>
      </button>

      {@render extraActions?.()}

      <!-- Explicit Close Button -->
      <button
        class="text-white/70 hover:text-white p-2 rounded-full hover:bg-white/10 transition focus-visible:ring-2 focus-visible:ring-white outline-none"
        onclick={(e) => {
          e.stopPropagation();
          show = false;
        }}
        aria-label="Close image view"
        type="button"
      >
        <span aria-hidden="true" class="icon-[lucide--x] w-8 h-8"></span>
      </button>
    </div>

    {#if isLoaded && loadedUrl}
      <img
        src={loadedUrl}
        alt={title}
        loading="lazy"
        decoding="async"
        class="max-w-full max-h-full object-contain shadow-2xl rounded pointer-events-none"
        transition:zoomFrom
      />
    {:else}
      <div class="flex flex-col items-center gap-4 text-white/50">
        <span
          aria-hidden="true"
          class="icon-[lucide--loader-2] w-12 h-12 animate-spin"
        ></span>
        <span class="text-sm font-mono tracking-widest uppercase"
          >Resolving Neural Visual...</span
        >
      </div>
    {/if}

    <button
      type="button"
      class="pointer-events-auto absolute inset-0 z-0 cursor-default bg-transparent focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white"
      aria-label="Close image view backdrop"
      onpointerdown={(event) => event.preventDefault()}
      onclick={() => (show = false)}
    ></button>
  </div>
{/if}
