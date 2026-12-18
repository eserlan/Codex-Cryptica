import type { Edge, Node } from "@xyflow/svelte";
import type { Canvas } from "@codex/canvas-engine";
import type { CompilableCanvasInput } from "@codex/adventure-engine";
import type { Entity } from "schema";
import {
  flowNodesToCanvasNodes,
  flowEdgeToCanvasEdge,
} from "../canvas-workspace-helpers";

function mergeCanvasMetadata(
  canvas: Canvas | undefined,
  sourceEntity: Entity | undefined,
): Record<string, unknown> | undefined {
  const scenario = sourceEntity?.metadata?.adventureScenario;
  if (!canvas?.metadata && !scenario) return undefined;
  return {
    ...(scenario ? { adventureScenario: scenario } : {}),
    ...((canvas?.metadata as Record<string, unknown> | undefined) ?? {}),
  };
}

function buildLinkedNote(
  sourceEntity: Entity | undefined,
): CompilableCanvasInput["linkedNote"] {
  if (!sourceEntity) return undefined;
  return {
    title: sourceEntity.title,
    content: sourceEntity.content,
    lore: sourceEntity.lore,
    labels: sourceEntity.labels,
  };
}

/**
 * Build a compilable canvas payload from live Flow nodes/edges and optional linked entity.
 * Once hydrated, live arrays (including empty arrays) are authoritative so unsaved removals
 * are never resurrected from stale persisted Canvas arrays during debounce windows.
 */
export function buildCanvasCompileInput(
  canvas: Canvas | undefined,
  flowNodes: Node[],
  flowEdges: Edge[],
  sourceEntity: Entity | undefined,
  isHydrated: boolean,
): CompilableCanvasInput | null {
  if (!canvas && flowNodes.length === 0 && !sourceEntity) return null;
  const convertedNodes = isHydrated
    ? flowNodesToCanvasNodes(flowNodes)
    : (canvas?.nodes ?? flowNodesToCanvasNodes(flowNodes));
  const convertedEdges = isHydrated
    ? flowEdges.map((edge) => flowEdgeToCanvasEdge(edge))
    : (canvas?.edges ?? flowEdges.map((edge) => flowEdgeToCanvasEdge(edge)));
  const metadata = mergeCanvasMetadata(canvas, sourceEntity);
  const linkedNote = buildLinkedNote(sourceEntity);
  const title = canvas?.name || sourceEntity?.title;

  return {
    title,
    name: title,
    isLiveSnapshot: isHydrated,
    metadata,
    nodes: convertedNodes.map((node) => ({
      id: node.id,
      type: node.type,
      data: node.data as Record<string, unknown> | undefined,
    })),
    edges: convertedEdges.map((edge) => ({
      source: edge.source,
      target: edge.target,
      type: edge.type,
      label: edge.label,
    })),
    ...(linkedNote ? { linkedNote } : {}),
  };
}

export function adventureJsonToCompileInputFromCanvas(
  canvas: CompilableCanvasInput,
): { canvas: CompilableCanvasInput } {
  return { canvas };
}
