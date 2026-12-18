<script lang="ts">
  import type { AdventureNodeData, AdventureNodeType } from "generator-engine";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { adventureNodeHydrationService } from "#lib/services/adventure/adventure-node-hydration-service.js";
  import CanvasCenterConnectionHandles from "./CanvasCenterConnectionHandles.svelte";
  import AdventureNodeHorizonPreview from "./AdventureNodeHorizonPreview.svelte";
  import AdventureNodePlayStatePill from "./AdventureNodePlayStatePill.svelte";
  import { getPlayStateUi } from "./adventure-play-state-ui";
  import { getAdventureCanvasActions } from "./hooks/adventure-canvas-context";

  let {
    id = "",
    data,
    selected = false,
    isGuest = undefined,
    onLaunchDungeon,
    onCreateEntity,
    onHydrateNode,
    onExpandHorizon,
  }: {
    id?: string;
    data: AdventureNodeData;
    selected?: boolean;
    isGuest?: boolean;
    onLaunchDungeon?: (nodeData: AdventureNodeData) => void;
    onCreateEntity?: (nodeData: AdventureNodeData) => void;
    onHydrateNode?: (
      nodeId: string,
      nodeData: AdventureNodeData,
      options?: { openOnComplete?: boolean },
    ) => Promise<string | null> | string | null;
    onExpandHorizon?: (nodeData: AdventureNodeData) => void;
  } = $props();

  const canvasActions = getAdventureCanvasActions();
  const isHorizon = $derived(data.detailState === "horizon");
  const effectiveIsGuest = $derived(isGuest ?? Boolean(vault?.isGuest));
  const showHorizon = $derived(isHorizon && !effectiveIsGuest);
  const effectiveNodeId = $derived(
    id || data.entityId || data.title || "standalone-adventure-node",
  );
  // Injected by the canvas for editable (GM) canvases only; never persisted.
  const onPlayStateChange = $derived(
    effectiveIsGuest
      ? undefined
      : (data as { onPlayStateChange?: (next: string) => void })
          .onPlayStateChange,
  );
  const playStateUi = $derived(getPlayStateUi(data.playState));
  const isHydrating = $derived(
    Boolean(id && canvasActions?.isHydratingNode(id)),
  );
  const hasLinkedEntity = $derived(
    Boolean(data.entityId) &&
      (!vault?.isInitialized ||
        Boolean(data.entityId && vault?.entities?.[data.entityId])),
  );

  function getTypeBadge(type: AdventureNodeType) {
    switch (type) {
      case "situation":
        return {
          label: "Situation",
          icon: "icon-[lucide--play]",
          color: "border-purple-500/40 bg-purple-500/10 text-purple-400",
        };
      case "location":
        return {
          label: "Location",
          icon: "icon-[lucide--map-pin]",
          color: "border-amber-500/40 bg-amber-500/10 text-amber-400",
        };
      case "npc":
        return {
          label: "NPC / Faction",
          icon: "icon-[lucide--users]",
          color: "border-blue-500/40 bg-blue-500/10 text-blue-400",
        };
      case "clue":
        return {
          label: "Clue / Secret",
          icon: "icon-[lucide--search]",
          color: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
        };
      case "threat":
        return {
          label: "Threat",
          icon: "icon-[lucide--skull]",
          color: "border-rose-500/40 bg-rose-500/10 text-rose-400",
        };
      case "outcome":
        return {
          label: "Outcome",
          icon: "icon-[lucide--flag]",
          color: "border-cyan-500/40 bg-cyan-500/10 text-cyan-400",
        };
    }
  }

  const badge = $derived(getTypeBadge(data.type));

  async function hydrateStandaloneNode(
    nodeData: AdventureNodeData,
    openOnComplete: boolean,
  ): Promise<string | null> {
    const result = await adventureNodeHydrationService.hydrateNode({
      canvasId: "",
      nodeId: effectiveNodeId,
      nodes: [
        {
          id: effectiveNodeId,
          type: "adventure",
          position: { x: 0, y: 0 },
          data: nodeData,
        },
      ],
      edges: [],
    });

    if (!result.ok) {
      notificationStore.notify(result.error, "error");
      return null;
    }
    if (!result.entityId) return null;

    nodeData.entityId = result.entityId;
    nodeData.entityCategory = result.entityType;
    notificationStore.notify(
      `Hydrated "${result.title ?? nodeData.title}" to Vault`,
      "success",
    );
    if (openOnComplete) modalUIStore.openZenMode(result.entityId);
    return result.entityId;
  }

  function resolveStandaloneExistingId(
    nodeData: AdventureNodeData,
  ): string | null {
    const existingId = nodeData.entityId?.trim();
    if (!existingId) return null;
    if (!vault?.isInitialized || vault?.entities?.[existingId])
      return existingId;
    return null;
  }

  async function runPropOrContextHydrate(
    nodeData: AdventureNodeData,
    openOnComplete: boolean,
  ): Promise<{ handled: boolean; entityId: string | null }> {
    if (onHydrateNode) {
      const entityId =
        (await onHydrateNode(effectiveNodeId, nodeData, { openOnComplete })) ??
        nodeData.entityId ??
        null;
      return { handled: true, entityId };
    }
    if (onCreateEntity) {
      onCreateEntity(nodeData);
      return { handled: true, entityId: nodeData.entityId ?? null };
    }
    if (canvasActions) {
      const entityId = await canvasActions.viewOrHydrateNode(
        effectiveNodeId,
        nodeData,
        { openOnComplete },
      );
      return { handled: true, entityId };
    }
    return { handled: false, entityId: null };
  }

  async function handleHydrateOrView(
    nodeData: AdventureNodeData,
    options: { openOnComplete?: boolean; silentGuest?: boolean } = {},
  ): Promise<string | null> {
    const { openOnComplete = true, silentGuest = false } = options;
    const delegated = await runPropOrContextHydrate(nodeData, openOnComplete);
    if (delegated.handled) return delegated.entityId;

    if (nodeData.detailState === "horizon") {
      notificationStore.notify(
        "Expand this Horizon sketch before materializing it to your Vault.",
        "info",
      );
      return null;
    }

    const existingId = resolveStandaloneExistingId(nodeData);
    if (existingId) {
      if (openOnComplete) modalUIStore.openZenMode(existingId);
      return existingId;
    }
    if (effectiveIsGuest) {
      if (!silentGuest) {
        notificationStore.notify(
          "Guests cannot create vault entities.",
          "info",
        );
      }
      return null;
    }
    return hydrateStandaloneNode(nodeData, openOnComplete);
  }

  async function handleLaunchDungeon(nodeData: AdventureNodeData) {
    if (onLaunchDungeon) {
      onLaunchDungeon(nodeData);
      return;
    }

    if (effectiveIsGuest && !nodeData.entityId) {
      void goto(resolve("generators/dungeon-generator"));
      return;
    }

    const targetEntityId =
      nodeData.entityId && onCreateEntity
        ? nodeData.entityId
        : await handleHydrateOrView(nodeData, {
            openOnComplete: false,
            silentGuest: true,
          });

    if (targetEntityId) {
      modalUIStore.openGeneratorWorkflowForEntity(
        targetEntityId,
        "dungeon-generator",
      );
    } else {
      void goto(resolve("generators/dungeon-generator"));
    }
  }
  const containerClass = $derived(
    [
      "relative min-w-[220px] max-w-[260px] rounded-xl border p-3.5 shadow-md transition-all duration-200",
      showHorizon ? "border-dashed bg-theme-surface/75" : "bg-theme-bg/95",
      selected
        ? "border-theme-primary ring-2 ring-theme-primary/40 shadow-lg"
        : showHorizon
          ? "border-theme-primary/60 hover:border-theme-primary"
          : "border-theme-border/70 hover:border-theme-border",
      playStateUi.tintClass,
    ].join(" "),
  );
