<script lang="ts">
  import { untrack } from "svelte";
  import type { AdventureNode } from "generator-engine";
  import AdventureNodeHorizonSection from "./AdventureNodeHorizonSection.svelte";

  let {
    node,
    canvasKey = null,
    isOpen = false,
    isGuest = false,
    isExpanding = false,
    expansionError = null,
    onClose,
    onSave,
    onExpandHorizon = undefined,
  }: {
    node: AdventureNode | null;
    canvasKey?: string | null;
    isOpen: boolean;
    isGuest?: boolean;
    isExpanding?: boolean;
    expansionError?: string | null;
    onClose: () => void;
    onSave: (updatedNode: AdventureNode) => void;
    onExpandHorizon?: (
      node: AdventureNode,
      partyChoices: string,
      useAI?: boolean,
    ) => Promise<boolean> | boolean;
  } = $props();

  let title = $state("");
  let description = $state("");
  let role = $state("");
  let relation = $state("");
  let leverage = $state("");
  let dilemma = $state("");
  let wants = $state("");
  let secret = $state("");
  let partyChoices = $state("");

  let isNew = $state(false);
  let lastCanvasKey: string | null = untrack(() => canvasKey ?? null);

  function syncFormFromNode(current: AdventureNode) {
    const d = current.data;
    isNew = !d.title;
    title = d.title ?? "";
    description = d.description ?? d.summary ?? "";
    role = d.role ?? "";
    relation = d.relation ?? "";
    leverage = d.leverage ?? "";
    dilemma = d.dilemma ?? "";
    wants = d.wants ?? "";
    secret = d.secret ?? "";
  }

  $effect(() => {
    const normalizedKey = canvasKey ?? null;
    if (normalizedKey !== lastCanvasKey) {
      lastCanvasKey = normalizedKey;
      partyChoices = "";
    }
  });

  $effect(() => {
    if (node) syncFormFromNode(node);
  });

  function handleSave() {
    if (!node) return;
    const finalTitle =
      title.trim() ||
      `Untitled ${node.data.type.slice(0, 1).toUpperCase() + node.data.type.slice(1)}`;
    const updated: AdventureNode = {
      ...node,
      data: {
        ...node.data,
        title: finalTitle,
        description,
        role: role || undefined,
        relation: relation || undefined,
        leverage: leverage || undefined,
        dilemma: dilemma || undefined,
        wants: wants || undefined,
        secret: secret || undefined,
      },
    };
    onSave(updated);
    onClose();
  }
  async function handleExpandHorizon(useAI = true) {
    if (!node || !onExpandHorizon || isGuest || isExpanding) return;
    const startedCanvasKey = canvasKey ?? null;
    const expanded = await onExpandHorizon(node, partyChoices, useAI);
    if (expanded && (canvasKey ?? null) === startedCanvasKey) onClose();
  }
</script>

