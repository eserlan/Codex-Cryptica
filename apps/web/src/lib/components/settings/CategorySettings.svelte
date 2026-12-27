<script lang="ts">
  import { categories } from "#lib/stores/categories.svelte.js";
  import { sanitizeId } from "#lib/utils/markdown.js";
  import { getIconClass } from "#lib/utils/icon.js";
  import { fade, scale } from "svelte/transition";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";

  let newLabel = $state("");
  let newColor = $state("#60a5fa");
  let newIcon = $state("icon-[lucide--circle]");
  let errorMessage = $state("");

  // Icon Picker State
  let isPickerOpen = $state(false);
  let activeTargetId = $state<string | "new" | null>(null);

  const selectableIcons = [
    "icon-[lucide--user]",
    "icon-[lucide--users]",
    "icon-[lucide--map-pin]",
    "icon-[lucide--map]",
    "icon-[lucide--mountain]",
    "icon-[lucide--castle]",
    "icon-[lucide--landmark]",
    "icon-[lucide--swords]",
    "icon-[lucide--shield]",
    "icon-[lucide--scroll]",
    "icon-[lucide--book]",
    "icon-[lucide--book-open]",
    "icon-[lucide--gem]",
    "icon-[lucide--coins]",
    "icon-[lucide--package]",
    "icon-[lucide--flask-conical]",
    "icon-[lucide--skull]",
    "icon-[lucide--ghost]",
    "icon-[lucide--flame]",
    "icon-[lucide--zap]",
    "icon-[lucide--star]",
    "icon-[lucide--heart]",
    "icon-[lucide--paw-print]",
    "icon-[lucide--bug]",
    "icon-[lucide--leaf]",
    "icon-[lucide--eye]",
    "icon-[lucide--brain]",
    "icon-[lucide--key]",
    "icon-[lucide--lock]",
    "icon-[lucide--clock]",
    "icon-[lucide--calendar]",
    "icon-[lucide--compass]",
    "icon-[lucide--anchor]",
    "icon-[lucide--flag]",
    "icon-[lucide--briefcase]",
    "icon-[lucide--hammer]",
  ];

  const openPicker = (targetId: string | "new") => {
    activeTargetId = targetId;
    isPickerOpen = true;
  };

  const selectIcon = (icon: string) => {
    if (activeTargetId === "new") {
      newIcon = icon;
    } else if (activeTargetId) {
      categories.updateCategory(activeTargetId, { icon });
    }
    isPickerOpen = false;
    activeTargetId = null;
  };

  const handleAdd = () => {
    errorMessage = "";
    if (!newLabel.trim()) return;
    const id = sanitizeId(newLabel);
    if (categories.getCategory(id)) {
      errorMessage = "Category already exists";
      return;
    }
    categories.addCategory({
      id,
      label: newLabel.trim(),
      color: newColor,
      icon: newIcon,
    });
    newLabel = "";
    newIcon = "icon-[lucide--circle]";
  };

  const handleLabelUpdate = (id: string, value: string) => {
    const trimmed = value.trim();
    if (!trimmed) {
      // Revert to current value by forcing a re-render
      const cat = categories.getCategory(id);
      if (cat) {
        categories.updateCategory(id, { label: cat.label });
      }
      return;
    }
    categories.updateCategory(id, { label: trimmed });
  };

  const formatIconName = (icon: string) => {
    return icon
      .replace("icon-[lucide--", "")
      .replace("]", "")
      .replace(/-/g, " ");
  };
</script>

