<script lang="ts">
  import {
    defaultRoleForEntityType,
    type EntityImageRole,
    type EntityImageVisibility,
  } from "schema";
  import {
    ENTITY_IMAGE_ROLES,
    ENTITY_IMAGE_ROLE_LABELS,
    type AddGalleryImageOptions,
  } from "./entity-image-gallery.js";

  let {
    entityType,
    isSaving = false,
    onSubmitFile,
    onCancel,
  }: {
    entityType: string;
    isSaving?: boolean;
    onSubmitFile: (
      file: File,
      options: AddGalleryImageOptions,
    ) => Promise<void>;
    onCancel: () => void;
  } = $props();

  const formId = $props.id();

  let role = $state<EntityImageRole>("other");
  let label = $state("");
  let caption = $state("");
  let alt = $state("");
  let hiddenFromPlayers = $state(false);
  let setAsPrimary = $state(false);
  let fileInput = $state<HTMLInputElement | null>(null);

  $effect(() => {
    role = defaultRoleForEntityType(entityType);
  });

  async function handleFileChange(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const visibility: EntityImageVisibility = hiddenFromPlayers
      ? "hidden"
      : "visible";
    try {
      await onSubmitFile(file, {
        role,
        label,
        caption,
        alt,
        visibility,
        setAsPrimary,
      });
    } finally {
      input.value = "";
    }
  }
</script>

<div
  class="space-y-3 rounded-lg border border-theme-border bg-theme-surface p-3 text-theme-text"
  data-testid="gallery-add-form"
>
  <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
    <div>
      <label
        for="{formId}-role"
        class="mb-1 block text-xs font-semibold text-theme-text"
      >
        Role
      </label>
      <select
        id="{formId}-role"
        bind:value={role}
        disabled={isSaving}
        class="w-full rounded border border-theme-text/75 bg-theme-bg px-2 py-1.5 text-xs text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
      >
        {#each ENTITY_IMAGE_ROLES as roleOption (roleOption)}
          <option value={roleOption}>
            {ENTITY_IMAGE_ROLE_LABELS[roleOption]}
          </option>
        {/each}
      </select>
    </div>

    <div>
      <label
        for="{formId}-label"
        class="mb-1 block text-xs font-semibold text-theme-text"
      >
        Label
      </label>
      <input
        id="{formId}-label"
        type="text"
        bind:value={label}
        disabled={isSaving}
        maxlength={120}
        placeholder="e.g. Ground floorplan"
        class="w-full rounded border border-theme-text/75 bg-theme-bg px-2 py-1.5 text-xs text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
      />
    </div>
  </div>

  <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
    <div>
      <label
        for="{formId}-caption"
        class="mb-1 block text-xs font-semibold text-theme-text"
      >
        Caption
      </label>
      <input
        id="{formId}-caption"
        type="text"
        bind:value={caption}
        disabled={isSaving}
        maxlength={500}
        placeholder="Optional caption"
        class="w-full rounded border border-theme-text/75 bg-theme-bg px-2 py-1.5 text-xs text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
      />
    </div>

    <div>
      <label
        for="{formId}-alt"
        class="mb-1 block text-xs font-semibold text-theme-text"
      >
        Alt text
      </label>
      <input
        id="{formId}-alt"
        type="text"
        bind:value={alt}
        disabled={isSaving}
        maxlength={300}
        placeholder="Accessible description"
        class="w-full rounded border border-theme-text/75 bg-theme-bg px-2 py-1.5 text-xs text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
      />
    </div>
  </div>

  <div class="flex flex-wrap items-center gap-4 text-xs text-theme-text">
    <label class="inline-flex items-center gap-1.5 font-semibold">
      <input
        type="checkbox"
        bind:checked={hiddenFromPlayers}
        disabled={isSaving}
        class="h-4 w-4 rounded border border-theme-text/75"
      />
      GM-only (hidden from players)
    </label>

    <label class="inline-flex items-center gap-1.5 font-semibold">
      <input
        type="checkbox"
        bind:checked={setAsPrimary}
        disabled={isSaving}
        class="h-4 w-4 rounded border border-theme-text/75"
      />
      Set as primary cover
    </label>
  </div>

  <input
    bind:this={fileInput}
    id="{formId}-file"
    type="file"
    accept="image/png,image/jpeg,image/webp,image/*"
    class="sr-only"
    aria-hidden="true"
    tabindex="-1"
    onchange={handleFileChange}
    data-testid="gallery-add-file-input"
  />

  <div class="flex flex-wrap items-center gap-2">
    <button
      type="button"
      disabled={isSaving}
      onclick={() => fileInput?.click()}
      data-testid="gallery-choose-file-button"
      class="inline-flex items-center gap-1.5 rounded bg-theme-primary px-3 py-1.5 text-xs font-semibold text-theme-on-primary transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-wait"
    >
      <span
        aria-hidden="true"
        class="{isSaving
          ? 'icon-[lucide--loader-2] animate-spin'
          : 'icon-[lucide--image-plus]'} h-3.5 w-3.5"
      ></span>
      {isSaving ? "Saving image..." : "Choose image file"}
    </button>

    <button
      type="button"
      disabled={isSaving}
      onclick={onCancel}
      class="inline-flex items-center gap-1 rounded border border-theme-text/75 bg-theme-bg px-3 py-1.5 text-xs font-semibold text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-wait"
    >
      Cancel
    </button>
  </div>
</div>
