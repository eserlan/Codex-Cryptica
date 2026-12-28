<script lang="ts">
  let {
    hasImage = false,
    isSaving = false,
    aiDisabled = false,
    onDrop,
    onGenerate,
    onCancel,
    onSetupAI,
  }: {
    hasImage?: boolean;
    isSaving?: boolean;
    aiDisabled?: boolean;
    onDrop: (file: File) => Promise<void> | void;
    onGenerate: () => Promise<void> | void;
    onCancel?: () => void;
    onSetupAI?: () => void;
  } = $props();

  let isDragging = $state(false);
  let isGenerating = $state(false);
  let fileInput = $state<HTMLInputElement | null>(null);
  const isBusy = $derived(isSaving || isGenerating);

  const handleDragOver = (event: DragEvent) => {
    event.preventDefault();
    isDragging = true;
  };

  const handleDragLeave = () => {
    isDragging = false;
  };

  const handleDrop = async (event: DragEvent) => {
    event.preventDefault();
    isDragging = false;
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    await onDrop(file);
  };

  const handleFileChange = async (event: Event) => {
    const target = event.target as HTMLInputElement;
    const file = target.files?.[0];
    if (!file) return;
    try {
      await onDrop(file);
    } finally {
      target.value = "";
    }
  };

  const handleGenerate = async () => {
    if (isBusy) return;
    isGenerating = true;
    try {
      await onGenerate();
    } finally {
      isGenerating = false;
    }
  };
</script>

<section
  class="rounded-3xl border border-theme-border bg-gradient-to-br from-theme-surface via-theme-surface to-theme-bg shadow-[0_24px_80px_rgba(0,0,0,0.22)] max-md:panel-flat max-md:bg-none md:p-5"
  data-testid="cover-image-panel"
>
  <div class="mb-4 flex items-start justify-between gap-3">
    <div>
      <h3
        class="font-header text-xs uppercase tracking-[0.25em] text-theme-muted"
      >
        World Image
      </h3>
      <p class="mt-1 text-sm text-theme-text/70">
        {#if hasImage}
          <span class="hidden md:inline"
            >Drop a new image to replace the current cover.</span
          >
          <span class="md:hidden"
            >Add a new image to replace the current cover.</span
          >
        {:else}
          <span class="hidden md:inline"
            >Drop an image to set the world cover.</span
          >
          <span class="md:hidden">Add an image to set the world cover.</span>
        {/if}
      </p>
    </div>

    {#if onCancel}
      <button
        type="button"
        class="touch-target rounded-lg px-3 py-1.5 text-xs uppercase tracking-[0.2em] text-theme-text hover:bg-theme-surface"
        onclick={onCancel}
        disabled={isBusy}
      >
        Cancel
      </button>
    {/if}
  </div>

  <!-- Hidden file input — used by "Choose image" button for mobile -->
  <input
    bind:this={fileInput}
    type="file"
    accept="image/*"
    class="sr-only"
    onchange={handleFileChange}
    aria-hidden="true"
    tabindex="-1"
  />

  <div
    class={`flex min-h-[200px] flex-col items-center justify-center rounded-2xl border border-dashed px-6 text-center transition-colors border-theme-border bg-theme-bg/70 ${isDragging ? "border-theme-primary bg-theme-primary/5" : ""}`}
    role="region"
    aria-label="World image upload area"
    ondragover={handleDragOver}
    ondragleave={handleDragLeave}
    ondrop={handleDrop}
  >
    <div
      class="mb-3 flex h-14 w-14 items-center justify-center rounded-full border border-dashed border-theme-border text-theme-muted"
    >
      <span aria-hidden="true" class="icon-[lucide--image-plus] h-6 w-6"></span>
    </div>

    <p
      class="max-w-sm text-sm leading-relaxed text-theme-muted hidden sm:block"
    >
      {#if hasImage}
        <span class="hidden md:inline"
          >Drag a fresh cover image onto this zone to replace the current one.</span
        >
        <span class="md:hidden"
          >Add a cover image to replace the current one.</span
        >
      {:else}
        <span class="hidden md:inline"
          >Drag a cover image here to give your world a stronger identity.</span
        >
        <span class="md:hidden"
          >Add a cover image to give your world a stronger identity.</span
        >
      {/if}
    </p>

    <div class="mt-4 flex flex-wrap justify-center gap-2">
      <!-- Explicit file-picker button — works on both desktop and mobile -->
      <button
        class="touch-target rounded-lg border border-theme-border bg-theme-surface px-3 py-2 text-micro font-bold uppercase tracking-[0.2em] text-theme-text hover:bg-theme-bg/50 disabled:opacity-50"
        onclick={() => fileInput?.click()}
        disabled={isBusy}
        data-testid="choose-image-button"
      >
        Choose image
      </button>

      {#if aiDisabled}
        <!-- AI not configured: show link to settings instead of dead-end button -->
        {#if onSetupAI}
          <button
            class="rounded-lg border border-dashed border-theme-border bg-theme-surface/30 px-3 py-2 text-micro font-medium uppercase tracking-[0.2em] text-theme-muted hover:text-theme-text hover:bg-theme-surface transition-colors"
            onclick={onSetupAI}
            disabled={isBusy}
            title="Configure AI to enable art generation"
            data-testid="setup-ai-button"
          >
            Set up AI Art
          </button>
        {/if}
      {:else}
        <button
          class={`touch-target rounded-lg border border-theme-primary/40 bg-theme-primary/10 px-3 py-2 text-micro font-bold uppercase tracking-[0.2em] text-theme-primary hover:bg-theme-primary/20 disabled:opacity-50 ${isBusy ? "animate-pulse" : ""}`}
          onclick={handleGenerate}
          disabled={isBusy}
          data-testid="generate-art-button"
        >
          {isBusy ? "Working..." : "Generate Art"}
        </button>
      {/if}
    </div>

    {#if isBusy}
      <div
        class="mt-5 w-full max-w-sm overflow-hidden rounded-full border border-theme-primary/30 bg-theme-bg/60"
        aria-label="Image generation in progress"
        role="status"
      >
        <div class="h-2 w-full bg-theme-bg/80">
          <div
            class="h-full w-2/3 animate-[pulse_1.2s_ease-in-out_infinite] bg-gradient-to-r from-theme-primary via-theme-accent to-theme-primary"
          ></div>
        </div>
      </div>
      <p
        class="mt-2 text-micro uppercase tracking-[0.2em] text-theme-primary/80"
      >
        Generating cover art...
      </p>
    {/if}
  </div>
</section>