<div class="space-y-6">
  <!-- Category List -->
  <div class="space-y-1">
    {#each categories.list as cat (cat.id)}
      <div
        class="flex items-center gap-3 p-1.5 rounded-md hover:bg-theme-primary/5 transition-colors group"
        data-testid="category-row-{cat.id}"
      >
        <!-- Color -->
        <input
          type="color"
          aria-label="Category color for {cat.label}"
          value={cat.color}
          oninput={(e) =>
            categories.updateCategory(cat.id, {
              color: e.currentTarget.value,
            })}
          class="w-5 h-5 bg-transparent border-0 p-0 cursor-pointer rounded-full overflow-hidden shrink-0"
        />

        <!-- Label -->
        <input
          type="text"
          aria-label="Category name for {cat.label}"
          value={cat.label}
          onchange={(e) => handleLabelUpdate(cat.id, e.currentTarget.value)}
          class="flex-1 min-w-0 bg-transparent border-0 text-sm font-medium text-theme-text focus:text-theme-primary focus:outline-none transition-colors py-0.5 px-0"
        />

        <!-- Icon Trigger -->
        <button
          type="button"
          aria-label="Change {cat.label} Icon"
          onclick={() => openPicker(cat.id)}
          class="w-11 h-11 md:w-8 md:h-8 shrink-0 flex items-center justify-center bg-theme-bg/30 border border-theme-border rounded hover:border-theme-primary transition-all text-theme-text"
          title="Change Icon"
        >
          <span aria-hidden="true" class="{getIconClass(cat.icon)} w-4 h-4"
          ></span>
        </button>

        <!-- Delete -->
        <button
          type="button"
          onclick={async () => {
            if (
              await notificationStore.confirm({
                title: "Delete Category",
                message: `Delete category "${cat.label}"? Entities using this category will fallback to default style.`,
                confirmLabel: "Delete",
                isDangerous: true,
              })
            ) {
              categories.removeCategory(cat.id);
            }
          }}
          class="max-md:min-h-11 max-md:min-w-11 inline-flex shrink-0 items-center justify-center md:opacity-0 pointer-coarse:opacity-100 group-hover:opacity-100 focus:opacity-100 focus-visible:ring-2 focus-visible:ring-theme-primary focus-visible:outline-none text-theme-text hover:text-red-500 transition-all p-1"
          aria-label="Delete category {cat.label}"
          title="Delete Category"
        >
          <span aria-hidden="true" class="icon-[lucide--trash-2] w-4 h-4"
          ></span>
        </button>
      </div>
    {/each}
  </div>

  <!-- Create Section -->
  <div
    class="bg-theme-primary/5 p-4 rounded-lg border border-theme-primary/20 max-md:panel-flat"
  >
    <div class="flex items-center gap-3">
      <input
        type="color"
        aria-label="New category color"
        bind:value={newColor}
        class="w-6 h-6 bg-transparent border border-theme-primary/30 p-0.5 cursor-pointer rounded-full shrink-0"
      />
      <input
        type="text"
        aria-label="New category name"
        bind:value={newLabel}
        placeholder="New category..."
        class="flex-1 min-w-0 bg-theme-surface border border-theme-text/70 rounded px-3 py-1.5 text-sm text-theme-text focus:outline-none focus:border-theme-primary placeholder-theme-muted"
        onkeydown={(e) => e.key === "Enter" && handleAdd()}
        onfocus={() => (errorMessage = "")}
      />
      <button
        type="button"
        aria-label="Select Icon"
        onclick={() => openPicker("new")}
        class="w-9 h-9 flex items-center justify-center bg-theme-surface border border-theme-border rounded hover:border-theme-primary transition-all text-theme-primary shrink-0"
        title="Select Icon"
      >
        <span aria-hidden="true" class="{getIconClass(newIcon)} w-5 h-5"></span>
      </button>
      <button
        type="button"
        onclick={handleAdd}
        disabled={!newLabel.trim()}
        class="px-3 py-1.5 bg-theme-primary hover:bg-theme-secondary text-theme-bg font-bold rounded text-sm tracking-widest disabled:opacity-30 transition-all shrink-0 font-header"
      >
        ADD
      </button>
    </div>
    {#if errorMessage}
      <div class="mt-2 text-xs text-red-400 flex items-center gap-1.5">
        <span aria-hidden="true" class="icon-[lucide--alert-circle] w-3 h-3"
        ></span>
        {errorMessage}
      </div>
    {/if}
  </div>

  <!-- Reset Section -->
  <div class="pt-4 border-t border-theme-border">
    <button
      type="button"
      onclick={() => categories.resetToDefaults()}
      class="w-full py-2 bg-theme-primary/10 border border-theme-primary/30 text-theme-primary hover:bg-theme-primary hover:text-theme-bg rounded text-xs font-bold tracking-widest transition-all flex items-center justify-center gap-2 font-header"
    >
      <span aria-hidden="true" class="icon-[lucide--refresh-cw] w-3 h-3"></span>
      RESET TO DEFAULTS
    </button>
  </div>
</div>

{#if isPickerOpen}
  <!-- Sub-modal for Icon Selection -->
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]"
    onclick={() => (isPickerOpen = false)}
    transition:fade={{ duration: 150 }}
  >
    <div
      class="bg-theme-surface border border-theme-border rounded-xl shadow-2xl w-full max-w-sm p-6"
      onclick={(e) => e.stopPropagation()}
      transition:scale={{ start: 0.95, duration: 200 }}
      role="dialog"
      aria-modal="true"
      aria-label="Select Icon"
      tabindex="-1"
    >
      <div class="flex justify-between items-center mb-4">
        <h5
          class="text-meta font-bold text-theme-primary uppercase font-header tracking-widest"
        >
          Glyph Library
        </h5>
        <button
          type="button"
          onclick={() => (isPickerOpen = false)}
          aria-label="Close"
          class="text-gray-500 hover:text-theme-text"
        >
          <span aria-hidden="true" class="icon-[lucide--x] w-5 h-5"></span>
        </button>
      </div>

      <div
        class="grid grid-cols-6 gap-3 max-h-[300px] overflow-y-auto pr-2 custom-scrollbar"
      >
        {#each selectableIcons as icon}
          {@const label = formatIconName(icon)}
          <button
            type="button"
            onclick={() => selectIcon(icon)}
            class="aspect-square flex items-center justify-center rounded border border-theme-border hover:border-theme-primary/50 hover:bg-theme-primary/10 text-theme-muted hover:text-theme-primary transition-all"
            title="Select {label} icon"
            aria-label="Select {label} icon"
          >
            <span aria-hidden="true" class="{getIconClass(icon)} w-5 h-5"
            ></span>
          </button>
        {/each}
      </div>
    </div>
  </div>
{/if}

<style>
  .custom-scrollbar::-webkit-scrollbar {
    width: 4px;
  }
  .custom-scrollbar::-webkit-scrollbar-track {
    background: transparent;
  }
  .custom-scrollbar::-webkit-scrollbar-thumb {
    background: var(--color-accent-primary);
    border-radius: 2px;
  }
</style>
