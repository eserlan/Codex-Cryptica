<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import {
    SvelteFlow,
    Background,
    Controls,
    MiniMap,
    ConnectionMode,
  } from "@xyflow/svelte";
  import type { CanvasStore } from "@codex/canvas-engine";
  import { page } from "$app/state";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { canvasRegistry } from "#lib/stores/canvas-registry.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import { searchStore } from "#lib/stores/search.svelte.js";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import EmptyState from "#lib/components/ui/EmptyState.svelte";
  import ConnectionLine from "./ConnectionLine.svelte";
  import CanvasHUD from "./CanvasHUD.svelte";
  import CanvasRotationToolbar from "./CanvasRotationToolbar.svelte";
  import CanvasDrawingLayers from "./CanvasDrawingLayers.svelte";
  import CanvasAutoPopulationStatus from "./CanvasAutoPopulationStatus.svelte";
  import CanvasContextMenuHost from "./CanvasContextMenuHost.svelte";
  import CanvasEditorPanels from "./CanvasEditorPanels.svelte";
  import AdventureCanvasPlayHud from "./AdventureCanvasPlayHud.svelte";
  import AdventureShapeBadge from "./AdventureShapeBadge.svelte";
  import { nodeTypes, edgeTypes } from "./canvas-flow-registry";
  import { when } from "./canvas-guard";
  import "./canvas-workspace.css";

  import { createCanvasLogic } from "./use-canvas-logic.svelte";
  import { useCanvasEvents } from "./use-canvas-events.svelte";
  import { useCanvasAreaEnhancement } from "./canvas-area-enhancement.svelte";
  import { createCanvasDropHandlers } from "./canvas-drop-handlers";
  import {
    canGenerateCanvasReport,
    openCanvasReport,
  } from "./open-canvas-report";
  import { useCanvasDrawing } from "./hooks/use-canvas-drawing.svelte";
  import { useCanvasNodeRotation } from "./hooks/use-canvas-node-rotation.svelte";
  import { useCanvasContextMenu } from "./hooks/use-canvas-context-menu.svelte";
  import { useCanvasFileImport } from "./hooks/use-canvas-file-import.svelte";
  import { useCanvasSource } from "./hooks/use-canvas-source.svelte";
  import { useCanvasLifecycle } from "./hooks/use-canvas-lifecycle.svelte";
  import { useCanvasNodeActions } from "./hooks/use-canvas-node-actions.svelte";
  import { useCanvasInteractions } from "./hooks/use-canvas-interactions.svelte";
  import { useCanvasDossier } from "./hooks/use-canvas-dossier.svelte";
  import { useDelveRoomSelection } from "./hooks/use-delve-room-selection.svelte";
  import { useAdventureNodeSelection } from "./hooks/use-adventure-node-selection.svelte";
  import { AdventureSaveCoordinator } from "./hooks/adventure-save-coordinator";
  import { useAdventureCanvasExpansion } from "./hooks/use-adventure-canvas-expansion.svelte";
  import { useAdventureNodeHydration } from "./hooks/use-adventure-node-hydration.svelte";
  import { useAdventurePlayState } from "./hooks/use-adventure-play-state.svelte";
  import { useAdventureEscalationClock } from "./hooks/use-adventure-escalation-clock.svelte";
  import { setAdventureCanvasActions } from "./hooks/adventure-canvas-context";
  import { useAdventureCanvasPackage } from "./hooks/use-adventure-canvas-package.svelte";
  import { useEdgeAttributeEditor } from "./hooks/use-edge-attribute-editor.svelte";
  import { focusCanvasNodeOrWorkspace } from "./hooks/adventure-canvas-focus";

  let { engine }: { engine: CanvasStore } = $props();

  let canvasExportElement = $state<HTMLDivElement>();
  let showMinimap = $state(true);

  const logic = createCanvasLogic(() => engine);
  const source = useCanvasSource({
    logic,
    vault,
    canvasRegistry,
    modalUIStore,
    getSlug: () => page.params.slug,
  });
  const rotationLogic = useCanvasNodeRotation(logic, vault);
  const drawingLogic = useCanvasDrawing(logic);
  const contextMenuLogic = useCanvasContextMenu(logic, vault);
  const isCanvasToolActive = $derived(
    drawingLogic.isDrawingMode ||
      drawingLogic.isErasingMode ||
      rotationLogic.isRotatingNode,
  );

  const fileImport = useCanvasFileImport({
    vault,
    engine: {
      addFileNode: (file, position) => engine.addFileNode(file, position),
    },
    logic,
    isEditableTarget: drawingLogic.isEditableTarget,
    notify: (message, level) => notificationStore.notify(message, level),
    setNodes: (updater) => {
      logic.nodes = updater(logic.nodes);
    },
  });
  const dropHandlers = createCanvasDropHandlers({
    isGuest: () => vault.isGuest,
    handleExternalFiles: (files, position) =>
      fileImport.handleExternalFiles(files, position),
    screenToFlowPosition: (position) => logic.screenToFlowPosition(position),
    handleQuickSpawn: (entityId, position) =>
      logic.handleQuickSpawn(entityId, position),
  });

  const roomSelection = useDelveRoomSelection(logic);
  // One owner for drawer and play-state undo per workspace (#6180).
  const adventureSaves = new AdventureSaveCoordinator(() => adventureCanvasKey);
  const adventurePlayState = useAdventurePlayState({
    vault,
    canvasRegistry,
    logic,
    getCanvas: () => source.canvas,
    saves: adventureSaves,
  });
  const adventureSelection = useAdventureNodeSelection(logic, {
    onNodeSaved: () => adventurePlayState.syncScenarioFromNodes(),
    saves: adventureSaves,
    onRestored: () => adventurePlayState.restoreCanvasFromNodes(),
  });
  const edgeEditor = useEdgeAttributeEditor(logic);
  const areaEnhancement = useCanvasAreaEnhancement({
    vault,
    canvasRegistry,
    logic,
    updateRoomData: roomSelection.saveRoomData,
  });
  const adventureHydration = useAdventureNodeHydration({
    vault,
    canvasRegistry,
    logic,
    getCanvas: () => source.canvas,
  });
  const escalationClock = useAdventureEscalationClock({
    vault,
    canvasRegistry,
    logic,
    getCanvas: () => source.canvas,
  });
  setAdventureCanvasActions({
    viewOrHydrateNode: (nodeId, nodeData, options) =>
      adventureHydration.viewOrHydrateNode(nodeId, nodeData, options),
    isHydratingNode: (nodeId) => adventureHydration.isHydratingNode(nodeId),
    getCanvasPlayBrief: () => escalationClock.synthesizedBrief,
  });
  const adventureExpansion = useAdventureCanvasExpansion({
    vault,
    canvasRegistry,
    logic,
    getCanvas: () => source.canvas,
    onExpanded: () => adventureHydration.wireHydratedConnections(),
  });
  const adventureCanvasKey = $derived(
    `${vault.activeVaultId ?? ""}:${vault.isGuest ? "guest" : "gm"}:${source.canvas?.id ?? source.canvasId ?? ""}`,
  );
  let observedExpansionScope = untrack(() => adventureCanvasKey);
  $effect(() => {
    const currentScope = adventureCanvasKey;
    if (currentScope !== observedExpansionScope) {
      observedExpansionScope = currentScope;
      untrack(() => {
        adventureExpansion.abort();
        adventureHydration.abort();
        adventureSelection.close();
        adventureSaves.invalidate();
      });
    }
  });
  onDestroy(() => {
    adventureExpansion.abort();
    adventureHydration.abort();
    adventureSaves.invalidate();
  });
  const dossier = useCanvasDossier({
    logic,
    vault,
    getCanvas: () => source.canvas,
    getSourceEntity: () => source.sourceEntity,
    getExportElement: () => canvasExportElement,
  });
  const nodeActions = useCanvasNodeActions({
    logic,
    getEngine: () => engine,
    vault,
    getCanvas: () => source.canvas,
    isExporting: () => dossier.isExporting,
    setAdventurePlayState: adventurePlayState.setNodePlayState,
  });
  const { handleAutoArrange } = useCanvasLifecycle({
    logic,
    vault,
    canvasRegistry,
    getCanvas: () => source.canvas,
    getCanvasId: () => source.canvasId,
    populateCanvasAreas: (canvas) =>
      areaEnhancement.populateCanvasAreas(canvas),
  });
  const interactions = useCanvasInteractions({
    logic,
    vault,
    getCanvas: () => source.canvas,
    rotationLogic,
    onSelectRoom: (nodeId) => {
      areaEnhancement.clearRoomEnhancementError();
      roomSelection.select(nodeId);
    },
    onSelectAdventureNode: adventureSelection.select,
  });

  useCanvasEvents({
    onQuickSpawn: (id, pos, screenPos) =>
      logic.handleQuickSpawn(id, pos, screenPos),
    onEditLabel: (edgeId, currentLabel) => {
      logic.labelModal = { isOpen: true, edgeId, currentLabel };
    },
    onFlushSave: () => logic.flushSave(),
  });

  const canReport = $derived(
    canGenerateCanvasReport(source.canvas, logic.nodes),
  );
  const canEdit = $derived(!vault.isGuest);
  const showPlayHud = $derived(source.isAdventureCanvas && canEdit);
  const adventureBatchProps = $derived(
    source.isAdventureCanvas && canEdit
      ? {
          totalCount: adventureHydration.actOneSummary.totalCount,
          remainingCount: adventureHydration.actOneSummary.remainingCount,
          isRunning: adventureHydration.isBatchRunning,
          progress: adventureHydration.batchProgress,
          lastError: adventureHydration.lastError,
          lastNotice: adventureHydration.lastNotice,
          onMaterialize: (useAI: boolean) =>
            adventureHydration.materializeActOne({ useAI }),
          onCancel: () => adventureHydration.abort(),
          onDismissStatus: () => adventureHydration.clearStatus(),
        }
      : undefined,
  );
  const isEmptyCanvas = $derived(logic.nodes.length === 0);
  const canFinalizeDossier = $derived(
    canEdit &&
      Boolean(source.sourceEntity) &&
      logic.nodes.some((node) => node.type === "delveRoom"),
  );
  const sourceEntityType = $derived(
    source.sourceEntity?.type ||
      (source.canvas?.metadata?.kind === "adventure" ? "event" : "location"),
  );
  const sourceEntityKind = $derived(
    source.sourceEntity?.kind || (source.canvas?.metadata?.kind as string),
  );
  const generateReport = $derived(
    canReport && source.canvas
      ? () =>
          openCanvasReport(
            source.canvas!,
            () => logic.nodes,
            () => logic.edges,
          )
      : undefined,
  );
  const addAdventureNode = (
    type: Parameters<typeof logic.handleAddAdventureNode>[0],
  ) => logic.handleAddAdventureNode(type);
  const adventurePackage = useAdventureCanvasPackage({
    getCanvas: () => source.canvas,
    getSourceEntity: () => source.sourceEntity,
    getNodes: () => logic.nodes,
    getEdges: () => logic.edges,
    isHydrated: () => logic.hasInitialized,
    vault,
    notify: (message, level) => notificationStore.notify(message, level),
    navigate: () => goto(resolve("/(app)/adventure")),
  });