{#if isOpen && node}
  <div
    class="fixed inset-y-0 right-0 z-50 w-full max-w-md bg-theme-bg border-l border-theme-border shadow-2xl p-5 overflow-y-auto flex flex-col gap-4"
  >
    {@render drawerHeader(node)}

    <div class="space-y-3 flex-1 text-xs">
      <div>
        <label
          for="adv-node-title"
          class="block font-semibold text-theme-text mb-1">Title</label
        >
        <input
          id="adv-node-title"
          type="text"
          bind:value={title}
          placeholder={node.data.type === "clue"
            ? "e.g. Wax-Sealed Governor's Dispatch"
            : node.data.type === "location"
              ? "e.g. High-Altitude Assay Office"
              : node.data.type === "threat"
                ? "e.g. Syndicate Ambush Crew"
                : node.data.type === "npc"
                  ? "e.g. Bartholomew Crane"
                  : "e.g. Title..."}
          class="w-full px-2.5 py-1.5 rounded-md border border-theme-border bg-theme-bg/60 text-theme-text focus:outline-none focus:ring-1 focus:ring-theme-primary"
        />
      </div>

      <div>
        <label
          for="adv-node-desc"
          class="block font-semibold text-theme-text mb-1"
          >Description / Summary</label
        >
        <textarea
          id="adv-node-desc"
          rows="3"
          bind:value={description}
          placeholder="Describe the details, clues, or scenario context..."
          class="w-full px-2.5 py-1.5 rounded-md border border-theme-border bg-theme-bg/60 text-theme-text focus:outline-none focus:ring-1 focus:ring-theme-primary"
        ></textarea>
      </div>

      {#if node.data.type === "location"}
        <div>
          <label
            for="adv-node-role"
            class="block font-semibold text-theme-text mb-1"
            >Role in Scenario</label
          >
          <input
            id="adv-node-role"
            type="text"
            bind:value={role}
            placeholder="Why this location exists in the scenario..."
            class="w-full px-2.5 py-1.5 rounded-md border border-theme-border bg-theme-bg/60 text-theme-text focus:outline-none focus:ring-1 focus:ring-theme-primary"
          />
        </div>
      {/if}

      {#if node.data.type === "npc"}
        <div>
          <label
            for="adv-node-wants"
            class="block font-semibold text-theme-text mb-1">Wants / Goal</label
          >
          <input
            id="adv-node-wants"
            type="text"
            bind:value={wants}
            placeholder="Actionable goal..."
            class="w-full px-2.5 py-1.5 rounded-md border border-theme-border bg-theme-bg/60 text-theme-text focus:outline-none focus:ring-1 focus:ring-theme-primary"
          />
        </div>

        <div>
          <label
            for="adv-node-secret"
            class="block font-semibold text-theme-text mb-1">Secret</label
          >
          <input
            id="adv-node-secret"
            type="text"
            bind:value={secret}
            placeholder="Hidden truth or secret..."
            class="w-full px-2.5 py-1.5 rounded-md border border-theme-border bg-theme-bg/60 text-theme-text focus:outline-none focus:ring-1 focus:ring-theme-primary"
          />
        </div>
      {/if}

      <div>
        <label
          for="adv-node-leverage"
          class="block font-semibold text-theme-text mb-1"
          >Player Leverage</label
        >
        <input
          id="adv-node-leverage"
          type="text"
          bind:value={leverage}
          placeholder="What players can discover, bargain with, or expose..."
          class="w-full px-2.5 py-1.5 rounded-md border border-theme-border bg-theme-bg/60 text-theme-text focus:outline-none focus:ring-1 focus:ring-theme-primary"
        />
      </div>

      <div>
        <label
          for="adv-node-dilemma"
          class="block font-semibold text-theme-text mb-1"
          >Dilemma / Priority Conflict</label
        >
        <input
          id="adv-node-dilemma"
          type="text"
          bind:value={dilemma}
          placeholder="Meaningful choice between competing priorities..."
          class="w-full px-2.5 py-1.5 rounded-md border border-theme-border bg-theme-bg/60 text-theme-text focus:outline-none focus:ring-1 focus:ring-theme-primary"
        />
      </div>

      <AdventureNodeHorizonSection
        {node}
        bind:partyChoices
        {isGuest}
        {isExpanding}
        {expansionError}
        onExpand={onExpandHorizon ? handleExpandHorizon : undefined}
      />
    </div>

    <div
      class="flex items-center justify-end gap-2 border-t border-theme-border/50 pt-3"
    >
      <button
        type="button"
        onclick={onClose}
        class="px-3 py-1.5 rounded-md border border-theme-border text-theme-muted hover:text-theme-text text-xs transition-colors"
      >
        Cancel
      </button>
      <button
        type="button"
        onclick={handleSave}
        class="px-3.5 py-1.5 rounded-md bg-theme-primary text-theme-bg font-semibold text-xs hover:bg-theme-primary/90 transition-colors flex items-center gap-1.5"
      >
        <span class="icon-[lucide--sparkles] h-3.5 w-3.5" aria-hidden="true"
        ></span>
        {isNew ? "Materialize on Canvas" : "Save Changes"}
      </button>
    </div>
  </div>
{/if}

{#snippet drawerHeader(current: AdventureNode)}
  <div
    class="flex items-center justify-between border-b border-theme-border/50 pb-3"
  >
    <h3
      class="font-header font-bold text-sm text-theme-text flex items-center gap-2"
    >
      <span
        class="{isNew
          ? 'icon-[lucide--sparkles]'
          : 'icon-[lucide--edit-3]'} h-4 w-4 text-theme-primary"
        aria-hidden="true"
      ></span>
      {isNew ? "Create Node:" : "Edit Node:"}
      {current.data.type.toUpperCase()}
    </h3>
    <button
      type="button"
      onclick={onClose}
      aria-label="Close drawer"
      class="text-theme-text hover:bg-theme-surface p-1 rounded-md transition-colors"
    >
      <span class="icon-[lucide--x] h-4 w-4" aria-hidden="true"></span>
    </button>
  </div>
{/snippet}