</script>

<div
  class={containerClass}
  data-detail-state={effectiveIsGuest
    ? "detailed"
    : (data.detailState ?? "detailed")}
  data-play-state={playStateUi.state}
>
  <CanvasCenterConnectionHandles
    legacyTargetHandleIds={["target-top", "target-left"]}
    legacySourceHandleIds={["source-bottom", "source-right"]}
  />

  {@render headerBadges()}

  <h4
    class="font-header font-bold text-xs text-theme-text/95 line-clamp-1 mb-1"
  >
    {data.title || "Untitled Node"}
  </h4>

  {#if !effectiveIsGuest && data.outcomeNote}
    <p
      class="text-micro italic text-theme-text/90 line-clamp-1 mb-1"
      title={data.outcomeNote}
      data-testid="adventure-node-outcome-note"
    >
      <span class="sr-only">Outcome:</span>
      {data.outcomeNote}
    </p>
  {/if}

  {#if !(effectiveIsGuest && isHorizon)}
    {@render summarySection()}

    {#if data.role || data.wants || (!effectiveIsGuest && (data.secret || data.leverage || data.dilemma))}
      {@render metadataRows()}
    {/if}
  {/if}

  {@render footerActions()}
</div>

{#snippet headerBadges()}
  <div class="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
    <span
      class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-nano font-mono uppercase tracking-wider border font-bold {badge.color}"
    >
      <span class="{badge.icon} h-3 w-3" aria-hidden="true"></span>
      {badge.label}
    </span>
    <AdventureNodePlayStatePill
      playState={data.playState}
      onChange={onPlayStateChange}
    />
    {#if showHorizon}
      <span
        class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-nano font-mono uppercase tracking-wider border border-dashed border-theme-text/75 bg-theme-surface text-theme-text font-bold"
        data-testid="adventure-node-horizon-badge"
      >
        Act {data.act ?? 2} · Horizon
      </span>
    {:else if hasLinkedEntity}
      <span
        class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-nano font-mono uppercase tracking-wider border border-theme-text/75 bg-theme-surface text-theme-text font-bold"
        data-testid="adventure-node-hydrated-badge"
      >
        <span class="icon-[lucide--check] h-2.5 w-2.5" aria-hidden="true"
        ></span>
        In Vault
      </span>
    {/if}
  </div>
{/snippet}

{#snippet summarySection()}
  {#if showHorizon && data.horizon}
    <AdventureNodeHorizonPreview horizon={data.horizon} />
  {:else if !(effectiveIsGuest && isHorizon) && (data.description || data.summary)}
    <p
      class="text-micro text-theme-muted line-clamp-3 leading-tight mb-2"
      title={data.description || data.summary}
    >
      {data.description || data.summary}
    </p>
  {/if}
{/snippet}

{#snippet metadataRow(label: string, value: string)}
  <div class="text-theme-text line-clamp-1">
    <strong class="text-theme-text font-semibold">{label}:</strong>
    {value}
  </div>
{/snippet}

{#snippet metadataRows()}
  <div class="space-y-1 my-2 text-nano border-t border-theme-border/30 pt-1.5">
    {#if data.role}
      {@render metadataRow("Role", data.role)}
    {/if}
    {#if data.wants}
      {@render metadataRow("Wants", data.wants)}
    {/if}
    {#if data.secret && !effectiveIsGuest}
      {@render metadataRow("Secret", data.secret)}
    {/if}
    {#if data.leverage && !effectiveIsGuest}
      {@render metadataRow("Leverage", data.leverage)}
    {/if}
    {#if data.dilemma && !effectiveIsGuest}
      {@render metadataRow("Dilemma", data.dilemma)}
    {/if}
  </div>
{/snippet}

{#snippet footerActions()}
  <div
    class="flex flex-wrap items-center justify-between gap-1 pt-1.5 mt-auto border-t border-theme-border/40"
  >
    {#if showHorizon}
      {#if onExpandHorizon}
        <button
          type="button"
          onclick={(e) => {
            e.stopPropagation();
            onExpandHorizon(data);
          }}
          class="inline-flex items-center gap-1 text-helper font-semibold text-theme-text underline decoration-theme-primary hover:decoration-2 transition-all"
          title="Expand this Horizon sketch into full table prep"
        >
          <span class="icon-[lucide--sparkles] h-3.5 w-3.5" aria-hidden="true"
          ></span>
          Expand Horizon
        </button>
      {:else}
        <span
          class="inline-flex items-center gap-1 text-helper font-semibold text-theme-text"
        >
          <span class="icon-[lucide--sparkles] h-3.5 w-3.5" aria-hidden="true"
          ></span>
          Click to Expand
        </span>
      {/if}
    {:else if data.canLaunchDungeon || data.type === "location"}
      <button
        type="button"
        onclick={(e) => {
          e.stopPropagation();
          handleLaunchDungeon(data);
        }}
        class="inline-flex items-center gap-1 text-nano font-semibold text-amber-400 hover:text-amber-300 transition-colors"
        title="Launch Dungeon Builder from this location"
      >
        <span class="icon-[lucide--castle] h-3 w-3" aria-hidden="true"></span>
        Dungeon Builder
      </button>
    {/if}

    {#if !effectiveIsGuest || hasLinkedEntity}
      {@render hydrateFooterButton()}
    {/if}
  </div>
{/snippet}

{#snippet hydrateFooterButton()}
  <button
    type="button"
    disabled={isHorizon || isHydrating}
    onclick={(e) => {
      e.stopPropagation();
      void handleHydrateOrView(data, { openOnComplete: true });
    }}
    class="inline-flex items-center gap-1 text-xs font-semibold text-theme-text hover:underline transition-colors ml-auto disabled:text-theme-text disabled:no-underline disabled:cursor-not-allowed"
    title={isHorizon
      ? "Expand this Horizon sketch before hydrating to Vault"
      : hasLinkedEntity
        ? "Open linked Vault entry"
        : "Build a Vault entry on this device. Open the node to hydrate with AI."}
    data-testid="adventure-node-hydrate-btn"
  >
    {#if isHydrating}
      <span
        class="icon-[lucide--loader-2] h-3.5 w-3.5 animate-spin"
        aria-hidden="true"
      ></span>
      Hydrating...
    {:else if hasLinkedEntity}
      <span class="icon-[lucide--external-link] h-3.5 w-3.5" aria-hidden="true"
      ></span>
      Open Vault Entry
    {:else}
      <span class="icon-[lucide--sparkles] h-3.5 w-3.5" aria-hidden="true"
      ></span>
      Hydrate to Vault
    {/if}
  </button>
{/snippet}
