<script lang="ts">
  import { fade, fly } from "svelte/transition";
  import { vault } from "#lib/stores/vault.svelte.js";

  let {
    editingEdge = $bindable(),
  }: {
    editingEdge: {
      source: string;
      target: string;
      label: string;
      type: string;
    } | null;
  } = $props();

  let edgeEditInput = $state("");
  let edgeEditType = $state("neutral");

  $effect(() => {
    if (editingEdge) {
      edgeEditInput = editingEdge.label;
      edgeEditType = editingEdge.type;
    }
  });

  const saveEdgeLabel = async () => {
    if (editingEdge) {
      await vault.updateConnection(
        editingEdge.source,
        editingEdge.target,
        editingEdge.type,
        edgeEditType,
        edgeEditInput,
        editingEdge.label,
      );
      editingEdge = null;
    }
  };

  const close = () => {
    editingEdge = null;
  };

  const handleWindowKeydown = (e: KeyboardEvent) => {
    if (!editingEdge) return;
    if (e.key === "Escape") close();
  };
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if editingEdge}
  <div
    class="fixed inset-0 z-[60] flex items-center justify-center p-4"
    transition:fade={{ duration: 200 }}
  >
    <button
      type="button"
      class="absolute inset-0 h-full w-full bg-theme-bg/80 backdrop-blur-sm cursor-default focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-theme-primary"
      aria-label="Close dialog"
      onclick={close}
      onpointerdown={(e) => e.preventDefault()}
    ></button>
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="edge-editor-title"
      tabindex="-1"
      class="relative bg-theme-surface border border-theme-primary p-6 shadow-2xl w-full max-w-md"
      transition:fly={{ y: 20, duration: 300 }}
    >
      <h2
        id="edge-editor-title"
        class="text-theme-primary font-header font-bold text-sm uppercase tracking-[0.2em] mb-4"
      >
        {vault.isGuest ? "Connection details" : "Update Connection"}
      </h2>

      <div class="space-y-4">
        <div>
          <label
            for="edge-label"
            class="block text-micro font-bold text-theme-muted uppercase mb-1"
          >
            Label
          </label>
          <input
            id="edge-label"
            type="text"
            bind:value={edgeEditInput}
            readonly={vault.isGuest}
            class="w-full bg-theme-bg border border-theme-border px-3 py-2 text-xs focus:border-theme-primary outline-none text-theme-text transition-colors"
            placeholder="Friend, Enemy, Leader..."
          />
        </div>

        <div>
          <label
            for="edge-type"
            class="block text-micro font-bold text-theme-muted uppercase mb-1"
          >
            Relationship Nature
          </label>
          {#if vault.isGuest}
            <input
              id="edge-type"
              type="text"
              value={edgeEditType}
              readonly
              class="w-full bg-theme-bg border border-theme-border px-3 py-2 text-xs text-theme-text"
            />
          {:else}
            <select
              id="edge-type"
              bind:value={edgeEditType}
              class="w-full bg-theme-bg border border-theme-border px-3 py-2 text-xs focus:border-theme-primary outline-none text-theme-text transition-colors"
            >
              <option value="friendly">Friendly</option>
              <option value="neutral">Neutral</option>
              <option value="enemy">Hostile</option>
            </select>
          {/if}
        </div>

        <div class="flex justify-between items-center pt-4">
          {#if !vault.isGuest}
            <button
              onclick={async () => {
                if (editingEdge) {
                  await vault.removeConnection(
                    editingEdge.source,
                    editingEdge.target,
                    editingEdge.type,
                    editingEdge.label,
                  );
                  editingEdge = null;
                }
              }}
              class="text-micro font-bold text-red-600 hover:text-red-500 uppercase tracking-widest transition-colors"
            >
              Sever Connection
            </button>
          {:else}
            <span></span>
          {/if}

          <div class="flex gap-2">
            <button
              onclick={() => (editingEdge = null)}
              class="px-4 py-2 text-micro font-bold text-theme-muted hover:text-theme-text uppercase tracking-widest transition-colors"
            >
              Cancel
            </button>
            {#if !vault.isGuest}
              <button
                onclick={saveEdgeLabel}
                class="px-6 py-2 bg-theme-primary text-theme-bg text-micro font-bold uppercase tracking-widest hover:bg-theme-secondary transition-colors"
              >
                Sync Data
              </button>
            {/if}
          </div>
        </div>
      </div>
    </div>
  </div>
{/if}