</script>

<svelte:window
  onkeydown={drawingLogic.handleDrawingKeydown}
  onpaste={fileImport.handleCanvasPaste}
  onpointermove={rotationLogic.handleRotationPointerMove}
  onpointerup={rotationLogic.finishNodeRotation}
  onpointercancel={rotationLogic.finishNodeRotation}
/>

<div
  class="canvas-container {logic.isConnecting
    ? 'is-connecting'
    : ''} relative w-full h-full overflow-hidden select-none flex flex-col"
>
  <div
    class="flex-1 relative"
    ondragover={dropHandlers.onDragOver}
    ondrop={dropHandlers.onDrop}
    onpointerdowncapture={(e) =>
      rotationLogic.beginTouchRotation(
        e,
        drawingLogic.isDrawingMode,
        drawingLogic.isErasingMode,
      )}
    role="region"
    aria-label="Canvas Workspace"
  >
    <CanvasHUD
      canvasName={source.canvas?.name || ""}
      sourceEntityId={source.sourceEntityId}
      sourceEntityTitle={source.sourceEntityTitle}
      {sourceEntityType}
      {sourceEntityKind}
      dossierEntityId={source.dossierEntityId}
      isFinalizingDossier={dossier.isFinalizing}
      onFinalizeDossier={when(canFinalizeDossier, dossier.finalizeDossier)}
      onOpenOrCreateSourceEntity={source.handleOpenOrCreateSourceEntity}
      onAutoArrange={handleAutoArrange}
      onGenerateReport={generateReport}
      isAllImageOnly={nodeActions.isAllImageOnly}
      onToggleAllImageOnly={when(
        nodeActions.hasEntityNodes && canEdit,
        nodeActions.handleToggleAllImageOnly,
      )}
      showImageLabels={nodeActions.showImageLabels}
      onToggleShowImageLabels={when(
        nodeActions.hasEntityNodes,
        nodeActions.handleToggleShowImageLabels,
      )}
      {showMinimap}
      onToggleMinimap={() => (showMinimap = !showMinimap)}
      onUploadFiles={when(canEdit, fileImport.handleExternalFiles)}
      onAddTextNode={when(canEdit, () => nodeActions.handleAddTextNode())}
      isDrawingMode={drawingLogic.isDrawingMode}
      isErasingMode={drawingLogic.isErasingMode}
      drawingColor={drawingLogic.drawingColor}
      drawingWidth={drawingLogic.drawingWidth}
      onToggleDrawing={when(canEdit, drawingLogic.toggleDrawingMode)}
      onToggleErasing={when(canEdit, drawingLogic.toggleErasingMode)}
      onDrawingColorChange={when(
        canEdit,
        drawingLogic.handleDrawingColorChange,
      )}
      onDrawingWidthChange={when(
        canEdit,
        drawingLogic.handleDrawingWidthChange,
      )}
      onAddAdventureNode={when(source.isAdventureCanvas, addAdventureNode)}
      adventureModuleBusy={adventurePackage.busy}
      adventureModuleError={adventurePackage.error}
      onExportAdventureJson={when(
        source.isAdventureCanvas,
        adventurePackage.exportJson,
      )}
      onSaveAndPlayAdventureModule={when(
        source.isAdventureCanvas && canEdit,
        adventurePackage.saveAndPlayFullModule,
      )}
      activeCategories={logic.activeCategories}
      onToggleCategory={logic.toggleCategoryFilter}
      onClearCategories={logic.clearCategoryFilters}
      adventureBatch={adventureBatchProps}
      extraHudContent={when(showPlayHud, playHud)}
    />
    {#snippet playHud()}
      <AdventureShapeBadge metadata={source.canvas?.metadata} />
      <AdventureCanvasPlayHud
        clock={escalationClock}
        expansion={adventureExpansion}
        returnFocusFallback={canvasExportElement}
      />
    {/snippet}

    <div
      class="absolute inset-0 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-theme-text"
      bind:this={canvasExportElement}
      tabindex="-1"
      data-canvas-workspace-root
    >
      <SvelteFlow
        nodes={nodeActions.filteredNodes}
        bind:edges={logic.edges}
        {nodeTypes}
        {edgeTypes}
        onconnect={when(canEdit, logic.onConnect)}
        onreconnect={when(canEdit, logic.onReconnect)}
        onconnectstart={interactions.onConnectStart}
        onconnectend={interactions.onConnectEnd}
        onnodecontextmenu={contextMenuLogic.onNodeContextMenu}
        onnodeclick={interactions.onNodeClick}
        onpaneclick={interactions.onPaneClick}
        onnodedragstop={interactions.onNodeDragStop}
        onedgecontextmenu={contextMenuLogic.onEdgeContextMenu}
        onedgeclick={interactions.onEdgeClick}
        onpanecontextmenu={contextMenuLogic.handlePaneContextMenu}
        defaultEdgeOptions={{ type: "straight" }}
        connectionMode={ConnectionMode.Loose}
        zoomOnDoubleClick={false}
        proOptions={{ hideAttribution: true }}
        connectionLineComponent={ConnectionLine}
        panOnDrag={!isCanvasToolActive}
        nodesDraggable={!isCanvasToolActive}
        nodesConnectable={!isCanvasToolActive}
        elementsSelectable={!isCanvasToolActive}
        zoomOnScroll={!isCanvasToolActive}
        zoomOnPinch={!isCanvasToolActive}
        minZoom={0.01}
        maxZoom={9}
        fitView
      >
        <Background gap={20} />
        <CanvasRotationToolbar {rotationLogic} />
        <CanvasDrawingLayers {logic} {drawingLogic} />
        {#if !sessionModeStore.isGuestMode}
          <Controls />
        {/if}
        {#if showMinimap}
          <MiniMap
            position="top-right"
            nodeColor="var(--color-theme-primary)"
          />
        {/if}
      </SvelteFlow>
    </div>

    {#if isEmptyCanvas}
      <div
        class="pointer-events-none absolute inset-0 z-20 flex items-center justify-center p-4"
        data-testid="canvas-empty-state"
      >
        <div
          class="pointer-events-auto max-w-sm rounded-2xl border border-theme-border bg-theme-surface/95 shadow-xl backdrop-blur-md"
        >
          <EmptyState
            icon="icon-[lucide--layout-dashboard]"
            headline="Your canvas is empty"
            body="Place entities from your vault or jot down sticky notes to map scenes, factions, and clues."
            cta={canEdit ? "+ Add entity from vault" : undefined}
            onCta={canEdit ? () => searchStore.open() : undefined}
            ctaTestId="canvas-empty-add-entity"
            secondaryCta={canEdit ? "+ Add sticky note" : undefined}
            onSecondaryCta={canEdit
              ? () => nodeActions.handleAddTextNode()
              : undefined}
          />
        </div>
      </div>
    {/if}

    <CanvasAutoPopulationStatus
      isPopulating={areaEnhancement.isAutoPopulating}
      completed={areaEnhancement.autoPopulationCompleted}
      total={areaEnhancement.autoPopulationTotal}
      message={areaEnhancement.autoPopulationMessage}
    />
  </div>

  <CanvasContextMenuHost
    {logic}
    {nodeActions}
    {contextMenuLogic}
    {vault}
    isAdventure={source.isAdventureCanvas}
    onPasteFromClipboard={fileImport.handlePasteFromClipboard}
  />

  <CanvasEditorPanels
    {logic}
    canvas={source.canvas}
    canvasKey={adventureCanvasKey}
    {areaEnhancement}
    {roomSelection}
    {adventureSelection}
    {adventureExpansion}
    {adventureHydration}
    vaultEntities={vault.entities}
    {edgeEditor}
    isGuest={!canEdit}
    onAfterAdventureExpandClose={(nodeId) =>
      focusCanvasNodeOrWorkspace(canvasExportElement, nodeId)}
  />
</div>

<style>
  .canvas-container {
    background-color: var(--color-bg-primary);
    background-image: var(--bg-texture-overlay);
    background-repeat: repeat;
    background-position: top left;
    background-attachment: fixed;
  }
</style>
