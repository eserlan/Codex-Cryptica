<script lang="ts">
  let {
    worldName,
    coverImage,
    isGuestMode = false,
    isSaving = false,
    onOpenCoverEditor,
    onOpenLightbox,
    onClose,
  }: {
    worldName: string;
    coverImage: string;
    isGuestMode?: boolean;
    isSaving?: boolean;
    onOpenCoverEditor: () => void;
    onOpenLightbox: (e?: MouseEvent) => void;
    onClose?: () => void;
  } = $props();
</script>

<header
  data-testid="front-page-header"
  class="relative flex flex-col gap-4 max-sm:pt-14 sm:flex-row sm:items-start sm:justify-between"
>
  <div class="min-w-0 space-y-2.5">
    <div
      class="inline-flex items-center gap-2 max-sm:absolute max-sm:left-0 max-sm:top-2 rounded-full border border-theme-primary/45 bg-theme-surface/90 px-3 py-1 text-xs font-bold uppercase tracking-[0.2em] text-theme-text shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-theme-primary)_12%,transparent)] backdrop-blur-sm"
    >
      <span class="h-2 w-2 rounded-full bg-theme-primary animate-pulse"></span>
      Front Page
    </div>
    <h1
      class="font-header text-3xl font-black tracking-tight text-theme-text sm:text-4xl xl:text-5xl uppercase break-words"
    >
      {worldName || "Untitled World"}
    </h1>
  </div>

  {#if coverImage || onClose}
    <div
      class="flex shrink-0 items-center gap-2 max-sm:absolute max-sm:right-0 max-sm:top-0 sm:self-start"
    >
      {#if coverImage}
        {#if !isGuestMode}
          <button
            type="button"
            class="touch-target inline-flex h-9 items-center justify-center rounded-full border border-theme-text/75 bg-theme-surface/90 text-xs max-sm:w-9 sm:px-4 font-bold uppercase tracking-[0.15em] text-theme-text backdrop-blur-sm transition-colors hover:bg-theme-bg disabled:cursor-not-allowed"
            onclick={onOpenCoverEditor}
            disabled={isSaving}
            aria-label="Change Image"
          >
            <span
              aria-hidden="true"
              class="icon-[lucide--image-plus] h-4 w-4 sm:hidden"
            ></span>
            <span class="max-sm:hidden">Change Image</span>
          </button>
        {/if}
        <button
          type="button"
          class="touch-target inline-flex h-9 w-9 items-center justify-center rounded-full border border-theme-text/75 bg-theme-bg/90 text-theme-text backdrop-blur-sm transition-colors hover:bg-theme-surface"
          onclick={onOpenLightbox}
          aria-label="Open cover image lightbox"
          title="Open cover image"
        >
          <span aria-hidden="true" class="icon-[lucide--maximize-2] h-4 w-4"
          ></span>
        </button>
      {/if}
      {#if onClose}
        <button
          type="button"
          class="touch-target inline-flex h-9 w-9 items-center justify-center rounded-full border border-theme-text/75 bg-theme-bg/90 text-theme-text backdrop-blur-sm transition-colors hover:bg-theme-surface"
          onclick={onClose}
          aria-label="Close front page"
          title="Close front page"
        >
          <span aria-hidden="true" class="icon-[lucide--x] h-4 w-4"></span>
        </button>
      {/if}
    </div>
  {/if}
</header>
