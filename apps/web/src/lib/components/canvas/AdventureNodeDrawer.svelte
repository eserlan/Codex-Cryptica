<script lang="ts">
  import { tick, untrack } from "svelte";
  import type { AdventureNode } from "generator-engine";
  import AdventureNodeHorizonSection from "./AdventureNodeHorizonSection.svelte";
  import { focusCanvasNodeOrWorkspace } from "./hooks/adventure-canvas-focus";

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
    onAfterExpandClose = undefined,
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
    onAfterExpandClose?: (nodeId: string) => void;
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
    const nextWants = wants || undefined;
    const syncedAgenda =
      node.data.type === "npc" &&
      nextWants !== node.data.wants &&
      (!node.data.agenda || node.data.agenda === node.data.wants)
        ? nextWants
        : node.data.agenda;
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
        wants: nextWants,
        ...(node.data.type === "npc" ? { agenda: syncedAgenda } : {}),
        secret: secret || undefined,
      },
    };
    onSave(updated);
    onClose();
  }
  const TITLE_PLACEHOLDERS: Record<string, string> = {
    clue: "e.g. Wax-Sealed Governor's Dispatch",
    location: "e.g. High-Altitude Assay Office",
    threat: "e.g. Syndicate Ambush Crew",
    npc: "e.g. Bartholomew Crane",
  };

  async function handleExpandHorizon(useAI = true) {
    if (!node || !onExpandHorizon || isGuest || isExpanding) return;
    const expandedNodeId = node.id;
    const startedCanvasKey = canvasKey ?? null;
    const expanded = await onExpandHorizon(node, partyChoices, useAI);
    if (expanded && (canvasKey ?? null) === startedCanvasKey) {
      onClose();
      await tick();
      if (onAfterExpandClose) {
        onAfterExpandClose(expandedNodeId);
      } else {
        focusCanvasNodeOrWorkspace(undefined, expandedNodeId);
      }
    }
  }
</script>

{#if isOpen && node}
  <div
    class="fixed inset-y-0 right-0 z-50 w-full max-w-md bg-theme-bg border-l border-theme-border shadow-2xl p-5 overflow-y-auto flex flex-col gap-4"
  >
    {@render drawerHeader(node)}

    <div class="space-y-3 flex-1 text-xs">
      {@render textField(
        "adv-node-title",
        "Title",
        title,
        TITLE_PLACEHOLDERS[node.data.type] ?? "e.g. Title...",
        (v) => (title = v),
      )}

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

      {@render typedNodeFields(node.data.type)}

      {@render textField(
        "adv-node-leverage",
        "Player Leverage",
        leverage,
        "What players can discover, bargain with, or expose...",
        (v) => (leverage = v),
      )}

      {@render textField(
        "adv-node-dilemma",
        "Dilemma / Priority Conflict",
        dilemma,
        "Meaningful choice between competing priorities...",
        (v) => (dilemma = v),
      )}

      <AdventureNodeHorizonSection
        {node}
        bind:partyChoices
        {isGuest}
        {isExpanding}
        {expansionError}
        onExpand={onExpandHorizon ? handleExpandHorizon : undefined}
      />
    </div>

    {@render drawerFooter()}
  </div>
{/if}

{#snippet textField(
  id: string,
  label: string,
  value: string,
  placeholder: string,
  onChange: (value: string) => void,
)}
  <div>
    <label for={id} class="block font-semibold text-theme-text mb-1"
      >{label}</label
    >
    <input
      {id}
      type="text"
      {value}
      oninput={(e) => onChange(e.currentTarget.value)}
      {placeholder}
      class="w-full px-2.5 py-1.5 rounded-md border border-theme-border bg-theme-bg/60 text-theme-text focus:outline-none focus:ring-1 focus:ring-theme-primary"
    />
  </div>
{/snippet}

{#snippet typedNodeFields(nodeType: string)}
  {#if nodeType === "location"}
    {@render textField(
      "adv-node-role",
      "Role in Scenario",
      role,
      "Why this location exists in the scenario...",
      (v) => (role = v),
    )}
  {:else if nodeType === "npc"}
    {@render textField(
      "adv-node-wants",
      "Wants / Goal",
      wants,
      "Actionable goal...",
      (v) => (wants = v),
    )}
    {@render textField(
      "adv-node-secret",
      "Secret",
      secret,
      "Hidden truth or secret...",
      (v) => (secret = v),
    )}
  {/if}
{/snippet}

{#snippet drawerFooter()}
  <div
    class="flex items-center justify-end gap-2 border-t border-theme-border/50 pt-3"
  >
    <button
      type="button"
      onclick={onClose}
      class="px-3 py-1.5 rounded-md border border-theme-text/75 text-theme-text hover:bg-theme-surface text-xs transition-colors"
    >
      Cancel
    </button>
    <button
      type="button"
      onclick={handleSave}
      class="px-3.5 py-1.5 rounded-md bg-theme-primary text-theme-on-primary font-semibold text-xs hover:ring-2 hover:ring-theme-primary/40 transition-shadow flex items-center gap-1.5"
    >
      <span class="icon-[lucide--sparkles] h-3.5 w-3.5" aria-hidden="true"
      ></span>
      {isNew ? "Materialize on Canvas" : "Save Changes"}
    </button>
  </div>
{/snippet}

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
