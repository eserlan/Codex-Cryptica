<script lang="ts">
  import type { Canvas } from "@codex/canvas-engine";
  import EdgeAttributeModal from "#lib/components/canvas/EdgeAttributeModal.svelte";
  import EdgeLabelModal from "#lib/components/canvas/EdgeLabelModal.svelte";
  import RoomStockingDrawer from "#lib/components/canvas/RoomStockingDrawer.svelte";
  import AdventureNodeDrawer from "#lib/components/canvas/AdventureNodeDrawer.svelte";
  import type { CanvasLogic } from "./hooks/canvas-logic-type";
  import type { useCanvasAreaEnhancement } from "./canvas-area-enhancement.svelte";
  import type { useDelveRoomSelection } from "./hooks/use-delve-room-selection.svelte";
  import type { useAdventureNodeSelection } from "./hooks/use-adventure-node-selection.svelte";
  import type { useAdventureCanvasExpansion } from "./hooks/use-adventure-canvas-expansion.svelte";
  import type { useAdventureNodeHydration } from "./hooks/use-adventure-node-hydration.svelte";
  import type { useEdgeAttributeEditor } from "./hooks/use-edge-attribute-editor.svelte";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";

  let {
    logic,
    canvas,
    canvasKey = null,
    areaEnhancement,
    roomSelection,
    adventureSelection,
    adventureExpansion = undefined,
    adventureHydration = undefined,
    vaultEntities = undefined,
    edgeEditor,
    isGuest = false,
    onAfterAdventureExpandClose = undefined,
  }: {
    logic: CanvasLogic;
    canvas: Canvas | undefined;
    canvasKey?: string | null;
    areaEnhancement: ReturnType<typeof useCanvasAreaEnhancement>;
    roomSelection: ReturnType<typeof useDelveRoomSelection>;
    adventureSelection: ReturnType<typeof useAdventureNodeSelection>;
    adventureExpansion?: ReturnType<typeof useAdventureCanvasExpansion>;
    adventureHydration?: ReturnType<typeof useAdventureNodeHydration>;
    vaultEntities?: Record<string, unknown>;
    edgeEditor: ReturnType<typeof useEdgeAttributeEditor>;
    isGuest?: boolean;
    onAfterAdventureExpandClose?: (nodeId: string) => void;
  } = $props();
</script>

<EdgeLabelModal
  bind:isOpen={logic.labelModal.isOpen}
  initialValue={logic.labelModal.currentLabel}
  onSave={logic.saveLabelModal}
  onCancel={() => (logic.labelModal.isOpen = false)}
/>
<EdgeAttributeModal
  isOpen={edgeEditor.isOpen}
  edgeData={edgeEditor.edgeData}
  onSave={edgeEditor.save}
  onClose={edgeEditor.close}
/>
<RoomStockingDrawer
  isOpen={roomSelection.selectedRoomData !== null}
  roomData={roomSelection.selectedRoomData}
  isRegenerating={areaEnhancement.isRestockingRoom}
  errorMessage={areaEnhancement.roomEnhancementError}
  onSave={roomSelection.saveRoomData}
  onRegenerateAi={(room) => areaEnhancement.enhanceRoom(room, canvas)}
  onClose={roomSelection.clear}
/>
<AdventureNodeDrawer
  isOpen={adventureSelection.activeNode !== null}
  node={adventureSelection.activeNode}
  {canvasKey}
  {isGuest}
  isExpanding={adventureExpansion?.isExpanding ?? false}
  expansionError={adventureExpansion?.expansionError ?? null}
  isHydrating={adventureSelection.activeNode
    ? (adventureHydration?.isHydratingNode(adventureSelection.activeNode.id) ??
      false)
    : false}
  hydrationError={adventureHydration?.lastError ?? null}
  hydrationNotice={adventureHydration?.lastNotice ?? null}
  linkedEntityExists={adventureSelection.activeNode?.data.entityId
    ? Boolean(vaultEntities?.[adventureSelection.activeNode.data.entityId])
    : undefined}
  onExpandHorizon={adventureExpansion
    ? (node, partyChoices, useAI = true) =>
        adventureExpansion.expandNode(node, partyChoices, useAI)
    : undefined}
  onHydrateNode={adventureHydration
    ? (node, options) =>
        adventureHydration.hydrateNode(node.id, {
          ...options,
          openOnComplete: true,
        })
    : undefined}
  onOpenHydratedEntity={(entityId) => modalUIStore.openZenMode(entityId)}
  onClose={() => {
    adventureExpansion?.clearExpansionError();
    adventureHydration?.clearStatus();
    adventureSelection.close();
  }}
  onAfterExpandClose={onAfterAdventureExpandClose}
  onSave={adventureSelection.save}
/>
