<script lang="ts">
  import { tick, untrack } from "svelte";
  import type { AdventureNode } from "generator-engine";
  import {
    inferAdventureHydrationKind,
    normalizeAdventurePlayState,
    normalizeOutcomeNote,
    type AdventureHydrationKind,
    type AdventureNodePlayState,
  } from "generator-engine/adventure";
  import AdventureNodeHorizonSection from "./AdventureNodeHorizonSection.svelte";
  import AdventureNodeHydrationSection from "./AdventureNodeHydrationSection.svelte";
  import AdventureNodePlayStateSection from "./AdventureNodePlayStateSection.svelte";
  import { focusCanvasNodeOrWorkspace } from "./hooks/adventure-canvas-focus";

  let {
    node,
    canvasKey = null,
    isOpen = false,
    isGuest = false,
    isExpanding = false,
    expansionError = null,
    isHydrating = false,
    hydrationError = null,
    hydrationNotice = null,
    linkedEntityExists = undefined,
    onClose,
    onSave,
    onExpandHorizon = undefined,
    onAfterExpandClose = undefined,
    onHydrateNode = undefined,
    onOpenHydratedEntity = undefined,
  }: {
    node: AdventureNode | null;
    canvasKey?: string | null;
    isOpen: boolean;
    isGuest?: boolean;
    isExpanding?: boolean;
    expansionError?: string | null;
    isHydrating?: boolean;
    hydrationError?: string | null;
    hydrationNotice?: string | null;
    linkedEntityExists?: boolean;
    onClose: () => void;
    onSave: (updatedNode: AdventureNode) => void;
    onExpandHorizon?: (
      node: AdventureNode,
      partyChoices: string,
      useAI?: boolean,
    ) => Promise<boolean> | boolean;
    onAfterExpandClose?: (nodeId: string) => void;
    onHydrateNode?: (
      node: AdventureNode,
      options: {
        hydrationKindOverride?: AdventureHydrationKind;
        visibilityOverride?: "visible" | "hidden";
        useAI?: boolean;
        nodeDataPatch?: Partial<AdventureNode["data"]>;
      },
    ) => Promise<string | null> | string | null;
    onOpenHydratedEntity?: (entityId: string) => void;
  } = $props();

  const HYDRATABLE_KIND_TYPES = new Set(["npc", "threat", "clue"]);

  let title = $state("");
  let description = $state("");
  let role = $state("");
  let relation = $state("");
  let leverage = $state("");
  let dilemma = $state("");
  let wants = $state("");
  let secret = $state("");
  let partyChoices = $state("");
  let playState = $state<AdventureNodePlayState>("undiscovered");
  let outcomeNote = $state("");
  let hydrationKindOverride = $state<AdventureHydrationKind>("character");
  let hydratedVisibility = $state<"visible" | "hidden">("visible");

  let isNew = $state(false);
  let lastCanvasKey: string | null = untrack(() => canvasKey ?? null);
  let drawerEl = $state<HTMLDivElement | null>(null);

  function syncHydrationDefaults(current: AdventureNode) {
    const d = current.data;
    hydrationKindOverride =
      d.hydrationKindOverride ?? inferAdventureHydrationKind(current);
    const defaultVisibility =
      d.type === "clue" || d.type === "threat" ? "hidden" : "visible";
    hydratedVisibility = d.hydratedVisibility ?? defaultVisibility;
  }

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
    playState = normalizeAdventurePlayState(d.playState);
    outcomeNote = d.outcomeNote ?? "";
    syncHydrationDefaults(current);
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

  $effect(() => {
    if (isOpen && drawerEl && !drawerEl.contains(document.activeElement)) {
      drawerEl.focus();
    }
  });

  function collectHydrationDataPatch(nodeType: string) {
    const hasKindOptions = HYDRATABLE_KIND_TYPES.has(nodeType);
    const hasVisibilityOption = nodeType === "clue" || nodeType === "threat";
    return {
      ...(hasKindOptions ? { hydrationKindOverride } : {}),
      ...(hasVisibilityOption ? { hydratedVisibility } : {}),
    };
  }

  function resolveSyncedAgenda(
    current: AdventureNode,
    nextWants: string | undefined,
  ) {
    if (current.data.type !== "npc") return {};
    const changed = nextWants !== current.data.wants;
    const synced =
      changed &&
      (!current.data.agenda || current.data.agenda === current.data.wants);
    return { agenda: synced ? nextWants : current.data.agenda };
  }

  // Guests never edit play state, so their saves leave it untouched.
  const collectPlayStatePatch = () =>
    isGuest
      ? {}
      : { playState, outcomeNote: normalizeOutcomeNote(outcomeNote) };

  function buildUpdatedNode(): AdventureNode | null {
    if (!node) return null;
    const kindLabel =
      node.data.type.slice(0, 1).toUpperCase() + node.data.type.slice(1);
    const nextWants = wants || undefined;
    return {
      ...node,
      data: {
        ...node.data,
        title: title.trim() || `Untitled ${kindLabel}`,
        description,
        role: role || undefined,
        relation: relation || undefined,
        leverage: leverage || undefined,
        dilemma: dilemma || undefined,
        wants: nextWants,
        ...resolveSyncedAgenda(node, nextWants),
        secret: secret || undefined,
        ...collectHydrationDataPatch(node.data.type),
        ...collectPlayStatePatch(),
      },
    };
  }

  function handleSave() {
    const updated = buildUpdatedNode();
    if (!updated) return;
    onSave(updated);
    void closeAndRestoreFocus();
  }

  async function finishClosedDrawerFocus(closedNodeId: string) {
    onClose();
    await tick();
    if (onAfterExpandClose) {
      onAfterExpandClose(closedNodeId);
    } else {
      focusCanvasNodeOrWorkspace(undefined, closedNodeId);
    }
  }

  async function closeAndRestoreFocus() {
    const closedNodeId = node?.id;
    if (!closedNodeId) {
      onClose();
      return;
    }
    await finishClosedDrawerFocus(closedNodeId);
  }

  function handleWindowKeydown(e: KeyboardEvent) {
    if (!isOpen || e.key !== "Escape") return;
    // ui-check-ignore: read-only DOM query checks whether another modal is open before handling Escape
    if (document.querySelector('[aria-modal="true"]')) return;
    e.preventDefault();
    void closeAndRestoreFocus();
  }

  async function handleHydrateAction(useAI = false) {
    if (!node || isGuest) return;
    const existingId = node.data.entityId?.trim();
    if (existingId && linkedEntityExists !== false && onOpenHydratedEntity) {
      onOpenHydratedEntity(existingId);
      return;
    }
    if (!onHydrateNode || isHydrating) return;
    const updated = buildUpdatedNode();
    if (!updated) return;
    const patch = collectHydrationDataPatch(node.data.type);
    await onHydrateNode(updated, {
      hydrationKindOverride: patch.hydrationKindOverride,
      visibilityOverride: patch.hydratedVisibility,
      useAI,
      nodeDataPatch: updated.data,
    });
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
      await finishClosedDrawerFocus(expandedNodeId);
    }
  }
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if isOpen && node}
  <div
    bind:this={drawerEl}
    tabindex="-1"
    aria-label={`Edit ${node.data.type} node`}
    class="fixed inset-y-0 right-0 z-50 w-full max-w-md bg-theme-bg border-l border-theme-border shadow-2xl p-5 overflow-y-auto flex flex-col gap-4 focus:outline-none"
    data-testid="adventure-node-drawer"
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

      {#if !isGuest}
        <AdventureNodePlayStateSection bind:playState bind:outcomeNote />
        <AdventureNodeHydrationSection
          {node}
          bind:hydrationKindOverride
          bind:hydratedVisibility
          {isHydrating}
          {hydrationError}
          {hydrationNotice}
          {linkedEntityExists}
          hasHydrateHandler={Boolean(onHydrateNode)}
          hasOpenHandler={Boolean(onOpenHydratedEntity)}
          onAction={(useAI) => void handleHydrateAction(useAI)}
        />
      {/if}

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
      onclick={() => void closeAndRestoreFocus()}
      class="px-3 py-1.5 rounded-md border border-theme-text/75 text-theme-text hover:bg-theme-surface text-xs transition-colors"
      >Cancel</button
    >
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
      onclick={() => void closeAndRestoreFocus()}
      aria-label="Close drawer"
      class="text-theme-text hover:bg-theme-surface p-1 rounded-md transition-colors"
    >
      <span class="icon-[lucide--x] h-4 w-4" aria-hidden="true"></span>
    </button>
  </div>
{/snippet}
