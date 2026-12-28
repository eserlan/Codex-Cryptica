import type { LabGraph, LabNode } from "graph-lab-engine";
import type { NodeArt } from "./lab-renderer";

const CONCURRENCY = 12;

/**
 * Finds the picture for every node, most connected first. Stops when the
 * signal aborts; a node whose picture fails simply stays plain.
 */
export async function loadArt(
  graph: LabGraph,
  resolve: (node: LabNode) => Promise<NodeArt | null>,
  show: (node: number, art: NodeArt) => void,
  signal: AbortSignal,
): Promise<void> {
  const queue = graph.byDegree.values();
  const work = async () => {
    // The workers share one iterator, so each node is taken once.
    for (const i of queue) {
      if (signal.aborted) return;
      const art = await resolve(graph.nodes[i]).catch(() => null);
      if (art && !signal.aborted) show(i, art);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, work));
}
