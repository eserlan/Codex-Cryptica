/**
 * Svelte 5 Runes controller for the Adventure Canvas Escalation Clock and the
 * canvas play-state brief (#6028). Reads beats and node play state from the
 * live Canvas, persists `metadata.escalationStep` via `vault.saveCanvas`,
 * reverts with a visible notice when the save fails, refuses guest sessions
 * and never writes into a Vault the GM switched to mid-save.
 */

import type { Canvas } from "@codex/canvas-engine";
import type { Node } from "@xyflow/svelte";
import type { AdventureNode } from "generator-engine/adventure/adventure-graph-types";
import {
  clampEscalationStep,
  resolveCanvasEscalationBeats,
  synthesizeCanvasPlayStateBrief,
} from "generator-engine/adventure/adventure-play-state";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import {
  type ClimaxSetPieceLike,
  findNextHorizonAct,
} from "./adventure-canvas-expansion-runtime";

export interface UseAdventureEscalationClockDeps {
  vault: {
    readonly isGuest?: boolean;
    readonly activeVaultId?: string | null;
    canvases: Record<string, Canvas>;
    saveCanvas: (
      canvasId: string,
      options?: { explicitVaultId?: string },
    ) => Promise<boolean | void>;
  };
  canvasRegistry: { canvases: Record<string, Canvas> };
  logic: { readonly nodes: Node[] };
  getCanvas: () => Canvas | undefined;
  notify?: (message: string, level: "success" | "error" | "info") => void;
}

type CanvasMetadata = NonNullable<Canvas["metadata"]>;

function scenarioOf(metadata: CanvasMetadata | undefined) {
  const scenario = metadata?.adventureScenario;
  return scenario && typeof scenario === "object" && !Array.isArray(scenario)
    ? (scenario as Record<string, unknown>)
    : undefined;
}

interface ClockSteps {
  canvas: number | undefined;
  scenario: number | undefined;
}

const asStep = (value: unknown) =>
  typeof value === "number" ? value : undefined;

function setOrDelete(
  target: Record<string, unknown>,
  step: number | undefined,
): void {
  if (step === undefined) delete target.escalationStep;
  else target.escalationStep = step;
}

/** Copy of `metadata` with the clock step on the Canvas and its scenario. */
function withEscalationStep(
  metadata: CanvasMetadata,
  steps: ClockSteps,
): CanvasMetadata {
  const next: CanvasMetadata = { ...metadata };
  setOrDelete(next, steps.canvas);
  const scenario = scenarioOf(metadata);
  if (scenario) {
    const nextScenario = { ...scenario };
    setOrDelete(nextScenario, steps.scenario);
    next.adventureScenario = nextScenario;
  }
  return next;
}

function patchStoredCanvas(
  store: Record<string, Canvas>,
  canvasId: string,
  fallback: Canvas,
  steps: ClockSteps,
): void {
  const current = store[canvasId] ?? fallback;
  store[canvasId] = {
    ...current,
    metadata: withEscalationStep(current.metadata ?? {}, steps),
  };
}

async function trySaveCanvas(
  vault: UseAdventureEscalationClockDeps["vault"],
  canvasId: string,
  vaultId: string | null,
): Promise<boolean> {
  try {
    const result = await (vaultId
      ? vault.saveCanvas(canvasId, { explicitVaultId: vaultId })
      : vault.saveCanvas(canvasId));
    return result !== false;
  } catch {
    return false;
  }
}

export function useAdventureEscalationClock({
  vault,
  canvasRegistry,
  logic,
  getCanvas,
  notify = (message, level) => notificationStore.notify(message, level),
}: UseAdventureEscalationClockDeps) {
  const flowNodes = $derived(
    logic.nodes as unknown as Pick<AdventureNode, "id" | "type" | "data">[],
  );
  const escalationBeats = $derived(
    resolveCanvasEscalationBeats({
      metadata: getCanvas()?.metadata,
      nodes: flowNodes,
    }),
  );
  const escalationStep = $derived.by(() => {
    const metadata = getCanvas()?.metadata;
    const raw =
      metadata?.escalationStep ?? scenarioOf(metadata)?.escalationStep;
    return clampEscalationStep(raw, escalationBeats.length);
  });
  const nextHorizonAct = $derived.by(() => {
    const raw = scenarioOf(getCanvas()?.metadata)?.climaxSetPieces;
    const climaxSetPieces = Array.isArray(raw)
      ? (raw as readonly ClimaxSetPieceLike[])
      : [];
    return findNextHorizonAct(logic.nodes, climaxSetPieces)?.act ?? null;
  });
  const synthesizedBrief = $derived(
    synthesizeCanvasPlayStateBrief({
      nodes: flowNodes,
      escalationStep,
      escalationBeats,
      ...(nextHorizonAct ? { targetAct: nextHorizonAct } : {}),
    }),
  );

  async function setEscalationStep(step: number): Promise<boolean> {
    if (vault.isGuest) return false;
    const canvas = getCanvas();
    const canvasId = canvas?.id;
    if (!canvas || !canvasId || escalationBeats.length === 0) return false;
    const next = clampEscalationStep(step, escalationBeats.length);
    if (next === escalationStep) return true;

    const capturedVaultId = vault.activeVaultId ?? null;
    const previous: ClockSteps = {
      canvas: asStep(canvas.metadata?.escalationStep),
      scenario: asStep(scenarioOf(canvas.metadata)?.escalationStep),
    };
    const applied: ClockSteps = { canvas: next, scenario: next };
    patchStoredCanvas(vault.canvases, canvasId, canvas, applied);
    patchStoredCanvas(canvasRegistry.canvases, canvasId, canvas, applied);

    const saved = await trySaveCanvas(vault, canvasId, capturedVaultId);
    if (saved) return true;
    // A different Vault is now active: its canvases are not ours to revert.
    if ((vault.activeVaultId ?? null) !== capturedVaultId) return false;
    // Only undo our own write; a newer step chosen meanwhile stays.
    if (vault.canvases[canvasId]?.metadata?.escalationStep === next) {
      patchStoredCanvas(vault.canvases, canvasId, canvas, previous);
      patchStoredCanvas(canvasRegistry.canvases, canvasId, canvas, previous);
    }
    notify(
      "Could not save the Escalation Clock. The previous step was restored.",
      "error",
    );
    return false;
  }

  return {
    setEscalationStep,
    get escalationBeats() {
      return escalationBeats;
    },
    get escalationStep() {
      return escalationStep;
    },
    get activeBeat() {
      return escalationStep > 0 ? escalationBeats[escalationStep - 1] : null;
    },
    get nextHorizonAct() {
      return nextHorizonAct;
    },
    get synthesizedBrief() {
      return synthesizedBrief;
    },
  };
}
