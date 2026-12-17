<script lang="ts">
  import type { AdventureNodeData, AdventureNodeType } from "generator-engine";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import CanvasCenterConnectionHandles from "./CanvasCenterConnectionHandles.svelte";
  import AdventureNodeHorizonPreview from "./AdventureNodeHorizonPreview.svelte";

  let {
    data,
    selected = false,
    isGuest = undefined,
    onLaunchDungeon,
    onCreateEntity,
    onExpandHorizon,
  }: {
    data: AdventureNodeData;
    selected?: boolean;
    isGuest?: boolean;
    onLaunchDungeon?: (nodeData: AdventureNodeData) => void;
    onCreateEntity?: (nodeData: AdventureNodeData) => void;
    onExpandHorizon?: (nodeData: AdventureNodeData) => void;
  } = $props();

  const isHorizon = $derived(data.detailState === "horizon");
  const effectiveIsGuest = $derived(isGuest ?? Boolean(vault?.isGuest));
  const showHorizon = $derived(isHorizon && !effectiveIsGuest);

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

  async function handleCreateOrViewEntity(nodeData: AdventureNodeData) {
    if (onCreateEntity) {
      onCreateEntity(nodeData);
      return;
    }

    if (nodeData.entityId) {
      modalUIStore.openZenMode(nodeData.entityId);
      return;
    }

    try {
      let entityType: any = "concept";
      let entityKind = undefined;
      switch (nodeData.type) {
        case "situation":
          entityType = "event";
          entityKind = "adventure";
          break;
        case "location":
          entityType = "location";
          entityKind = "dungeon";
          break;
        case "npc":
          entityType = "character";
          break;
        case "clue":
          entityType = "concept";
          break;
        case "threat":
          entityType = "threat";
          break;
        case "outcome":
          entityType = "concept";
          break;
      }

      const content = [
        nodeData.description || nodeData.summary || "",
        nodeData.role ? `\n\n**Role:** ${nodeData.role}` : "",
        nodeData.leverage ? `\n\n**Leverage:** ${nodeData.leverage}` : "",
        nodeData.dilemma ? `\n\n**Dilemma:** ${nodeData.dilemma}` : "",
        nodeData.secret ? `\n\n**Secret:** ${nodeData.secret}` : "",
      ]
        .filter(Boolean)
        .join("");

      const entityId = await vault.createEntity(
        entityType,
        nodeData.title || "Untitled Node",
        {
          content,
          kind: entityKind,
          labels: [nodeData.type, "adventure-canvas"],
        },
      );

      nodeData.entityId = entityId;
      notificationStore.notify(`Created entity "${nodeData.title}"`, "success");
      modalUIStore.openZenMode(entityId);
    } catch (err) {
      console.error("Failed to create entity from adventure node:", err);
      notificationStore.notify("Failed to create entity", "error");
    }
  }

  async function handleLaunchDungeon(nodeData: AdventureNodeData) {
    if (onLaunchDungeon) {
      onLaunchDungeon(nodeData);
      return;
    }

    let targetEntityId = nodeData.entityId;

    if (!targetEntityId) {
      await handleCreateOrViewEntity(nodeData);
      targetEntityId = nodeData.entityId;
    }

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
    ].join(" "),
  );
</script>

<div
  class={containerClass}
  data-detail-state={effectiveIsGuest
    ? "detailed"
    : (data.detailState ?? "detailed")}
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
    {#if showHorizon}
      <span
        class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-nano font-mono uppercase tracking-wider border border-dashed border-theme-text/75 bg-theme-surface text-theme-text font-bold"
        data-testid="adventure-node-horizon-badge"
      >
        Act {data.act ?? 2} · Horizon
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

    <button
      type="button"
      onclick={(e) => {
        e.stopPropagation();
        handleCreateOrViewEntity(data);
      }}
      class="inline-flex items-center gap-1 text-nano font-semibold text-theme-primary hover:text-theme-primary/80 transition-colors ml-auto"
      title="Create or view linked vault entity"
    >
      <span class="icon-[lucide--plus] h-3 w-3" aria-hidden="true"></span>
      {data.entityId ? "View Entity" : "Create Entity"}
    </button>
  </div>
{/snippet}
