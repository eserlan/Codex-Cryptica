<script lang="ts">
  /** An entry's picture, with a placeholder until the file has loaded. */
  let {
    src,
    alt,
    onRatio,
  }: {
    src: string;
    alt: string;
    /** Reports width divided by height once the file has loaded. */
    onRatio?: (src: string, ratio: number) => void;
  } = $props();

  // Remembering which source finished means a new picture starts as loading.
  let settledSrc = $state<string | null>(null);
  const isLoaded = $derived(settledSrc === src);
  const settle = () => (settledSrc = src);
  const handleLoad = (event: Event) => {
    settle();
    const { naturalWidth, naturalHeight } =
      event.currentTarget as HTMLImageElement;
    if (naturalWidth && naturalHeight) {
      onRatio?.(src, naturalWidth / naturalHeight);
    }
  };
</script>

{#if !isLoaded}
  <div
    class="absolute inset-0 flex flex-col items-center justify-center bg-theme-bg/40 animate-pulse text-theme-text gap-2"
  >
    <span aria-hidden="true" class="icon-[lucide--image] w-8 h-8 opacity-30"
    ></span>
    <span class="text-micro font-mono uppercase tracking-wider opacity-40">
      Resolving Neural Visual...
    </span>
  </div>
{/if}
<img
  {src}
  {alt}
  loading="lazy"
  decoding="async"
  onload={handleLoad}
  onerror={settle}
  class="w-full h-full object-contain transition-all duration-300 mx-auto {isLoaded
    ? 'opacity-90 group-hover:opacity-100 scale-100'
    : 'opacity-0 scale-95'}"
/>
